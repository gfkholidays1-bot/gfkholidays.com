import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import type {
  AtomicCommitParams,
  AtomicCommitResult,
  HoldValidationResult
} from '../lib/inventoryHolds';
import { isAdminRequest } from '../lib/adminAuth';
import {
  computeAuthoritativeTripPricing,
  redeemCouponAtomically,
  signBookingCancelToken,
  verifyBookingCancelToken
} from '../lib/pricingAndCoupons';
import {
  getClientIp,
  isAllowedOrigin,
  logSecurityEvent,
  sanitizeErrorMessage
} from '../lib/securityAudit';
import { ALLOWED_FX_CURRENCIES, getAuthoritativeFxRate } from './fxGeo';

export interface VerifiedPaymentUpdate {
  bookingId: string;
  stripeSessionId?: string;
  paymentIntent?: string;
  amountPaidMinor?: number;
  amountPaidMajor?: number;
  currency?: string;
  paymentPlan?: string;
  verifiedBy: 'stripe_webhook' | 'stripe_api';
  eventId?: string;
}

export interface StripeRouteOptions {
  dataDir?: string;
  getCollections?: () => Record<string, { data: any[]; updatedAt: number }>;
  onPaymentVerified?: (update: VerifiedPaymentUpdate) => void;
  validateActiveHold?: (holdId: string, holdToken: string) => HoldValidationResult;
  commitInventorySlot?: (params: AtomicCommitParams) => AtomicCommitResult;
  rollbackInventoryCommit?: (bookingId: string) => boolean;
  runWithResourceLock?: <T>(resourceKey: string, task: () => Promise<T>) => Promise<T>;
  buildResourceKey?: (
    itemId: string,
    date: string,
    timeSlot?: string,
    optionName?: string
  ) => string;
}

interface StripeWebhookLedger {
  processedEvents: Record<string, { processedAt: string; type: string; bookingId?: string }>;
}

function verifyStripeWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string,
  webhookSecret: string,
  toleranceSeconds = 300
): { valid: boolean; reason?: string } {
  if (!signatureHeader || !webhookSecret) {
    return { valid: false, reason: 'Missing signature or webhook secret' };
  }
  const parts = signatureHeader.split(',').map((p) => p.trim());
  let timestampStr = '';
  const signatures: string[] = [];
  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k === 't' && v) timestampStr = v;
    if (k === 'v1' && v) signatures.push(v);
  }
  const ts = Number(timestampStr);
  if (!Number.isFinite(ts) || signatures.length === 0) {
    return { valid: false, reason: 'Malformed Stripe-Signature header' };
  }
  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - ts);
  if (ageSec > toleranceSeconds) {
    return { valid: false, reason: 'Stripe webhook timestamp outside replay tolerance window' };
  }
  const signedPayload = `${timestampStr}.${rawBody.toString('utf8')}`;
  const expectedSig = crypto
    .createHmac('sha256', webhookSecret)
    .update(signedPayload, 'utf8')
    .digest('hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');

  for (const candidate of signatures) {
    try {
      const candBuf = Buffer.from(candidate, 'hex');
      if (candBuf.length === expectedBuf.length && crypto.timingSafeEqual(candBuf, expectedBuf)) {
        return { valid: true };
      }
    } catch {
      // Ignore malformed hex candidate
    }
  }
  return { valid: false, reason: 'HMAC-SHA256 signature mismatch' };
}

async function issueAutomaticStripeRefund(
  stripeKey: string,
  paymentIntentId: string,
  bookingId: string
): Promise<{ refunded: boolean; refundId?: string; error?: string }> {
  try {
    const form = new URLSearchParams();
    form.append('payment_intent', paymentIntentId);
    form.append('reason', 'requested_by_customer');
    form.append('metadata[bookingId]', bookingId);
    form.append('metadata[autoBounceReason]', 'millisecond_inventory_race_conflict');

    const res = await fetch('https://api.stripe.com/v1/refunds', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: form.toString()
    });
    const data: any = await res.json().catch(() => ({}));
    if (res.ok && data?.id) {
      return { refunded: true, refundId: String(data.id) };
    }
    return { refunded: false, error: data?.error?.message || `Stripe refund HTTP ${res.status}` };
  } catch (err: any) {
    return { refunded: false, error: err?.message || 'Stripe auto-refund request failed' };
  }
}

export function registerStripeRoutes(
  app: express.Express,
  port: number,
  options: StripeRouteOptions = {}
) {
  const dataDir = options.dataDir || path.join(process.cwd(), 'data');
  const webhookLedgerFile = path.join(dataDir, 'stripe-webhook-events.json');
  const paymentAuditFile = path.join(dataDir, 'payment-ledger.json');

  const readWebhookLedger = (): StripeWebhookLedger => {
    try {
      if (fs.existsSync(webhookLedgerFile)) {
        const parsed = JSON.parse(fs.readFileSync(webhookLedgerFile, 'utf-8'));
        if (parsed && typeof parsed.processedEvents === 'object') return parsed;
      }
    } catch {}
    return { processedEvents: {} };
  };

  const markWebhookProcessed = (eventId: string, type: string, bookingId?: string) => {
    try {
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      const ledger = readWebhookLedger();
      ledger.processedEvents[eventId] = {
        processedAt: new Date().toISOString(),
        type,
        bookingId
      };
      // Keep last 1000 events bounded
      const keys = Object.keys(ledger.processedEvents);
      if (keys.length > 1000) {
        for (const k of keys.slice(0, keys.length - 1000)) {
          delete ledger.processedEvents[k];
        }
      }
      fs.writeFileSync(webhookLedgerFile, JSON.stringify(ledger, null, 2), {
        encoding: 'utf-8',
        mode: 0o600
      });
    } catch {}
  };

  const appendPaymentAuditEntry = (entry: Record<string, unknown>) => {
    try {
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      let list: any[] = [];
      if (fs.existsSync(paymentAuditFile)) {
        const parsed = JSON.parse(fs.readFileSync(paymentAuditFile, 'utf-8'));
        if (Array.isArray(parsed)) list = parsed;
      }
      list.unshift({
        loggedAt: new Date().toISOString(),
        ...entry
      });
      if (list.length > 1000) list = list.slice(0, 1000);
      fs.writeFileSync(paymentAuditFile, JSON.stringify(list, null, 2), {
        encoding: 'utf-8',
        mode: 0o600
      });
    } catch {}
  };

  // Official Stripe Webhook Endpoint — MUST receive raw Buffer body (mounted before JSON parser in server.ts or via express.raw)
  app.post('/api/webhooks/stripe', async (req, res) => {
    try {
      const webhookSecret = String(process.env.STRIPE_WEBHOOK_SECRET || '').trim();
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}), 'utf8');
      const sigHeader = String(req.headers['stripe-signature'] || '').trim();

      if (!webhookSecret) {
        logSecurityEvent({
          type: 'STRIPE_WEBHOOK_UNCONFIGURED',
          severity: 'high',
          ip: getClientIp(req),
          route: '/api/webhooks/stripe',
          detail: 'Rejected Stripe webhook because STRIPE_WEBHOOK_SECRET is not configured.'
        });
        return res.status(401).json({
          ok: false,
          error: 'Stripe webhook secret is not configured.'
        });
      }

      const check = verifyStripeWebhookSignature(rawBody, sigHeader, webhookSecret);
      if (!check.valid) {
        logSecurityEvent({
          type: 'STRIPE_WEBHOOK_INVALID_SIG',
          severity: 'high',
          ip: getClientIp(req),
          route: '/api/webhooks/stripe',
          detail: check.reason || 'Invalid Stripe webhook signature.'
        });
        return res.status(401).json({
          ok: false,
          error: 'Invalid Stripe webhook signature.'
        });
      }

      let event: any;
      try {
        event = JSON.parse(rawBody.toString('utf8'));
      } catch {
        return res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
      }

      const eventId = String(event?.id || '').trim();
      const eventType = String(event?.type || '').trim();
      if (!eventId || !eventType) {
        return res.status(400).json({ ok: false, error: 'Missing Stripe event id or type' });
      }

      // Idempotency / replay guard
      const ledger = readWebhookLedger();
      if (ledger.processedEvents[eventId]) {
        return res.json({ ok: true, duplicate: true, eventId });
      }

      if (
        eventType === 'checkout.session.completed' ||
        eventType === 'checkout.session.async_payment_succeeded'
      ) {
        const sessionObj = event.data?.object || {};
        const paymentStatus = String(sessionObj.payment_status || 'unpaid');
        const isPaid = paymentStatus === 'paid' || paymentStatus === 'no_payment_required';
        const meta = sessionObj.metadata || {};
        const bookingId = String(meta.bookingId || sessionObj.client_reference_id || '').trim();

        if (isPaid && bookingId) {
          const amountPaidMinor = Number(sessionObj.amount_total || 0);
          const amountPaidMajor = Number((amountPaidMinor / 100).toFixed(2));
          const currency = String(sessionObj.currency || 'myr').toUpperCase();

          // Verify paid amount matches expected server-stored booking charge (if available)
          const expectedMinor = Number(meta.expectedAmountMinor || 0);
          if (expectedMinor > 0 && amountPaidMinor < expectedMinor - 50) {
            logSecurityEvent({
              type: 'STRIPE_WEBHOOK_AMOUNT_MISMATCH',
              severity: 'critical',
              ip: getClientIp(req),
              route: '/api/webhooks/stripe',
              detail: `Paid minor amount ${amountPaidMinor} < expected ${expectedMinor} for booking ${bookingId}`
            });
            markWebhookProcessed(eventId, `${eventType}:AMOUNT_MISMATCH`, bookingId);
            return res.status(400).json({ ok: false, error: 'Payment amount mismatch' });
          }

          appendPaymentAuditEntry({
            source: 'stripe_webhook',
            eventId,
            eventType,
            bookingId,
            sessionId: sessionObj.id,
            paymentIntent: sessionObj.payment_intent || null,
            amountPaidMajor,
            currency,
            paymentStatus
          });

          options.onPaymentVerified?.({
            bookingId,
            stripeSessionId: String(sessionObj.id || ''),
            paymentIntent: sessionObj.payment_intent ? String(sessionObj.payment_intent) : undefined,
            amountPaidMinor,
            amountPaidMajor,
            currency,
            paymentPlan: String(meta.paymentPlan || 'full'),
            verifiedBy: 'stripe_webhook',
            eventId
          });
        }
        markWebhookProcessed(eventId, eventType, bookingId || undefined);
      } else {
        markWebhookProcessed(eventId, eventType);
      }

      return res.json({ ok: true, received: true, eventId });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Webhook processing failed.')
      });
    }
  });

  app.post('/api/create-stripe-checkout', async (req, res) => {
    try {
      const {
        bookingId,
        title,
        currency,
        amountPayable,
        amountInr,
        amountMyr,
        totalTripMyr,
        balanceDueMyr,
        paymentPlan,
        customerEmail,
        customerName,
        pax,
        adults,
        children,
        nights,
        rooms,
        originCountry,
        hotelTierId,
        transportChoiceId,
        addonSelections,
        promoCode,
        date,
        itemId,
        timeSlot,
        optionName,
        allotmentId,
        reportedSpotsLeft,
        holdId,
        holdToken
      } = req.body || {};

      if (!bookingId || typeof bookingId !== 'string' || bookingId.trim().length > 80) {
        return res.status(400).json({ ok: false, error: 'Invalid bookingId' });
      }

      const cleanBookingId = bookingId.trim();
      const hasExplicitPayable = amountPayable !== undefined || amountInr !== undefined;
      const requestedCurrency = String(
        currency || (hasExplicitPayable ? 'INR' : 'MYR')
      )
        .trim()
        .toUpperCase();
      const stripeCurrency = ALLOWED_FX_CURRENCIES.has(requestedCurrency)
        ? requestedCurrency
        : 'MYR';

      const collections = options.getCollections ? options.getCollections() : {};
      const globalSettings = Array.isArray(collections.settings?.data)
        ? collections.settings.data[0] || {}
        : {};
      const existingBookings = Array.isArray(collections.bookings?.data)
        ? collections.bookings.data
        : [];
      const existingBooking = existingBookings.find((b: any) => b && String(b.id) === cleanBookingId);

      const cleanItemId = String(itemId || existingBooking?.pkgId || '').trim();
      const cleanDate = String(date || existingBooking?.date || '').trim();
      const cleanSlot = String(timeSlot || existingBooking?.timeSlot || 'Standard Admission Slot').trim();
      const cleanOption = String(optionName || existingBooking?.optionName || '').trim();
      const quantity = Math.max(1, Math.min(50, Math.floor(Number(pax || existingBooking?.pax) || 1)));
      const cleanEmail = String(customerEmail || existingBooking?.email || '').trim().toLowerCase();

      // Authoritative server-side price calculation (never trust client-supplied prices or FX rates!)
      const fxInfo = await getAuthoritativeFxRate(stripeCurrency, globalSettings);
      const inrFxInfo = await getAuthoritativeFxRate('INR', globalSettings);

      let authoritativeMyrPayable = 0;
      let authoritativeTotalTripMyr = 0;
      let authoritativeBalanceDueMyr = 0;
      let authoritativeTitle = String(title || 'GFK Holidays Malaysia Booking').slice(0, 200);
      let effectivePlan: 'full' | 'deposit_30' | 'approved_arrangement' =
        paymentPlan === 'deposit_30' ? 'deposit_30' : 'full';
      let appliedPromoCode: string | undefined;

      const adminCaller = isAdminRequest(req);

      if (existingBooking && Number(existingBooking.total) > 0) {
        // Paying an existing/unlocked server-recorded booking: trust server booking total, NEVER client price override
        const serverTotal = Math.max(1, Math.round(Number(existingBooking.total)));
        const serverDue =
          Number(existingBooking.balanceDueMyr) > 0
            ? Math.round(Number(existingBooking.balanceDueMyr))
            : serverTotal;
        const isPkg = String(existingBooking.pkgId || '').startsWith('pkg-');
        effectivePlan = isPkg && paymentPlan === 'deposit_30' ? 'deposit_30' : 'full';
        authoritativeTotalTripMyr = serverTotal;
        authoritativeMyrPayable =
          effectivePlan === 'deposit_30' ? Math.max(1, Math.round(serverTotal * 0.3)) : serverDue;
        authoritativeBalanceDueMyr =
          effectivePlan === 'deposit_30'
            ? Math.max(0, serverTotal - authoritativeMyrPayable)
            : 0;
      } else if (cleanItemId) {
        // Compute authoritative price directly from server CMS catalog + validated coupon
        const authCalc = computeAuthoritativeTripPricing({
          collections,
          itemId: cleanItemId,
          optionName: cleanOption,
          adults: adults !== undefined ? Number(adults) : quantity,
          children: children !== undefined ? Number(children) : 0,
          pax: quantity,
          nights: nights !== undefined ? Number(nights) : undefined,
          rooms: rooms !== undefined ? Number(rooms) : undefined,
          originCountry: originCountry ? String(originCountry) : 'India',
          hotelTierId: hotelTierId ? String(hotelTierId) : undefined,
          transportChoiceId: transportChoiceId ? String(transportChoiceId) : undefined,
          addonSelections: Array.isArray(addonSelections) ? addonSelections : undefined,
          promoCode: promoCode ? String(promoCode) : undefined,
          customerEmail: cleanEmail,
          bookingId: cleanBookingId,
          paymentPlan: effectivePlan,
          paymentMethod: 'stripe'
        });

        if (!authCalc) {
          return res.status(400).json({
            ok: false,
            error: 'Selected travel service was not found in the catalog.'
          });
        }

        if (promoCode && String(promoCode).trim() && authCalc.couponError) {
          return res.status(400).json({
            ok: false,
            code: 'INVALID_COUPON',
            error: authCalc.couponError
          });
        }

        // Redeem coupon atomically under mutex if one was validated
        if (authCalc.promoCode) {
          const redeemRes = await redeemCouponAtomically({
            promoCode: authCalc.promoCode,
            subtotalMyr: authCalc.subtotalMyr,
            customerEmail: cleanEmail,
            productCategory: authCalc.category,
            bookingId: cleanBookingId
          });
          if (!redeemRes.valid) {
            return res.status(409).json({
              ok: false,
              code: 'COUPON_LIMIT_EXCEEDED',
              error: redeemRes.error || 'Promo code limit reached.'
            });
          }
          appliedPromoCode = redeemRes.code;
        }

        authoritativeTotalTripMyr = authCalc.grandTotalMyr;
        authoritativeMyrPayable = authCalc.payableNowMyr;
        authoritativeBalanceDueMyr = authCalc.balanceDueMyr;
        authoritativeTitle = authCalc.title;
        effectivePlan = authCalc.depositPercent === 30 ? 'deposit_30' : 'full';
      } else if (adminCaller) {
        // Admin-generated custom invoice link fallback
        const fallbackMyr = Math.round(Number(amountMyr ?? totalTripMyr) || 0);
        if (fallbackMyr <= 0 || fallbackMyr > 500_000) {
          return res.status(400).json({ ok: false, error: 'Invalid invoice payment amount' });
        }
        authoritativeTotalTripMyr = fallbackMyr;
        authoritativeMyrPayable = fallbackMyr;
        authoritativeBalanceDueMyr = Math.max(0, Math.round(Number(balanceDueMyr) || 0));
      } else {
        return res.status(400).json({
          ok: false,
          error: 'A valid catalog itemId or registered bookingId is required to initiate checkout.'
        });
      }

      // Compute authoritative settlement amount in requested Stripe currency using server FX rate
      const chargeAmount = Number((authoritativeMyrPayable * fxInfo.rate).toFixed(2));
      const authoritativeInrAmount = Number((authoritativeMyrPayable * inrFxInfo.rate).toFixed(2));

      // Detect and audit client-side price tampering attempts (log & enforce server total)
      const clientClaimedPayable = Number(amountPayable ?? amountInr ?? amountMyr ?? 0);
      if (
        !adminCaller &&
        clientClaimedPayable > 0 &&
        chargeAmount > 0 &&
        clientClaimedPayable < chargeAmount * 0.92
      ) {
        logSecurityEvent({
          type: 'PRICE_TAMPERING_DETECTED',
          severity: 'high',
          ip: getClientIp(req),
          route: '/api/create-stripe-checkout',
          detail: `Client submitted ${stripeCurrency} ${clientClaimedPayable} vs server authoritative ${stripeCurrency} ${chargeAmount} for booking ${cleanBookingId}`,
          meta: { bookingId: cleanBookingId, itemId: cleanItemId, clientClaimedPayable, chargeAmount }
        });
        return res.status(400).json({
          ok: false,
          code: 'PRICE_MISMATCH',
          error:
            'Submitted checkout total did not match the verified catalog price. Please refresh your quote and try again.',
          authoritativeAmount: chargeAmount,
          authoritativeAmountMyr: authoritativeMyrPayable,
          currency: stripeCurrency
        });
      }

      if (!Number.isFinite(chargeAmount) || chargeAmount <= 0 || chargeAmount > 5_000_000) {
        return res.status(400).json({ ok: false, error: 'Invalid calculated payment amount' });
      }

      const cancelToken = signBookingCancelToken(cleanBookingId);
      const resourceKey =
        options.buildResourceKey && cleanItemId && cleanDate
          ? options.buildResourceKey(cleanItemId, cleanDate, cleanSlot, cleanOption)
          : `booking::${cleanBookingId}`;

      const executePaymentInit = async () => {
        let verifiedHoldResourceKey = resourceKey;
        const hasServerHold = Boolean(holdId && !String(holdId).startsWith('local_'));
        if (hasServerHold && options.validateActiveHold) {
          const holdCheck = options.validateActiveHold(
            String(holdId),
            String(holdToken || '')
          );
          if (!holdCheck.valid || !holdCheck.hold) {
            return {
              status: holdCheck.code === 'HOLD_EXPIRED' ? 410 : 400,
              body: {
                ok: false,
                code: holdCheck.code || 'HOLD_EXPIRED',
                error:
                  holdCheck.error ||
                  'Your 5-minute checkout timer expired. Please refresh and start payment again.'
              }
            };
          }
          verifiedHoldResourceKey = holdCheck.hold.resourceKey;
        }

        let committedHere = false;
        if (options.commitInventorySlot && cleanItemId && cleanDate) {
          const commitRes = options.commitInventorySlot({
            bookingId: cleanBookingId,
            itemId: cleanItemId,
            date: cleanDate,
            timeSlot: cleanSlot,
            optionName: cleanOption,
            allotmentId: allotmentId ? String(allotmentId) : undefined,
            quantity,
            reportedSpotsLeft:
              reportedSpotsLeft !== undefined && reportedSpotsLeft !== null
                ? Number(reportedSpotsLeft)
                : undefined,
            holdId: hasServerHold ? String(holdId) : undefined,
            holdToken: hasServerHold ? String(holdToken) : undefined,
            source: 'stripe',
            requireActiveHold: hasServerHold
          });
          if (!commitRes.ok) {
            const status =
              commitRes.code === 'PAYMENT_BOUNCED_RACE_CONFLICT'
                ? 409
                : commitRes.code === 'HOLD_EXPIRED'
                ? 410
                : 400;
            return {
              status,
              body: {
                ok: false,
                bounced: commitRes.code === 'PAYMENT_BOUNCED_RACE_CONFLICT',
                code: commitRes.code || 'PAYMENT_BOUNCED_RACE_CONFLICT',
                error:
                  commitRes.error ||
                  'Another traveler completed payment moments earlier. Your payment attempt was safely bounced.'
              }
            };
          }
          committedHere = !commitRes.alreadyCommitted;
        }

        const stripeKey = process.env.STRIPE_SECRET_KEY;
        if (!stripeKey) {
          return {
            status: 200,
            body: {
              ok: true,
              mode: 'stripe_invoice_dispatch',
              bookingId: cleanBookingId,
              cancelToken,
              currency: stripeCurrency,
              amountPayable: chargeAmount,
              amountInr: stripeCurrency === 'INR' ? chargeAmount : authoritativeInrAmount,
              amountMyr: authoritativeMyrPayable,
              totalTripMyr: authoritativeTotalTripMyr,
              balanceDueMyr: authoritativeBalanceDueMyr,
              paymentPlan: effectivePlan,
              promoCode: appliedPromoCode,
              xeRate: fxInfo.rate,
              message:
                'Booking registered as Pending Payment; Stripe live checkout is not configured on this environment yet.'
            }
          };
        }

        const resolveSafeOrigin = (): string => {
          const forwardedHost = String(req.headers['x-forwarded-host'] || '')
            .split(',')[0]
            .trim();
          const effectiveHost = forwardedHost || String(req.headers.host || '').trim();
          const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
            .split(',')[0]
            .trim();
          const proto = forwardedProto || req.protocol || 'https';
          const fallback =
            (process.env.APP_URL && /^https?:\/\//i.test(process.env.APP_URL)
              ? process.env.APP_URL.replace(/\/+$/, '')
              : '') ||
            (effectiveHost ? `${proto}://${effectiveHost}` : `http://localhost:${port}`);
          const rawOrigin = String(req.headers.origin || '').trim();
          if (!rawOrigin) return fallback;
          return isAllowedOrigin(rawOrigin, effectiveHost) ? new URL(rawOrigin).origin : fallback;
        };

        const originHeader = resolveSafeOrigin();
        const planDesc =
          effectivePlan === 'deposit_30' ? '30% Booking Deposit' : 'Full Settlement';
        const expectedAmountMinor = Math.round(chargeAmount * 100);

        const form = new URLSearchParams();
        form.append('mode', 'payment');
        form.append('payment_method_types[0]', 'card');
        form.append('line_items[0][price_data][currency]', stripeCurrency.toLowerCase());
        form.append('line_items[0][price_data][unit_amount]', String(expectedAmountMinor));
        form.append('line_items[0][price_data][product_data][name]', authoritativeTitle);
        form.append(
          'line_items[0][price_data][product_data][description]',
          `Ref ${cleanBookingId} · ${planDesc} · ${quantity} Pax · ${cleanDate}`
        );
        form.append('line_items[0][quantity]', '1');
        if (cleanEmail) form.append('customer_email', cleanEmail);
        form.append('client_reference_id', cleanBookingId);
        form.append('metadata[bookingId]', cleanBookingId);
        form.append('metadata[customerName]', String(customerName || 'Traveler').slice(0, 120));
        form.append('metadata[settlementCurrency]', stripeCurrency);
        form.append('metadata[appliedRate]', String(fxInfo.rate));
        form.append('metadata[expectedAmountMinor]', String(expectedAmountMinor));
        form.append('metadata[amountMyr]', String(authoritativeMyrPayable));
        form.append('metadata[totalTripMyr]', String(authoritativeTotalTripMyr));
        form.append('metadata[balanceDueMyr]', String(authoritativeBalanceDueMyr));
        form.append('metadata[paymentPlan]', effectivePlan);
        if (appliedPromoCode) form.append('metadata[promoCode]', appliedPromoCode);
        if (cleanItemId) form.append('metadata[itemId]', cleanItemId);
        if (cleanDate) form.append('metadata[date]', cleanDate);
        if (cleanSlot) form.append('metadata[timeSlot]', cleanSlot);
        if (cleanOption) form.append('metadata[optionName]', cleanOption);
        if (allotmentId) form.append('metadata[allotmentId]', String(allotmentId));
        form.append('metadata[quantity]', String(quantity));
        form.append('metadata[resourceKey]', verifiedHoldResourceKey);
        form.append(
          'success_url',
          `${originHeader}/?stripe_status=success&booking_id=${encodeURIComponent(cleanBookingId)}&session_id={CHECKOUT_SESSION_ID}`
        );
        form.append(
          'cancel_url',
          `${originHeader}/?stripe_status=cancelled&booking_id=${encodeURIComponent(cleanBookingId)}&cancel_token=${encodeURIComponent(cancelToken)}`
        );

        const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${stripeKey}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: form.toString()
        });

        const stripeData: any = await stripeRes.json();
        if (!stripeRes.ok || !stripeData?.id) {
          if (committedHere && options.rollbackInventoryCommit) {
            options.rollbackInventoryCommit(cleanBookingId);
          }
          return {
            status: 200,
            body: {
              ok: true,
              mode: 'stripe_invoice_dispatch',
              bookingId: cleanBookingId,
              cancelToken,
              currency: stripeCurrency,
              amountPayable: chargeAmount,
              amountInr: stripeCurrency === 'INR' ? chargeAmount : authoritativeInrAmount,
              amountMyr: authoritativeMyrPayable,
              xeRate: fxInfo.rate,
              warning: 'Stripe session deferred to booking desk'
            }
          };
        }

        return {
          status: 200,
          body: {
            ok: true,
            mode: 'stripe_live_session',
            bookingId: cleanBookingId,
            cancelToken,
            sessionId: stripeData.id,
            checkoutUrl: stripeData.url,
            currency: stripeCurrency,
            amountPayable: chargeAmount,
            amountInr: stripeCurrency === 'INR' ? chargeAmount : authoritativeInrAmount,
            amountMyr: authoritativeMyrPayable,
            xeRate: fxInfo.rate
          }
        };
      };

      const outcome = options.runWithResourceLock
        ? await options.runWithResourceLock(resourceKey, executePaymentInit)
        : await executePaymentInit();

      return res.status(outcome.status).json(outcome.body);
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Stripe checkout initialization failed.')
      });
    }
  });

  app.post('/api/stripe-cancel-release', (req, res) => {
    const bookingId = String(req.body?.bookingId || '').trim();
    const cancelToken = String(req.body?.cancelToken || '').trim();
    const holdId = String(req.body?.holdId || '').trim();
    const holdToken = String(req.body?.holdToken || '').trim();

    if (!bookingId) {
      return res.status(400).json({ ok: false, error: 'bookingId is required' });
    }

    const authorized =
      isAdminRequest(req) ||
      (cancelToken && verifyBookingCancelToken(cancelToken, bookingId)) ||
      (holdId && holdToken && options.validateActiveHold?.(holdId, holdToken)?.valid);

    if (!authorized) {
      logSecurityEvent({
        type: 'UNAUTHORIZED_CANCEL_RELEASE',
        severity: 'warn',
        ip: getClientIp(req),
        route: '/api/stripe-cancel-release',
        detail: `Blocked unauthenticated inventory rollback attempt for booking ${bookingId}`
      });
      return res.status(403).json({
        ok: false,
        code: 'CANCEL_TOKEN_REQUIRED',
        error: 'Valid cancellation authorization token is required.'
      });
    }

    if (options.rollbackInventoryCommit) {
      options.rollbackInventoryCommit(bookingId);
    }
    return res.json({ ok: true });
  });

  app.post('/api/verify-stripe-session', async (req, res) => {
    try {
      const { sessionId, bookingId: reqBookingId } = req.body || {};
      const cleanSessionId = String(sessionId || '').trim();
      if (!cleanSessionId || !/^cs_(test|live)_[a-zA-Z0-9]+$/.test(cleanSessionId)) {
        return res.status(400).json({ ok: false, verified: false, paid: false, error: 'Invalid Stripe sessionId' });
      }

      const stripeKey = process.env.STRIPE_SECRET_KEY;
      if (!stripeKey) {
        return res.json({
          ok: true,
          verified: false,
          paid: false,
          mode: 'no_stripe_key',
          message:
            'STRIPE_SECRET_KEY is not configured on this server; payment remains Pending until verified by operations.'
        });
      }

      const stripeRes = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(cleanSessionId)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${stripeKey}`
          }
        }
      );
      const stripeData: any = await stripeRes.json();
      if (!stripeRes.ok || !stripeData?.id) {
        return res.status(stripeRes.status || 400).json({
          ok: false,
          verified: false,
          paid: false,
          error: 'Unable to retrieve Stripe checkout session.'
        });
      }

      const paymentStatus = String(stripeData.payment_status || 'unpaid');
      const isPaid = paymentStatus === 'paid' || paymentStatus === 'no_payment_required';
      const meta = stripeData.metadata || {};
      const effectiveBookingId = String(
        meta.bookingId || stripeData.client_reference_id || reqBookingId || ''
      ).trim();

      if (reqBookingId && effectiveBookingId && String(reqBookingId).trim() !== effectiveBookingId) {
        logSecurityEvent({
          type: 'STRIPE_SESSION_BOOKING_MISMATCH',
          severity: 'high',
          ip: getClientIp(req),
          route: '/api/verify-stripe-session',
          detail: `Requested bookingId ${reqBookingId} does not match Stripe session bookingId ${effectiveBookingId}`
        });
        return res.status(403).json({
          ok: false,
          verified: false,
          paid: false,
          error: 'Stripe session does not match this booking reference.'
        });
      }

      if (isPaid && options.commitInventorySlot && meta.itemId && meta.date && effectiveBookingId) {
        const resourceKey =
          meta.resourceKey ||
          (options.buildResourceKey
            ? options.buildResourceKey(meta.itemId, meta.date, meta.timeSlot, meta.optionName)
            : `booking::${effectiveBookingId}`);

        const commitCheck = async () =>
          options.commitInventorySlot!({
            bookingId: effectiveBookingId,
            itemId: String(meta.itemId),
            date: String(meta.date),
            timeSlot: String(meta.timeSlot || 'Standard Admission Slot'),
            optionName: String(meta.optionName || ''),
            allotmentId: meta.allotmentId ? String(meta.allotmentId) : undefined,
            quantity: Math.max(1, Math.floor(Number(meta.quantity) || 1)),
            source: 'stripe',
            requireActiveHold: false
          });

        const commitOutcome = options.runWithResourceLock
          ? await options.runWithResourceLock(resourceKey, commitCheck)
          : await commitCheck();

        if (!commitOutcome.ok && commitOutcome.code === 'PAYMENT_BOUNCED_RACE_CONFLICT') {
          let refundOutcome: { refunded: boolean; refundId?: string; error?: string } = {
            refunded: false
          };
          if (stripeData.payment_intent) {
            refundOutcome = await issueAutomaticStripeRefund(
              stripeKey,
              String(stripeData.payment_intent),
              effectiveBookingId
            );
          }
          return res.status(409).json({
            ok: false,
            verified: true,
            paid: true,
            bounced: true,
            refunded: refundOutcome.refunded,
            refundId: refundOutcome.refundId,
            code: 'PAYMENT_BOUNCED_RACE_CONFLICT',
            error: refundOutcome.refunded
              ? 'Another customer completed payment milliseconds earlier for this ticket slot. Your payment has been bounced and automatically refunded.'
              : 'Another customer completed payment milliseconds earlier for this ticket slot. Your payment has been bounced and flagged for immediate refund.'
          });
        }
      }

      if (isPaid && effectiveBookingId) {
        const amountPaidMinor = Number(stripeData.amount_total || 0);
        const amountPaidMajor = Number((amountPaidMinor / 100).toFixed(2));
        const currency = String(stripeData.currency || 'myr').toUpperCase();

        appendPaymentAuditEntry({
          source: 'stripe_verify_session',
          bookingId: effectiveBookingId,
          sessionId: stripeData.id,
          paymentIntent: stripeData.payment_intent || null,
          amountPaidMajor,
          currency,
          paymentStatus
        });

        options.onPaymentVerified?.({
          bookingId: effectiveBookingId,
          stripeSessionId: String(stripeData.id),
          paymentIntent: stripeData.payment_intent ? String(stripeData.payment_intent) : undefined,
          amountPaidMinor,
          amountPaidMajor,
          currency,
          paymentPlan: String(meta.paymentPlan || 'full'),
          verifiedBy: 'stripe_api'
        });
      }

      return res.json({
        ok: true,
        verified: true,
        paid: isPaid,
        paymentStatus,
        sessionStatus: stripeData.status,
        paymentIntent: stripeData.payment_intent || null,
        amountTotal:
          typeof stripeData.amount_total === 'number' ? stripeData.amount_total / 100 : undefined,
        currency: stripeData.currency ? String(stripeData.currency).toUpperCase() : undefined,
        customerEmail: stripeData.customer_details?.email || stripeData.customer_email || undefined
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Stripe verification failed.')
      });
    }
  });
}

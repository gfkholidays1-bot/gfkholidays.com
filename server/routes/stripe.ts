import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import type {
  AtomicCommitParams,
  AtomicCommitResult,
  HoldValidationResult
} from '../lib/inventoryHolds';
import { isAdminRequest, requireAdminAuth } from '../lib/adminAuth';
import {
  computeAuthoritativeTripPricing,
  detectProductCategory,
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
  paymentMode?: 'sandbox' | 'live';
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

interface StripeRuntimeConfigSummary {
  configured: boolean;
  secretKeyConfigured: boolean;
  publishableKeyConfigured: boolean;
  webhookSecretConfigured: boolean;
  secretKeyMode: 'sandbox' | 'live' | 'invalid' | 'missing';
  publishableKeyMode: 'sandbox' | 'live' | 'invalid' | 'missing';
  mode: 'sandbox' | 'live' | 'unconfigured';
  keyMismatch: boolean;
  secretKeyPrefix: string;
  publishableKeyPrefix: string;
  publishableKey: string;
  secretKey: string;
  webhookSecret: string;
}

function getStripeRuntimeConfig(): StripeRuntimeConfigSummary {
  const secretKey = String(process.env.STRIPE_SECRET_KEY || '').trim();
  const publishableKey = String(process.env.STRIPE_PUBLISHABLE_KEY || '').trim();
  const webhookSecret = String(process.env.STRIPE_WEBHOOK_SECRET || '').trim();

  const secretKeyMode: StripeRuntimeConfigSummary['secretKeyMode'] = !secretKey
    ? 'missing'
    : /^(sk|rk)_test_/.test(secretKey)
    ? 'sandbox'
    : /^(sk|rk)_live_/.test(secretKey)
    ? 'live'
    : 'invalid';

  const publishableKeyMode: StripeRuntimeConfigSummary['publishableKeyMode'] = !publishableKey
    ? 'missing'
    : /^pk_test_/.test(publishableKey)
    ? 'sandbox'
    : /^pk_live_/.test(publishableKey)
    ? 'live'
    : 'invalid';

  const secretKeyConfigured = secretKeyMode === 'sandbox' || secretKeyMode === 'live';
  const publishableKeyConfigured =
    publishableKeyMode === 'sandbox' || publishableKeyMode === 'live';
  const webhookSecretConfigured = Boolean(webhookSecret && webhookSecret.startsWith('whsec_'));

  const keyMismatch =
    secretKeyConfigured &&
    publishableKeyConfigured &&
    secretKeyMode !== publishableKeyMode;

  const configured = secretKeyConfigured && publishableKeyConfigured && !keyMismatch;
  const mode: StripeRuntimeConfigSummary['mode'] = configured
    ? secretKeyMode === 'live'
      ? 'live'
      : 'sandbox'
    : secretKeyConfigured && !keyMismatch
    ? secretKeyMode === 'live'
      ? 'live'
      : 'sandbox'
    : 'unconfigured';

  const secretKeyPrefix =
    secretKeyMode === 'sandbox'
      ? `${secretKey.slice(0, 8)}••••••••`
      : secretKeyMode === 'live'
      ? `${secretKey.slice(0, 8)}••••••••`
      : secretKey
      ? 'Unrecognized prefix'
      : '';

  const publishableKeyPrefix =
    publishableKeyMode === 'sandbox' || publishableKeyMode === 'live'
      ? `${publishableKey.slice(0, 12)}••••${publishableKey.slice(-4)}`
      : publishableKey
      ? 'Unrecognized prefix'
      : '';

  return {
    configured,
    secretKeyConfigured,
    publishableKeyConfigured,
    webhookSecretConfigured,
    secretKeyMode,
    publishableKeyMode,
    mode,
    keyMismatch,
    secretKeyPrefix,
    publishableKeyPrefix,
    publishableKey,
    secretKey,
    webhookSecret
  };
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
            paymentMode: sessionObj.livemode ? 'live' : 'sandbox',
            amountPaidMinor,
            amountPaidMajor,
            currency,
            paymentPlan: String(meta.paymentPlan || 'full'),
            verifiedBy: 'stripe_webhook',
            eventId
          });
        }
        markWebhookProcessed(eventId, eventType, bookingId || undefined);
      } else if (eventType === 'payment_intent.succeeded') {
        const piObj = event.data?.object || {};
        const meta = piObj.metadata || {};
        const bookingId = String(meta.bookingId || '').trim();
        const piId = String(piObj.id || '').trim();

        if (bookingId && piId) {
          const amountPaidMinor = Number(piObj.amount_received || piObj.amount || 0);
          const amountPaidMajor = Number((amountPaidMinor / 100).toFixed(2));
          const currency = String(piObj.currency || 'myr').toUpperCase();
          const expectedMinor = Number(meta.expectedAmountMinor || 0);

          if (expectedMinor > 0 && amountPaidMinor < expectedMinor - 50) {
            logSecurityEvent({
              type: 'STRIPE_WEBHOOK_AMOUNT_MISMATCH',
              severity: 'critical',
              ip: getClientIp(req),
              route: '/api/webhooks/stripe',
              detail: `PaymentIntent paid minor ${amountPaidMinor} < expected ${expectedMinor} for booking ${bookingId}`
            });
            markWebhookProcessed(eventId, `${eventType}:AMOUNT_MISMATCH`, bookingId);
            return res.status(400).json({ ok: false, error: 'Payment amount mismatch' });
          }

          appendPaymentAuditEntry({
            source: 'stripe_webhook',
            eventId,
            eventType,
            bookingId,
            paymentIntent: piId,
            paymentMode: piObj.livemode ? 'live' : 'sandbox',
            amountPaidMajor,
            currency,
            paymentStatus: 'paid'
          });

          options.onPaymentVerified?.({
            bookingId,
            paymentIntent: piId,
            paymentMode: piObj.livemode ? 'live' : 'sandbox',
            amountPaidMinor,
            amountPaidMajor,
            currency,
            paymentPlan: String(meta.paymentPlan || 'full'),
            verifiedBy: 'stripe_webhook',
            eventId
          });
        }
        markWebhookProcessed(eventId, eventType, bookingId || undefined);
      } else if (eventType === 'payment_intent.payment_failed') {
        const piObj = event.data?.object || {};
        const meta = piObj.metadata || {};
        const bookingId = String(meta.bookingId || '').trim();
        appendPaymentAuditEntry({
          source: 'stripe_webhook',
          eventId,
          eventType,
          bookingId: bookingId || undefined,
          paymentIntent: piObj.id || null,
          paymentMode: piObj.livemode ? 'live' : 'sandbox',
          failureMessage: piObj.last_payment_error?.message || 'Card payment failed'
        });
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
      const { sessionId, paymentIntentId, bookingId: reqBookingId } = req.body || {};
      const cleanSessionId = String(sessionId || '').trim();
      const cleanPiId = String(
        paymentIntentId || (cleanSessionId.startsWith('pi_') ? cleanSessionId : '')
      ).trim();

      const isPiVerification = Boolean(cleanPiId && /^pi_[a-zA-Z0-9]+$/.test(cleanPiId));
      const isCsVerification = Boolean(
        !isPiVerification && cleanSessionId && /^cs_(test|live)_[a-zA-Z0-9]+$/.test(cleanSessionId)
      );

      if (!isPiVerification && !isCsVerification) {
        return res.status(400).json({
          ok: false,
          verified: false,
          paid: false,
          error: 'Invalid Stripe session or PaymentIntent ID'
        });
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

      // Support verifying embedded PaymentIntents directly from Reservations Workspace
      if (isPiVerification) {
        const piRes = await fetch(
          `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(cleanPiId)}`,
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${stripeKey}` }
          }
        );
        const piData: any = await piRes.json();
        if (!piRes.ok || !piData?.id) {
          return res.status(piRes.status || 400).json({
            ok: false,
            verified: false,
            paid: false,
            error: 'Unable to retrieve payment intent from gateway.'
          });
        }

        const isPaid = String(piData.status || '') === 'succeeded';
        const meta = piData.metadata || {};
        const effectiveBookingId = String(meta.bookingId || reqBookingId || '').trim();

        if (reqBookingId && effectiveBookingId && String(reqBookingId).trim() !== effectiveBookingId) {
          return res.status(403).json({
            ok: false,
            verified: false,
            paid: false,
            error: 'PaymentIntent does not match this booking reference.'
          });
        }

        const amountPaidMinor = Number(piData.amount_received || piData.amount || 0);
        const amountPaidMajor = Number((amountPaidMinor / 100).toFixed(2));
        const currency = String(piData.currency || 'myr').toUpperCase();
        const paymentMode: 'sandbox' | 'live' = piData.livemode ? 'live' : 'sandbox';

        if (isPaid && effectiveBookingId) {
          appendPaymentAuditEntry({
            source: 'stripe_verify_intent',
            bookingId: effectiveBookingId,
            paymentIntent: piData.id,
            paymentMode,
            amountPaidMajor,
            currency,
            paymentStatus: 'paid'
          });
          options.onPaymentVerified?.({
            bookingId: effectiveBookingId,
            paymentIntent: String(piData.id),
            paymentMode,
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
          paymentStatus: isPaid ? 'paid' : String(piData.status || 'unpaid'),
          paymentIntent: piData.id,
          paymentMode,
          amountTotal: amountPaidMajor,
          currency,
          customerEmail: piData.receipt_email || undefined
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
          paymentMode: stripeData.livemode ? 'live' : 'sandbox',
          amountPaidMajor,
          currency,
          paymentStatus
        });

        options.onPaymentVerified?.({
          bookingId: effectiveBookingId,
          stripeSessionId: String(stripeData.id),
          paymentIntent: stripeData.payment_intent ? String(stripeData.payment_intent) : undefined,
          paymentMode: stripeData.livemode ? 'live' : 'sandbox',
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
        paymentMode: stripeData.livemode ? 'live' : 'sandbox',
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

  // =========================================================================
  // WHITE-LABEL EMBEDDED CARD CHECKOUT (PaymentIntent API — Zero Stripe UI Branding)
  // =========================================================================

  // Public runtime payment configuration — strictly exposes ONLY the safe publishable key & mode
  app.get('/api/payments/config', (_req, res) => {
    const cfg = getStripeRuntimeConfig();
    return res.json({
      ok: true,
      configured: cfg.configured,
      mode: cfg.configured ? cfg.mode : 'unconfigured',
      keyMismatch: cfg.keyMismatch,
      publishableKey: cfg.configured ? cfg.publishableKey : '',
      supportedCurrencies: Array.from(ALLOWED_FX_CURRENCIES)
    });
  });

  // Create a server-authoritative PaymentIntent matching the exact tax-inclusive GFK invoice total
  app.post('/api/payments/create-intent', async (req, res) => {
    try {
      const cfg = getStripeRuntimeConfig();
      const {
        bookingId,
        invoiceNumber,
        title,
        currency,
        amountPayable,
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
        holdId,
        holdToken
      } = req.body || {};

      if (!bookingId || typeof bookingId !== 'string' || bookingId.trim().length > 80) {
        return res.status(400).json({ ok: false, error: 'Invalid booking reference.' });
      }

      if (!cfg.configured) {
        return res.status(200).json({
          ok: true,
          configured: false,
          mode: 'unconfigured',
          keyMismatch: cfg.keyMismatch,
          error: cfg.keyMismatch
            ? 'Card gateway keys have a Test/Live mode mismatch.'
            : 'Online card gateway is not configured on this server yet.'
        });
      }

      const cleanBookingId = bookingId.trim();
      const cleanInvoiceNumber = String(invoiceNumber || `INV-${cleanBookingId}`)
        .trim()
        .slice(0, 64);
      const requestedCurrency = String(currency || 'MYR').trim().toUpperCase();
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
      const existingBooking = existingBookings.find(
        (b: any) => b && String(b.id) === cleanBookingId
      );

      const cleanItemId = String(itemId || existingBooking?.pkgId || '').trim();
      const cleanDate = String(date || existingBooking?.date || '').trim();
      const cleanSlot = String(
        timeSlot || existingBooking?.timeSlot || 'Standard Admission Slot'
      ).trim();
      const cleanOption = String(optionName || existingBooking?.optionName || '').trim();
      const quantity = Math.max(
        1,
        Math.min(50, Math.floor(Number(pax || existingBooking?.pax) || 1))
      );
      const cleanEmail = String(customerEmail || existingBooking?.email || '')
        .trim()
        .toLowerCase();

      const hasServerHold = Boolean(holdId && !String(holdId).startsWith('local_'));
      if (hasServerHold && options.validateActiveHold) {
        const holdCheck = options.validateActiveHold(
          String(holdId),
          String(holdToken || '')
        );
        if (!holdCheck.valid || !holdCheck.hold) {
          return res.status(holdCheck.code === 'HOLD_EXPIRED' ? 410 : 400).json({
            ok: false,
            code: holdCheck.code || 'HOLD_EXPIRED',
            error:
              holdCheck.error ||
              'Your 5-minute reservation timer expired. Please refresh and start checkout again.'
          });
        }
      }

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

        appliedPromoCode = authCalc.promoCode;
        authoritativeTotalTripMyr = authCalc.grandTotalMyr;
        authoritativeMyrPayable = authCalc.payableNowMyr;
        authoritativeBalanceDueMyr = authCalc.balanceDueMyr;
        authoritativeTitle = authCalc.title;
        effectivePlan = authCalc.depositPercent === 30 ? 'deposit_30' : 'full';
      } else if (adminCaller) {
        const fallbackMyr = Math.round(Number(amountMyr ?? totalTripMyr) || 0);
        if (fallbackMyr <= 0 || fallbackMyr > 500_000) {
          return res.status(400).json({ ok: false, error: 'Invalid invoice payment amount.' });
        }
        authoritativeTotalTripMyr = fallbackMyr;
        authoritativeMyrPayable = fallbackMyr;
        authoritativeBalanceDueMyr = Math.max(0, Math.round(Number(balanceDueMyr) || 0));
      } else {
        return res.status(400).json({
          ok: false,
          error: 'A valid travel service or booking reference is required.'
        });
      }

      const chargeAmount = Number((authoritativeMyrPayable * fxInfo.rate).toFixed(2));
      const authoritativeInrAmount = Number((authoritativeMyrPayable * inrFxInfo.rate).toFixed(2));

      const clientClaimedPayable = Number(amountPayable ?? amountMyr ?? 0);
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
          route: '/api/payments/create-intent',
          detail: `Client submitted ${stripeCurrency} ${clientClaimedPayable} vs server authoritative ${stripeCurrency} ${chargeAmount} for booking ${cleanBookingId}`
        });
        return res.status(400).json({
          ok: false,
          code: 'PRICE_MISMATCH',
          error:
            'Your quote total changed. Please refresh your invoice summary and try again.',
          authoritativeAmount: chargeAmount,
          authoritativeAmountMyr: authoritativeMyrPayable,
          currency: stripeCurrency
        });
      }

      const expectedAmountMinor = Math.round(chargeAmount * 100);
      if (!Number.isFinite(expectedAmountMinor) || expectedAmountMinor < 100 || chargeAmount > 5_000_000) {
        return res.status(400).json({
          ok: false,
          error: 'Calculated invoice total is outside the supported online card charge range.'
        });
      }

      const cancelToken = signBookingCancelToken(cleanBookingId);
      const resourceKey =
        options.buildResourceKey && cleanItemId && cleanDate
          ? options.buildResourceKey(cleanItemId, cleanDate, cleanSlot, cleanOption)
          : `booking::${cleanBookingId}`;

      const planDesc =
        effectivePlan === 'deposit_30' ? '30% Package Deposit' : 'Full Invoice Settlement';

      const form = new URLSearchParams();
      form.append('amount', String(expectedAmountMinor));
      form.append('currency', stripeCurrency.toLowerCase());
      // Strictly card-only so zero third-party branded wallet popups appear
      form.append('payment_method_types[0]', 'card');
      form.append(
        'description',
        `GFK Holidays Invoice ${cleanInvoiceNumber} — ${authoritativeTitle} (${planDesc})`
      );
      if (cleanEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        form.append('receipt_email', cleanEmail);
      }
      form.append('metadata[bookingId]', cleanBookingId);
      form.append('metadata[invoiceNumber]', cleanInvoiceNumber);
      form.append('metadata[customerName]', String(customerName || 'Traveler').slice(0, 120));
      form.append('metadata[settlementCurrency]', stripeCurrency);
      form.append('metadata[appliedRate]', String(fxInfo.rate));
      form.append('metadata[expectedAmountMinor]', String(expectedAmountMinor));
      form.append('metadata[amountMyr]', String(authoritativeMyrPayable));
      form.append('metadata[totalTripMyr]', String(authoritativeTotalTripMyr));
      form.append('metadata[balanceDueMyr]', String(authoritativeBalanceDueMyr));
      form.append('metadata[paymentPlan]', effectivePlan);
      form.append('metadata[paymentMode]', cfg.mode);
      if (appliedPromoCode) form.append('metadata[promoCode]', appliedPromoCode);
      if (cleanItemId) form.append('metadata[itemId]', cleanItemId);
      if (cleanDate) form.append('metadata[date]', cleanDate);
      if (cleanSlot) form.append('metadata[timeSlot]', cleanSlot);
      if (cleanOption) form.append('metadata[optionName]', cleanOption);
      if (allotmentId) form.append('metadata[allotmentId]', String(allotmentId));
      form.append('metadata[quantity]', String(quantity));
      form.append('metadata[resourceKey]', resourceKey);

      const stripeRes = await fetch('https://api.stripe.com/v1/payment_intents', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.secretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: form.toString()
      });

      const stripeData: any = await stripeRes.json().catch(() => ({}));
      if (!stripeRes.ok || !stripeData?.id || !stripeData?.client_secret) {
        const rawErrMsg = String(stripeData?.error?.message || 'Unable to initialize card checkout.');
        // Keep customer-facing message neutral (scrub any processor brand mentions)
        const neutralErr = rawErrMsg.replace(/stripe/gi, 'payment gateway');
        return res.status(stripeRes.status >= 400 && stripeRes.status < 500 ? 400 : 502).json({
          ok: false,
          configured: true,
          error: neutralErr
        });
      }

      return res.json({
        ok: true,
        configured: true,
        mode: cfg.mode,
        paymentIntentId: String(stripeData.id),
        clientSecret: String(stripeData.client_secret),
        bookingId: cleanBookingId,
        invoiceNumber: cleanInvoiceNumber,
        cancelToken,
        currency: stripeCurrency,
        amountPayable: chargeAmount,
        amountInr: stripeCurrency === 'INR' ? chargeAmount : authoritativeInrAmount,
        amountMyr: authoritativeMyrPayable,
        totalTripMyr: authoritativeTotalTripMyr,
        balanceDueMyr: authoritativeBalanceDueMyr,
        paymentPlan: effectivePlan,
        promoCode: appliedPromoCode,
        xeRate: fxInfo.rate
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Could not initialize card payment session.')
      });
    }
  });

  // Server-authoritative PaymentIntent verification after client card + 3DS confirmation
  app.post('/api/payments/confirm-intent', async (req, res) => {
    try {
      const cfg = getStripeRuntimeConfig();
      const { paymentIntentId, bookingId: reqBookingId, holdId, holdToken } = req.body || {};
      const cleanPiId = String(paymentIntentId || '').trim();

      if (!cleanPiId || !/^pi_[a-zA-Z0-9]+$/.test(cleanPiId)) {
        return res.status(400).json({
          ok: false,
          verified: false,
          paid: false,
          error: 'Invalid payment reference.'
        });
      }

      if (!cfg.secretKeyConfigured) {
        return res.status(503).json({
          ok: false,
          verified: false,
          paid: false,
          error: 'Payment verification service is not configured.'
        });
      }

      const stripeRes = await fetch(
        `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(cleanPiId)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${cfg.secretKey}`
          }
        }
      );

      const piData: any = await stripeRes.json().catch(() => ({}));
      if (!stripeRes.ok || !piData?.id) {
        return res.status(400).json({
          ok: false,
          verified: false,
          paid: false,
          error: 'Unable to verify card transaction status.'
        });
      }

      const piStatus = String(piData.status || 'requires_payment_method');
      const isPaid = piStatus === 'succeeded';
      const meta = piData.metadata || {};
      const effectiveBookingId = String(meta.bookingId || reqBookingId || '').trim();

      if (reqBookingId && effectiveBookingId && String(reqBookingId).trim() !== effectiveBookingId) {
        logSecurityEvent({
          type: 'PAYMENT_INTENT_BOOKING_MISMATCH',
          severity: 'high',
          ip: getClientIp(req),
          route: '/api/payments/confirm-intent',
          detail: `Booking mismatch: requested ${reqBookingId} vs PaymentIntent ${effectiveBookingId}`
        });
        return res.status(403).json({
          ok: false,
          verified: false,
          paid: false,
          error: 'Payment reference does not match this booking.'
        });
      }

      if (!isPaid) {
        return res.json({
          ok: true,
          verified: true,
          paid: false,
          status: piStatus,
          error:
            piData.last_payment_error?.message?.replace(/stripe/gi, 'card processor') ||
            'Card payment has not completed yet.'
        });
      }

      const amountPaidMinor = Number(piData.amount_received || piData.amount || 0);
      const expectedMinor = Number(meta.expectedAmountMinor || 0);
      if (expectedMinor > 0 && amountPaidMinor < expectedMinor - 50) {
        logSecurityEvent({
          type: 'PAYMENT_INTENT_AMOUNT_MISMATCH',
          severity: 'critical',
          ip: getClientIp(req),
          route: '/api/payments/confirm-intent',
          detail: `Captured minor ${amountPaidMinor} < expected ${expectedMinor} for booking ${effectiveBookingId}`
        });
        return res.status(400).json({
          ok: false,
          verified: false,
          paid: false,
          error: 'Captured amount did not match the verified invoice total.'
        });
      }

      // Redeem promo atomically if used
      if (meta.promoCode && effectiveBookingId) {
        await redeemCouponAtomically({
          promoCode: String(meta.promoCode),
          subtotalMyr: Number(meta.totalTripMyr || meta.amountMyr || 0),
          customerEmail: String(piData.receipt_email || ''),
          productCategory: detectProductCategory(String(meta.itemId || '')),
          bookingId: effectiveBookingId
        }).catch(() => {});
      }

      // Commit inventory atomically under resource lock (auto-refund if millisecond race occurred)
      if (options.commitInventorySlot && meta.itemId && meta.date && effectiveBookingId) {
        const resourceKey =
          meta.resourceKey ||
          (options.buildResourceKey
            ? options.buildResourceKey(meta.itemId, meta.date, meta.timeSlot, meta.optionName)
            : `booking::${effectiveBookingId}`);
        const hasServerHold = Boolean(holdId && !String(holdId).startsWith('local_'));

        const commitCheck = async () =>
          options.commitInventorySlot!({
            bookingId: effectiveBookingId,
            itemId: String(meta.itemId),
            date: String(meta.date),
            timeSlot: String(meta.timeSlot || 'Standard Admission Slot'),
            optionName: String(meta.optionName || ''),
            allotmentId: meta.allotmentId ? String(meta.allotmentId) : undefined,
            quantity: Math.max(1, Math.floor(Number(meta.quantity) || 1)),
            holdId: hasServerHold ? String(holdId) : undefined,
            holdToken: hasServerHold ? String(holdToken) : undefined,
            source: 'stripe',
            requireActiveHold: false
          });

        const commitOutcome = options.runWithResourceLock
          ? await options.runWithResourceLock(resourceKey, commitCheck)
          : await commitCheck();

        if (!commitOutcome.ok && commitOutcome.code === 'PAYMENT_BOUNCED_RACE_CONFLICT') {
          const refundOutcome = await issueAutomaticStripeRefund(
            cfg.secretKey,
            cleanPiId,
            effectiveBookingId
          );
          return res.status(409).json({
            ok: false,
            verified: true,
            paid: true,
            bounced: true,
            refunded: refundOutcome.refunded,
            refundId: refundOutcome.refundId,
            code: 'PAYMENT_BOUNCED_RACE_CONFLICT',
            error: refundOutcome.refunded
              ? 'Another traveler completed payment moments earlier for the last spot. Your card payment was automatically refunded.'
              : 'Another traveler completed payment moments earlier for the last spot. Your payment has been flagged for immediate refund.'
          });
        }
      }

      const amountPaidMajor = Number((amountPaidMinor / 100).toFixed(2));
      const currency = String(piData.currency || 'myr').toUpperCase();
      const paymentMode: 'sandbox' | 'live' = piData.livemode ? 'live' : 'sandbox';

      appendPaymentAuditEntry({
        source: 'embedded_payment_intent',
        bookingId: effectiveBookingId,
        paymentIntent: cleanPiId,
        paymentMode,
        amountPaidMajor,
        currency,
        paymentStatus: 'paid'
      });

      if (effectiveBookingId) {
        options.onPaymentVerified?.({
          bookingId: effectiveBookingId,
          paymentIntent: cleanPiId,
          paymentMode,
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
        paid: true,
        paymentIntentId: cleanPiId,
        paymentMode,
        paymentStatus: 'paid',
        amountTotal: amountPaidMajor,
        amountMyr: Number(meta.amountMyr || 0) || undefined,
        currency,
        paymentPlan: String(meta.paymentPlan || 'full'),
        invoiceNumber: meta.invoiceNumber ? String(meta.invoiceNumber) : undefined
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        verified: false,
        paid: false,
        error: sanitizeErrorMessage(err, 'Could not verify card payment.')
      });
    }
  });

  // =========================================================================
  // ADMIN-ONLY PAYMENT GATEWAY & SANDBOX SETUP DIAGNOSTICS
  // =========================================================================

  app.get('/api/admin/payments/status', requireAdminAuth, (req, res) => {
    const cfg = getStripeRuntimeConfig();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim();
    const effectiveHost = forwardedHost || String(req.headers.host || '').trim();
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim();
    const proto = forwardedProto || req.protocol || 'https';
    const baseOrigin =
      (process.env.APP_URL && /^https?:\/\//i.test(process.env.APP_URL)
        ? process.env.APP_URL.replace(/\/+$/, '')
        : '') ||
      (effectiveHost ? `${proto}://${effectiveHost}` : `http://localhost:${port}`);

    let recentPaymentsCount = 0;
    let lastPaymentAt: string | null = null;
    try {
      if (fs.existsSync(paymentAuditFile)) {
        const parsed = JSON.parse(fs.readFileSync(paymentAuditFile, 'utf-8'));
        if (Array.isArray(parsed)) {
          recentPaymentsCount = parsed.length;
          lastPaymentAt = parsed[0]?.loggedAt || null;
        }
      }
    } catch {}

    return res.json({
      ok: true,
      configured: cfg.configured,
      mode: cfg.mode,
      keyMismatch: cfg.keyMismatch,
      checks: {
        secretKey: {
          configured: cfg.secretKeyConfigured,
          mode: cfg.secretKeyMode,
          preview: cfg.secretKeyPrefix
        },
        publishableKey: {
          configured: cfg.publishableKeyConfigured,
          mode: cfg.publishableKeyMode,
          preview: cfg.publishableKeyPrefix
        },
        webhookSecret: {
          configured: cfg.webhookSecretConfigured,
          preview: cfg.webhookSecretConfigured ? 'whsec_••••••••' : ''
        }
      },
      webhookEndpointUrl: `${baseOrigin}/api/webhooks/stripe`,
      requiredWebhookEvents: [
        'payment_intent.succeeded',
        'payment_intent.payment_failed'
      ],
      supportedCurrencies: Array.from(ALLOWED_FX_CURRENCIES),
      recentPaymentsCount,
      lastPaymentAt
    });
  });

  app.post('/api/admin/payments/test-connection', requireAdminAuth, async (_req, res) => {
    const cfg = getStripeRuntimeConfig();
    if (!cfg.secretKeyConfigured) {
      return res.status(400).json({
        ok: false,
        connected: false,
        mode: cfg.mode,
        error:
          'STRIPE_SECRET_KEY is not set yet. Add your Stripe Sandbox Secret Key (sk_test_...) in AI Studio Secrets or Netlify Environment Variables and restart the server.'
      });
    }

    const started = Date.now();
    try {
      const balanceRes = await fetch('https://api.stripe.com/v1/balance', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cfg.secretKey}`
        }
      });
      const latencyMs = Date.now() - started;
      const balanceData: any = await balanceRes.json().catch(() => ({}));

      if (!balanceRes.ok) {
        return res.status(balanceRes.status === 401 ? 401 : 502).json({
          ok: false,
          connected: false,
          mode: cfg.mode,
          latencyMs,
          error:
            balanceData?.error?.message ||
            `Stripe API returned HTTP ${balanceRes.status}. Verify your sk_test_ / sk_live_ key.`
        });
      }

      const currencies = Array.from(
        new Set([
          ...(Array.isArray(balanceData.available)
            ? balanceData.available.map((x: any) => String(x?.currency || '').toUpperCase())
            : []),
          ...(Array.isArray(balanceData.pending)
            ? balanceData.pending.map((x: any) => String(x?.currency || '').toUpperCase())
            : [])
        ].filter(Boolean))
      );

      return res.json({
        ok: true,
        connected: true,
        mode: balanceData.livemode ? 'live' : 'sandbox',
        livemode: Boolean(balanceData.livemode),
        publishableKeyReady: cfg.publishableKeyConfigured && !cfg.keyMismatch,
        keyMismatch: cfg.keyMismatch,
        currencies,
        latencyMs,
        checkedAt: new Date().toISOString()
      });
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        connected: false,
        mode: cfg.mode,
        latencyMs: Date.now() - started,
        error: sanitizeErrorMessage(err, 'Could not reach Stripe API from this server.')
      });
    }
  });
}

import express from 'express';
import type {
  AtomicCommitParams,
  AtomicCommitResult,
  HoldValidationResult
} from '../lib/inventoryHolds';

interface StripeRouteOptions {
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
  app.post('/api/create-stripe-checkout', express.json(), async (req, res) => {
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
        xeRate,
        customerEmail,
        customerName,
        pax,
        date,
        itemId,
        timeSlot,
        optionName,
        allotmentId,
        reportedSpotsLeft,
        holdId,
        holdToken
      } = req.body || {};

      const ALLOWED_CURRENCIES = new Set(['INR', 'MYR', 'USD', 'SGD', 'GBP', 'EUR', 'AED', 'AUD']);
      const hasExplicitPayable = amountPayable !== undefined || amountInr !== undefined;
      const requestedCurrency = String(
        currency || (hasExplicitPayable ? 'INR' : 'MYR')
      ).trim().toUpperCase();
      const stripeCurrency = ALLOWED_CURRENCIES.has(requestedCurrency) ? requestedCurrency : 'MYR';
      const chargeAmount =
        Number(amountPayable ?? amountInr ?? amountMyr ?? totalTripMyr) || 0;
      if (
        !bookingId ||
        typeof bookingId !== 'string' ||
        !Number.isFinite(chargeAmount) ||
        chargeAmount <= 0 ||
        chargeAmount > 5_000_000
      ) {
        return res.status(400).json({ ok: false, error: 'Invalid bookingId or payment amount' });
      }

      const quantity = Math.max(1, Math.floor(Number(pax) || 1));
      const cleanItemId = String(itemId || '').trim();
      const cleanDate = String(date || '').trim();
      const cleanSlot = String(timeSlot || 'Standard Admission Slot').trim();
      const cleanOption = String(optionName || '').trim();

      const resourceKey =
        options.buildResourceKey && cleanItemId && cleanDate
          ? options.buildResourceKey(cleanItemId, cleanDate, cleanSlot, cleanOption)
          : `booking::${String(bookingId)}`;

      const executePaymentInit = async () => {
        // Enforce server-side 5-minute checkout timer + millisecond first-come-first-served atomic slot lock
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

        // Atomically claim inventory slot on payment initiation so a rival buyer arriving milliseconds later bounces immediately
        let committedHere = false;
        if (options.commitInventorySlot && cleanItemId && cleanDate) {
          const commitRes = options.commitInventorySlot({
            bookingId: String(bookingId),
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
              bookingId,
              currency: stripeCurrency,
              amountPayable: Number(chargeAmount.toFixed(2)),
              amountInr:
                stripeCurrency === 'INR'
                  ? Number(chargeAmount.toFixed(2))
                  : Number(amountInr) || 0,
              amountMyr: Number(amountMyr) || 0,
              totalTripMyr: Number(totalTripMyr) || Number(amountMyr) || 0,
              balanceDueMyr: Number(balanceDueMyr) || 0,
              paymentPlan: String(paymentPlan || 'full'),
              xeRate: Number(xeRate) || 19.65,
              message:
                'Stripe payment request registered; secure Stripe link dispatched via booking@gfkholidays.com.'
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
          try {
            const parsed = new URL(rawOrigin);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fallback;
            const host = parsed.hostname.toLowerCase();
            const reqHost = effectiveHost.split(':')[0].toLowerCase();
            const appHost = process.env.APP_URL
              ? new URL(process.env.APP_URL).hostname.toLowerCase()
              : '';
            const isAllowed =
              (Boolean(reqHost) && host === reqHost) ||
              (Boolean(appHost) && host === appHost) ||
              host === 'localhost' ||
              host === '127.0.0.1' ||
              host === 'gfkholidays.com' ||
              host.endsWith('.gfkholidays.com');
            return isAllowed ? parsed.origin : fallback;
          } catch {
            return fallback;
          }
        };

        const originHeader = resolveSafeOrigin();
        const planDesc =
          paymentPlan === 'deposit_30' ? '30% Booking Deposit' : 'Full Settlement';

        const form = new URLSearchParams();
        form.append('mode', 'payment');
        form.append('payment_method_types[0]', 'card');
        form.append('line_items[0][price_data][currency]', stripeCurrency.toLowerCase());
        form.append(
          'line_items[0][price_data][unit_amount]',
          String(Math.round(chargeAmount * 100))
        );
        form.append(
          'line_items[0][price_data][product_data][name]',
          String(title || 'GFK Holidays Malaysia Booking')
        );
        form.append(
          'line_items[0][price_data][product_data][description]',
          `Ref ${bookingId} · ${planDesc} · ${quantity} Pax · ${cleanDate}`
        );
        form.append('line_items[0][quantity]', '1');
        if (customerEmail) form.append('customer_email', String(customerEmail));
        form.append('client_reference_id', String(bookingId));
        form.append('metadata[bookingId]', String(bookingId));
        form.append('metadata[customerName]', String(customerName || 'Traveler'));
        form.append('metadata[settlementCurrency]', stripeCurrency);
        form.append('metadata[appliedRate]', String(xeRate || ''));
        form.append('metadata[amountMyr]', String(amountMyr || ''));
        form.append('metadata[totalTripMyr]', String(totalTripMyr || amountMyr || ''));
        form.append('metadata[balanceDueMyr]', String(balanceDueMyr || 0));
        form.append('metadata[paymentPlan]', String(paymentPlan || 'full'));
        if (cleanItemId) form.append('metadata[itemId]', cleanItemId);
        if (cleanDate) form.append('metadata[date]', cleanDate);
        if (cleanSlot) form.append('metadata[timeSlot]', cleanSlot);
        if (cleanOption) form.append('metadata[optionName]', cleanOption);
        if (allotmentId) form.append('metadata[allotmentId]', String(allotmentId));
        form.append('metadata[quantity]', String(quantity));
        form.append('metadata[resourceKey]', verifiedHoldResourceKey);
        form.append(
          'success_url',
          `${originHeader}/?stripe_status=success&booking_id=${encodeURIComponent(String(bookingId))}&session_id={CHECKOUT_SESSION_ID}`
        );
        form.append(
          'cancel_url',
          `${originHeader}/?stripe_status=cancelled&booking_id=${encodeURIComponent(String(bookingId))}`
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
            options.rollbackInventoryCommit(String(bookingId));
          }
          return {
            status: 200,
            body: {
              ok: true,
              mode: 'stripe_invoice_dispatch',
              bookingId,
              currency: stripeCurrency,
              amountPayable: Number(chargeAmount.toFixed(2)),
              amountInr:
                stripeCurrency === 'INR'
                  ? Number(chargeAmount.toFixed(2))
                  : Number(amountInr) || 0,
              amountMyr: Number(amountMyr) || 0,
              xeRate: Number(xeRate) || 19.65,
              warning: stripeData?.error?.message || 'Stripe session deferred to booking desk'
            }
          };
        }

        return {
          status: 200,
          body: {
            ok: true,
            mode: 'stripe_live_session',
            bookingId,
            sessionId: stripeData.id,
            checkoutUrl: stripeData.url,
            currency: stripeCurrency,
            amountPayable: Number(chargeAmount.toFixed(2)),
            amountInr:
              stripeCurrency === 'INR'
                ? Number(chargeAmount.toFixed(2))
                : Number(amountInr) || 0,
            amountMyr: Number(amountMyr) || 0,
            xeRate: Number(xeRate) || 19.65
          }
        };
      };

      const outcome = options.runWithResourceLock
        ? await options.runWithResourceLock(resourceKey, executePaymentInit)
        : await executePaymentInit();

      return res.status(outcome.status).json(outcome.body);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Stripe error' });
    }
  });

  app.post('/api/stripe-cancel-release', express.json(), (req, res) => {
    const bookingId = String(req.body?.bookingId || '').trim();
    if (bookingId && options.rollbackInventoryCommit) {
      options.rollbackInventoryCommit(bookingId);
    }
    return res.json({ ok: true });
  });

  app.post('/api/verify-stripe-session', express.json(), async (req, res) => {
    try {
      const { sessionId, bookingId: reqBookingId } = req.body || {};
      const cleanSessionId = String(sessionId || '').trim();
      if (!cleanSessionId) {
        return res.status(400).json({ ok: false, error: 'Missing Stripe sessionId' });
      }

      const stripeKey = process.env.STRIPE_SECRET_KEY;
      if (!stripeKey) {
        return res.json({
          ok: true,
          verified: false,
          paid: false,
          mode: 'no_stripe_key',
          message:
            'STRIPE_SECRET_KEY is not configured on this server; verify payment in your Stripe Dashboard or mark paid manually in Reservations.'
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
          error: stripeData?.error?.message || 'Unable to retrieve Stripe session'
        });
      }

      const paymentStatus = String(stripeData.payment_status || 'unpaid');
      const isPaid = paymentStatus === 'paid' || paymentStatus === 'no_payment_required';
      const meta = stripeData.metadata || {};
      const effectiveBookingId = String(
        reqBookingId || meta.bookingId || stripeData.client_reference_id || ''
      ).trim();

      // Millisecond race-condition final guard + automatic Stripe bounce/refund if slot was already taken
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
      return res.status(500).json({ ok: false, error: err?.message || 'Stripe verification failed' });
    }
  });
}

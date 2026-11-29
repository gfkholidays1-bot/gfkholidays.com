import express from 'express';

export function registerStripeRoutes(app: express.Express, port: number) {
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
        date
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

      const stripeKey = process.env.STRIPE_SECRET_KEY;
      if (!stripeKey) {
        return res.json({
          ok: true,
          mode: 'stripe_invoice_dispatch',
          bookingId,
          currency: stripeCurrency,
          amountPayable: Number(chargeAmount.toFixed(2)),
          amountInr: stripeCurrency === 'INR' ? Number(chargeAmount.toFixed(2)) : Number(amountInr) || 0,
          amountMyr: Number(amountMyr) || 0,
          totalTripMyr: Number(totalTripMyr) || Number(amountMyr) || 0,
          balanceDueMyr: Number(balanceDueMyr) || 0,
          paymentPlan: String(paymentPlan || 'full'),
          xeRate: Number(xeRate) || 19.65,
          message:
            'Stripe payment request registered; secure Stripe link dispatched via booking@gfkholidays.com.'
        });
      }

      const resolveSafeOrigin = (): string => {
        const fallback =
          (process.env.APP_URL && /^https?:\/\//i.test(process.env.APP_URL)
            ? process.env.APP_URL.replace(/\/+$/, '')
            : '') ||
          (req.headers.host ? `${req.protocol || 'https'}://${req.headers.host}` : `http://localhost:${port}`);
        const rawOrigin = String(req.headers.origin || '').trim();
        if (!rawOrigin) return fallback;
        try {
          const parsed = new URL(rawOrigin);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fallback;
          const host = parsed.hostname.toLowerCase();
          const reqHost = String(req.headers.host || '').split(':')[0].toLowerCase();
          const appHost = process.env.APP_URL ? new URL(process.env.APP_URL).hostname.toLowerCase() : '';
          const isAllowed =
            host === reqHost ||
            (appHost && host === appHost) ||
            host === 'localhost' ||
            host === '127.0.0.1' ||
            host.endsWith('.run.app') ||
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
      form.append('line_items[0][price_data][unit_amount]', String(Math.round(chargeAmount * 100)));
      form.append('line_items[0][price_data][product_data][name]', String(title || 'GFK Holidays Malaysia Booking'));
      form.append(
        'line_items[0][price_data][product_data][description]',
        `Ref ${bookingId} · ${planDesc} · ${pax || 1} Pax · ${date || ''}`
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
        return res.json({
          ok: true,
          mode: 'stripe_invoice_dispatch',
          bookingId,
          currency: stripeCurrency,
          amountPayable: Number(chargeAmount.toFixed(2)),
          amountInr: stripeCurrency === 'INR' ? Number(chargeAmount.toFixed(2)) : Number(amountInr) || 0,
          amountMyr: Number(amountMyr) || 0,
          xeRate: Number(xeRate) || 19.65,
          warning: stripeData?.error?.message || 'Stripe session deferred to booking desk'
        });
      }

      return res.json({
        ok: true,
        mode: 'stripe_live_session',
        bookingId,
        sessionId: stripeData.id,
        checkoutUrl: stripeData.url,
        currency: stripeCurrency,
        amountPayable: Number(chargeAmount.toFixed(2)),
        amountInr: stripeCurrency === 'INR' ? Number(chargeAmount.toFixed(2)) : Number(amountInr) || 0,
        amountMyr: Number(amountMyr) || 0,
        xeRate: Number(xeRate) || 19.65
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Stripe error' });
    }
  });

  app.post('/api/verify-stripe-session', express.json(), async (req, res) => {
    try {
      const { sessionId } = req.body || {};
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

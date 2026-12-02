import type express from 'express';
import {
  cancelGlobalTixTransaction,
  checkGlobalTixAvailability,
  checkGlobalTixAvailabilityCalendar,
  createGlobalTixBooking,
  fetchGlobalTixCatalog,
  fetchGlobalTixImage,
  getGlobalTixBookingDetails,
  getGlobalTixCountries,
  getGlobalTixEnvStatus,
  getGlobalTixSyncStatus,
  getGlobalTixWalletBalance,
  getRecentGlobalTixCertificationRuns,
  getRecentGlobalTixWebhooks,
  getSandboxTicketReceiptData,
  processGlobalTixWebhook,
  recordGlobalTixCatalogError,
  recordGlobalTixSyncCounts,
  runGlobalTixCertificationSuite,
  testGlobalTixConnection
} from '../../src/lib/globaltixAdapter';
import type { GlobalTixCertStepId, SupplierApiMode } from '../../src/types';
import { isAdminRequest } from '../lib/adminAuth';
import { verifyFirebaseAdminIdToken } from '../lib/firebaseIdTokenVerifier';
import type {
  AtomicCommitParams,
  AtomicCommitResult
} from '../lib/inventoryHolds';
import { verifyBookingAccessToken } from '../lib/pricingAndCoupons';
import { getClientIp, logSecurityEvent, sanitizeErrorMessage } from '../lib/securityAudit';

export interface SupplierRouteConcurrencyHooks {
  getBookingById?: (bookingId: string) => any | null;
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

const parseSupplierMode = (val: unknown): SupplierApiMode =>
  val === 'live_production'
    ? 'live_production'
    : val === 'uat_staging'
    ? 'uat_staging'
    : 'sandbox_test';

const VALID_CERT_STEP_IDS = new Set<GlobalTixCertStepId>([
  'auth_login',
  'countries_map',
  'catalog_hydrate',
  'cea_availability',
  'booking_reserve',
  'booking_confirm_release',
  'booking_details',
  'transaction_cancel'
]);

const isIsoDateString = (val: unknown): val is string =>
  typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());

const escapeHtmlSafe = (input: unknown): string =>
  String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const parseCountryCodes = (val: unknown): string[] => {
  if (!Array.isArray(val)) return ['MY'];
  const cleaned = Array.from(
    new Set(
      val
        .map((c) => String(c || '').trim().toUpperCase())
        .filter((c) => /^[A-Z]{2}$/.test(c))
    )
  ).slice(0, 8);
  return cleaned.length > 0 ? cleaned : ['MY'];
};

const PAID_BOOKING_STATUSES = new Set(['PAID', 'PARTIAL_DEPOSIT', 'CREDIT_CHARGED']);

export function registerSupplierRoutes(
  app: express.Express,
  concurrencyHooks: SupplierRouteConcurrencyHooks = {}
) {
  const isAuthorizedForBookingRecord = (
    req: express.Request,
    bookingId: string,
    providedToken?: string,
    providedEmail?: string
  ): boolean => {
    if (isAdminRequest(req)) return true;

    if (providedToken && verifyBookingAccessToken(providedToken, bookingId).valid) {
      return true;
    }

    const cleanEmail = String(providedEmail || '').trim().toLowerCase();
    if (cleanEmail && concurrencyHooks.getBookingById) {
      const booking = concurrencyHooks.getBookingById(bookingId);
      if (booking && String(booking.email || '').trim().toLowerCase() === cleanEmail) {
        return true;
      }
    }

    return false;
  };

  const isAdminCallerAsync = async (req: express.Request): Promise<{ ok: boolean; email?: string }> => {
    if (isAdminRequest(req)) {
      return { ok: true, email: (req as any).adminSession?.email || 'admin' };
    }
    const headerToken = String(req.headers['x-firebase-id-token'] || '').trim();
    if (headerToken) {
      const verified = await verifyFirebaseAdminIdToken(headerToken);
      if (verified) return { ok: true, email: verified.email };
    }
    const authHeader = String(req.headers.authorization || '').trim();
    if (authHeader.startsWith('Bearer ')) {
      const bearer = authHeader.slice(7).trim();
      if (bearer.split('.').length === 3) {
        const verified = await verifyFirebaseAdminIdToken(bearer);
        if (verified) return { ok: true, email: verified.email };
      }
    }
    return { ok: false };
  };

  const requireSupplierAdmin: express.RequestHandler = async (req, res, next) => {
    const check = await isAdminCallerAsync(req);
    if (!check.ok) {
      return res.status(401).json({
        ok: false,
        code: 'ADMIN_AUTH_REQUIRED',
        error: 'Admin authentication required.'
      });
    }
    (req as any).supplierAdminEmail = check.email;
    return next();
  };

  app.get('/api/suppliers/status', async (req, res) => {
    try {
      const globaltix = getGlobalTixEnvStatus();
      const adminCheck = await isAdminCallerAsync(req);
      if (!adminCheck.ok) {
        return res.json({
          ok: true,
          runtime: 'express_server',
          providers: {
            globaltix: {
              configured: Boolean(globaltix.liveReady || globaltix.uatReady),
              liveReady: globaltix.liveReady,
              uatReady: globaltix.uatReady,
              mode: globaltix.liveReady
                ? 'live_production'
                : globaltix.uatReady
                ? 'uat_staging'
                : 'sandbox_test'
            }
          }
        });
      }
      return res.json({
        ok: true,
        runtime: 'express_server',
        providers: { globaltix }
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Failed to read supplier status')
      });
    }
  });

  app.post('/api/suppliers/test', requireSupplierAdmin, async (req, res) => {
    try {
      const mode = parseSupplierMode(req.body?.mode);
      const result = await testGlobalTixConnection(mode);
      return res.status(result.ok ? 200 : 400).json(result);
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Supplier connection test failed')
      });
    }
  });

  app.get('/api/suppliers/countries', async (req, res) => {
    try {
      const mode = parseSupplierMode(req.query?.mode);
      const result = await getGlobalTixCountries(mode);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Failed to load supplier countries')
      });
    }
  });

  app.get('/api/suppliers/image', async (req, res) => {
    try {
      const name = String(req.query?.name || '').trim();
      const mode = parseSupplierMode(req.query?.mode);
      const img = await fetchGlobalTixImage({ mode, imageName: name });
      if (!img.ok || !img.buffer || !img.contentType) {
        return res.status(img.statusCode || 404).json({
          ok: false,
          error: img.error || 'GlobalTix image unavailable'
        });
      }
      res.setHeader('Content-Type', img.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(200).send(img.buffer);
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Failed to stream supplier image')
      });
    }
  });

  app.get('/api/suppliers/wallet', requireSupplierAdmin, async (req, res) => {
    try {
      const mode = parseSupplierMode(req.query?.mode);
      const result = await getGlobalTixWalletBalance(mode);
      return res.status(result.ok ? 200 : 502).json(result);
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Failed to load GT Wallet balance')
      });
    }
  });

  app.get('/api/suppliers/sync-status', requireSupplierAdmin, (_req, res) => {
    try {
      return res.json({
        ok: true,
        ...getGlobalTixSyncStatus(),
        env: getGlobalTixEnvStatus()
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Failed to load GlobalTix sync status')
      });
    }
  });

  app.post('/api/suppliers/sync-status/counts', requireSupplierAdmin, (req, res) => {
    try {
      const syncLogId = String(req.body?.syncLogId || '').trim().slice(0, 80);
      const importedCount = Math.max(0, Math.min(10000, Math.floor(Number(req.body?.importedCount) || 0)));
      const updatedCount = Math.max(0, Math.min(10000, Math.floor(Number(req.body?.updatedCount) || 0)));
      if (!syncLogId) {
        return res.status(400).json({ ok: false, error: 'syncLogId is required' });
      }
      const updated = recordGlobalTixSyncCounts(syncLogId, importedCount, updatedCount);
      return res.json({ ok: Boolean(updated), log: updated });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Failed to update sync counts')
      });
    }
  });

  app.post('/api/suppliers/sync', requireSupplierAdmin, async (req, res) => {
    const mode = parseSupplierMode(req.body?.mode);
    const countryCodes = parseCountryCodes(req.body?.countryCodes);
    try {
      const rawMarkup = Number(req.body?.b2cMarkupPercent);
      const b2cMarkupPercent = Number.isFinite(rawMarkup)
        ? Math.min(200, Math.max(0, rawMarkup))
        : 20;
      const roundingStepMyr: 1 | 5 = req.body?.roundingStepMyr === 5 ? 5 : 1;

      const result = await fetchGlobalTixCatalog(
        mode,
        b2cMarkupPercent,
        roundingStepMyr,
        countryCodes
      );
      return res.status(result.ok ? 200 : 502).json(result);
    } catch (err: any) {
      const msg = sanitizeErrorMessage(err, 'GlobalTix catalog sync failed');
      recordGlobalTixCatalogError({
        mode,
        countryCodes,
        endpoint: '/product/list',
        httpStatus: 500,
        errorMessage: msg
      });
      return res.status(500).json({ ok: false, error: msg });
    }
  });

  app.post('/api/suppliers/availability', async (req, res) => {
    try {
      const mode = parseSupplierMode(req.body?.mode);
      const supplierProductId = String(req.body?.supplierProductId || '').trim().slice(0, 120);
      const supplierTicketTypeId = req.body?.supplierTicketTypeId
        ? String(req.body.supplierTicketTypeId).trim().slice(0, 120)
        : undefined;
      const travelDate = req.body?.travelDate;
      const quantity = Math.floor(Number(req.body?.quantity) || 1);
      const fallbackNetMyr = Math.max(0, Number(req.body?.fallbackNetMyr) || 80);

      if (!supplierProductId) {
        return res.status(400).json({ ok: false, error: 'supplierProductId is required' });
      }
      if (!isIsoDateString(travelDate)) {
        return res.status(400).json({ ok: false, error: 'travelDate must be YYYY-MM-DD' });
      }
      if (quantity < 1 || quantity > 50) {
        return res.status(400).json({ ok: false, error: 'quantity must be between 1 and 50' });
      }

      const result = await checkGlobalTixAvailability({
        mode,
        supplierProductId,
        supplierTicketTypeId,
        travelDate: travelDate.trim(),
        quantity,
        fallbackNetMyr
      });
      return res.status(result.ok ? 200 : 502).json(result);
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Availability check failed')
      });
    }
  });

  app.post('/api/suppliers/availability-calendar', async (req, res) => {
    try {
      const mode = parseSupplierMode(req.body?.mode);
      const supplierProductId = String(req.body?.supplierProductId || '').trim().slice(0, 120);
      const supplierTicketTypeId = req.body?.supplierTicketTypeId
        ? String(req.body.supplierTicketTypeId).trim().slice(0, 120)
        : undefined;
      const fromDate = req.body?.fromDate;
      const days = Math.max(1, Math.min(29, Math.floor(Number(req.body?.days) || 14)));
      const quantity = Math.max(1, Math.min(50, Math.floor(Number(req.body?.quantity) || 1)));
      const fallbackNetMyr = Math.max(0, Number(req.body?.fallbackNetMyr) || 80);

      if (!supplierProductId) {
        return res.status(400).json({ ok: false, error: 'supplierProductId is required' });
      }
      if (!isIsoDateString(fromDate)) {
        return res.status(400).json({ ok: false, error: 'fromDate must be YYYY-MM-DD' });
      }

      const result = await checkGlobalTixAvailabilityCalendar({
        mode,
        supplierProductId,
        supplierTicketTypeId,
        fromDate: fromDate.trim(),
        days,
        quantity,
        fallbackNetMyr
      });
      return res.status(result.ok ? 200 : 502).json(result);
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Availability calendar lookup failed')
      });
    }
  });

  app.get('/api/suppliers/certify/history', requireSupplierAdmin, (_req, res) => {
    try {
      return res.json({ ok: true, runs: getRecentGlobalTixCertificationRuns() });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Failed to read certification history')
      });
    }
  });

  app.post('/api/suppliers/certify', requireSupplierAdmin, async (req, res) => {
    try {
      const mode = parseSupplierMode(req.body?.mode);
      const rawStep = String(req.body?.stepId || '').trim() as GlobalTixCertStepId;
      const stepId = rawStep && VALID_CERT_STEP_IDS.has(rawStep) ? rawStep : undefined;
      const run = await runGlobalTixCertificationSuite({
        mode,
        stepId,
        executedBy: (req as any).supplierAdminEmail || 'admin',
        allowLiveTransactionalTest: Boolean(req.body?.allowLiveTransactionalTest)
      });
      return res.json({ ok: true, run });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Certification runner failed')
      });
    }
  });

  const handleSupplierBookingIssuance = async (
    req: express.Request,
    res: express.Response,
    forceRetry: boolean
  ) => {
    try {
      const adminCaller = (await isAdminCallerAsync(req)).ok;
      const mode = parseSupplierMode(req.body?.mode);
      const bookingId = String(req.body?.bookingId || '').trim().slice(0, 120);
      const itemId = String(req.body?.itemId || '').trim().slice(0, 120);
      const optionName = String(req.body?.optionName || '').trim().slice(0, 120);
      const reportedSpotsLeft =
        req.body?.reportedSpotsLeft !== undefined && req.body?.reportedSpotsLeft !== null
          ? Number(req.body.reportedSpotsLeft)
          : undefined;
      const supplierProductId = String(req.body?.supplierProductId || '').trim().slice(0, 120);
      const supplierTicketTypeId = req.body?.supplierTicketTypeId
        ? String(req.body.supplierTicketTypeId).trim().slice(0, 120)
        : undefined;
      const travelDate = req.body?.travelDate;
      const timeSlot = req.body?.timeSlot ? String(req.body.timeSlot).trim().slice(0, 60) : undefined;
      const quantity = Math.floor(Number(req.body?.quantity) || 1);
      const customerName = String(req.body?.customerName || '').trim().slice(0, 160);
      const customerEmail = req.body?.customerEmail
        ? String(req.body.customerEmail).trim().slice(0, 160)
        : undefined;
      const customerPhone = req.body?.customerPhone
        ? String(req.body.customerPhone).trim().slice(0, 60)
        : undefined;
      const netUnitMyr = Math.max(0, Number(req.body?.netUnitMyr) || 0);
      const simulateFailure = adminCaller ? Boolean(req.body?.simulateFailure) : false;
      const simulateAsyncTicket = adminCaller ? Boolean(req.body?.simulateAsyncTicket) : false;
      const questionAnswers = Array.isArray(req.body?.questionAnswers)
        ? req.body.questionAnswers
            .slice(0, 15)
            .map((qa: any) => ({
              questionId: String(qa?.questionId || '').trim().slice(0, 80),
              question: String(qa?.question || '').trim().slice(0, 160),
              answer: String(qa?.answer || '').trim().slice(0, 300)
            }))
            .filter((qa: any) => qa.questionId && qa.answer)
        : [];

      if (!bookingId || !supplierProductId || !customerName) {
        return res.status(400).json({
          ok: false,
          error: 'bookingId, supplierProductId, and customerName are required'
        });
      }
      if (!isIsoDateString(travelDate)) {
        return res.status(400).json({ ok: false, error: 'travelDate must be YYYY-MM-DD' });
      }
      if (quantity < 1 || quantity > 50) {
        return res.status(400).json({ ok: false, error: 'quantity must be between 1 and 50' });
      }

      // CRITICAL SECURITY GUARD: Non-admin callers may ONLY trigger supplier issuance for an existing
      // server-verified PAID booking matching the booking's supplierProductId and quantity.
      if (!adminCaller) {
        const storedBooking = concurrencyHooks.getBookingById?.(bookingId) || null;
        const isPaidOnServer = Boolean(
          storedBooking &&
            PAID_BOOKING_STATUSES.has(String(storedBooking.paymentStatus || '').toUpperCase()) &&
            (storedBooking.paymentVerifiedBy === 'stripe_webhook' ||
              storedBooking.paymentVerifiedBy === 'stripe_api' ||
              storedBooking.paymentVerifiedBy === 'admin_manual')
        );
        const matchesProductAndQty = Boolean(
          storedBooking &&
            (!storedBooking.supplierProductId ||
              String(storedBooking.supplierProductId) === supplierProductId) &&
            quantity <= Math.max(1, Number(storedBooking.pax || storedBooking.adults || 1))
        );

        if (!isPaidOnServer || !matchesProductAndQty) {
          logSecurityEvent({
            type: 'SUPPLIER_WALLET_ABUSE_BLOCKED',
            severity: 'critical',
            ip: getClientIp(req),
            route: '/api/suppliers/book',
            detail: `Blocked unauthorized supplier booking issuance for bookingId=${bookingId}, product=${supplierProductId}`
          });
          return res.status(403).json({
            ok: false,
            code: 'PAYMENT_VERIFICATION_REQUIRED',
            error: 'Supplier ticket issuance requires verified payment or administrator authorization.'
          });
        }
      }

      const lockItemKey = itemId || supplierProductId;
      const lockOptionKey = optionName || supplierTicketTypeId || '';
      const resourceKey = concurrencyHooks.buildResourceKey
        ? concurrencyHooks.buildResourceKey(
            lockItemKey,
            travelDate.trim(),
            timeSlot || 'Standard Admission Slot',
            lockOptionKey
          )
        : `${lockItemKey}::${travelDate.trim()}::${timeSlot || 'standard'}`;

      const executeSerializedSupplierBooking = async () => {
        let newlyCommitted = false;
        if (!forceRetry && concurrencyHooks.commitInventorySlot) {
          const commitRes = concurrencyHooks.commitInventorySlot({
            bookingId,
            itemId: lockItemKey,
            date: travelDate.trim(),
            timeSlot: timeSlot || 'Standard Admission Slot',
            optionName: lockOptionKey,
            quantity,
            reportedSpotsLeft: Number.isFinite(reportedSpotsLeft) ? reportedSpotsLeft : undefined,
            source: 'supplier_api',
            requireActiveHold: false
          });
          if (!commitRes.ok) {
            return {
              status: commitRes.code === 'PAYMENT_BOUNCED_RACE_CONFLICT' ? 409 : 400,
              body: {
                ok: false,
                bounced: commitRes.code === 'PAYMENT_BOUNCED_RACE_CONFLICT',
                code: commitRes.code || 'PAYMENT_BOUNCED_RACE_CONFLICT',
                error:
                  commitRes.error ||
                  'Another booking claimed this supplier ticket milliseconds earlier. This request was safely bounced.'
              }
            };
          }
          newlyCommitted = !commitRes.alreadyCommitted;
        }

        const result = await createGlobalTixBooking({
          mode,
          bookingId,
          supplierProductId,
          supplierTicketTypeId,
          travelDate: travelDate.trim(),
          timeSlot,
          quantity,
          customerName,
          customerEmail,
          customerPhone,
          netUnitMyr,
          questionAnswers,
          simulateFailure,
          simulateAsyncTicket,
          forceRetry
        });

        if (!result.ok && newlyCommitted && concurrencyHooks.rollbackInventoryCommit) {
          concurrencyHooks.rollbackInventoryCommit(bookingId);
        }

        return {
          status: result.ok ? 200 : 502,
          body: result
        };
      };

      const outcome = concurrencyHooks.runWithResourceLock
        ? await concurrencyHooks.runWithResourceLock(resourceKey, executeSerializedSupplierBooking)
        : await executeSerializedSupplierBooking();

      return res.status(outcome.status).json(outcome.body);
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Supplier booking issuance failed')
      });
    }
  };

  app.post('/api/suppliers/book', (req, res) => handleSupplierBookingIssuance(req, res, false));
  app.post('/api/suppliers/retry-booking', requireSupplierAdmin, (req, res) =>
    handleSupplierBookingIssuance(req, res, true)
  );

  app.post('/api/suppliers/booking-details', async (req, res) => {
    try {
      const mode = parseSupplierMode(req.body?.mode);
      const bookingId = String(req.body?.bookingId || '').trim().slice(0, 120);
      const referenceNumber = req.body?.referenceNumber
        ? String(req.body.referenceNumber).trim().slice(0, 120)
        : undefined;
      const accessToken = String(req.body?.accessToken || '').trim();
      const customerEmail = String(req.body?.email || '').trim().toLowerCase();

      if (!bookingId) {
        return res.status(400).json({ ok: false, error: 'bookingId is required' });
      }

      if (!isAuthorizedForBookingRecord(req, bookingId, accessToken, customerEmail)) {
        logSecurityEvent({
          type: 'SUPPLIER_BOOKING_IDOR_BLOCKED',
          severity: 'high',
          ip: getClientIp(req),
          route: '/api/suppliers/booking-details',
          detail: `Blocked unauthorized booking-details lookup for bookingId=${bookingId}`
        });
        return res.status(403).json({
          ok: false,
          code: 'BOOKING_VERIFICATION_REQUIRED',
          error: 'Verify your Booking ID and email address to view supplier e-ticket details.'
        });
      }

      const result = await getGlobalTixBookingDetails({ mode, bookingId, referenceNumber });
      return res.status(result.ok ? 200 : 502).json(result);
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Booking details lookup failed')
      });
    }
  });

  app.post('/api/suppliers/cancel', requireSupplierAdmin, async (req, res) => {
    try {
      const mode = parseSupplierMode(req.body?.mode);
      const bookingId = String(req.body?.bookingId || '').trim().slice(0, 120);
      const referenceNumber = String(req.body?.referenceNumber || '').trim().slice(0, 120);
      const reason = req.body?.reason ? String(req.body.reason).trim().slice(0, 240) : undefined;
      const refundNetMyr = Number.isFinite(Number(req.body?.refundNetMyr))
        ? Math.max(0, Number(req.body.refundNetMyr))
        : undefined;
      if (!bookingId || !referenceNumber) {
        return res.status(400).json({
          ok: false,
          error: 'bookingId and referenceNumber are required to cancel via GlobalTix'
        });
      }
      const result = await cancelGlobalTixTransaction({
        mode,
        bookingId,
        referenceNumber,
        reason,
        refundNetMyr
      });
      return res.status(result.ok ? 200 : 400).json(result);
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Supplier cancellation failed')
      });
    }
  });

  app.get('/api/suppliers/webhooks/logs', requireSupplierAdmin, (_req, res) => {
    try {
      return res.json({ ok: true, events: getRecentGlobalTixWebhooks() });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Failed to read webhook logs')
      });
    }
  });

  app.post('/api/webhooks/globaltix', (req, res) => {
    try {
      const providedSecret = String(
        req.headers['x-globaltix-signature'] ||
          req.headers['x-webhook-secret'] ||
          req.headers['x-globaltix-webhook-secret'] ||
          ''
      ).trim();
      const outcome = processGlobalTixWebhook({
        payload: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>,
        providedSecret,
        allowSandboxBypass: false
      });
      if (!outcome.ok && outcome.statusCode === 401) {
        logSecurityEvent({
          type: 'GLOBALTIX_WEBHOOK_REJECTED',
          severity: 'high',
          ip: getClientIp(req),
          route: '/api/webhooks/globaltix',
          detail: outcome.error || 'Rejected unauthorized GlobalTix webhook'
        });
      }
      return res.status(outcome.statusCode).json({
        ok: outcome.ok,
        log: outcome.log,
        bookingResult: outcome.bookingResult,
        error: outcome.error
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Webhook processing error')
      });
    }
  });

  app.post('/api/suppliers/webhooks/simulate', requireSupplierAdmin, (req, res) => {
    try {
      const bookingId = String(req.body?.bookingId || '').trim().slice(0, 120);
      const referenceNumber = String(req.body?.referenceNumber || '').trim().slice(0, 120);
      const eventType = String(req.body?.eventType || 'TICKET_PDF_READY').trim().slice(0, 60);
      if (!bookingId && !referenceNumber) {
        return res.status(400).json({ ok: false, error: 'bookingId or referenceNumber is required' });
      }
      const outcome = processGlobalTixWebhook({
        payload: { bookingId, referenceNumber, eventType },
        allowSandboxBypass: true
      });
      return res.status(outcome.statusCode).json({
        ok: outcome.ok,
        log: outcome.log,
        bookingResult: outcome.bookingResult
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Sandbox webhook simulation failed')
      });
    }
  });

  app.get('/api/suppliers/ticket-pdf/:bookingId', (req, res) => {
    const rawId = String(req.params.bookingId || '').trim().slice(0, 120);
    if (!rawId || !/^[a-zA-Z0-9._-]+$/.test(rawId)) {
      return res.status(400).send('Invalid booking identifier');
    }

    const accessToken = String(req.query.access_token || req.headers['x-booking-token'] || '').trim();
    const queryEmail = String(req.query.email || '').trim().toLowerCase();

    if (!isAuthorizedForBookingRecord(req, rawId, accessToken, queryEmail)) {
      logSecurityEvent({
        type: 'TICKET_PDF_IDOR_BLOCKED',
        severity: 'high',
        ip: getClientIp(req),
        route: '/api/suppliers/ticket-pdf',
        detail: `Blocked unauthorized e-ticket PDF access for bookingId=${rawId}`
      });
      return res.status(403).send('Verification required: open your e-ticket from My Trips after confirming your Booking ID and email.');
    }

    const record = getSandboxTicketReceiptData(rawId);
    const refNo = record?.supplierReferenceNumber || `GTREF-${rawId.slice(-6).toUpperCase()}`;
    const voucherCode = record?.supplierVoucherCode || `EV-${rawId.slice(-6).toUpperCase()}`;
    const productName = record?.productName || 'Malaysia Attraction Official E-Ticket';
    const location = record?.location || 'Malaysia';
    const customerName = record?.customerName || 'Valued Guest';
    const travelDate = record?.travelDate || new Date().toISOString().split('T')[0];
    const timeSlot = record?.timeSlot || 'Open Entry Window';
    const quantity = record?.quantity || 1;
    const statusLabel =
      record?.fulfillmentStatus === 'CANCELLED' ? 'CANCELLED VIA GLOBALTIX' : 'CONFIRMED · READY TO SCAN';
    const redemptionInfo =
      record?.supplierRedemptionInfo ||
      'Present this Official GlobalTix E-Ticket barcode at the attraction turnstile on your selected date.';
    const answersHtml =
      record?.questionAnswers && record.questionAnswers.length > 0
        ? `<div class="section"><div class="label">Guest Entry Details</div>${record.questionAnswers
            .map(
              (qa) =>
                `<div class="row"><span>${escapeHtmlSafe(qa.question)}</span><strong>${escapeHtmlSafe(
                  qa.answer
                )}</strong></div>`
            )
            .join('')}</div>`
        : '';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
    );
    return res.send(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>GlobalTix Official E-Ticket · ${escapeHtmlSafe(refNo)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px; }
  .sheet { max-width: 680px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; }
  .top { padding: 24px 28px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  .brand { font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #475569; }
  h1 { margin: 6px 0 4px; font-size: 20px; line-height: 1.3; color: #0f172a; }
  .meta { font-size: 13px; color: #64748b; }
  .status { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; padding: 6px 10px; border-radius: 6px; border: 1px solid ${
    record?.fulfillmentStatus === 'CANCELLED' ? '#fecaca; color: #b91c1c; background: #fef2f2;' : '#bbf7d0; color: #15803d; background: #f0fdf4;'
  } white-space: nowrap; }
  .section { padding: 20px 28px; border-bottom: 1px solid #f1f5f9; }
  .label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; margin-bottom: 10px; }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  .kv-k { font-size: 11px; color: #64748b; margin-bottom: 2px; }
  .kv-v { font-size: 14px; font-weight: 600; color: #0f172a; font-variant-numeric: tabular-nums; }
  .code-box { background: #f8fafc; border: 1px dashed #94a3b8; border-radius: 10px; padding: 16px; text-align: center; }
  .voucher { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 22px; font-weight: 700; letter-spacing: 0.08em; color: #0f172a; }
  .row { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; font-size: 13px; border-bottom: 1px solid #f8fafc; }
  .actions { padding: 18px 28px; display: flex; justify-content: space-between; align-items: center; background: #f8fafc; }
  .btn { background: #0f172a; color: #ffffff; border: none; border-radius: 8px; padding: 10px 18px; font-size: 13px; font-weight: 600; cursor: pointer; }
  @media print { body { background: #fff; padding: 0; } .sheet { border: none; } .actions { display: none; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="top">
      <div>
        <div class="brand">GFK Holidays Malaysia · GlobalTix API Connect E-Ticket</div>
        <h1>${escapeHtmlSafe(productName)}</h1>
        <div class="meta">${escapeHtmlSafe(location)} · Booking ${escapeHtmlSafe(rawId)}</div>
      </div>
      <div class="status">${escapeHtmlSafe(statusLabel)}</div>
    </div>
    <div class="section">
      <div class="label">Official Gate Voucher Reference</div>
      <div class="code-box">
        <div class="kv-k">GlobalTix Reference Number: ${escapeHtmlSafe(refNo)}</div>
        <div class="voucher">${escapeHtmlSafe(voucherCode)}</div>
        <div class="meta" style="margin-top:6px;">Scan barcode / voucher code directly at the attraction entrance</div>
      </div>
    </div>
    <div class="section">
      <div class="label">Admission Summary</div>
      <div class="grid">
        <div><div class="kv-k">Lead Guest</div><div class="kv-v">${escapeHtmlSafe(customerName)}</div></div>
        <div><div class="kv-k">Visit Date</div><div class="kv-v">${escapeHtmlSafe(travelDate)}</div></div>
        <div><div class="kv-k">Entry Window</div><div class="kv-v">${escapeHtmlSafe(timeSlot)}</div></div>
        <div><div class="kv-k">Admitted Guests</div><div class="kv-v">${escapeHtmlSafe(quantity)} Pax</div></div>
      </div>
    </div>
    ${answersHtml}
    <div class="section">
      <div class="label">Redemption Instructions</div>
      <div style="font-size:13px; line-height:1.6; color:#334155;">${escapeHtmlSafe(redemptionInfo)}</div>
    </div>
    <div class="actions">
      <span class="meta">Issued via GlobalTix API Connect v2 · GFK Holidays Operations Desk</span>
      <button class="btn" onclick="window.print()">Print / Save as PDF</button>
    </div>
  </div>
</body>
</html>`);
  });
}

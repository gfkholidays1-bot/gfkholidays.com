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
import { verifyFirebaseAdminIdToken } from '../../server/lib/firebaseIdTokenVerifier';

const parseSupplierMode = (val: unknown): SupplierApiMode =>
  val === 'live_production'
    ? 'live_production'
    : val === 'uat_staging'
    ? 'uat_staging'
    : 'sandbox_test';

const isIsoDateString = (val: unknown): val is string =>
  typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());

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

const escapeHtmlSafe = (input: unknown): string =>
  String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

async function resolveAdminCaller(req: Request) {
  const explicitFirebaseToken = req.headers.get('x-firebase-id-token') || '';
  if (explicitFirebaseToken) {
    const verified = await verifyFirebaseAdminIdToken(explicitFirebaseToken);
    if (verified) return verified;
  }
  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const candidate = authHeader.slice(7).trim();
    if (candidate.split('.').length === 3) {
      const verified = await verifyFirebaseAdminIdToken(candidate);
      if (verified) return verified;
    }
  }
  return null;
}

async function readJsonBody(req: Request): Promise<Record<string, any>> {
  try {
    const parsed = await req.json();
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, any>) : {};
  } catch {
    return {};
  }
}

function extractRoutePath(url: URL): string {
  const path = url.pathname;
  if (path.startsWith('/.netlify/functions/suppliers')) {
    return path.slice('/.netlify/functions/suppliers'.length) || '/';
  }
  if (path.startsWith('/api/suppliers')) {
    return path.slice('/api/suppliers'.length) || '/';
  }
  if (path === '/api/webhooks/globaltix') {
    return '/webhooks/globaltix';
  }
  return path;
}

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const route = extractRoutePath(url).replace(/\/+$/, '') || '/';
  const method = req.method.toUpperCase();

  try {
    // 1. Public/Admin Status Check
    if (method === 'GET' && route === '/status') {
      const admin = await resolveAdminCaller(req);
      const globaltix = getGlobalTixEnvStatus();
      if (!admin) {
        return jsonResponse({
          ok: true,
          runtime: 'netlify_functions',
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
      return jsonResponse({
        ok: true,
        runtime: 'netlify_functions',
        providers: { globaltix }
      });
    }

    // 2. Listing Countries (public read)
    if (method === 'GET' && route === '/countries') {
      const mode = parseSupplierMode(url.searchParams.get('mode'));
      const result = await getGlobalTixCountries(mode);
      return jsonResponse(result, 200);
    }

    // 3. Cached GlobalTix Image Proxy (GET /api/suppliers/image?name=...&mode=...)
    if (method === 'GET' && route === '/image') {
      const name = String(url.searchParams.get('name') || '').trim();
      const mode = parseSupplierMode(url.searchParams.get('mode'));
      const img = await fetchGlobalTixImage({ mode, imageName: name });
      if (!img.ok || !img.buffer || !img.contentType) {
        return jsonResponse({ ok: false, error: img.error || 'Image unavailable' }, img.statusCode || 404);
      }
      return new Response(new Uint8Array(img.buffer), {
        status: 200,
        headers: {
          'Content-Type': img.contentType,
          'Cache-Control': 'public, max-age=86400, s-maxage=86400',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }

    // 4. Public CEA Single-Day Availability Check
    if (method === 'POST' && route === '/availability') {
      const body = await readJsonBody(req);
      const mode = parseSupplierMode(body.mode);
      const supplierProductId = String(body.supplierProductId || '').trim().slice(0, 120);
      const supplierTicketTypeId = body.supplierTicketTypeId
        ? String(body.supplierTicketTypeId).trim().slice(0, 120)
        : undefined;
      const travelDate = body.travelDate;
      const quantity = Math.floor(Number(body.quantity) || 1);
      const fallbackNetMyr = Math.max(0, Number(body.fallbackNetMyr) || 80);

      if (!supplierProductId) {
        return jsonResponse({ ok: false, error: 'supplierProductId is required' }, 400);
      }
      if (!isIsoDateString(travelDate)) {
        return jsonResponse({ ok: false, error: 'travelDate must be YYYY-MM-DD' }, 400);
      }
      if (quantity < 1 || quantity > 50) {
        return jsonResponse({ ok: false, error: 'quantity must be between 1 and 50' }, 400);
      }

      const result = await checkGlobalTixAvailability({
        mode,
        supplierProductId,
        supplierTicketTypeId,
        travelDate: travelDate.trim(),
        quantity,
        fallbackNetMyr
      });
      return jsonResponse(result, result.ok ? 200 : 502);
    }

    // 5. Public CEA Multi-Day Calendar (< 30d window)
    if (method === 'POST' && route === '/availability-calendar') {
      const body = await readJsonBody(req);
      const mode = parseSupplierMode(body.mode);
      const supplierProductId = String(body.supplierProductId || '').trim().slice(0, 120);
      const supplierTicketTypeId = body.supplierTicketTypeId
        ? String(body.supplierTicketTypeId).trim().slice(0, 120)
        : undefined;
      const fromDate = body.fromDate;
      const days = Math.max(1, Math.min(29, Math.floor(Number(body.days) || 14)));
      const quantity = Math.max(1, Math.min(50, Math.floor(Number(body.quantity) || 1)));
      const fallbackNetMyr = Math.max(0, Number(body.fallbackNetMyr) || 80);

      if (!supplierProductId) {
        return jsonResponse({ ok: false, error: 'supplierProductId is required' }, 400);
      }
      if (!isIsoDateString(fromDate)) {
        return jsonResponse({ ok: false, error: 'fromDate must be YYYY-MM-DD' }, 400);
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
      return jsonResponse(result, result.ok ? 200 : 502);
    }

    // 6. External GlobalTix Async Webhook Receiver (fail-closed secret verification)
    if (method === 'POST' && (route === '/webhooks/globaltix' || route === '/webhook/globaltix')) {
      const body = await readJsonBody(req);
      const providedSecret = String(
        req.headers.get('x-globaltix-signature') ||
          req.headers.get('x-webhook-secret') ||
          req.headers.get('x-globaltix-webhook-secret') ||
          ''
      ).trim();
      const outcome = processGlobalTixWebhook({
        payload: body,
        providedSecret,
        allowSandboxBypass: false
      });
      return jsonResponse(
        {
          ok: outcome.ok,
          log: outcome.log,
          bookingResult: outcome.bookingResult,
          error: outcome.error
        },
        outcome.statusCode
      );
    }

    // 7. Admin-Only Routes below require verified Firebase Admin ID token
    const adminCaller = await resolveAdminCaller(req);
    if (!adminCaller) {
      return jsonResponse(
        {
          ok: false,
          code: 'ADMIN_AUTH_REQUIRED',
          error: 'Verified Admin Portal Google Sign-In is required for this supplier action.'
        },
        401
      );
    }

    if (method === 'POST' && route === '/test') {
      const body = await readJsonBody(req);
      const result = await testGlobalTixConnection(parseSupplierMode(body.mode));
      return jsonResponse(result, result.ok ? 200 : 400);
    }

    if (method === 'GET' && route === '/wallet') {
      const mode = parseSupplierMode(url.searchParams.get('mode'));
      const result = await getGlobalTixWalletBalance(mode);
      return jsonResponse(result, result.ok ? 200 : 502);
    }

    if (method === 'GET' && route === '/sync-status') {
      return jsonResponse({
        ok: true,
        ...getGlobalTixSyncStatus(),
        env: getGlobalTixEnvStatus()
      });
    }

    if (method === 'POST' && route === '/sync-status/counts') {
      const body = await readJsonBody(req);
      const syncLogId = String(body.syncLogId || '').trim().slice(0, 80);
      const importedCount = Math.max(0, Math.min(10000, Math.floor(Number(body.importedCount) || 0)));
      const updatedCount = Math.max(0, Math.min(10000, Math.floor(Number(body.updatedCount) || 0)));
      if (!syncLogId) return jsonResponse({ ok: false, error: 'syncLogId is required' }, 400);
      const updated = recordGlobalTixSyncCounts(syncLogId, importedCount, updatedCount);
      return jsonResponse({ ok: Boolean(updated), log: updated });
    }

    if (method === 'POST' && route === '/sync') {
      const body = await readJsonBody(req);
      const mode = parseSupplierMode(body.mode);
      const countryCodes = parseCountryCodes(body.countryCodes);
      const rawMarkup = Number(body.b2cMarkupPercent);
      const b2cMarkupPercent = Number.isFinite(rawMarkup) ? Math.min(200, Math.max(0, rawMarkup)) : 20;
      const roundingStepMyr: 1 | 5 = body.roundingStepMyr === 5 ? 5 : 1;
      try {
        const result = await fetchGlobalTixCatalog(
          mode,
          b2cMarkupPercent,
          roundingStepMyr,
          countryCodes
        );
        return jsonResponse(result, result.ok ? 200 : 502);
      } catch (err: any) {
        const msg = String(err?.message || 'GlobalTix catalog sync failed');
        recordGlobalTixCatalogError({
          mode,
          countryCodes,
          endpoint: '/product/list',
          httpStatus: 500,
          errorMessage: msg
        });
        return jsonResponse({ ok: false, error: msg }, 500);
      }
    }

    if (method === 'POST' && (route === '/book' || route === '/retry-booking')) {
      const body = await readJsonBody(req);
      const mode = parseSupplierMode(body.mode);
      const bookingId = String(body.bookingId || '').trim().slice(0, 120);
      const supplierProductId = String(body.supplierProductId || '').trim().slice(0, 120);
      const supplierTicketTypeId = body.supplierTicketTypeId
        ? String(body.supplierTicketTypeId).trim().slice(0, 120)
        : undefined;
      const travelDate = body.travelDate;
      const timeSlot = body.timeSlot ? String(body.timeSlot).trim().slice(0, 60) : undefined;
      const quantity = Math.floor(Number(body.quantity) || 1);
      const customerName = String(body.customerName || '').trim().slice(0, 160);
      const customerEmail = body.customerEmail ? String(body.customerEmail).trim().slice(0, 160) : undefined;
      const customerPhone = body.customerPhone ? String(body.customerPhone).trim().slice(0, 60) : undefined;
      const netUnitMyr = Math.max(0, Number(body.netUnitMyr) || 0);
      const questionAnswers = Array.isArray(body.questionAnswers) ? body.questionAnswers : [];

      if (!bookingId || !supplierProductId || !customerName || !isIsoDateString(travelDate)) {
        return jsonResponse(
          { ok: false, error: 'bookingId, supplierProductId, customerName, and valid travelDate are required' },
          400
        );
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
        simulateFailure: Boolean(body.simulateFailure),
        simulateAsyncTicket: Boolean(body.simulateAsyncTicket),
        forceRetry: route === '/retry-booking'
      });
      return jsonResponse(result, result.ok ? 200 : 502);
    }

    if (method === 'POST' && route === '/booking-details') {
      const body = await readJsonBody(req);
      const bookingId = String(body.bookingId || '').trim().slice(0, 120);
      if (!bookingId) return jsonResponse({ ok: false, error: 'bookingId is required' }, 400);
      const result = await getGlobalTixBookingDetails({
        mode: parseSupplierMode(body.mode),
        bookingId,
        referenceNumber: body.referenceNumber ? String(body.referenceNumber).trim().slice(0, 120) : undefined
      });
      return jsonResponse(result, result.ok ? 200 : 502);
    }

    if (method === 'POST' && route === '/cancel') {
      const body = await readJsonBody(req);
      const bookingId = String(body.bookingId || '').trim().slice(0, 120);
      const referenceNumber = String(body.referenceNumber || '').trim().slice(0, 120);
      if (!bookingId || !referenceNumber) {
        return jsonResponse({ ok: false, error: 'bookingId and referenceNumber are required' }, 400);
      }
      const result = await cancelGlobalTixTransaction({
        mode: parseSupplierMode(body.mode),
        bookingId,
        referenceNumber,
        reason: body.reason ? String(body.reason).trim().slice(0, 240) : undefined,
        refundNetMyr: Number.isFinite(Number(body.refundNetMyr))
          ? Math.max(0, Number(body.refundNetMyr))
          : undefined
      });
      return jsonResponse(result, result.ok ? 200 : 400);
    }

    if (method === 'GET' && route === '/webhooks/logs') {
      return jsonResponse({ ok: true, events: getRecentGlobalTixWebhooks() });
    }

    if (method === 'POST' && route === '/webhooks/simulate') {
      const body = await readJsonBody(req);
      const bookingId = String(body.bookingId || '').trim().slice(0, 120);
      const referenceNumber = String(body.referenceNumber || '').trim().slice(0, 120);
      const eventType = String(body.eventType || 'TICKET_PDF_READY').trim().slice(0, 60);
      if (!bookingId && !referenceNumber) {
        return jsonResponse({ ok: false, error: 'bookingId or referenceNumber is required' }, 400);
      }
      const outcome = processGlobalTixWebhook({
        payload: { bookingId, referenceNumber, eventType },
        allowSandboxBypass: true
      });
      return jsonResponse(
        { ok: outcome.ok, log: outcome.log, bookingResult: outcome.bookingResult },
        outcome.statusCode
      );
    }

    if (method === 'GET' && route === '/certify/history') {
      return jsonResponse({ ok: true, runs: getRecentGlobalTixCertificationRuns() });
    }

    if (method === 'POST' && route === '/certify') {
      const body = await readJsonBody(req);
      const mode = parseSupplierMode(body.mode);
      const rawStep = String(body.stepId || '').trim() as GlobalTixCertStepId;
      const stepId = rawStep && VALID_CERT_STEP_IDS.has(rawStep) ? rawStep : undefined;
      const run = await runGlobalTixCertificationSuite({
        mode,
        stepId,
        executedBy: adminCaller.email,
        allowLiveTransactionalTest: Boolean(body.allowLiveTransactionalTest)
      });
      return jsonResponse({ ok: true, run });
    }

    if (method === 'GET' && route.startsWith('/ticket-pdf/')) {
      const rawId = decodeURIComponent(route.slice('/ticket-pdf/'.length)).trim().slice(0, 120);
      if (!rawId || !/^[a-zA-Z0-9._-]+$/.test(rawId)) {
        return new Response('Invalid booking identifier', { status: 400 });
      }
      const record = getSandboxTicketReceiptData(rawId);
      const refNo = record?.supplierReferenceNumber || `GTREF-${rawId.slice(-6).toUpperCase()}`;
      const voucherCode = record?.supplierVoucherCode || `EV-${rawId.slice(-6).toUpperCase()}`;
      const productName = record?.productName || 'Malaysia Attraction Official E-Ticket';
      const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8" /><title>GlobalTix E-Ticket · ${escapeHtmlSafe(
        refNo
      )}</title></head><body style="font-family:sans-serif;padding:24px;color:#0f172a;"><h1>${escapeHtmlSafe(
        productName
      )}</h1><p>Reference: <strong>${escapeHtmlSafe(refNo)}</strong></p><p>Voucher: <strong>${escapeHtmlSafe(
        voucherCode
      )}</strong></p></body></html>`;
      return new Response(html, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }

    return jsonResponse({ ok: false, error: `Unknown supplier endpoint: ${route}` }, 404);
  } catch (err: any) {
    return jsonResponse({ ok: false, error: String(err?.message || 'Supplier proxy error') }, 500);
  }
}

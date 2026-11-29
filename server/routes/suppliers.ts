import type express from 'express';
import {
  cancelGlobalTixTransaction,
  checkGlobalTixAvailability,
  createGlobalTixBooking,
  fetchGlobalTixCatalog,
  getGlobalTixBookingDetails,
  getGlobalTixCountries,
  getGlobalTixEnvStatus,
  getGlobalTixSyncStatus,
  getGlobalTixWalletBalance,
  getRecentGlobalTixWebhooks,
  getSandboxTicketReceiptData,
  processGlobalTixWebhook,
  recordGlobalTixCatalogError,
  recordGlobalTixSyncCounts,
  testGlobalTixConnection
} from '../../src/lib/globaltixAdapter';
import { requireAdminAuth } from '../lib/adminAuth';
import type {
  AtomicCommitParams,
  AtomicCommitResult
} from '../lib/inventoryHolds';

export interface SupplierRouteConcurrencyHooks {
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

const parseSupplierMode = (val: unknown): 'sandbox_test' | 'live_production' =>
  val === 'live_production' ? 'live_production' : 'sandbox_test';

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

export function registerSupplierRoutes(
  app: express.Express,
  concurrencyHooks: SupplierRouteConcurrencyHooks = {}
) {
  app.get('/api/suppliers/status', (_req, res) => {
    try {
      const globaltix = getGlobalTixEnvStatus();
      return res.json({
        ok: true,
        providers: { globaltix }
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to read supplier status' });
    }
  });

  app.post('/api/suppliers/test', requireAdminAuth, async (req, res) => {
    try {
      const mode = parseSupplierMode(req.body?.mode);
      const result = await testGlobalTixConnection(mode);
      return res.status(result.ok ? 200 : 400).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Supplier connection test failed' });
    }
  });

  app.get('/api/suppliers/countries', async (req, res) => {
    try {
      const mode = parseSupplierMode(req.query?.mode);
      const result = await getGlobalTixCountries(mode);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to load supplier countries' });
    }
  });

  app.get('/api/suppliers/wallet', requireAdminAuth, async (req, res) => {
    try {
      const mode = parseSupplierMode(req.query?.mode);
      const result = await getGlobalTixWalletBalance(mode);
      return res.status(result.ok ? 200 : 502).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to load GT Wallet balance' });
    }
  });

  app.get('/api/suppliers/sync-status', (_req, res) => {
    try {
      return res.json({
        ok: true,
        ...getGlobalTixSyncStatus(),
        env: getGlobalTixEnvStatus()
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to load GlobalTix sync status' });
    }
  });

  app.post('/api/suppliers/sync-status/counts', requireAdminAuth, (req, res) => {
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
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to update sync counts' });
    }
  });

  app.post('/api/suppliers/sync', requireAdminAuth, async (req, res) => {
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
      const msg = err?.message || 'GlobalTix catalog sync failed';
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
      return res.status(500).json({ ok: false, error: err?.message || 'Availability check failed' });
    }
  });

  const handleSupplierBookingIssuance = async (
    req: express.Request,
    res: express.Response,
    forceRetry: boolean
  ) => {
    try {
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
      const simulateFailure = Boolean(req.body?.simulateFailure);
      const simulateAsyncTicket = Boolean(req.body?.simulateAsyncTicket);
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

      // Serialize concurrent Supplier API bookings per ticket slot in strict millisecond FIFO order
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

        // If upstream supplier API rejected issuance, immediately release our newly-acquired slot commit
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
      return res.status(500).json({ ok: false, error: err?.message || 'Supplier booking issuance failed' });
    }
  };

  app.post('/api/suppliers/book', (req, res) => handleSupplierBookingIssuance(req, res, false));
  app.post('/api/suppliers/retry-booking', requireAdminAuth, (req, res) =>
    handleSupplierBookingIssuance(req, res, true)
  );

  app.post('/api/suppliers/booking-details', async (req, res) => {
    try {
      const mode = parseSupplierMode(req.body?.mode);
      const bookingId = String(req.body?.bookingId || '').trim().slice(0, 120);
      const referenceNumber = req.body?.referenceNumber
        ? String(req.body.referenceNumber).trim().slice(0, 120)
        : undefined;
      if (!bookingId) {
        return res.status(400).json({ ok: false, error: 'bookingId is required' });
      }
      const result = await getGlobalTixBookingDetails({ mode, bookingId, referenceNumber });
      return res.status(result.ok ? 200 : 502).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Booking details lookup failed' });
    }
  });

  app.post('/api/suppliers/cancel', requireAdminAuth, async (req, res) => {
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
      return res.status(500).json({ ok: false, error: err?.message || 'Supplier cancellation failed' });
    }
  });

  app.get('/api/suppliers/webhooks/logs', requireAdminAuth, (_req, res) => {
    try {
      return res.json({ ok: true, events: getRecentGlobalTixWebhooks() });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to read webhook logs' });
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
      return res.status(outcome.statusCode).json({
        ok: outcome.ok,
        log: outcome.log,
        bookingResult: outcome.bookingResult,
        error: outcome.error
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Webhook processing error' });
    }
  });

  app.post('/api/suppliers/webhooks/simulate', requireAdminAuth, (req, res) => {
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
      return res.status(500).json({ ok: false, error: err?.message || 'Sandbox webhook simulation failed' });
    }
  });

  app.get('/api/suppliers/ticket-pdf/:bookingId', (req, res) => {
    const rawId = String(req.params.bookingId || '').trim().slice(0, 120);
    if (!rawId || !/^[a-zA-Z0-9._-]+$/.test(rawId)) {
      return res.status(400).send('Invalid booking identifier');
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
    res.setHeader('X-Content-Type-Options', 'nosniff');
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

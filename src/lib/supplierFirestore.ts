import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc
} from 'firebase/firestore';
import { auth, db } from './firebase';
import type {
  GlobalTixCertificationRun,
  GlobalTixSyncRunLog,
  SupplierBookingLedgerRecord
} from '../types';
import type { GlobalTixWebhookEventLog } from './globaltixAdapter';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write'
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL
        })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
}

function sanitizeDocId(rawId: string, prefix: string): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
  return cleaned || `${prefix}-${Date.now()}`;
}

function clampStr(val: unknown, maxLen: number): string | undefined {
  if (val === undefined || val === null) return undefined;
  const str = String(val).trim();
  if (!str) return undefined;
  return str.slice(0, maxLen);
}

function clampNum(val: unknown, min: number, max: number, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out as T;
}

// ---------------------------------------------------------------------------
// 1. supplier_bookings
// ---------------------------------------------------------------------------
export async function saveSupplierBookingLedger(
  record: SupplierBookingLedgerRecord
): Promise<boolean> {
  if (!auth.currentUser) return false;
  const docId = sanitizeDocId(record.id || record.bookingId, 'gt-bk');
  const path = `supplier_bookings/${docId}`;
  try {
    const payload = stripUndefined({
      id: docId,
      bookingId: clampStr(record.bookingId || docId, 128) || docId,
      provider: record.provider || 'globaltix',
      mode: record.mode || 'sandbox_test',
      supplierProductId: clampStr(record.supplierProductId || 'unknown', 128) || 'unknown',
      supplierTicketTypeId: clampStr(record.supplierTicketTypeId, 128),
      supplierReferenceNumber: clampStr(record.supplierReferenceNumber, 128),
      supplierBookingRef: clampStr(record.supplierBookingRef, 128),
      supplierReservationId: clampStr(record.supplierReservationId, 128),
      supplierVoucherCode: clampStr(record.supplierVoucherCode, 160),
      supplierTicketPdfUrl: clampStr(record.supplierTicketPdfUrl, 1000),
      supplierQrData: clampStr(record.supplierQrData, 1000),
      fulfillmentStatus: record.fulfillmentStatus || 'PROCESSING_TICKET',
      wholesaleNetTotalMyr: clampNum(record.wholesaleNetTotalMyr, 0, 10000000, 0),
      isCancellable: typeof record.isCancellable === 'boolean' ? record.isCancellable : undefined,
      travelDate: clampStr(record.travelDate, 40),
      timeSlot: clampStr(record.timeSlot, 64),
      customerName: clampStr(record.customerName, 160),
      errorMessage: clampStr(record.errorMessage, 1000),
      fulfilledAt: clampStr(record.fulfilledAt, 64),
      cancelledAt: clampStr(record.cancelledAt, 64),
      cancellationReason: clampStr(record.cancellationReason, 500),
      updatedAt: clampStr(record.updatedAt || new Date().toISOString(), 64) || new Date().toISOString()
    });
    await setDoc(doc(db, 'supplier_bookings', docId), payload, { merge: true });
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return false;
  }
}

export async function listSupplierBookingLedgers(
  maxRows = 50
): Promise<SupplierBookingLedgerRecord[]> {
  if (!auth.currentUser) return [];
  const path = 'supplier_bookings';
  try {
    const q = query(
      collection(db, path),
      orderBy('updatedAt', 'desc'),
      limit(Math.max(1, Math.min(100, maxRows)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SupplierBookingLedgerRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
    return [];
  }
}

// ---------------------------------------------------------------------------
// 2. supplier_sync_logs
// ---------------------------------------------------------------------------
export async function saveSupplierSyncLog(log: GlobalTixSyncRunLog): Promise<boolean> {
  if (!auth.currentUser) return false;
  const docId = sanitizeDocId(log.id, 'gt-sync');
  const path = `supplier_sync_logs/${docId}`;
  try {
    const countryCodes = Array.isArray(log.countryCodes)
      ? log.countryCodes.map((c) => String(c).toUpperCase().slice(0, 8)).slice(0, 30)
      : ['MY'];
    const payload = stripUndefined({
      id: docId,
      timestamp: clampStr(log.timestamp || new Date().toISOString(), 64) || new Date().toISOString(),
      mode: log.mode || 'sandbox_test',
      status: log.status === 'ERROR' ? 'ERROR' : 'SUCCESS',
      endpoint: clampStr(log.endpoint || '/product/list', 500) || '/product/list',
      countryCodes,
      importedCount: clampNum(log.importedCount, 0, 100000, 0),
      updatedCount: clampNum(log.updatedCount, 0, 100000, 0),
      totalReturned: clampNum(log.totalReturned, 0, 100000, 0),
      durationMs: clampNum(log.durationMs, 0, 600000, 0),
      httpStatus: log.httpStatus !== undefined ? clampNum(log.httpStatus, 100, 599, 200) : undefined,
      errorMessage: clampStr(log.errorMessage, 1000)
    });
    await setDoc(doc(db, 'supplier_sync_logs', docId), payload);
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return false;
  }
}

export async function listSupplierSyncLogs(maxRows = 25): Promise<GlobalTixSyncRunLog[]> {
  if (!auth.currentUser) return [];
  const path = 'supplier_sync_logs';
  try {
    const q = query(
      collection(db, path),
      orderBy('timestamp', 'desc'),
      limit(Math.max(1, Math.min(50, maxRows)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as GlobalTixSyncRunLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
    return [];
  }
}

// ---------------------------------------------------------------------------
// 3. supplier_webhooks
// ---------------------------------------------------------------------------
export async function saveSupplierWebhookEvent(
  event: GlobalTixWebhookEventLog
): Promise<boolean> {
  if (!auth.currentUser) return false;
  const docId = sanitizeDocId(event.id, 'gt-wh');
  const path = `supplier_webhooks/${docId}`;
  try {
    const payload = stripUndefined({
      id: docId,
      receivedAt:
        clampStr(event.receivedAt || new Date().toISOString(), 64) || new Date().toISOString(),
      eventType: clampStr(event.eventType || 'TICKET_ISSUED', 120) || 'TICKET_ISSUED',
      mode: event.mode || 'sandbox_test',
      bookingId: clampStr(event.bookingId, 128),
      referenceNumber: clampStr(event.referenceNumber, 128),
      status:
        event.status === 'APPLIED' || event.status === 'IGNORED' || event.status === 'REJECTED'
          ? event.status
          : 'APPLIED',
      summary: clampStr(event.summary || 'Webhook processed', 1000) || 'Webhook processed',
      ticketPdfUrl: clampStr(event.ticketPdfUrl, 1000)
    });
    await setDoc(doc(db, 'supplier_webhooks', docId), payload);
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return false;
  }
}

export async function listSupplierWebhookEvents(
  maxRows = 30
): Promise<GlobalTixWebhookEventLog[]> {
  if (!auth.currentUser) return [];
  const path = 'supplier_webhooks';
  try {
    const q = query(
      collection(db, path),
      orderBy('receivedAt', 'desc'),
      limit(Math.max(1, Math.min(50, maxRows)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as GlobalTixWebhookEventLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
    return [];
  }
}

// ---------------------------------------------------------------------------
// 4. supplier_cert_runs
// ---------------------------------------------------------------------------
export async function saveSupplierCertificationRun(
  run: GlobalTixCertificationRun
): Promise<boolean> {
  if (!auth.currentUser) return false;
  const docId = sanitizeDocId(run.id, 'gt-cert');
  const path = `supplier_cert_runs/${docId}`;
  try {
    const steps = Array.isArray(run.steps)
      ? run.steps.slice(0, 12).map((step, idx) =>
          stripUndefined({
            stepId: step.stepId,
            order: clampNum(step.order || idx + 1, 1, 20, idx + 1),
            title: clampStr(step.title || 'Certification Step', 160) || 'Certification Step',
            endpoint: clampStr(step.endpoint || '/api', 240) || '/api',
            status:
              step.status === 'PASS' || step.status === 'FAIL' || step.status === 'SKIPPED'
                ? step.status
                : 'FAIL',
            durationMs: clampNum(step.durationMs, 0, 600000, 0),
            httpStatus:
              step.httpStatus !== undefined ? clampNum(step.httpStatus, 100, 599, 200) : undefined,
            summary: clampStr(step.summary || '', 500) || 'Completed',
            detail: clampStr(step.detail, 800)
          })
        )
      : [];

    const payload = stripUndefined({
      id: docId,
      mode: run.mode || 'sandbox_test',
      executedAt:
        clampStr(run.executedAt || new Date().toISOString(), 64) || new Date().toISOString(),
      executedBy: clampStr(run.executedBy || auth.currentUser?.email || undefined, 160),
      overallStatus:
        run.overallStatus === 'PASSED' ||
        run.overallStatus === 'PARTIAL' ||
        run.overallStatus === 'FAILED'
          ? run.overallStatus
          : 'PARTIAL',
      passedCount: clampNum(run.passedCount, 0, 20, 0),
      totalCount: clampNum(run.totalCount, 1, 20, Math.max(1, steps.length)),
      steps
    });
    await setDoc(doc(db, 'supplier_cert_runs', docId), payload);
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return false;
  }
}

export async function listSupplierCertificationRuns(
  maxRows = 15
): Promise<GlobalTixCertificationRun[]> {
  if (!auth.currentUser) return [];
  const path = 'supplier_cert_runs';
  try {
    const q = query(
      collection(db, path),
      orderBy('executedAt', 'desc'),
      limit(Math.max(1, Math.min(30, maxRows)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as GlobalTixCertificationRun);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
    return [];
  }
}

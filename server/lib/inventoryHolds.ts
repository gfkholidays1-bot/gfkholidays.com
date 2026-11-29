import crypto from 'crypto';
import type express from 'express';

export const HOLD_DURATION_MS = 5 * 60 * 1000; // 5 minutes authoritative checkout timer
export const HOLD_DURATION_SECONDS = Math.floor(HOLD_DURATION_MS / 1000);
const DEFAULT_OPEN_SLOT_CAPACITY = 12;
const MAX_QUANTITY_PER_HOLD = 50;
const KNOWN_CAPACITY_TTL_MS = 10 * 60 * 1000;
const COMMIT_LEDGER_TTL_MS = 24 * 60 * 60 * 1000; // Keep committed slot ledger for 24h to guard concurrent checkouts

export interface ActiveHoldRecord {
  holdId: string;
  holdTokenHash: string;
  resourceKey: string;
  itemId: string;
  itemTitle: string;
  date: string;
  timeSlot: string;
  optionName: string;
  allotmentId?: string;
  quantity: number;
  createdAt: number;
  createdAtNs: bigint;
  expiresAt: number;
}

export interface CommittedSlotRecord {
  bookingId: string;
  resourceKey: string;
  itemId: string;
  date: string;
  timeSlot: string;
  optionName: string;
  allotmentId?: string;
  quantity: number;
  commitSeq: number;
  committedAtMs: number;
  committedAtNs: bigint;
  source: 'checkout' | 'stripe' | 'supplier_api';
  holdId?: string;
}

export interface HoldBroadcastEvent {
  itemId: string;
  date: string;
  timeSlot: string;
  optionName: string;
  resourceKey: string;
  heldQty: number;
  committedQty: number;
  activeHolders: number;
  nextReleaseAt: number | null;
  serverNow: number;
}

export interface HoldValidationResult {
  valid: boolean;
  code?: 'HOLD_EXPIRED' | 'HOLD_INVALID';
  error?: string;
  hold?: ActiveHoldRecord;
  remainingSeconds?: number;
}

export interface AtomicCommitParams {
  bookingId: string;
  itemId: string;
  date: string;
  timeSlot?: string;
  optionName?: string;
  allotmentId?: string;
  quantity: number;
  reportedSpotsLeft?: number;
  holdId?: string;
  holdToken?: string;
  source: 'checkout' | 'stripe' | 'supplier_api';
  requireActiveHold?: boolean;
}

export interface AtomicCommitResult {
  ok: boolean;
  alreadyCommitted?: boolean;
  code?: 'PAYMENT_BOUNCED_RACE_CONFLICT' | 'HOLD_EXPIRED' | 'HOLD_INVALID' | 'VALIDATION_ERROR';
  error?: string;
  commitSeq?: number;
  committedAtMs?: number;
  committedAtNs?: string;
  resourceKey?: string;
  remainingAfterCommit?: number;
  conflictWinnerBookingId?: string;
  conflictWinnerAtMs?: number;
}

interface RegisterInventoryHoldOptions {
  getCollections: () => Record<string, { data: any[]; updatedAt: number }>;
  broadcastHoldUpdate?: (event: HoldBroadcastEvent) => void;
}

const holdsById = new Map<string, ActiveHoldRecord>();
const knownCapacityByResource = new Map<string, { capacity: number; updatedAt: number }>();
const commitsByBookingId = new Map<string, CommittedSlotRecord>();
const resourceLockTails = new Map<string, Promise<void>>();

let globalCommitSequence = 0;
let activeBroadcastHook: ((event: HoldBroadcastEvent) => void) | undefined;
let activeCollectionsGetter:
  | (() => Record<string, { data: any[]; updatedAt: number }>)
  | undefined;

function hashHoldToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function normalizeSlotSegment(value: unknown, fallback: string): string {
  const cleaned = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 120);
  return cleaned || fallback;
}

export function buildResourceKey(
  itemId: string,
  date: string,
  timeSlot?: string,
  optionName?: string
): string {
  const safeItem = normalizeSlotSegment(itemId, 'unknown');
  const safeDate = normalizeSlotSegment(date, 'open-date');
  const safeSlot = normalizeSlotSegment(timeSlot, 'standard');
  const safeOption = normalizeSlotSegment(optionName, 'default');
  return `${safeItem}::${safeDate}::${safeSlot}::${safeOption}`;
}

/**
 * Strict FIFO per-resource async mutex.
 * Guarantees that concurrent payment / Stripe / Supplier API requests arriving within the same
 * millisecond for the same ticket slot execute strictly one-at-a-time in exact arrival order.
 */
export async function runWithResourceLock<T>(
  resourceKey: string,
  task: () => Promise<T>
): Promise<T> {
  const key = resourceKey || 'global::default';
  const previous = resourceLockTails.get(key) || Promise.resolve();
  let releaseLock!: () => void;
  const current = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  const chained = previous.then(() => current);
  resourceLockTails.set(key, chained);

  await previous;
  try {
    return await task();
  } finally {
    releaseLock();
    if (resourceLockTails.get(key) === chained) {
      resourceLockTails.delete(key);
    }
  }
}

function summarizeCommittedForResource(resourceKey: string, excludeBookingId?: string) {
  const now = Date.now();
  let committedQty = 0;
  let latestWinner: CommittedSlotRecord | null = null;

  for (const commit of commitsByBookingId.values()) {
    if (now - commit.committedAtMs > COMMIT_LEDGER_TTL_MS) continue;
    if (commit.resourceKey !== resourceKey) continue;
    if (excludeBookingId && commit.bookingId === excludeBookingId) continue;
    committedQty += commit.quantity;
    if (!latestWinner || commit.commitSeq > latestWinner.commitSeq) {
      latestWinner = commit;
    }
  }

  return { committedQty, latestWinner };
}

function summarizeResource(
  resourceKey: string,
  excludeHoldId?: string,
  excludeBookingId?: string
) {
  const now = Date.now();
  let heldQty = 0;
  let activeHolders = 0;
  let nextReleaseAt: number | null = null;

  for (const hold of holdsById.values()) {
    if (hold.resourceKey !== resourceKey) continue;
    if (hold.expiresAt <= now) continue;
    if (excludeHoldId && hold.holdId === excludeHoldId) continue;
    heldQty += hold.quantity;
    activeHolders += 1;
    if (nextReleaseAt === null || hold.expiresAt < nextReleaseAt) {
      nextReleaseAt = hold.expiresAt;
    }
  }

  const { committedQty, latestWinner } = summarizeCommittedForResource(
    resourceKey,
    excludeBookingId
  );

  return {
    heldQty,
    committedQty,
    latestWinner,
    activeHolders,
    nextReleaseAt,
    nextReleaseInSeconds:
      nextReleaseAt !== null ? Math.max(0, Math.ceil((nextReleaseAt - now) / 1000)) : null
  };
}

function emitResourceUpdate(sample: {
  itemId: string;
  date: string;
  timeSlot: string;
  optionName: string;
  resourceKey: string;
}) {
  if (!activeBroadcastHook) return;
  const now = Date.now();
  const summary = summarizeResource(sample.resourceKey);
  activeBroadcastHook({
    itemId: sample.itemId,
    date: sample.date,
    timeSlot: sample.timeSlot,
    optionName: sample.optionName,
    resourceKey: sample.resourceKey,
    heldQty: summary.heldQty,
    committedQty: summary.committedQty,
    activeHolders: summary.activeHolders,
    nextReleaseAt: summary.nextReleaseAt,
    serverNow: now
  });
}

export function pruneExpiredHolds(): number {
  const now = Date.now();
  const changedResources = new Map<
    string,
    { itemId: string; date: string; timeSlot: string; optionName: string; resourceKey: string }
  >();
  let removed = 0;

  for (const [id, hold] of holdsById.entries()) {
    if (hold.expiresAt <= now) {
      holdsById.delete(id);
      removed += 1;
      if (!changedResources.has(hold.resourceKey)) {
        changedResources.set(hold.resourceKey, {
          itemId: hold.itemId,
          date: hold.date,
          timeSlot: hold.timeSlot,
          optionName: hold.optionName,
          resourceKey: hold.resourceKey
        });
      }
    }
  }

  for (const [key, entry] of knownCapacityByResource.entries()) {
    if (now - entry.updatedAt > KNOWN_CAPACITY_TTL_MS) {
      knownCapacityByResource.delete(key);
    }
  }

  for (const [bookingId, commit] of commitsByBookingId.entries()) {
    if (now - commit.committedAtMs > COMMIT_LEDGER_TTL_MS) {
      commitsByBookingId.delete(bookingId);
    }
  }

  for (const sample of changedResources.values()) {
    emitResourceUpdate(sample);
  }

  return removed;
}

function resolveBaseCapacity(
  params: {
    itemId: string;
    date: string;
    timeSlot: string;
    optionName: string;
    allotmentId?: string;
    reportedSpotsLeft?: number;
    resourceKey: string;
  },
  getCollections?: () => Record<string, { data: any[]; updatedAt: number }>
): { capacity: number; source: 'allotment' | 'supplier_live' | 'default_pool' } {
  const collections = getCollections ? getCollections() : {};
  const allotments = Array.isArray(collections.allotments?.data)
    ? collections.allotments.data
    : [];

  const matchesAllotmentProduct = (al: any) => {
    const alProdId = String(al?.itemId || al?.pkgId || '').trim();
    return Boolean(alProdId) && alProdId === params.itemId;
  };

  // 1. Authoritative contracted / manual allotment row (exact totalSlots - bookedSlots)
  if (params.allotmentId) {
    const exact = allotments.find((al: any) => String(al?.id || '') === params.allotmentId);
    if (exact) {
      const cap = Math.max(0, Number(exact.totalSlots || 0) - Number(exact.bookedSlots || 0));
      return { capacity: cap, source: 'allotment' };
    }
  }

  const dateAllotments = allotments.filter(
    (al: any) => matchesAllotmentProduct(al) && String(al?.date || '') === params.date
  );
  const normalizedTargetSlot = normalizeSlotSegment(params.timeSlot, 'standard');
  const matchedAllotment =
    dateAllotments.find(
      (al: any) =>
        !params.timeSlot ||
        normalizeSlotSegment(al?.timeSlot, 'standard') === normalizedTargetSlot
    ) ||
    (dateAllotments.length === 1 &&
    (normalizedTargetSlot === 'standard' || normalizedTargetSlot === 'standard admission slot')
      ? dateAllotments[0]
      : undefined);

  if (matchedAllotment) {
    const cap = Math.max(
      0,
      Number(matchedAllotment.totalSlots || 0) - Number(matchedAllotment.bookedSlots || 0)
    );
    return { capacity: cap, source: 'allotment' };
  }

  // 2. Live supplier availability (e.g. GlobalTix live spotsLeft)
  const rawReported = params.reportedSpotsLeft;
  if (typeof rawReported === 'number' && Number.isFinite(rawReported) && rawReported >= 0) {
    const clamped = Math.max(0, Math.min(500, Math.floor(rawReported)));
    const now = Date.now();
    knownCapacityByResource.set(params.resourceKey, { capacity: clamped, updatedAt: now });
    return { capacity: clamped, source: 'supplier_live' };
  }

  const cached = knownCapacityByResource.get(params.resourceKey);
  if (cached && Date.now() - cached.updatedAt < KNOWN_CAPACITY_TTL_MS) {
    return { capacity: cached.capacity, source: 'supplier_live' };
  }

  // 3. Product-level quota if configured, else safe default per-slot concurrency pool
  for (const colName of ['tickets', 'packages', 'hotels', 'transport']) {
    const list = collections[colName]?.data;
    if (!Array.isArray(list)) continue;
    const found = list.find(
      (item: any) =>
        String(item?.id || '') === params.itemId ||
        String(item?.supplierProductId || '') === params.itemId
    );
    if (found) {
      const configuredQuota = Number(found.dailyQuota ?? found.spotsLeft ?? found.maxSlots);
      if (Number.isFinite(configuredQuota) && configuredQuota > 0) {
        return {
          capacity: Math.max(1, Math.min(500, Math.floor(configuredQuota))),
          source: 'default_pool'
        };
      }
      break;
    }
  }

  return { capacity: DEFAULT_OPEN_SLOT_CAPACITY, source: 'default_pool' };
}

export function validateActiveHold(holdId: string, holdToken: string): HoldValidationResult {
  pruneExpiredHolds();
  const cleanId = String(holdId || '').trim();
  const cleanToken = String(holdToken || '').trim();
  if (!cleanId || !cleanToken) {
    return {
      valid: false,
      code: 'HOLD_INVALID',
      error: 'Missing ticket reservation hold credentials.'
    };
  }

  const record = holdsById.get(cleanId);
  if (!record) {
    return {
      valid: false,
      code: 'HOLD_EXPIRED',
      error:
        'Your 5-minute checkout timer expired and your session has been refreshed. Please reserve again to pay.'
    };
  }

  const providedHash = hashHoldToken(cleanToken);
  if (!timingSafeHexEqual(record.holdTokenHash, providedHash)) {
    return {
      valid: false,
      code: 'HOLD_INVALID',
      error: 'Reservation hold ownership could not be verified.'
    };
  }

  const now = Date.now();
  if (record.expiresAt <= now) {
    holdsById.delete(cleanId);
    emitResourceUpdate(record);
    return {
      valid: false,
      code: 'HOLD_EXPIRED',
      error:
        'Your 5-minute checkout timer expired and your session has been refreshed. Please reserve again to pay.'
    };
  }

  return {
    valid: true,
    hold: record,
    remainingSeconds: Math.max(0, Math.ceil((record.expiresAt - now) / 1000))
  };
}

/**
 * Synchronous, atomic first-come-first-served inventory commit.
 * Executed inside the single-threaded JS event loop turn with nanosecond monotonic timestamps
 * (`process.hrtime.bigint()`) so two simultaneous payments/API requests can NEVER claim the same slot:
 * whoever arrives first (even by 1 millisecond) wins; the second bounces immediately.
 */
export function commitInventorySlot(params: AtomicCommitParams): AtomicCommitResult {
  pruneExpiredHolds();
  const bookingId = String(params.bookingId || '').trim();
  const itemId = String(params.itemId || '').trim();
  const date = String(params.date || '').trim();
  const timeSlot = String(params.timeSlot || 'Standard Admission Slot').trim();
  const optionName = String(params.optionName || '').trim();
  const quantity = Math.floor(Number(params.quantity || 1));

  if (!bookingId || !itemId || !date || !Number.isFinite(quantity) || quantity < 1) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      error: 'Invalid booking commit parameters.'
    };
  }

  // Idempotent: if this exact bookingId already won the commit, succeed immediately without double-deducting
  const existingCommit = commitsByBookingId.get(bookingId);
  if (existingCommit) {
    return {
      ok: true,
      alreadyCommitted: true,
      commitSeq: existingCommit.commitSeq,
      committedAtMs: existingCommit.committedAtMs,
      committedAtNs: existingCommit.committedAtNs.toString(),
      resourceKey: existingCommit.resourceKey
    };
  }

  // Optional hold verification
  let matchedHold: ActiveHoldRecord | undefined;
  if (params.holdId && params.holdToken) {
    const check = validateActiveHold(params.holdId, params.holdToken);
    if (!check.valid || !check.hold) {
      if (params.requireActiveHold) {
        return {
          ok: false,
          code: check.code || 'HOLD_EXPIRED',
          error: check.error || 'Checkout timer expired before payment completed.'
        };
      }
    } else {
      matchedHold = check.hold;
    }
  } else if (params.requireActiveHold) {
    return {
      ok: false,
      code: 'HOLD_INVALID',
      error: 'Missing active reservation hold.'
    };
  }

  const effectiveItemId = matchedHold?.itemId || itemId;
  const effectiveDate = matchedHold?.date || date;
  const effectiveSlot = matchedHold?.timeSlot || timeSlot;
  const effectiveOption = matchedHold?.optionName || optionName;
  const effectiveAllotmentId = matchedHold?.allotmentId || params.allotmentId;
  const resourceKey =
    matchedHold?.resourceKey ||
    buildResourceKey(effectiveItemId, effectiveDate, effectiveSlot, effectiveOption);

  const { capacity: baseCapacity } = resolveBaseCapacity(
    {
      itemId: effectiveItemId,
      date: effectiveDate,
      timeSlot: effectiveSlot,
      optionName: effectiveOption,
      allotmentId: effectiveAllotmentId,
      reportedSpotsLeft: params.reportedSpotsLeft,
      resourceKey
    },
    activeCollectionsGetter
  );

  // Exclude caller's own hold so it doesn't count against itself, while counting ALL other holds + ALL prior commits
  const summary = summarizeResource(resourceKey, matchedHold?.holdId, bookingId);
  const availableRightNow = Math.max(0, baseCapacity - summary.committedQty - summary.heldQty);

  if (quantity > availableRightNow) {
    return {
      ok: false,
      code: 'PAYMENT_BOUNCED_RACE_CONFLICT',
      resourceKey,
      conflictWinnerBookingId: summary.latestWinner?.bookingId,
      conflictWinnerAtMs: summary.latestWinner?.committedAtMs,
      error:
        'This ticket slot was just confirmed by another customer moments earlier. Your payment attempt was safely bounced to prevent double booking.'
    };
  }

  // Atomic commit — winner locked with monotonic sequence + nanosecond timestamp
  const committedAtMs = Date.now();
  const committedAtNs = process.hrtime.bigint();
  globalCommitSequence += 1;

  if (matchedHold) {
    holdsById.delete(matchedHold.holdId);
  }

  const commitRecord: CommittedSlotRecord = {
    bookingId,
    resourceKey,
    itemId: effectiveItemId,
    date: effectiveDate,
    timeSlot: effectiveSlot,
    optionName: effectiveOption,
    allotmentId: effectiveAllotmentId,
    quantity,
    commitSeq: globalCommitSequence,
    committedAtMs,
    committedAtNs,
    source: params.source,
    holdId: matchedHold?.holdId
  };

  commitsByBookingId.set(bookingId, commitRecord);
  emitResourceUpdate({
    itemId: effectiveItemId,
    date: effectiveDate,
    timeSlot: effectiveSlot,
    optionName: effectiveOption,
    resourceKey
  });

  return {
    ok: true,
    alreadyCommitted: false,
    commitSeq: commitRecord.commitSeq,
    committedAtMs: commitRecord.committedAtMs,
    committedAtNs: commitRecord.committedAtNs.toString(),
    resourceKey,
    remainingAfterCommit: Math.max(0, availableRightNow - quantity)
  };
}

/**
 * Roll back an uncommitted/failed payment or failed supplier API issuance so capacity is restored immediately.
 */
export function rollbackInventoryCommit(bookingId: string): boolean {
  const cleanId = String(bookingId || '').trim();
  if (!cleanId) return false;
  const existing = commitsByBookingId.get(cleanId);
  if (!existing) return false;
  commitsByBookingId.delete(cleanId);
  emitResourceUpdate({
    itemId: existing.itemId,
    date: existing.date,
    timeSlot: existing.timeSlot,
    optionName: existing.optionName,
    resourceKey: existing.resourceKey
  });
  return true;
}

export function getCommitRecordForBooking(bookingId: string): CommittedSlotRecord | undefined {
  return commitsByBookingId.get(String(bookingId || '').trim());
}

let sweeperStarted = false;

export function registerInventoryHoldRoutes(
  app: express.Express,
  options: RegisterInventoryHoldOptions
) {
  activeBroadcastHook = options.broadcastHoldUpdate;
  activeCollectionsGetter = options.getCollections;

  if (!sweeperStarted) {
    sweeperStarted = true;
    const timer = setInterval(() => {
      pruneExpiredHolds();
    }, 5000);
    timer.unref?.();
  }

  // Public read-only live hold status for a specific product + date + timeSlot + option
  app.get('/api/holds/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    pruneExpiredHolds();

    const itemId = String(req.query.itemId || '').trim().slice(0, 120);
    const date = String(req.query.date || '').trim().slice(0, 32);
    const timeSlot = String(req.query.timeSlot || 'Standard Admission Slot').trim().slice(0, 120);
    const optionName = String(req.query.optionName || '').trim().slice(0, 120);
    const allotmentId = String(req.query.allotmentId || '').trim().slice(0, 120) || undefined;
    const rawReported = req.query.reportedSpotsLeft;
    const reportedSpotsLeft =
      rawReported !== undefined && String(rawReported).trim() !== ''
        ? Number(rawReported)
        : undefined;

    if (!itemId || !date) {
      return res.status(400).json({ ok: false, error: 'itemId and date are required.' });
    }

    // Only exclude caller's own hold if caller proves ownership via X-Hold-Token header
    let verifiedExcludeId: string | undefined;
    const requestedExcludeId = String(req.query.excludeHoldId || '').trim();
    const providedHoldToken = String(req.headers['x-hold-token'] || '').trim();
    if (requestedExcludeId && providedHoldToken) {
      const check = validateActiveHold(requestedExcludeId, providedHoldToken);
      if (check.valid && check.hold) {
        verifiedExcludeId = check.hold.holdId;
      }
    }

    const resourceKey = buildResourceKey(itemId, date, timeSlot, optionName);
    const { capacity: baseCapacity, source: capacitySource } = resolveBaseCapacity(
      {
        itemId,
        date,
        timeSlot,
        optionName,
        allotmentId,
        reportedSpotsLeft: Number.isFinite(reportedSpotsLeft) ? reportedSpotsLeft : undefined,
        resourceKey
      },
      options.getCollections
    );

    const summary = summarizeResource(resourceKey, verifiedExcludeId);
    const availableSpots = Math.max(0, baseCapacity - summary.committedQty - summary.heldQty);

    return res.json({
      ok: true,
      serverNow: Date.now(),
      resourceKey,
      baseCapacity,
      capacitySource,
      committedQty: summary.committedQty,
      heldByOthersQty: summary.heldQty,
      activeOtherHolders: summary.activeHolders,
      availableSpots,
      nextReleaseAt: summary.nextReleaseAt,
      nextReleaseInSeconds: summary.nextReleaseInSeconds,
      holdDurationSeconds: HOLD_DURATION_SECONDS
    });
  });

  // Acquire or atomically refresh a 5-minute reservation hold before entering checkout
  app.post('/api/holds/acquire', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    pruneExpiredHolds();

    const body = req.body || {};
    const itemId = String(body.itemId || '').trim().slice(0, 120);
    const itemTitle = String(body.itemTitle || 'Selected Travel Service').trim().slice(0, 180);
    const date = String(body.date || '').trim().slice(0, 32);
    const timeSlot = String(body.timeSlot || 'Standard Admission Slot').trim().slice(0, 120);
    const optionName = String(body.optionName || '').trim().slice(0, 120);
    const allotmentId = String(body.allotmentId || '').trim().slice(0, 120) || undefined;
    const quantity = Math.floor(Number(body.quantity || 1));
    const reportedSpotsLeft =
      body.reportedSpotsLeft !== undefined && body.reportedSpotsLeft !== null
        ? Number(body.reportedSpotsLeft)
        : undefined;
    const existingHoldId = String(body.existingHoldId || '').trim();
    const existingHoldToken = String(body.existingHoldToken || '').trim();

    if (!itemId || !date) {
      return res.status(400).json({ ok: false, error: 'itemId and travel date are required.' });
    }
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > MAX_QUANTITY_PER_HOLD) {
      return res.status(400).json({
        ok: false,
        error: `Quantity must be between 1 and ${MAX_QUANTITY_PER_HOLD}.`
      });
    }

    // If caller already owns an active hold, identify it so updating/re-acquiring doesn't self-block
    let ownedPreviousHold: ActiveHoldRecord | null = null;
    if (existingHoldId && existingHoldToken) {
      const check = validateActiveHold(existingHoldId, existingHoldToken);
      if (check.valid && check.hold) {
        ownedPreviousHold = check.hold;
      }
    }

    const resourceKey = buildResourceKey(itemId, date, timeSlot, optionName);
    const { capacity: baseCapacity, source: capacitySource } = resolveBaseCapacity(
      {
        itemId,
        date,
        timeSlot,
        optionName,
        allotmentId,
        reportedSpotsLeft: Number.isFinite(reportedSpotsLeft) ? reportedSpotsLeft : undefined,
        resourceKey
      },
      options.getCollections
    );

    const summary = summarizeResource(resourceKey, ownedPreviousHold?.holdId);
    const availableSpots = Math.max(0, baseCapacity - summary.committedQty - summary.heldQty);

    if (quantity > availableSpots) {
      return res.status(409).json({
        ok: false,
        code: 'INSUFFICIENT_HOLD_CAPACITY',
        error:
          availableSpots === 0
            ? 'This ticket slot is currently sold out or unavailable. Please choose another date or time slot.'
            : `Only ${availableSpots} ${
                availableSpots === 1 ? 'ticket is' : 'tickets are'
              } currently available for this slot.`,
        availableSpots,
        requestedQuantity: quantity,
        baseCapacity,
        committedQty: summary.committedQty,
        heldByOthersQty: summary.heldQty,
        activeOtherHolders: summary.activeHolders,
        nextReleaseAt: summary.nextReleaseAt,
        nextReleaseInSeconds: summary.nextReleaseInSeconds,
        serverNow: Date.now()
      });
    }

    // Release caller's previous hold on another slot (if switching slots) before saving new hold
    if (ownedPreviousHold) {
      holdsById.delete(ownedPreviousHold.holdId);
      if (ownedPreviousHold.resourceKey !== resourceKey) {
        emitResourceUpdate(ownedPreviousHold);
      }
    }

    const now = Date.now();
    const holdId = `hold_${crypto.randomBytes(12).toString('hex')}`;
    const holdToken = crypto.randomBytes(24).toString('hex');
    const record: ActiveHoldRecord = {
      holdId,
      holdTokenHash: hashHoldToken(holdToken),
      resourceKey,
      itemId,
      itemTitle,
      date,
      timeSlot,
      optionName,
      allotmentId,
      quantity,
      createdAt: now,
      createdAtNs: process.hrtime.bigint(),
      expiresAt: now + HOLD_DURATION_MS
    };

    holdsById.set(holdId, record);
    emitResourceUpdate(record);

    const afterSummary = summarizeResource(resourceKey, holdId);

    return res.json({
      ok: true,
      serverNow: now,
      hold: {
        holdId,
        holdToken,
        resourceKey,
        itemId,
        itemTitle,
        date,
        timeSlot,
        optionName,
        allotmentId,
        quantity,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        durationSeconds: HOLD_DURATION_SECONDS
      },
      availability: {
        baseCapacity,
        capacitySource,
        committedQty: afterSummary.committedQty,
        heldByOthersQty: afterSummary.heldQty,
        activeOtherHolders: afterSummary.activeHolders,
        availableSpotsAfterHold: Math.max(
          0,
          baseCapacity - afterSummary.committedQty - afterSummary.heldQty - quantity
        )
      }
    });
  });

  // Verify hold is still active prior to submitting payment/checkout
  app.post('/api/holds/verify', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { holdId, holdToken } = req.body || {};
    const check = validateActiveHold(String(holdId || ''), String(holdToken || ''));
    if (!check.valid || !check.hold) {
      return res.status(check.code === 'HOLD_EXPIRED' ? 410 : 400).json({
        ok: false,
        valid: false,
        code: check.code || 'HOLD_EXPIRED',
        error: check.error || 'Checkout timer expired.'
      });
    }
    return res.json({
      ok: true,
      valid: true,
      serverNow: Date.now(),
      expiresAt: check.hold.expiresAt,
      remainingSeconds: check.remainingSeconds
    });
  });

  // Atomically commit & clear temporary hold once booking/payment is confirmed (first-come-first-served)
  app.post('/api/holds/complete', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { holdId, holdToken, bookingId } = req.body || {};
    const check = validateActiveHold(String(holdId || ''), String(holdToken || ''));
    if (!check.valid || !check.hold) {
      return res.status(check.code === 'HOLD_EXPIRED' ? 410 : 400).json({
        ok: false,
        completed: false,
        code: check.code || 'HOLD_EXPIRED',
        error: check.error || 'Checkout timer expired before payment completed.'
      });
    }

    const record = check.hold;
    const effectiveBookingId = String(bookingId || `bk_${record.holdId}`).trim();
    const commitRes = commitInventorySlot({
      bookingId: effectiveBookingId,
      itemId: record.itemId,
      date: record.date,
      timeSlot: record.timeSlot,
      optionName: record.optionName,
      allotmentId: record.allotmentId,
      quantity: record.quantity,
      holdId: record.holdId,
      holdToken: String(holdToken || ''),
      source: 'checkout',
      requireActiveHold: true
    });

    if (!commitRes.ok) {
      const status =
        commitRes.code === 'PAYMENT_BOUNCED_RACE_CONFLICT'
          ? 409
          : commitRes.code === 'HOLD_EXPIRED'
          ? 410
          : 400;
      return res.status(status).json({
        ok: false,
        completed: false,
        bounced: commitRes.code === 'PAYMENT_BOUNCED_RACE_CONFLICT',
        code: commitRes.code,
        error: commitRes.error
      });
    }

    return res.json({
      ok: true,
      completed: true,
      holdId: record.holdId,
      commitSeq: commitRes.commitSeq,
      committedAtMs: commitRes.committedAtMs
    });
  });

  // Release hold immediately when traveler cancels or timer expires
  app.post('/api/holds/release', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    pruneExpiredHolds();
    const { holdId, holdToken } = req.body || {};
    const cleanId = String(holdId || '').trim();
    const cleanToken = String(holdToken || '').trim();
    if (!cleanId || !cleanToken) {
      return res.json({ ok: true, released: false });
    }

    const record = holdsById.get(cleanId);
    if (!record) {
      return res.json({ ok: true, released: false });
    }
    if (!timingSafeHexEqual(record.holdTokenHash, hashHoldToken(cleanToken))) {
      return res.status(403).json({
        ok: false,
        error: 'Not authorized to release this reservation hold.'
      });
    }

    holdsById.delete(cleanId);
    emitResourceUpdate(record);

    return res.json({
      ok: true,
      released: true,
      holdId: cleanId
    });
  });
}

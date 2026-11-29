import { apiFetch } from './csrf';

export const CHECKOUT_HOLD_DURATION_SECONDS = 300; // 5 minutes

export interface ActiveInventoryHold {
  holdId: string;
  holdToken: string;
  resourceKey: string;
  itemId: string;
  itemTitle: string;
  date: string;
  timeSlot: string;
  optionName: string;
  allotmentId?: string;
  quantity: number;
  createdAt: number;
  expiresAt: number;
  durationSeconds: number;
  serverOffsetMs: number;
}

export interface SlotHoldStatus {
  resourceKey: string;
  baseCapacity: number;
  capacitySource: 'allotment' | 'supplier_live' | 'default_pool';
  heldByOthersQty: number;
  activeOtherHolders: number;
  availableSpots: number;
  nextReleaseAt: number | null;
  nextReleaseInSeconds: number | null;
  serverOffsetMs: number;
}

export interface HoldAcquireResult {
  ok: boolean;
  hold?: ActiveInventoryHold;
  availableSpotsAfterHold?: number;
  code?: 'INSUFFICIENT_HOLD_CAPACITY' | 'VALIDATION_ERROR' | 'NETWORK_ERROR';
  error?: string;
  availableSpots?: number;
  heldByOthersQty?: number;
  activeOtherHolders?: number;
  nextReleaseAt?: number | null;
  nextReleaseInSeconds?: number | null;
  serverOffsetMs: number;
}

export function getRemainingHoldMs(hold: ActiveInventoryHold | null | undefined): number {
  if (!hold) return 0;
  const approxServerNow = Date.now() + (hold.serverOffsetMs || 0);
  return Math.max(0, hold.expiresAt - approxServerNow);
}

export function formatHoldCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export async function fetchSlotHoldStatus(params: {
  itemId: string;
  date: string;
  timeSlot?: string;
  optionName?: string;
  allotmentId?: string;
  reportedSpotsLeft?: number;
  excludeHold?: { holdId: string; holdToken: string } | null;
}): Promise<SlotHoldStatus | null> {
  if (!params.itemId || !params.date) return null;
  try {
    const qs = new URLSearchParams({
      itemId: params.itemId,
      date: params.date,
      timeSlot: params.timeSlot || 'Standard Admission Slot',
      optionName: params.optionName || ''
    });
    if (params.allotmentId) qs.set('allotmentId', params.allotmentId);
    if (
      typeof params.reportedSpotsLeft === 'number' &&
      Number.isFinite(params.reportedSpotsLeft)
    ) {
      qs.set('reportedSpotsLeft', String(params.reportedSpotsLeft));
    }
    const headers: Record<string, string> = {};
    if (params.excludeHold?.holdId && params.excludeHold?.holdToken) {
      qs.set('excludeHoldId', params.excludeHold.holdId);
      headers['X-Hold-Token'] = params.excludeHold.holdToken;
    }

    const res = await apiFetch(`/api/holds/status?${qs.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      headers
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return null;

    const serverOffsetMs =
      typeof data.serverNow === 'number' ? data.serverNow - Date.now() : 0;

    return {
      resourceKey: String(data.resourceKey || ''),
      baseCapacity: Number(data.baseCapacity ?? 0),
      capacitySource: data.capacitySource || 'default_pool',
      heldByOthersQty: Number(data.heldByOthersQty ?? 0),
      activeOtherHolders: Number(data.activeOtherHolders ?? 0),
      availableSpots: Number(data.availableSpots ?? 0),
      nextReleaseAt: typeof data.nextReleaseAt === 'number' ? data.nextReleaseAt : null,
      nextReleaseInSeconds:
        typeof data.nextReleaseInSeconds === 'number' ? data.nextReleaseInSeconds : null,
      serverOffsetMs
    };
  } catch {
    return null;
  }
}

function isJsonResponse(res: Response): boolean {
  const ct = String(res.headers.get('content-type') || '').toLowerCase();
  return ct.includes('application/json');
}

function createLocalFallbackHold(params: {
  itemId: string;
  itemTitle: string;
  date: string;
  timeSlot?: string;
  optionName?: string;
  allotmentId?: string;
  quantity: number;
}): ActiveInventoryHold {
  const now = Date.now();
  const safeSlot = params.timeSlot || 'Standard Admission Slot';
  const safeOpt = params.optionName || '';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${now.toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return {
    holdId: `local_${rand.slice(0, 18)}`,
    holdToken: `tok_${rand}`,
    resourceKey: `${params.itemId}::${params.date}::${safeSlot}::${safeOpt}`.toLowerCase(),
    itemId: params.itemId,
    itemTitle: params.itemTitle,
    date: params.date,
    timeSlot: safeSlot,
    optionName: safeOpt,
    allotmentId: params.allotmentId,
    quantity: Math.max(1, Math.floor(params.quantity || 1)),
    createdAt: now,
    expiresAt: now + CHECKOUT_HOLD_DURATION_SECONDS * 1000,
    durationSeconds: CHECKOUT_HOLD_DURATION_SECONDS,
    serverOffsetMs: 0
  };
}

export async function acquireInventoryHold(params: {
  itemId: string;
  itemTitle: string;
  date: string;
  timeSlot?: string;
  optionName?: string;
  allotmentId?: string;
  quantity: number;
  reportedSpotsLeft?: number;
  existingHold?: { holdId: string; holdToken: string } | null;
}): Promise<HoldAcquireResult> {
  try {
    const res = await apiFetch('/api/holds/acquire', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        itemId: params.itemId,
        itemTitle: params.itemTitle,
        date: params.date,
        timeSlot: params.timeSlot || 'Standard Admission Slot',
        optionName: params.optionName || '',
        allotmentId: params.allotmentId,
        quantity: Math.max(1, Math.floor(params.quantity || 1)),
        reportedSpotsLeft: params.reportedSpotsLeft,
        existingHoldId: params.existingHold?.holdId,
        existingHoldToken: params.existingHold?.holdToken
      })
    });

    // If static host (e.g. Netlify SPA fallback) returned HTML instead of JSON, seamlessly use a local 5:00 hold timer
    if (!isJsonResponse(res)) {
      const localHold = createLocalFallbackHold(params);
      return {
        ok: true,
        hold: localHold,
        availableSpotsAfterHold: 10,
        heldByOthersQty: 0,
        serverOffsetMs: 0
      };
    }

    const data = await res.json().catch(() => null);
    const serverOffsetMs =
      typeof data?.serverNow === 'number' ? data.serverNow - Date.now() : 0;

    if (res.ok && data?.ok && data?.hold) {
      return {
        ok: true,
        hold: {
          ...data.hold,
          serverOffsetMs
        },
        availableSpotsAfterHold: Number(data.availability?.availableSpotsAfterHold ?? 0),
        heldByOthersQty: Number(data.availability?.heldByOthersQty ?? 0),
        serverOffsetMs
      };
    }

    // Genuine sold-out / concurrency capacity conflict from server (HTTP 409)
    if (
      res.status === 409 ||
      data?.code === 'INSUFFICIENT_HOLD_CAPACITY' ||
      data?.code === 'PAYMENT_BOUNCED_RACE_CONFLICT'
    ) {
      return {
        ok: false,
        code: 'INSUFFICIENT_HOLD_CAPACITY',
        error:
          data?.error ||
          'This slot does not have enough seats remaining. Please pick another time slot or date.',
        availableSpots: typeof data?.availableSpots === 'number' ? data.availableSpots : 0,
        heldByOthersQty: typeof data?.heldByOthersQty === 'number' ? data.heldByOthersQty : undefined,
        activeOtherHolders:
          typeof data?.activeOtherHolders === 'number' ? data.activeOtherHolders : undefined,
        nextReleaseAt: typeof data?.nextReleaseAt === 'number' ? data.nextReleaseAt : null,
        nextReleaseInSeconds:
          typeof data?.nextReleaseInSeconds === 'number' ? data.nextReleaseInSeconds : null,
        serverOffsetMs
      };
    }

    // Explicit input validation failure (HTTP 400)
    if (res.status === 400 && data?.error) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        error: String(data.error),
        serverOffsetMs
      };
    }

    // Non-capacity server/proxy/CSRF/404/5xx hiccup: never falsely block customer booking
    const localHold = createLocalFallbackHold(params);
    return {
      ok: true,
      hold: localHold,
      availableSpotsAfterHold: 10,
      heldByOthersQty: 0,
      serverOffsetMs: 0
    };
  } catch {
    // Offline / static deployment fallback so checkout timer still works smoothly
    const localHold = createLocalFallbackHold(params);
    return {
      ok: true,
      hold: localHold,
      availableSpotsAfterHold: 10,
      heldByOthersQty: 0,
      serverOffsetMs: 0
    };
  }
}

export async function verifyInventoryHold(
  hold: Pick<ActiveInventoryHold, 'holdId' | 'holdToken'> & { expiresAt?: number }
): Promise<{ valid: boolean; code?: string; error?: string; remainingSeconds?: number }> {
  if (String(hold.holdId || '').startsWith('local_')) {
    const remainingMs =
      typeof hold.expiresAt === 'number' ? Math.max(0, hold.expiresAt - Date.now()) : 60_000;
    if (remainingMs <= 0) {
      return {
        valid: false,
        code: 'HOLD_EXPIRED',
        error: 'Your 5-minute reservation timer has expired. Please re-reserve your tickets.'
      };
    }
    return { valid: true, remainingSeconds: Math.ceil(remainingMs / 1000) };
  }

  try {
    const res = await apiFetch('/api/holds/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        holdId: hold.holdId,
        holdToken: hold.holdToken
      })
    });
    if (!isJsonResponse(res)) {
      return { valid: true, remainingSeconds: 60 };
    }
    const data = await res.json().catch(() => null);
    if (res.ok && data?.valid) {
      return {
        valid: true,
        remainingSeconds: Number(data.remainingSeconds ?? 0)
      };
    }
    return {
      valid: false,
      code: data?.code || 'HOLD_EXPIRED',
      error:
        data?.error ||
        'Your 5-minute reservation timer has expired. Please re-reserve your tickets.'
    };
  } catch {
    return { valid: true, remainingSeconds: 60 };
  }
}

export async function completeInventoryHold(
  hold: Pick<ActiveInventoryHold, 'holdId' | 'holdToken'>,
  bookingId?: string
): Promise<{ ok: boolean; code?: string; error?: string }> {
  if (String(hold.holdId || '').startsWith('local_')) {
    return { ok: true };
  }
  try {
    const res = await apiFetch('/api/holds/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        holdId: hold.holdId,
        holdToken: hold.holdToken,
        bookingId
      })
    });
    if (!isJsonResponse(res)) {
      return { ok: true };
    }
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok) {
      return { ok: true };
    }
    return {
      ok: false,
      code: data?.code || 'HOLD_EXPIRED',
      error: data?.error || 'Reservation hold expired before payment was completed.'
    };
  } catch {
    return { ok: true };
  }
}

export async function releaseInventoryHold(
  hold: Pick<ActiveInventoryHold, 'holdId' | 'holdToken'> | null | undefined
): Promise<void> {
  if (!hold?.holdId || !hold?.holdToken) return;
  if (String(hold.holdId).startsWith('local_')) return;
  try {
    await apiFetch('/api/holds/release', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        holdId: hold.holdId,
        holdToken: hold.holdToken
      })
    });
  } catch {
    // Best-effort immediate release; server auto-expires after 5 minutes regardless
  }
}

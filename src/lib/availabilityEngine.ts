import { Allotment } from '../types';
import { applyMarkupToLiveNetRate, getMergedSupplierConfig } from './supplierPricing';

type SupplierPricingConfig = ReturnType<typeof getMergedSupplierConfig>;

export interface LiveApiSlotInput {
  timeSlot: string;
  spotsLeft: number;
  available: boolean;
  wholesaleNetMyr: number;
  dynamicRateLabel?: string;
}

export type CalendarDayStatus = 'past' | 'available' | 'limited' | 'sold_out';

export interface CalendarDayInfo {
  dateStr: string;
  status: CalendarDayStatus;
  unitPriceMyr: number;
  remainingSpots: number | null; // null = open/standard pool
  hasManualAllotment: boolean;
  isWeekend: boolean;
}

export interface UnifiedTimeSlot {
  timeSlot: string;
  spotsLeft: number;
  available: boolean;
  unitPriceMyr: number;
  source: 'manual' | 'api' | 'hybrid' | 'standard';
  allotmentId?: string;
  wholesaleNetMyr?: number;
  dynamicRateLabel?: string;
}

export const LANGUAGE_OPTIONS = [
  { id: 'English', label: 'English' },
  { id: 'Malay', label: 'Bahasa Melayu' },
  { id: 'Mandarin', label: 'Mandarin (中文)' },
  { id: 'Tamil', label: 'Tamil (தமிழ்)' },
  { id: 'Hindi', label: 'Hindi (हिन्दी)' }
] as const;

export function getAllotmentProductId(al: Partial<Allotment> | any): string {
  return String(al?.itemId || al?.pkgId || '').trim();
}

export function getProductAllotments(allotments: Allotment[], productId?: string): Allotment[] {
  if (!productId || !Array.isArray(allotments)) return [];
  const target = String(productId).trim();
  return allotments.filter((al) => getAllotmentProductId(al) === target);
}

export function normalizeSlotKey(slot: string): string {
  return String(slot || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function formatIsoDateLocal(year: number, monthIndex0: number, day: number): string {
  const m = String(monthIndex0 + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

export function formatReadableDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDate;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });
}

export function formatShortDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDate;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

/**
 * Formats a compact currency label for narrow calendar cells (e.g. "₹2.1k", "RM120", "$28").
 */
export function formatCompactCalendarPrice(
  myrAmount: number,
  formatPrice: (myr: number) => string
): string {
  if (!Number.isFinite(myrAmount) || myrAmount <= 0) return 'Open';
  const formatted = formatPrice(myrAmount);
  // Extract symbol prefix and numeric portion
  const match = formatted.match(/^([^\d-]+)([\d,]+(?:\.\d+)?)$/);
  if (!match) return formatted;
  const symbol = match[1].trim();
  const num = Number(match[2].replace(/,/g, ''));
  if (!Number.isFinite(num)) return formatted;
  if (num >= 10000) {
    return `${symbol}${(num / 1000).toFixed(0)}k`;
  }
  if (num >= 1000) {
    const k = num / 1000;
    const rounded = Math.round(k * 10) / 10;
    return `${symbol}${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}k`;
  }
  return `${symbol}${Math.round(num)}`;
}

/**
 * Evaluates a single calendar date using BOTH Manual Allotments AND API/Product open inventory simultaneously.
 * - Dates with manual allotments where remaining === 0 -> RED ('sold_out')
 * - Dates with manual allotments where remaining in 1..4 -> AMBER/GREEN ('limited')
 * - Dates with manual allotments where remaining >= 5 -> GREEN ('available')
 * - Dates without explicit manual rows -> GREEN ('available') via Supplier API or open-date pool
 */
export function evaluateCalendarDay(
  dateStr: string,
  tomorrowStr: string,
  params: {
    productAllotments: Allotment[];
    baseAdultPriceMyr: number;
    requestedPax: number;
    isSupplierTicket: boolean;
    supplierDayClosed?: boolean;
  }
): CalendarDayInfo {
  const parts = dateStr.split('-').map(Number);
  const dt =
    parts.length === 3 ? new Date(parts[0], parts[1] - 1, parts[2]) : new Date(dateStr);
  const dow = dt.getDay();
  const isWeekend = dow === 0 || dow === 6;

  if (dateStr < tomorrowStr) {
    return {
      dateStr,
      status: 'past',
      unitPriceMyr: params.baseAdultPriceMyr,
      remainingSpots: 0,
      hasManualAllotment: false,
      isWeekend
    };
  }

  const dayAllotments = params.productAllotments.filter((al) => al.date === dateStr);
  const hasManualAllotment = dayAllotments.length > 0;

  if (params.supplierDayClosed && !hasManualAllotment) {
    return {
      dateStr,
      status: 'sold_out',
      unitPriceMyr: params.baseAdultPriceMyr,
      remainingSpots: 0,
      hasManualAllotment: false,
      isWeekend
    };
  }

  if (hasManualAllotment) {
    const totalRemaining = dayAllotments.reduce(
      (sum, al) => sum + Math.max(0, Number(al.totalSlots || 0) - Number(al.bookedSlots || 0)),
      0
    );
    const maxSingleSlotRemaining = dayAllotments.reduce(
      (max, al) =>
        Math.max(max, Math.max(0, Number(al.totalSlots || 0) - Number(al.bookedSlots || 0))),
      0
    );

    if (totalRemaining <= 0 || maxSingleSlotRemaining < Math.max(1, params.requestedPax)) {
      return {
        dateStr,
        status: 'sold_out',
        unitPriceMyr: params.baseAdultPriceMyr,
        remainingSpots: totalRemaining,
        hasManualAllotment: true,
        isWeekend
      };
    }

    return {
      dateStr,
      status: maxSingleSlotRemaining <= 4 ? 'limited' : 'available',
      unitPriceMyr: params.baseAdultPriceMyr,
      remainingSpots: totalRemaining,
      hasManualAllotment: true,
      isWeekend
    };
  }

  // Open-date / Supplier API live availability
  return {
    dateStr,
    status: 'available',
    unitPriceMyr: params.baseAdultPriceMyr,
    remainingSpots: null,
    hasManualAllotment: false,
    isWeekend
  };
}

/**
 * Merges Manual Allotments and Live Supplier API time slots simultaneously for a selected date.
 * - If both exist on the same timeSlot, merges them into a single 'hybrid' slot preserving allotmentId + live API net rate.
 * - Manual-only slots appear alongside API-only slots so Admin manual overrides work seamlessly with API feeds.
 * - When neither manual rows nor API slots exist for a date, generates clean standard entry time slots.
 */
export function buildUnifiedTimeSlots(params: {
  date: string;
  manualSlotsForDate: Allotment[];
  apiSlots: LiveApiSlotInput[];
  isSupplierTicket: boolean;
  apiAvailable: boolean;
  defaultUnitPriceMyr: number;
  requestedPax: number;
  product: any;
  userRole: 'guest' | 'customer' | 'agent' | 'admin';
  supplierCfg: SupplierPricingConfig;
  isHotel?: boolean;
  isTransport?: boolean;
}): UnifiedTimeSlot[] {
  const merged = new Map<string, UnifiedTimeSlot>();

  // 1. Add Live Supplier API slots first (if connected)
  if (params.isSupplierTicket && Array.isArray(params.apiSlots) && params.apiSlots.length > 0) {
    for (const s of params.apiSlots) {
      const key = normalizeSlotKey(s.timeSlot);
      if (!key) continue;
      const selling =
        s.wholesaleNetMyr > 0
          ? applyMarkupToLiveNetRate(
              s.wholesaleNetMyr,
              params.product,
              params.userRole,
              params.supplierCfg
            ).sellMyr
          : params.defaultUnitPriceMyr;
      const spots = Math.max(0, Number(s.spotsLeft || 0));
      merged.set(key, {
        timeSlot: s.timeSlot,
        spotsLeft: spots,
        available: Boolean(s.available) && spots >= Math.max(1, params.requestedPax),
        unitPriceMyr: selling,
        source: 'api',
        wholesaleNetMyr: s.wholesaleNetMyr,
        dynamicRateLabel: s.dynamicRateLabel
      });
    }
  }

  // 2. Overlay Manual Allotments simultaneously
  for (const al of params.manualSlotsForDate) {
    const label = String(al.timeSlot || 'Standard Entry').trim();
    const key = normalizeSlotKey(label);
    const manualRemaining = Math.max(0, Number(al.totalSlots || 0) - Number(al.bookedSlots || 0));
    const existing = merged.get(key);

    if (existing) {
      // Hybrid slot: manual allotment overrides/caps availability on this exact slot while retaining live pricing
      merged.set(key, {
        ...existing,
        source: 'hybrid',
        allotmentId: al.id,
        spotsLeft: manualRemaining,
        available: manualRemaining >= Math.max(1, params.requestedPax)
      });
    } else {
      merged.set(key, {
        timeSlot: label,
        spotsLeft: manualRemaining,
        available: manualRemaining >= Math.max(1, params.requestedPax),
        unitPriceMyr: params.defaultUnitPriceMyr,
        source: 'manual',
        allotmentId: al.id
      });
    }
  }

  if (merged.size > 0) {
    return Array.from(merged.values());
  }

  // If API explicitly reported date closed/sold out and no manual override exists
  if (params.isSupplierTicket && !params.apiAvailable) {
    return [];
  }

  // 3. Open-date / standard time slots (manual catalog items without per-date allotment restrictions)
  const defaults = params.isHotel
    ? ['03:00 PM Check-In']
    : params.isTransport
    ? ['08:00 AM', '10:00 AM', '01:00 PM', '04:00 PM', '07:00 PM']
    : ['09:30 AM', '11:00 AM', '01:00 PM', '03:30 PM'];

  return defaults.map((slotLabel) => ({
    timeSlot: slotLabel,
    spotsLeft: Number(params.product?.dailyQuota || params.product?.spotsLeft || 12) || 12,
    available: true,
    unitPriceMyr: params.defaultUnitPriceMyr,
    source: 'standard'
  }));
}

import {
  Booking,
  BookingAddonSelection,
  PaymentPlan,
  PricingBreakdown
} from '../types';

export interface HotelTierOption {
  id: '3-star' | '4-star' | '5-star';
  label: string;
  shortLabel: string;
  sampleHotels: string;
  nightlySupplementPerRoomMyr: number;
  highlights: string;
}

export interface TransportChoiceOption {
  id: 'shared_included' | 'private_sedan' | 'private_mpv' | 'private_van' | 'luxury_coach';
  label: string;
  capacityLabel: string;
  supplementMyr: number;
  highlights: string;
}

export const ORIGIN_COUNTRY_OPTIONS = [
  { id: 'India', label: 'India (DEL · BOM · BLR · MAA · HYD)', code: 'IN' },
  { id: 'Malaysia', label: 'Malaysia (Domestic / Local Resident)', code: 'MY' },
  { id: 'Singapore', label: 'Singapore (SIN · Changi / Causeway)', code: 'SG' },
  { id: 'UAE', label: 'United Arab Emirates (DXB · AUH)', code: 'AE' },
  { id: 'United Kingdom', label: 'United Kingdom (LHR · MAN)', code: 'GB' },
  { id: 'Australia', label: 'Australia (SYD · MEL · PER)', code: 'AU' },
  { id: 'United States', label: 'United States / International', code: 'US' }
];

export const HOTEL_TIER_OPTIONS: HotelTierOption[] = [
  {
    id: '3-star',
    label: '3-Star Comfort Boutique (Included)',
    shortLabel: '3-Star Standard',
    sampleHotels: 'Ibis Styles KL, Ramada Encore, Geo Hotel / Equivalent',
    nightlySupplementPerRoomMyr: 0,
    highlights: 'Daily buffet breakfast & central MRT/KLCC connectivity'
  },
  {
    id: '4-star',
    label: '4-Star Superior City & Resort',
    shortLabel: '4-Star Superior',
    sampleHotels: 'PARKROYAL Collection, Traders KLCC, Berjaya Resort / Equivalent',
    nightlySupplementPerRoomMyr: 140,
    highlights: 'Larger family rooms, pool deck access & late checkout request'
  },
  {
    id: '5-star',
    label: '5-Star Luxury Collection',
    shortLabel: '5-Star Luxury',
    sampleHotels: 'Shangri-La KL, Four Seasons, The Datai / St. Regis / Equivalent',
    nightlySupplementPerRoomMyr: 360,
    highlights: 'Executive club wing access, priority check-in & signature dining'
  }
];

export const TRANSPORT_CHOICE_OPTIONS: TransportChoiceOption[] = [
  {
    id: 'shared_included',
    label: 'Shared Coach Transfers & Sightseeing (Included)',
    capacityLabel: 'Standard SIC Group',
    supplementMyr: 0,
    highlights: 'Air-conditioned coach pickups on scheduled departure windows'
  },
  {
    id: 'private_sedan',
    label: 'Private KLIA Sedan & Sightseeing Chauffeur',
    capacityLabel: '1–3 Pax + 2 Suitcases',
    supplementMyr: 220,
    highlights: 'Dedicated driver from KLIA/hotel with flexible stopovers'
  },
  {
    id: 'private_mpv',
    label: 'Private Luxury MPV (Toyota Innova / Alphard)',
    capacityLabel: '4–5 Pax + 4 Suitcases',
    supplementMyr: 340,
    highlights: 'Spacious family cabin ideal for KL–Genting–Malacca routes'
  },
  {
    id: 'private_van',
    label: 'Private 7–10 Seater Executive Van',
    capacityLabel: '6–10 Pax + Luggage',
    supplementMyr: 490,
    highlights: 'High-roof commuter van with bottled water & airport meet-and-greet'
  },
  {
    id: 'luxury_coach',
    label: 'Private 13+ Seater Group Minibus',
    capacityLabel: '10–18 Pax Group',
    supplementMyr: 720,
    highlights: 'Full-day private tour marshal & group luggage compartment'
  }
];

export const PROMO_CODES_MAP: Record<
  string,
  { type: 'percent' | 'flat'; value: number; maxDiscountMyr?: number; label: string }
> = {
  MYTRULYASIA: {
    type: 'percent',
    value: 15,
    maxDiscountMyr: 350,
    label: '15% Off Malaysia Holiday (up to RM 350)'
  },
  DIRECTHOTEL: {
    type: 'percent',
    value: 10,
    maxDiscountMyr: 250,
    label: '10% Off Direct Stay & Package (up to RM 250)'
  },
  INSTANTQR: {
    type: 'flat',
    value: 30,
    label: 'RM 30 Instant Pass Savings'
  }
};

export interface PricingCalculationInput {
  baseAmountMyr: number;
  hotelUpgradeMyr?: number;
  addonsTotalMyr?: number;
  transportTotalMyr?: number;
  nights?: number;
  rooms?: number;
  originCountry?: string;
  isHotelStay?: boolean;
  promoCode?: string;
  paymentPlan?: PaymentPlan;
  paymentMethod?: 'stripe' | 'credit' | 'bank_transfer';
  includeTaxes?: boolean;
  includeGatewayFee?: boolean;
  stripeFeePercent?: number;
  stripeGrossUpEnabled?: boolean;
}

export function validatePromoCode(code?: string): {
  valid: boolean;
  normalizedCode: string;
  label?: string;
} {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode) {
    return { valid: false, normalizedCode: '' };
  }
  const matched = PROMO_CODES_MAP[normalizedCode];
  if (!matched) {
    return { valid: false, normalizedCode };
  }
  return { valid: true, normalizedCode, label: matched.label };
}

export function calculateTripPricing(input: PricingCalculationInput): PricingBreakdown {
  const baseAmountMyr = Math.max(0, Math.round(Number(input.baseAmountMyr) || 0));
  const hotelUpgradeMyr = Math.max(0, Math.round(Number(input.hotelUpgradeMyr) || 0));
  const addonsTotalMyr = Math.max(0, Math.round(Number(input.addonsTotalMyr) || 0));
  const transportTotalMyr = Math.max(0, Math.round(Number(input.transportTotalMyr) || 0));

  const subtotalMyr = baseAmountMyr + hotelUpgradeMyr + addonsTotalMyr + transportTotalMyr;

  const normalizedPromo = String(input.promoCode || '').trim().toUpperCase();
  const promoRule = normalizedPromo ? PROMO_CODES_MAP[normalizedPromo] : undefined;
  let discountAmountMyr = 0;
  if (promoRule && subtotalMyr > 0) {
    if (promoRule.type === 'percent') {
      const raw = Math.round((subtotalMyr * promoRule.value) / 100);
      discountAmountMyr = promoRule.maxDiscountMyr ? Math.min(raw, promoRule.maxDiscountMyr) : raw;
    } else {
      discountAmountMyr = Math.min(subtotalMyr, promoRule.value);
    }
  }

  const netSubtotalMyr = Math.max(0, subtotalMyr - discountAmountMyr);

  const nights = Math.max(0, Number(input.nights) || 0);
  const rooms = Math.max(1, Number(input.rooms) || 1);
  const originLower = String(input.originCountry || 'India').trim().toLowerCase();
  const isMalaysianResident = originLower === 'malaysia' || originLower === 'my';

  // Malaysian statutory taxes (all Stripe payments settle into GFK Holidays' Malaysian corporate account):
  // 1) Malaysia Tourism Tax: RM 10 per room per night applies only to non-Malaysian passport holders staying overnight
  const applyTaxes = input.includeTaxes !== false;
  const tourismTaxMyr =
    applyTaxes && !isMalaysianResident && (nights > 0 || input.isHotelStay)
      ? Math.max(0, Math.round(10 * rooms * Math.max(1, nights)))
      : 0;

  // 2) Malaysian SST / DMC Handling (6% flat regardless of customer payment card country)
  const sstAndFeesMyr = applyTaxes ? Math.max(0, Math.round(netSubtotalMyr * 0.06)) : 0;

  const preGatewayTotalMyr = Math.max(1, netSubtotalMyr + tourismTaxMyr + sstAndFeesMyr);

  // 3) Stripe-to-Malaysia Cross-Border Settlement & Processing Recovery (~8% total deducted before bank payout)
  // Applied only for Stripe online card payments; waived automatically for Bank Transfer / Agent B2B Wallet.
  const rawGatewayPct =
    input.stripeFeePercent !== undefined ? Number(input.stripeFeePercent) : 8;
  const stripeFeePercent = Number.isFinite(rawGatewayPct)
    ? Math.min(40, Math.max(0, rawGatewayPct))
    : 8;
  const shouldChargeGateway =
    input.includeGatewayFee !== undefined
      ? input.includeGatewayFee
      : input.paymentMethod !== 'bank_transfer' && input.paymentMethod !== 'credit';
  const grossUpEnabled = input.stripeGrossUpEnabled !== false;

  let stripeFeeMyr = 0;
  if (shouldChargeGateway && stripeFeePercent > 0) {
    const rate = stripeFeePercent / 100;
    if (grossUpEnabled && rate < 0.9) {
      stripeFeeMyr = Math.max(0, Math.round(preGatewayTotalMyr / (1 - rate) - preGatewayTotalMyr));
    } else {
      stripeFeeMyr = Math.max(0, Math.round(preGatewayTotalMyr * rate));
    }
  }

  const grandTotalMyr = preGatewayTotalMyr + stripeFeeMyr;

  const plan: PaymentPlan = input.paymentPlan || 'full';
  let depositPercent = 100;
  let payableNowMyr = grandTotalMyr;
  let balanceDueMyr = 0;

  if (plan === 'deposit_30') {
    depositPercent = 30;
    payableNowMyr = Math.max(1, Math.round(grandTotalMyr * 0.3));
    balanceDueMyr = Math.max(0, grandTotalMyr - payableNowMyr);
  } else if (plan === 'approved_arrangement') {
    depositPercent = 0;
    payableNowMyr = 0;
    balanceDueMyr = grandTotalMyr;
  }

  return {
    baseAmountMyr,
    hotelUpgradeMyr,
    addonsTotalMyr,
    transportTotalMyr,
    subtotalMyr,
    promoCode: promoRule ? normalizedPromo : undefined,
    discountAmountMyr,
    tourismTaxMyr,
    sstAndFeesMyr,
    preGatewayTotalMyr,
    stripeFeePercent: shouldChargeGateway ? stripeFeePercent : 0,
    stripeFeeMyr,
    grandTotalMyr,
    payableNowMyr,
    balanceDueMyr,
    depositPercent
  };
}

export function isHotelProduct(product: any): boolean {
  if (!product) return false;
  if (
    Array.isArray(product.ticketCategories) ||
    Array.isArray(product.packageOptions) ||
    Array.isArray(product.transferOptions)
  ) {
    return false;
  }
  const id = String(product.id || '');
  if (id.startsWith('ht-')) return true;
  if (String(product.productTypeCategory || '') === 'Hotel & Resort Stay') return true;
  if (
    Array.isArray(product.roomCategories) &&
    !id.startsWith('pkg-') &&
    !id.startsWith('tk-') &&
    !id.startsWith('tr-')
  ) {
    return true;
  }
  return false;
}

export function isCompletePackageProduct(product: any): boolean {
  if (!product) return false;
  if (
    Array.isArray(product.ticketCategories) ||
    Array.isArray(product.roomCategories) ||
    Array.isArray(product.transferOptions)
  ) {
    return false;
  }
  const typeCat = String(product.productTypeCategory || '');
  if (
    typeCat === 'Entry ticket' ||
    typeCat === 'City card' ||
    typeCat === 'Hop-on hop-off ticket' ||
    typeCat === 'Hotel & Resort Stay' ||
    typeCat === 'Private Transfer & Vehicle' ||
    typeCat === 'Transport experience'
  ) {
    return false;
  }
  if (Array.isArray(product.packageOptions)) return true;
  const id = String(product.id || '');
  if (id.startsWith('tk-') || id.startsWith('ht-') || id.startsWith('tr-')) return false;
  return id.startsWith('pkg-') || product.category === 'Packages';
}

export function hasProductTimingOrDuration(product: any): boolean {
  if (!product) return false;
  const timings = String(product.timings || '').trim();
  const addInfo = String(product.addInfo || '').trim();
  const durationDays = Number(product.duration_days || 0);
  return Boolean(timings.length > 0 || addInfo.length > 0 || durationDays > 0);
}

/**
 * Returns true when a product is actively linked to an automated live Supplier API (e.g. GlobalTix).
 * - API-connected products proceed directly to instant online payment (Stripe) & automated voucher issuance.
 * - Manual (non-API) products go through email & operator confirmation first (RM 0 charged upfront),
 *   then unlock Stripe / Bank Transfer payment once operations confirms availability.
 */
export function isSupplierApiConnected(product: any): boolean {
  if (!product) return false;
  return Boolean(
    String(product.supplierProvider || '').trim() &&
      String(product.supplierProductId || '').trim()
  );
}

/**
 * Determines whether a product must go through RM 0 email & availability verification
 * by GFK Ops Desk BEFORE charging customer payment:
 * - False when connected to a live Supplier API (direct Stripe checkout & automated issuance).
 * - True for manual catalog products (Hotels, Tickets, Packages, Transfers without live API)
 *   so requests are emailed & confirmed first before payment is collected.
 */
export function requiresAvailabilityCheckFirst(product: any): boolean {
  if (!product) return false;
  if (isSupplierApiConnected(product)) return false;
  return true;
}

export function isInstantVoucherProduct(product: any): boolean {
  if (!product) return false;
  return isSupplierApiConnected(product);
}

export function computeVoucherValidUntil(product: any, travelDate?: string, baseIsoDate?: string): string {
  const days = Math.max(0, Number(product?.validityDays) || 0);
  if (days > 0) {
    const start = baseIsoDate ? new Date(baseIsoDate) : new Date();
    if (!Number.isNaN(start.getTime())) {
      start.setDate(start.getDate() + days);
      return start.toISOString().split('T')[0];
    }
  }
  return travelDate || new Date().toISOString().split('T')[0];
}

export function computeStripeSettlementEta(paidIso?: string, waitDays = 30): string {
  const base = paidIso ? new Date(paidIso) : new Date();
  if (Number.isNaN(base.getTime())) {
    const d = new Date();
    d.setDate(d.getDate() + Math.max(1, waitDays));
    return d.toISOString().split('T')[0];
  }
  base.setDate(base.getDate() + Math.max(1, waitDays));
  return base.toISOString().split('T')[0];
}

export function getTicketPolicyBadge(product: any): {
  modeLabel: string;
  validityLabel: string;
  resaleLabel: string;
} {
  const apiConnected = isSupplierApiConnected(product);
  const days = Math.max(0, Number(product?.validityDays) || 0);
  const allowResale = Boolean(product?.allowResale);

  const modeLabel = apiConnected
    ? 'Instant API E-Voucher Upon Payment'
    : isHotelProduct(product)
    ? 'Email Confirmation First (RM 0 Now)'
    : 'Availability & Email Confirmation First (RM 0 Now)';

  const validityLabel =
    days > 0 ? `Valid ${days} Days Open Entry (Unused)` : 'Fixed Travel Date / Scheduled Slot';

  const resaleLabel = allowResale
    ? 'Transferable / Customer Resale Permitted Before Scan'
    : 'Non-Transferable · Strict No-Cancellation';

  return { modeLabel, validityLabel, resaleLabel };
}

export function estimateAddonMyrSum(addons: BookingAddonSelection[] = []): number {
  return addons.reduce((sum, a) => sum + (Number(a.totalMyr) || 0), 0);
}

const MY_BOOKING_IDS_KEY = 'gfk_my_booking_ids';

export function saveRecentBookingId(bookingId: string) {
  if (typeof window === 'undefined' || !bookingId) return;
  try {
    const raw = localStorage.getItem(MY_BOOKING_IDS_KEY);
    const prev: string[] = raw ? JSON.parse(raw) : [];
    const next = [bookingId, ...prev.filter((id) => id !== bookingId)].slice(0, 25);
    localStorage.setItem(MY_BOOKING_IDS_KEY, JSON.stringify(next));
  } catch (_e) {}
}

export function getRecentBookingIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(MY_BOOKING_IDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch (_e) {
    return [];
  }
}

function escapeHtmlText(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildVoucherHtmlDocument(params: {
  booking: Booking;
  productTitle: string;
  destination: string;
  itinerary?: Array<{ day: number; title: string; activities: string }>;
  instructions?: string;
  supportBookingEmail: string;
  supportFlightsEmail: string;
}): string {
  const { booking, productTitle, destination, itinerary = [], instructions, supportBookingEmail, supportFlightsEmail } = params;
  const cust = booking.customisations;
  const pricing = booking.pricingBreakdown;

  const statusText =
    booking.refundStatus === 'CREDIT_ISSUED'
      ? 'GFK TRAVEL CREDIT VOUCHER ISSUED'
      : booking.refundStatus === 'PENDING_STRIPE_SETTLEMENT'
      ? 'REFUND PENDING STRIPE SETTLEMENT CLEARANCE'
      : booking.operationsStatus === 'VOUCHER_ISSUED' || booking.status === 'CONFIRMED' || booking.status === 'PAID'
      ? 'CONFIRMED · OFFICIAL E-VOUCHER'
      : booking.status === 'CONFIRMED_AWAITING_PAYMENT'
      ? 'AVAILABILITY CONFIRMED · AWAITING PAYMENT'
      : booking.status === 'PENDING' && booking.paymentStatus === 'UNPAID'
      ? 'AVAILABILITY CHECK REQUESTED · RM 0 PAID YET'
      : 'BOOKING RECEIVED · PENDING OPS CONFIRMATION';

  const activitiesRows = (cust?.activities || [])
    .map(
      (act) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #e4e4e7;">${escapeHtmlText(act.name)} (${act.pax} pax)</td><td style="padding:8px 0;border-bottom:1px solid #e4e4e7;text-align:right;font-weight:700;">RM ${Number(act.totalMyr || 0).toLocaleString()}</td></tr>`
    )
    .join('');

  const itineraryBlocks = itinerary
    .map(
      (d) =>
        `<div style="margin-bottom:12px;padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;"><strong style="color:#065f46;">Day ${Number(d.day)}: ${escapeHtmlText(d.title)}</strong><p style="margin:6px 0 0;color:#475569;font-size:13px;line-height:1.5;">${escapeHtmlText(d.activities)}</p></div>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>GFK Holidays E-Voucher — ${escapeHtmlText(booking.id)}</title>
</head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f4f4f5;color:#18181b;padding:24px;margin:0;">
  <div style="max-width:760px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:20px;overflow:hidden;">
    <div style="background:#09090b;color:#ffffff;padding:28px 32px;display:flex;justify-content:space-between;align-items:center;">
      <div>
        <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#34d399;font-weight:800;">GFK HOLIDAYS SDN BHD · LICENSED MALAYSIA DMC</div>
        <h1 style="margin:6px 0 4px;font-size:24px;">Official Travel E-Voucher</h1>
        <div style="font-size:13px;color:#a1a1aa;">${escapeHtmlText(statusText)}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:11px;color:#a1a1aa;text-transform:uppercase;">Booking Ref</div>
        <div style="font-size:20px;font-weight:800;font-family:monospace;color:#ffffff;">${escapeHtmlText(booking.id)}</div>
        ${booking.supplierRef ? `<div style="font-size:11px;color:#34d399;margin-top:4px;">Supplier Ref: ${escapeHtmlText(booking.supplierRef)}</div>` : ''}
      </div>
    </div>

    <div style="padding:28px 32px;">
      <h2 style="margin:0 0 8px;font-size:20px;">${escapeHtmlText(productTitle)}</h2>
      <p style="margin:0 0 12px;color:#52525b;font-size:14px;">Destination: <strong>${escapeHtmlText(destination)}</strong> · Departure / Visit Date: <strong>${escapeHtmlText(booking.date)}</strong> (${escapeHtmlText(booking.timeSlot || 'Standard Schedule')})</p>

      <div style="margin:0 0 20px;padding:12px 14px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;font-size:12px;color:#064e3b;">
        <strong>Voucher Validity:</strong> ${booking.voucherValidUntil ? `Valid through ${escapeHtmlText(booking.voucherValidUntil)}` : `Fixed to ${escapeHtmlText(booking.date)}`}
        &nbsp;·&nbsp;
        <strong>Transfer / Resale:</strong> ${booking.allowResale ? 'Permitted to another guest while unused/unscanned' : 'Non-transferable · Locked to booking'}
        &nbsp;·&nbsp;
        <strong>Cancellation:</strong> Strictly Non-Refundable Once Paid
      </div>

      ${booking.travelCreditCode ? `<div style="margin:0 0 20px;padding:12px 14px;background:#eef2ff;border:1px solid #c7d2fe;border-radius:12px;font-size:12px;color:#312e81;"><strong>GFK Travel Credit Issued:</strong> Code <strong>${escapeHtmlText(booking.travelCreditCode)}</strong> (RM ${Number(booking.travelCreditAmountMyr || booking.total || 0).toLocaleString()} valid 180 days)</div>` : ''}

      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:20px;background:#fafafa;border-radius:12px;">
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid #e4e4e7;"><strong>Lead Traveler:</strong> ${escapeHtmlText(booking.client)}</td>
          <td style="padding:10px 14px;border-bottom:1px solid #e4e4e7;"><strong>Origin Country:</strong> ${escapeHtmlText(booking.originCountry || cust?.originCountry || 'India')}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid #e4e4e7;"><strong>Travelers:</strong> ${Number(booking.adults || 1)} Adult(s)${booking.children ? `, ${booking.children} Child(ren)` : ''}${booking.infants ? `, ${booking.infants} Infant(s)` : ''}</td>
          <td style="padding:10px 14px;border-bottom:1px solid #e4e4e7;"><strong>Contact:</strong> ${escapeHtmlText(booking.phone || '-')} · ${escapeHtmlText(booking.email || '-')}</td>
        </tr>
        ${cust?.hotelTierLabel ? `<tr><td style="padding:10px 14px;border-bottom:1px solid #e4e4e7;"><strong>Hotel Category:</strong> ${escapeHtmlText(cust.hotelTierLabel)}${cust.hotelName ? ` (${escapeHtmlText(cust.hotelName)})` : ''}</td><td style="padding:10px 14px;border-bottom:1px solid #e4e4e7;"><strong>Rooms / Nights:</strong> ${Number(cust.rooms || 1)} Room(s) × ${Number(cust.nights || 1)} Night(s)</td></tr>` : ''}
        ${cust?.transportName ? `<tr><td colspan="2" style="padding:10px 14px;border-bottom:1px solid #e4e4e7;"><strong>Transport Arrangement:</strong> ${escapeHtmlText(cust.transportName)}</td></tr>` : ''}
      </table>

      <h3 style="margin:0 0 10px;font-size:14px;text-transform:uppercase;color:#3f3f46;">Price &amp; Tax Summary (MYR)</h3>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:22px;">
        <tr><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;">Base Package / Service Fare</td><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;text-align:right;">RM ${Number(pricing?.baseAmountMyr ?? booking.total ?? 0).toLocaleString()}</td></tr>
        ${pricing?.hotelUpgradeMyr ? `<tr><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;">Hotel Category Upgrade</td><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;text-align:right;">RM ${Number(pricing.hotelUpgradeMyr).toLocaleString()}</td></tr>` : ''}
        ${activitiesRows}
        ${pricing?.transportTotalMyr ? `<tr><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;">Private Chauffeur / Vehicle Upgrade</td><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;text-align:right;">RM ${Number(pricing.transportTotalMyr).toLocaleString()}</td></tr>` : ''}
        ${pricing?.discountAmountMyr ? `<tr><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;color:#059669;">Promo Code (${escapeHtmlText(pricing.promoCode || '')})</td><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;text-align:right;color:#059669;">- RM ${Number(pricing.discountAmountMyr).toLocaleString()}</td></tr>` : ''}
        ${pricing?.tourismTaxMyr ? `<tr><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;">Malaysia Tourism Tax</td><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;text-align:right;">RM ${Number(pricing.tourismTaxMyr).toLocaleString()}</td></tr>` : ''}
        ${pricing?.sstAndFeesMyr ? `<tr><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;">SST &amp; Service Handling (6%)</td><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;text-align:right;">RM ${Number(pricing.sstAndFeesMyr).toLocaleString()}</td></tr>` : ''}
        ${pricing?.stripeFeeMyr ? `<tr><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;">Online Card, FX &amp; Payout Fee (${Number(pricing.stripeFeePercent || 8)}%)</td><td style="padding:6px 0;border-bottom:1px solid #e4e4e7;text-align:right;">RM ${Number(pricing.stripeFeeMyr).toLocaleString()}</td></tr>` : ''}
        <tr><td style="padding:10px 0;font-weight:800;font-size:15px;">Grand Total</td><td style="padding:10px 0;text-align:right;font-weight:800;font-size:15px;">RM ${Number(booking.total || 0).toLocaleString()}</td></tr>
        ${booking.balanceDueMyr && booking.balanceDueMyr > 0 ? `<tr><td style="padding:6px 0;color:#b45309;font-weight:700;">Balance Due Before Travel</td><td style="padding:6px 0;text-align:right;color:#b45309;font-weight:700;">RM ${Number(booking.balanceDueMyr).toLocaleString()}</td></tr>` : ''}
      </table>

      ${itineraryBlocks ? `<h3 style="margin:0 0 10px;font-size:14px;text-transform:uppercase;color:#3f3f46;">Day-by-Day Itinerary</h3>${itineraryBlocks}` : ''}
      ${instructions ? `<div style="margin-top:16px;padding:12px 14px;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;font-size:12px;color:#78350f;"><strong>Important Travel Instructions:</strong> ${escapeHtmlText(instructions)}</div>` : ''}

      <div style="margin-top:16px;padding:12px 14px;background:#fef2f2;border:1px solid #fecaca;border-radius:12px;font-size:11px;color:#7f1d1d;">
        <strong>GFK Holidays Policy:</strong> All paid bookings are strictly non-cancellable &amp; non-refundable. Any approved supplier exception refund settles via immediate 100% GFK Travel Credit or bank payout only after Stripe cross-border settlement clears into Malaysia (up to 30 days, less non-recoverable Stripe FX/gateway fees). Full terms at gfkholidays.com/terms.
      </div>

      <div style="margin-top:16px;padding:16px;background:#f4f4f5;border-radius:12px;font-size:12px;color:#3f3f46;">
        <strong>24/7 Malaysia Operations &amp; Support Desk</strong><br/>
        Kuala Lumpur HQ: 299a First Floor, Jalan Pudu, 55100 Kuala Lumpur · +60 18 941 3812 / +91 7888971303<br/>
        Bookings &amp; Payments: ${escapeHtmlText(supportBookingEmail)} · Flight Coordination: ${escapeHtmlText(supportFlightsEmail)}
      </div>
    </div>
  </div>
</body>
</html>`;
}

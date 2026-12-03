import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface ServerCouponRule {
  code: string;
  type: 'percent' | 'flat';
  value: number;
  maxDiscountMyr?: number;
  minSubtotalMyr: number;
  expiresAt: string; // ISO date
  maxGlobalUses: number;
  maxPerEmailUses: number;
  allowedCategories?: Array<'packages' | 'tickets' | 'hotels' | 'transport'>;
  label: string;
  active: boolean;
}

export const SERVER_COUPON_RULES: Record<string, ServerCouponRule> = {
  MYTRULYASIA: {
    code: 'MYTRULYASIA',
    type: 'percent',
    value: 15,
    maxDiscountMyr: 350,
    minSubtotalMyr: 150,
    expiresAt: '2027-12-31T23:59:59Z',
    maxGlobalUses: 1000,
    maxPerEmailUses: 3,
    label: '15% Off Malaysia Holiday (up to RM 350)',
    active: true
  },
  DIRECTHOTEL: {
    code: 'DIRECTHOTEL',
    type: 'percent',
    value: 10,
    maxDiscountMyr: 250,
    minSubtotalMyr: 120,
    expiresAt: '2027-12-31T23:59:59Z',
    maxGlobalUses: 1000,
    maxPerEmailUses: 3,
    allowedCategories: ['hotels', 'packages'],
    label: '10% Off Direct Stay & Package (up to RM 250)',
    active: true
  },
  INSTANTQR: {
    code: 'INSTANTQR',
    type: 'flat',
    value: 30,
    minSubtotalMyr: 80,
    expiresAt: '2027-12-31T23:59:59Z',
    maxGlobalUses: 2000,
    maxPerEmailUses: 5,
    allowedCategories: ['tickets', 'packages'],
    label: 'RM 30 Instant Pass Savings',
    active: true
  }
};

interface CouponRedemptionRecord {
  bookingId: string;
  email: string;
  discountMyr: number;
  redeemedAt: string;
}

interface CouponLedgerFile {
  redemptions: Record<string, CouponRedemptionRecord[]>;
}

let ledgerFilePath = path.join(process.cwd(), 'data', 'coupon-redemptions.json');
let couponMutexTail: Promise<void> = Promise.resolve();

export function configurePricingLedgerDir(dataDir: string): void {
  ledgerFilePath = path.join(dataDir, 'coupon-redemptions.json');
}

async function runWithCouponLock<T>(task: () => Promise<T> | T): Promise<T> {
  const prev = couponMutexTail;
  let release!: () => void;
  couponMutexTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await task();
  } finally {
    release();
  }
}

function readCouponLedger(): CouponLedgerFile {
  try {
    if (fs.existsSync(ledgerFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(ledgerFilePath, 'utf-8'));
      if (parsed && typeof parsed.redemptions === 'object') {
        return parsed;
      }
    }
  } catch {
    // Ignore malformed file
  }
  return { redemptions: {} };
}

function writeCouponLedger(ledger: CouponLedgerFile): void {
  try {
    const dir = path.dirname(ledgerFilePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(ledgerFilePath, JSON.stringify(ledger, null, 2), {
      encoding: 'utf-8',
      mode: 0o600
    });
  } catch {
    // Non-fatal
  }
}

export type CatalogCategory = 'packages' | 'tickets' | 'hotels' | 'transport';

export function detectProductCategory(itemId: string, product?: any): CatalogCategory {
  const id = String(itemId || product?.id || '').toLowerCase();
  if (id.startsWith('ht-') || Array.isArray(product?.roomCategories)) return 'hotels';
  if (id.startsWith('tr-') || (product && 'car' in product && 'mpv' in product)) return 'transport';
  if (id.startsWith('tk-') || Array.isArray(product?.ticketCategories)) return 'tickets';
  return 'packages';
}

export interface CouponValidationResult {
  valid: boolean;
  code: string;
  discountMyr: number;
  label?: string;
  error?: string;
}

export function evaluateCouponRule(params: {
  promoCode?: string;
  subtotalMyr: number;
  customerEmail?: string;
  productCategory?: CatalogCategory;
  bookingId?: string;
}): CouponValidationResult {
  const code = String(params.promoCode || '').trim().toUpperCase();
  if (!code) {
    return { valid: false, code: '', discountMyr: 0, error: 'Enter a promo code.' };
  }
  const rule = SERVER_COUPON_RULES[code];
  if (!rule || !rule.active) {
    return { valid: false, code, discountMyr: 0, error: 'Invalid or inactive promo code.' };
  }
  if (Date.now() > Date.parse(rule.expiresAt)) {
    return { valid: false, code, discountMyr: 0, error: 'This promo code has expired.' };
  }
  const subtotalMyr = Math.max(0, Math.round(Number(params.subtotalMyr) || 0));
  if (subtotalMyr < rule.minSubtotalMyr) {
    return {
      valid: false,
      code,
      discountMyr: 0,
      error: `Minimum booking subtotal of RM ${rule.minSubtotalMyr} is required for ${code}.`
    };
  }
  if (
    params.productCategory &&
    Array.isArray(rule.allowedCategories) &&
    !rule.allowedCategories.includes(params.productCategory)
  ) {
    return {
      valid: false,
      code,
      discountMyr: 0,
      error: `${code} is not eligible for this service category.`
    };
  }

  const ledger = readCouponLedger();
  const uses = Array.isArray(ledger.redemptions[code]) ? ledger.redemptions[code] : [];
  const existingForBooking = params.bookingId
    ? uses.find((u) => u.bookingId === params.bookingId)
    : undefined;

  if (!existingForBooking) {
    if (uses.length >= rule.maxGlobalUses) {
      return {
        valid: false,
        code,
        discountMyr: 0,
        error: `${code} has reached its maximum redemption limit.`
      };
    }
    const cleanEmail = String(params.customerEmail || '').trim().toLowerCase();
    if (cleanEmail) {
      const emailUses = uses.filter((u) => u.email === cleanEmail).length;
      if (emailUses >= rule.maxPerEmailUses) {
        return {
          valid: false,
          code,
          discountMyr: 0,
          error: `This email has already reached the usage limit for ${code}.`
        };
      }
    }
  }

  let discountMyr = 0;
  if (rule.type === 'percent') {
    const raw = Math.round((subtotalMyr * rule.value) / 100);
    discountMyr = rule.maxDiscountMyr ? Math.min(raw, rule.maxDiscountMyr) : raw;
  } else {
    discountMyr = Math.min(subtotalMyr, rule.value);
  }

  return {
    valid: true,
    code,
    discountMyr: Math.max(0, discountMyr),
    label: rule.label
  };
}

export async function redeemCouponAtomically(params: {
  promoCode: string;
  subtotalMyr: number;
  customerEmail?: string;
  productCategory?: CatalogCategory;
  bookingId: string;
}): Promise<CouponValidationResult> {
  return runWithCouponLock(() => {
    const evaluation = evaluateCouponRule(params);
    if (!evaluation.valid) return evaluation;

    const ledger = readCouponLedger();
    const list = Array.isArray(ledger.redemptions[evaluation.code])
      ? ledger.redemptions[evaluation.code]
      : [];
    const alreadyRedeemed = list.some((r) => r.bookingId === params.bookingId);
    if (!alreadyRedeemed) {
      list.push({
        bookingId: params.bookingId,
        email: String(params.customerEmail || '').trim().toLowerCase(),
        discountMyr: evaluation.discountMyr,
        redeemedAt: new Date().toISOString()
      });
      ledger.redemptions[evaluation.code] = list;
      writeCouponLedger(ledger);
    }
    return evaluation;
  });
}

const HOTEL_TIER_SUPPLEMENTS: Record<string, number> = {
  '3-star': 0,
  '4-star': 140,
  '5-star': 360
};

const TRANSPORT_UPGRADE_SUPPLEMENTS: Record<string, number> = {
  shared_included: 0,
  private_sedan: 220,
  private_mpv: 340,
  private_van: 490,
  luxury_coach: 720
};

export function findCatalogItem(
  collections: Record<string, { data: any[]; updatedAt: number }>,
  itemId: string
): { item: any; category: CatalogCategory } | null {
  const cleanId = String(itemId || '').trim();
  if (!cleanId) return null;
  const order: CatalogCategory[] = ['packages', 'tickets', 'hotels', 'transport'];
  for (const cat of order) {
    const list = collections[cat]?.data;
    if (!Array.isArray(list)) continue;
    const found = list.find((entry) => entry && String(entry.id) === cleanId);
    if (found) return { item: found, category: cat };
  }
  return null;
}

export interface AuthoritativePricingInput {
  collections: Record<string, { data: any[]; updatedAt: number }>;
  itemId: string;
  optionName?: string;
  adults?: number;
  children?: number;
  pax?: number;
  nights?: number;
  rooms?: number;
  originCountry?: string;
  hotelTierId?: string;
  transportChoiceId?: string;
  addonSelections?: Array<{ id?: string; name?: string; pax?: number; unitPriceMyr?: number }>;
  promoCode?: string;
  customerEmail?: string;
  bookingId?: string;
  paymentPlan?: 'full' | 'deposit_30' | 'approved_arrangement';
  paymentMethod?: 'stripe' | 'credit' | 'bank_transfer';
}

export interface AuthoritativePricingResult {
  found: boolean;
  category: CatalogCategory;
  title: string;
  baseAmountMyr: number;
  hotelUpgradeMyr: number;
  transportTotalMyr: number;
  addonsTotalMyr: number;
  subtotalMyr: number;
  promoCode?: string;
  discountAmountMyr: number;
  tourismTaxMyr: number;
  sstAndFeesMyr: number;
  preGatewayTotalMyr: number;
  stripeFeePercent: number;
  stripeFeeMyr: number;
  grandTotalMyr: number;
  payableNowMyr: number;
  balanceDueMyr: number;
  depositPercent: number;
  couponError?: string;
}

/**
 * Computes authoritative trip pricing strictly on the server from the trusted CMS catalog,
 * settings, statutory Malaysian taxes, and validated promo rules.
 */
export function computeAuthoritativeTripPricing(
  input: AuthoritativePricingInput
): AuthoritativePricingResult | null {
  const matched = findCatalogItem(input.collections, input.itemId);
  if (!matched) return null;

  const { item, category } = matched;
  const globalSettings = Array.isArray(input.collections.settings?.data)
    ? input.collections.settings.data[0] || {}
    : {};

  const adults = Math.max(1, Math.min(50, Math.floor(Number(input.adults ?? input.pax) || 1)));
  const children = Math.max(0, Math.min(50, Math.floor(Number(input.children) || 0)));
  const totalPayingPax = Math.max(1, adults + children);
  const nights = Math.max(
    0,
    Math.min(60, Math.floor(Number(input.nights) || (category === 'hotels' ? 1 : Number(item.duration_days) > 1 ? Number(item.duration_days) - 1 : 0)))
  );
  const rooms = Math.max(1, Math.min(20, Math.floor(Number(input.rooms) || Math.ceil((adults + children * 0.5) / 2))));
  const cleanOption = String(input.optionName || '').trim().toLowerCase();

  let baseAmountMyr = 0;

  if (category === 'tickets') {
    const categories = Array.isArray(item.ticketCategories) ? item.ticketCategories : [];
    const matchedOpt = cleanOption
      ? categories.find((c: any) => String(c?.name || '').trim().toLowerCase() === cleanOption) ||
        categories.find((c: any) => cleanOption.includes(String(c?.name || '').trim().toLowerCase()))
      : categories[0];
    const positiveCatPrices = categories.map((c: any) => Number(c?.price) || 0).filter((n: number) => n > 0);
    const fallbackAdult =
      Number(item.price) > 0
        ? Number(item.price)
        : positiveCatPrices.length > 0
        ? Math.min(...positiveCatPrices)
        : 1;
    const adultUnit = Math.max(1, Number(matchedOpt?.price ?? fallbackAdult) || 1);
    const childUnit =
      matchedOpt?.childPrice !== undefined && Number(matchedOpt.childPrice) >= 0
        ? Number(matchedOpt.childPrice)
        : item.childPrice !== undefined && Number(item.childPrice) >= 0
        ? Number(item.childPrice)
        : Math.round(adultUnit * 0.75);
    baseAmountMyr = Math.round(adults * adultUnit + children * childUnit);
  } else if (category === 'hotels') {
    const roomsList = Array.isArray(item.roomCategories) ? item.roomCategories : [];
    const matchedRoom = cleanOption
      ? roomsList.find((r: any) => String(r?.name || '').trim().toLowerCase() === cleanOption) ||
        roomsList.find((r: any) => cleanOption.startsWith(String(r?.name || '').trim().toLowerCase()))
      : roomsList[0];
    const positiveRoomPrices = roomsList.map((r: any) => Number(r?.price) || 0).filter((n: number) => n > 0);
    const fallbackRate =
      Number(item.price) > 0
        ? Number(item.price)
        : positiveRoomPrices.length > 0
        ? Math.min(...positiveRoomPrices)
        : 1;
    const nightlyRate = Math.max(1, Number(matchedRoom?.price ?? fallbackRate) || 1);
    const childSupp =
      matchedRoom?.childPrice !== undefined && Number(matchedRoom.childPrice) > 0
        ? Number(matchedRoom.childPrice)
        : 0;
    baseAmountMyr = Math.round(
      nightlyRate * Math.max(1, nights) * rooms +
        (childSupp > 0 ? childSupp * children * Math.max(1, nights) : 0)
    );
  } else if (category === 'transport') {
    const trOptions = Array.isArray(item.transferOptions) ? item.transferOptions : [];
    const matchedTrOpt =
      trOptions.length > 0
        ? (cleanOption
            ? trOptions.find((o: any) => String(o?.name || '').trim().toLowerCase() === cleanOption) ||
              trOptions.find((o: any) => cleanOption.includes(String(o?.name || '').trim().toLowerCase()))
            : undefined) || trOptions[0]
        : undefined;
    if (matchedTrOpt && Number(matchedTrOpt.price) > 0) {
      const adultUnit = Math.max(1, Number(matchedTrOpt.price) || 1);
      const childUnit =
        matchedTrOpt.childPrice !== undefined && Number(matchedTrOpt.childPrice) > 0
          ? Number(matchedTrOpt.childPrice)
          : 0;
      baseAmountMyr =
        childUnit > 0
          ? Math.round(adults * adultUnit + children * childUnit)
          : Math.round(adultUnit);
    } else {
      const vehiclePrices: Record<string, number> = {
        car: Number(item.car) || 0,
        sedan: Number(item.car) || 0,
        mpv: Number(item.mpv) || 0,
        van7: Number(item.van7) || 0,
        van13: Number(item.van13) || 0,
        van: Number(item.van7) || Number(item.van13) || Number(item.van) || 0,
        bus: Number(item.bus) || 0,
        coach: Number(item.bus) || 0
      };
      let unitVehicle =
        Number(item.car) || Number(item.mpv) || Number(item.van7) || Number(item.van13) || Number(item.van) || 100;
      for (const [key, price] of Object.entries(vehiclePrices)) {
        if (price > 0 && cleanOption.includes(key)) {
          unitVehicle = price;
          break;
        }
      }
      baseAmountMyr = Math.round(unitVehicle);
    }
  } else {
    // Packages
    const options = Array.isArray(item.packageOptions) && item.packageOptions.length > 0
      ? item.packageOptions
      : Array.isArray(item.options)
      ? item.options
      : [];
    const matchedOpt = cleanOption
      ? options.find((o: any) => String(o?.name || '').trim().toLowerCase() === cleanOption) ||
        options.find((o: any) => cleanOption.includes(String(o?.name || '').trim().toLowerCase()))
      : options[0];
    const positivePkgPrices = options.map((o: any) => Number(o?.price) || 0).filter((n: number) => n > 0);
    const fallbackAdult =
      Number(item.base_price ?? item.price) > 0
        ? Number(item.base_price ?? item.price)
        : positivePkgPrices.length > 0
        ? Math.min(...positivePkgPrices)
        : 1;
    const adultUnit = Math.max(1, Number(matchedOpt?.price ?? fallbackAdult) || 1);
    const childUnit =
      matchedOpt?.childPrice !== undefined && Number(matchedOpt.childPrice) >= 0
        ? Number(matchedOpt.childPrice)
        : item.childPrice !== undefined && Number(item.childPrice) >= 0
        ? Number(item.childPrice)
        : Math.round(adultUnit * 0.75);
    baseAmountMyr = Math.round(adults * adultUnit + children * childUnit);
  }

  // Server-validated upgrades
  const hotelUpgradeRate =
    category === 'packages' && input.hotelTierId
      ? HOTEL_TIER_SUPPLEMENTS[String(input.hotelTierId)] || 0
      : 0;
  const hotelUpgradeMyr = Math.round(hotelUpgradeRate * Math.max(1, nights || 1) * rooms);

  const transportTotalMyr =
    category === 'packages' && input.transportChoiceId
      ? TRANSPORT_UPGRADE_SUPPLEMENTS[String(input.transportChoiceId)] || 0
      : 0;

  // Validate add-on activities against catalog tickets so clients cannot submit negative prices
  let addonsTotalMyr = 0;
  if (Array.isArray(input.addonSelections) && input.addonSelections.length > 0) {
    const ticketsList = Array.isArray(input.collections.tickets?.data)
      ? input.collections.tickets.data
      : [];
    for (const sel of input.addonSelections.slice(0, 15)) {
      const selPax = Math.max(1, Math.min(50, Math.floor(Number(sel?.pax) || totalPayingPax)));
      const catalogAddon = ticketsList.find(
        (t: any) =>
          (sel?.id && String(t?.id) === String(sel.id)) ||
          (sel?.name && String(t?.name || '').toLowerCase() === String(sel.name).toLowerCase())
      );
      const unitPrice = catalogAddon
        ? Math.max(0, Number(catalogAddon.price) || 0)
        : Math.max(0, Math.round(Number(sel?.unitPriceMyr) || 0));
      addonsTotalMyr += Math.round(unitPrice * selPax);
    }
  }

  const subtotalMyr = baseAmountMyr + hotelUpgradeMyr + transportTotalMyr + addonsTotalMyr;

  // Server-validated coupon
  let discountAmountMyr = 0;
  let validPromoCode: string | undefined;
  let couponError: string | undefined;
  if (input.promoCode && String(input.promoCode).trim()) {
    const evalRes = evaluateCouponRule({
      promoCode: input.promoCode,
      subtotalMyr,
      customerEmail: input.customerEmail,
      productCategory: category,
      bookingId: input.bookingId
    });
    if (evalRes.valid) {
      discountAmountMyr = evalRes.discountMyr;
      validPromoCode = evalRes.code;
    } else {
      couponError = evalRes.error;
    }
  }

  const netSubtotalMyr = Math.max(0, subtotalMyr - discountAmountMyr);
  const originLower = String(input.originCountry || 'India').trim().toLowerCase();
  const isMalaysianResident = originLower === 'malaysia' || originLower === 'my';

  const tourismTaxMyr =
    !isMalaysianResident && (nights > 0 || category === 'hotels')
      ? Math.max(0, Math.round(10 * rooms * Math.max(1, nights)))
      : 0;
  const sstAndFeesMyr = Math.max(0, Math.round(netSubtotalMyr * 0.06));
  const preGatewayTotalMyr = Math.max(1, netSubtotalMyr + tourismTaxMyr + sstAndFeesMyr);

  const rawGatewayPct =
    globalSettings.stripeFeePercent !== undefined ? Number(globalSettings.stripeFeePercent) : 8;
  const stripeFeePercent = Number.isFinite(rawGatewayPct)
    ? Math.min(40, Math.max(0, rawGatewayPct))
    : 8;
  const paymentMethod = input.paymentMethod || 'stripe';
  const shouldChargeGateway = paymentMethod === 'stripe';
  const grossUpEnabled = globalSettings.stripeGrossUpEnabled !== false;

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

  // 30% Deposit strictly allowed ONLY on complete holiday packages
  const requestedPlan = input.paymentPlan || 'full';
  const effectivePlan =
    requestedPlan === 'deposit_30' && category === 'packages' && paymentMethod === 'stripe'
      ? 'deposit_30'
      : paymentMethod === 'bank_transfer'
      ? 'approved_arrangement'
      : 'full';

  let depositPercent = 100;
  let payableNowMyr = grandTotalMyr;
  let balanceDueMyr = 0;
  if (effectivePlan === 'deposit_30') {
    depositPercent = 30;
    payableNowMyr = Math.max(1, Math.round(grandTotalMyr * 0.3));
    balanceDueMyr = Math.max(0, grandTotalMyr - payableNowMyr);
  } else if (effectivePlan === 'approved_arrangement') {
    depositPercent = 0;
    payableNowMyr = 0;
    balanceDueMyr = grandTotalMyr;
  }

  return {
    found: true,
    category,
    title: String(item.title || item.name || 'GFK Holidays Malaysia Service'),
    baseAmountMyr,
    hotelUpgradeMyr,
    transportTotalMyr,
    addonsTotalMyr,
    subtotalMyr,
    promoCode: validPromoCode,
    discountAmountMyr,
    tourismTaxMyr,
    sstAndFeesMyr,
    preGatewayTotalMyr,
    stripeFeePercent: shouldChargeGateway ? stripeFeePercent : 0,
    stripeFeeMyr,
    grandTotalMyr,
    payableNowMyr,
    balanceDueMyr,
    depositPercent,
    couponError
  };
}

// ---------------------------------------------------------------------------
// Signed Booking Access & Cancel Tokens (prevents IDOR on e-tickets & cancel-release)
// ---------------------------------------------------------------------------
const BOOKING_TOKEN_SECRET: Buffer = process.env.ADMIN_SESSION_SECRET
  ? crypto.createHash('sha256').update(`booking-access:${process.env.ADMIN_SESSION_SECRET}`).digest()
  : crypto.randomBytes(32);

export function signBookingAccessToken(bookingId: string, email: string): string {
  const exp = Date.now() + 24 * 60 * 60 * 1000; // 24 hours
  const payload = Buffer.from(
    JSON.stringify({
      bid: String(bookingId).trim().toUpperCase(),
      em: String(email || '').trim().toLowerCase(),
      exp,
      typ: 'receipt'
    }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', BOOKING_TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyBookingAccessToken(
  token: string,
  expectedBookingId: string
): { valid: boolean; email?: string } {
  try {
    const parts = String(token || '').trim().split('.');
    if (parts.length !== 2) return { valid: false };
    const [payload, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', BOOKING_TOKEN_SECRET)
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false };
    }
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (
      !parsed ||
      parsed.typ !== 'receipt' ||
      !parsed.exp ||
      parsed.exp <= Date.now() ||
      parsed.bid !== String(expectedBookingId || '').trim().toUpperCase()
    ) {
      return { valid: false };
    }
    return { valid: true, email: String(parsed.em || '') };
  } catch {
    return { valid: false };
  }
}

export function signBookingCancelToken(bookingId: string): string {
  const exp = Date.now() + 2 * 60 * 60 * 1000; // 2 hours
  const payload = Buffer.from(
    JSON.stringify({
      bid: String(bookingId).trim(),
      exp,
      typ: 'cancel'
    }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', BOOKING_TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyBookingCancelToken(token: string, expectedBookingId: string): boolean {
  try {
    const parts = String(token || '').trim().split('.');
    if (parts.length !== 2) return false;
    const [payload, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', BOOKING_TOKEN_SECRET)
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Boolean(
      parsed &&
        parsed.typ === 'cancel' &&
        parsed.exp > Date.now() &&
        parsed.bid === String(expectedBookingId || '').trim()
    );
  } catch {
    return false;
  }
}

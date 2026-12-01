import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Agent,
  Booking,
  BookingCustomisations,
  GlobalSettings,
  PaymentPlan,
  PricingBreakdown,
  SupplierQuestionAnswer,
  SupplierQuestionField
} from '../types';
import {
  useCurrencyRate,
  SupportedCurrency,
  CURRENCY_ORDER,
  SUPPORTED_CURRENCIES
} from '../lib/currency';
import {
  calculateTripPricing,
  getTicketPolicyBadge,
  isCompletePackageProduct,
  isHotelProduct,
  isInstantVoucherProduct,
  requiresAvailabilityCheckFirst,
  validatePromoCode
} from '../lib/pricing';
import { getGfkUniversalTermsSections } from '../lib/legalTerms';
import { downloadInvoicePdf, formatMyr, resolveInvoiceModel } from '../lib/invoicePdf';
import { apiFetch } from '../lib/csrf';
import { OfficialVoucherCard } from './TripVoucherCenter';
import {
  ShieldCheck,
  CheckCircle,
  ArrowLeft,
  CreditCard,
  Tag,
  FileText,
  X,
  ExternalLink,
  ChevronDown,
  QrCode,
  Clock,
  RefreshCw,
  XCircle,
  Lock,
  AlertTriangle
} from 'lucide-react';
import {
  ActiveInventoryHold,
  CHECKOUT_HOLD_DURATION_SECONDS,
  acquireInventoryHold,
  formatHoldCountdown,
  getRemainingHoldMs,
  releaseInventoryHold
} from '../lib/inventoryHold';

export interface StripeCheckoutMeta {
  currency: SupportedCurrency;
  xeRate: number;
  chargedAmount: number;
  chargedAmountInr: number;
  paymentPlan: PaymentPlan;
  pricingBreakdown: PricingBreakdown;
  arrangementNote?: string;
  customisations?: BookingCustomisations;
  adults?: number;
  children?: number;
  infants?: number;
  originCountry?: string;
  durationDays?: number;
  optionName?: string;
  isHotelAvailabilityRequest?: boolean;
  isAvailabilityInquiry?: boolean;
  supplierQuestionAnswers?: SupplierQuestionAnswer[];
  activeHold?: ActiveInventoryHold | null;
}

interface CheckoutFormProps {
  product: any;
  pax: number;
  adults?: number;
  children?: number;
  infants?: number;
  originCountry?: string;
  durationDays?: number;
  date: string;
  timeSlot?: string;
  optionName?: string;
  displayPrice: number;
  total: number;
  commission: number;
  customisations?: BookingCustomisations;
  pricingBreakdown?: PricingBreakdown;
  userRole: 'guest' | 'customer' | 'agent' | 'admin';
  currentUser: Agent | null;
  bookingEmail?: string;
  flightsEmail?: string;
  assignedDeskEmail?: string;
  serviceHierarchyLabel?: string;
  bankAccountName?: string;
  bankPartner?: string;
  bankAccountNumber?: string;
  stripeFeePercent?: number;
  stripeGrossUpEnabled?: boolean;
  onConfirm: (
    clientName: string,
    email: string,
    phone: string,
    paymentMethod: 'stripe' | 'credit' | 'bank_transfer',
    stripeMeta: StripeCheckoutMeta
  ) => void | boolean | Promise<void | boolean>;
  onCancel: () => void;
  onOpenFullTerms?: () => void;
  backLabel?: string;
  activeHold?: ActiveInventoryHold | null;
  matchedAllotmentId?: string;
  reportedSpotsLeft?: number;
  onHoldChange?: (hold: ActiveInventoryHold | null) => void;
  onTimerExpiredRefresh?: () => void;
  showToast: (msg: string) => void;
}

export function CheckoutForm({
  product,
  pax,
  adults = Math.max(1, pax || 1),
  children = 0,
  infants = 0,
  originCountry = 'India',
  durationDays,
  date,
  timeSlot = 'Standard Admission Hour',
  optionName,
  displayPrice,
  total,
  commission,
  customisations,
  pricingBreakdown: initialBreakdown,
  userRole,
  currentUser,
  bankAccountName = 'GFK HOLIDAYS SDN BHD',
  bankPartner = 'Maybank',
  bankAccountNumber = '5141 2345 6789',
  stripeFeePercent = 8,
  stripeGrossUpEnabled = true,
  onConfirm,
  onCancel,
  onOpenFullTerms,
  backLabel = 'Back',
  activeHold: initialActiveHold = null,
  matchedAllotmentId,
  reportedSpotsLeft,
  onHoldChange,
  onTimerExpiredRefresh,
  showToast
}: CheckoutFormProps) {
  const {
    currency: detectedCurrency,
    getEffectiveRateFor,
    convertToCurrencyExact,
    formatExact,
    toInrExact
  } = useCurrencyRate();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  // Payment Method & Plan
  const [paymentMethod, setPaymentMethod] = useState<'stripe' | 'credit' | 'bank_transfer'>('stripe');
  const [paymentPlan, setPaymentPlan] = useState<PaymentPlan>('full');
  const [arrangementNote, setArrangementNote] = useState('');

  // Promo Code state (collapsed by default to keep summary compact)
  const [showPromo, setShowPromo] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromoCode, setAppliedPromoCode] = useState('');
  const [promoFeedback, setPromoFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [paymentCurrency, setPaymentCurrency] = useState<SupportedCurrency>(detectedCurrency || 'INR');
  const [hasCustomCurrencyChoice, setHasCustomCurrencyChoice] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Authoritative 5-minute checkout reservation hold state
  const [currentHold, setCurrentHold] = useState<ActiveInventoryHold | null>(initialActiveHold);
  const [remainingMs, setRemainingMs] = useState<number>(() =>
    getRemainingHoldMs(initialActiveHold)
  );
  const [reacquiringHold, setReacquiringHold] = useState(false);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [conflictReleaseAt, setConflictReleaseAt] = useState<number | null>(null);
  const [conflictServerOffsetMs, setConflictServerOffsetMs] = useState<number>(0);
  const [conflictCountdownMs, setConflictCountdownMs] = useState<number>(0);

  const completedRef = useRef(false);
  const latestHoldRef = useRef<ActiveInventoryHold | null>(currentHold);
  const expiredNotifiedRef = useRef(false);

  useEffect(() => {
    latestHoldRef.current = currentHold;
  }, [currentHold]);

  useEffect(() => {
    if (initialActiveHold && initialActiveHold.holdId !== currentHold?.holdId) {
      setCurrentHold(initialActiveHold);
      setRemainingMs(getRemainingHoldMs(initialActiveHold));
      setHoldError(null);
      setConflictReleaseAt(null);
      expiredNotifiedRef.current = false;
    }
  }, [initialActiveHold]);

  useEffect(() => {
    if (!hasCustomCurrencyChoice && detectedCurrency) {
      setPaymentCurrency(detectedCurrency);
    }
  }, [detectedCurrency, hasCustomCurrencyChoice]);

  const productTitle = product?.title || product?.name || 'Selected Travel Service';
  const effectiveNights =
    customisations?.nights ??
    (Number(product?.duration_days) > 1 ? Number(product.duration_days) - 1 : 0);
  const effectiveRooms = customisations?.rooms ?? Math.max(1, Math.ceil((adults + children * 0.5) / 2));

  const isCompletePackage = isCompletePackageProduct(product);
  const isHotelInquiry = isHotelProduct(product);
  const isSupplierConnected = Boolean(product?.supplierProvider && product?.supplierProductId);
  const isAvailabilityInquiry = !isSupplierConnected && requiresAvailabilityCheckFirst(product);
  const isInstantVoucher = isSupplierConnected || isInstantVoucherProduct(product);
  const ticketPolicy = getTicketPolicyBadge(product);
  const activityTermsText = (product?.termsAndConditions || '').trim();

  const handleAcquireOrRefreshHold = async (silentToast = false) => {
    if (!product?.id || !date) return;
    setReacquiringHold(true);
    setHoldError(null);
    setConflictReleaseAt(null);
    try {
      const res = await acquireInventoryHold({
        itemId: String(product.id),
        itemTitle: productTitle,
        date,
        timeSlot: timeSlot || 'Standard Admission Slot',
        optionName: optionName || '',
        allotmentId: matchedAllotmentId,
        quantity: Math.max(1, Number(pax) || 1),
        reportedSpotsLeft,
        existingHold: currentHold
          ? { holdId: currentHold.holdId, holdToken: currentHold.holdToken }
          : null
      });
      if (res.ok && res.hold) {
        setCurrentHold(res.hold);
        setRemainingMs(getRemainingHoldMs(res.hold));
        expiredNotifiedRef.current = false;
        onHoldChange?.(res.hold);
        if (!silentToast) {
          showToast('Fresh 5:00 reservation hold confirmed! Complete payment before the timer ends.');
        }
      } else {
        setCurrentHold(null);
        setRemainingMs(0);
        const errMsg = res.error || 'Unable to lock tickets right now.';
        setHoldError(errMsg);
        onHoldChange?.(null);
        if (res.nextReleaseAt) {
          setConflictReleaseAt(res.nextReleaseAt);
          setConflictServerOffsetMs(res.serverOffsetMs || 0);
        }
        if (!silentToast) {
          showToast(errMsg);
        }
      }
    } finally {
      setReacquiringHold(false);
    }
  };

  // If user reached checkout without an active hold, automatically lock one on mount
  useEffect(() => {
    if (!initialActiveHold && product?.id && date) {
      handleAcquireOrRefreshHold(true);
    }
  }, []);

  // Tick 5-minute checkout timer once per second; when it hits 00:00, reset & refresh checkout so customer starts payment fresh
  useEffect(() => {
    if (!currentHold) {
      setRemainingMs(0);
      return;
    }
    const updateRemaining = () => {
      const left = getRemainingHoldMs(currentHold);
      setRemainingMs(left);
      if (left <= 0 && !expiredNotifiedRef.current && !completedRef.current) {
        expiredNotifiedRef.current = true;
        releaseInventoryHold(currentHold);
        latestHoldRef.current = null;
        setCurrentHold(null);
        setFirstName('');
        setLastName('');
        setEmail('');
        setPhone('');
        setAcceptedTerms(false);
        onHoldChange?.(null);
        showToast(
          'Your 5:00 checkout timer expired. Session refreshed — please select your tickets and complete payment again.'
        );
        if (onTimerExpiredRefresh) {
          onTimerExpiredRefresh();
        }
      }
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [currentHold]);

  // Tick conflict auto-release countdown if another traveler grabbed the tickets after expiry
  useEffect(() => {
    if (!conflictReleaseAt) {
      setConflictCountdownMs(0);
      return;
    }
    const tick = () => {
      const left = Math.max(0, conflictReleaseAt - (Date.now() + conflictServerOffsetMs));
      setConflictCountdownMs(left);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [conflictReleaseAt, conflictServerOffsetMs]);

  // Release temporary hold ONLY when the browser tab actually closes (never inside React StrictMode unmount cleanup!)
  useEffect(() => {
    const releaseOnPageClose = () => {
      if (!completedRef.current && latestHoldRef.current && getRemainingHoldMs(latestHoldRef.current) > 0) {
        releaseInventoryHold(latestHoldRef.current);
      }
    };
    window.addEventListener('beforeunload', releaseOnPageClose);
    window.addEventListener('pagehide', releaseOnPageClose);
    return () => {
      window.removeEventListener('beforeunload', releaseOnPageClose);
      window.removeEventListener('pagehide', releaseOnPageClose);
    };
  }, []);

  const isHoldExpired = Boolean(!reacquiringHold && (!currentHold || remainingMs <= 0));
  const isHoldUrgent = Boolean(currentHold && remainingMs > 0 && remainingMs <= 90_000);
  const holdProgressPercent = currentHold
    ? Math.max(
        0,
        Math.min(100, (remainingMs / (CHECKOUT_HOLD_DURATION_SECONDS * 1000)) * 100)
      )
    : 0;

  const handleCancelCheckout = () => {
    if (!completedRef.current && latestHoldRef.current) {
      releaseInventoryHold(latestHoldRef.current);
      latestHoldRef.current = null;
      setCurrentHold(null);
      onHoldChange?.(null);
    }
    onCancel();
  };

  // Resolve mandatory GlobalTix attraction-specific questionList (option-level overrides product-level)
  const supplierQuestions: SupplierQuestionField[] = useMemo(() => {
    const categories = Array.isArray(product?.ticketCategories) ? product.ticketCategories : [];
    const matchedOpt = optionName
      ? categories.find((c: any) => c?.name === optionName)
      : categories[0];
    const optQuestions = Array.isArray(matchedOpt?.questionList) ? matchedOpt.questionList : [];
    const prodQuestions = Array.isArray(product?.questionList) ? product.questionList : [];
    return optQuestions.length > 0 ? optQuestions : prodQuestions;
  }, [product, optionName]);

  const [questionAnswers, setQuestionAnswers] = useState<Record<string, string>>({});

  useEffect(() => {
    if (supplierQuestions.length === 0) return;
    setQuestionAnswers((prev) => {
      const next = { ...prev };
      for (const q of supplierQuestions) {
        if (next[q.id] === undefined) {
          next[q.id] = q.type === 'OPTION' && q.optionList?.length ? q.optionList[0] : '';
        }
      }
      return next;
    });
  }, [supplierQuestions]);

  // Enforce: 30% Deposit is strictly allowed ONLY on Complete Holiday Packages
  useEffect(() => {
    if (!isCompletePackage && paymentPlan === 'deposit_30') {
      setPaymentPlan('full');
    }
  }, [isCompletePackage, paymentPlan]);

  const baseFareForCalc =
    initialBreakdown?.baseAmountMyr !== undefined
      ? initialBreakdown.baseAmountMyr
      : Number(total) || 0;

  const stripeQuoteBreakdown = useMemo(
    () =>
      calculateTripPricing({
        baseAmountMyr: baseFareForCalc,
        hotelUpgradeMyr: initialBreakdown?.hotelUpgradeMyr || 0,
        addonsTotalMyr: initialBreakdown?.addonsTotalMyr || 0,
        transportTotalMyr: initialBreakdown?.transportTotalMyr || 0,
        nights: effectiveNights,
        rooms: effectiveRooms,
        originCountry: customisations?.originCountry || originCountry,
        isHotelStay: isHotelInquiry,
        promoCode: appliedPromoCode || undefined,
        paymentPlan: isCompletePackage && paymentPlan === 'deposit_30' ? 'deposit_30' : 'full',
        paymentMethod: 'stripe',
        includeTaxes: initialBreakdown ? true : isHotelInquiry,
        stripeFeePercent,
        stripeGrossUpEnabled
      }),
    [
      baseFareForCalc,
      initialBreakdown,
      effectiveNights,
      effectiveRooms,
      customisations?.originCountry,
      originCountry,
      isHotelInquiry,
      isCompletePackage,
      appliedPromoCode,
      paymentPlan,
      stripeFeePercent,
      stripeGrossUpEnabled
    ]
  );

  const computedBreakdown = useMemo(() => {
    const resolvedPlan: PaymentPlan = isAvailabilityInquiry
      ? 'full'
      : paymentMethod === 'bank_transfer'
      ? 'approved_arrangement'
      : isCompletePackage && paymentMethod === 'stripe' && paymentPlan === 'deposit_30'
      ? 'deposit_30'
      : 'full';

    return calculateTripPricing({
      baseAmountMyr: baseFareForCalc,
      hotelUpgradeMyr: initialBreakdown?.hotelUpgradeMyr || 0,
      addonsTotalMyr: initialBreakdown?.addonsTotalMyr || 0,
      transportTotalMyr: initialBreakdown?.transportTotalMyr || 0,
      nights: effectiveNights,
      rooms: effectiveRooms,
      originCountry: customisations?.originCountry || originCountry,
      isHotelStay: isHotelInquiry,
      promoCode: appliedPromoCode || undefined,
      paymentPlan: resolvedPlan,
      paymentMethod: isAvailabilityInquiry ? 'stripe' : paymentMethod,
      includeTaxes: initialBreakdown ? true : isHotelInquiry,
      stripeFeePercent,
      stripeGrossUpEnabled
    });
  }, [
    baseFareForCalc,
    initialBreakdown,
    isAvailabilityInquiry,
    isHotelInquiry,
    isCompletePackage,
    paymentMethod,
    paymentPlan,
    effectiveNights,
    effectiveRooms,
    customisations?.originCountry,
    originCountry,
    appliedPromoCode,
    stripeFeePercent,
    stripeGrossUpEnabled
  ]);

  const safeGrandTotalMyr = computedBreakdown.grandTotalMyr;
  const payableNowMyr = isAvailabilityInquiry
    ? 0
    : paymentMethod === 'bank_transfer'
    ? safeGrandTotalMyr
    : computedBreakdown.payableNowMyr;

  const activeCurrencyMeta = SUPPORTED_CURRENCIES[paymentCurrency] || SUPPORTED_CURRENCIES.INR;
  const effectivePayRate = getEffectiveRateFor(paymentCurrency);
  const exactGrandAmount = convertToCurrencyExact(safeGrandTotalMyr, paymentCurrency);
  const exactPayableAmount = convertToCurrencyExact(payableNowMyr, paymentCurrency);
  const exactUnitAmount = convertToCurrencyExact(
    Number(displayPrice || product?.base_price || product?.price || 0),
    paymentCurrency
  );
  const exactInrEquivalent = toInrExact(payableNowMyr);

  const formattedGrandTotal = formatExact(exactGrandAmount, paymentCurrency);
  const formattedPayableNow = formatExact(exactPayableAmount, paymentCurrency);
  const formattedUnit = formatExact(exactUnitAmount, paymentCurrency);

  const conciseClauses = useMemo(
    () => getGfkUniversalTermsSections({ stripeFeePercent }),
    [stripeFeePercent]
  );

  const handleApplyPromo = async () => {
    const code = promoInput.trim();
    if (!code) {
      setAppliedPromoCode('');
      setPromoFeedback({ ok: false, text: 'Enter a promo code first.' });
      return;
    }

    const subtotalBeforeDiscount =
      baseFareForCalc +
      (initialBreakdown?.hotelUpgradeMyr || 0) +
      (initialBreakdown?.addonsTotalMyr || 0) +
      (initialBreakdown?.transportTotalMyr || 0);

    try {
      const res = await apiFetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          promoCode: code,
          subtotalMyr: subtotalBeforeDiscount,
          itemId: product?.id ? String(product.id) : '',
          customerEmail: email.trim().toLowerCase()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.valid) {
        setAppliedPromoCode('');
        setPromoFeedback({
          ok: false,
          text: data?.error || 'Invalid or ineligible promo code.'
        });
        return;
      }
      const normalized = String(data.code || code).toUpperCase();
      setAppliedPromoCode(normalized);
      setPromoFeedback({
        ok: true,
        text: `${normalized}: ${data.label || `RM ${data.discountMyr} off`}`
      });
      showToast(`Promo ${normalized} verified & applied!`);
    } catch {
      const fallback = validatePromoCode(code);
      if (!fallback.valid) {
        setAppliedPromoCode('');
        setPromoFeedback({
          ok: false,
          text: 'Could not verify promo code right now.'
        });
        return;
      }
      setAppliedPromoCode(fallback.normalizedCode);
      setPromoFeedback({ ok: true, text: `${fallback.normalizedCode}: ${fallback.label}` });
      showToast(`Promo ${fallback.normalizedCode} applied!`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!currentHold || getRemainingHoldMs(currentHold) <= 0) {
      setRemainingMs(0);
      showToast(
        'Your 5-minute ticket reservation timer has expired. Please re-reserve to lock availability before paying.'
      );
      return;
    }

    if (!firstName.trim() || !lastName.trim() || !email.trim() || !phone.trim()) {
      showToast('Please fill out all mandatory traveler fields');
      return;
    }

    // Validate attraction-specific required GlobalTix questions before checkout
    for (const q of supplierQuestions) {
      const val = (questionAnswers[q.id] || '').trim();
      if (q.required && !val) {
        showToast(`Please complete required attraction detail: ${q.question}`);
        return;
      }
    }

    if (!acceptedTerms) {
      showToast('Please tick the Terms & Conditions checkbox to proceed.');
      return;
    }

    if (userRole === 'agent' && currentUser && paymentMethod === 'credit') {
      if (currentUser.wallet.credit < safeGrandTotalMyr) {
        showToast(
          `Insufficient credit balance. You need RM ${safeGrandTotalMyr} but have RM ${currentUser.wallet.credit}`
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const leadName = `${firstName.trim()} ${lastName.trim()}`;
      const chosenPlan: PaymentPlan =
        paymentMethod === 'bank_transfer'
          ? 'approved_arrangement'
          : isCompletePackage && paymentMethod === 'stripe' && paymentPlan === 'deposit_30'
          ? 'deposit_30'
          : 'full';

      const compiledQuestionAnswers: SupplierQuestionAnswer[] | undefined =
        supplierQuestions.length > 0
          ? supplierQuestions
              .map((q) => ({
                questionId: q.id,
                question: q.question,
                answer: (questionAnswers[q.id] || '').trim()
              }))
              .filter((a) => a.answer.length > 0)
          : undefined;

      const confirmResult = await onConfirm(
        leadName,
        email.trim(),
        phone.trim(),
        isAvailabilityInquiry ? 'stripe' : paymentMethod,
        {
          currency: paymentCurrency,
          xeRate: effectivePayRate,
          chargedAmount: isAvailabilityInquiry || paymentMethod === 'bank_transfer' ? 0 : exactPayableAmount,
          chargedAmountInr: isAvailabilityInquiry || paymentMethod === 'bank_transfer' ? 0 : exactInrEquivalent,
          paymentPlan: isAvailabilityInquiry ? 'full' : chosenPlan,
          pricingBreakdown: computedBreakdown,
          arrangementNote: arrangementNote.trim() || undefined,
          customisations,
          adults,
          children,
          infants,
          originCountry: customisations?.originCountry || originCountry,
          durationDays,
          optionName,
          isHotelAvailabilityRequest: isAvailabilityInquiry,
          isAvailabilityInquiry,
          supplierQuestionAnswers: compiledQuestionAnswers,
          activeHold: currentHold
        }
      );
      if (confirmResult !== false) {
        completedRef.current = true;
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-3 sm:pt-5 pb-10 animate-fade-in w-full font-sans text-zinc-900">
      {/* Compact Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={handleCancelCheckout}
            className="inline-flex items-center gap-1 text-xs font-bold text-zinc-600 hover:text-zinc-950 bg-white hover:bg-zinc-100 border border-zinc-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{backLabel}</span>
          </button>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold text-zinc-950 tracking-tight truncate">
              {isAvailabilityInquiry
                ? 'Inquiry Submission · Payment Bypassed'
                : isInstantVoucher
                ? 'Instant E-Voucher Checkout'
                : 'Complete Booking & Payment'}
            </h1>
          </div>
        </div>
        <span className="text-xs font-medium text-zinc-500 hidden sm:inline">
          {isAvailabilityInquiry
            ? 'Availability check required first — RM 0 is charged today'
            : `Settled in MYR via Stripe Malaysia (${paymentCurrency} view)`}
        </span>
      </div>

      {/* Clean 5-Minute Checkout Timer Banner */}
      {reacquiringHold ? (
        <div className="mb-4 bg-zinc-50 border border-zinc-200 rounded-2xl px-4 py-3 flex items-center gap-3 text-xs text-zinc-700">
          <RefreshCw className="w-4 h-4 text-emerald-700 animate-spin shrink-0" />
          <span className="font-semibold">
            Starting your 5:00 checkout session...
          </span>
        </div>
      ) : isHoldExpired ? (
        <div className="mb-5 bg-rose-50 border border-rose-300 rounded-2xl p-4 sm:p-5 space-y-3 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm sm:text-base font-extrabold text-rose-950">
                  {holdError ? 'Availability Changed' : 'Checkout Timer Expired'}
                </h2>
                <span className="font-mono text-xs font-black text-rose-700 bg-white border border-rose-200 px-2.5 py-0.5 rounded-lg tabular-nums">
                  00:00
                </span>
              </div>
              <p className="text-xs text-rose-900 leading-relaxed">
                {holdError ||
                  'Your 5-minute checkout session expired and was refreshed. Start a fresh checkout to proceed with payment.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => handleAcquireOrRefreshHold(false)}
              className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Start Fresh 5:00 Checkout</span>
            </button>
            <button
              type="button"
              onClick={handleCancelCheckout}
              className="px-4 py-2 rounded-xl bg-white hover:bg-rose-100 text-rose-900 border border-rose-200 text-xs font-bold cursor-pointer"
            >
              Return to Ticket Selection
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`mb-5 rounded-2xl border px-4 py-3 space-y-2 transition-colors ${
            isHoldUrgent
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  isHoldUrgent
                    ? 'bg-amber-200/80 text-amber-900'
                    : 'bg-emerald-200/70 text-emerald-800'
                }`}
              >
                <Clock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-extrabold leading-tight">
                  {isHoldUrgent
                    ? 'Complete your payment before the timer runs out'
                    : 'Complete your booking within 5 minutes'}
                </p>
                <p
                  className={`text-[11px] leading-snug ${
                    isHoldUrgent ? 'text-amber-800' : 'text-emerald-800'
                  }`}
                >
                  If the timer expires, this checkout will automatically refresh and you will need to start payment again.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-[10px] font-bold uppercase tracking-wider hidden sm:inline ${
                  isHoldUrgent ? 'text-amber-800' : 'text-emerald-700'
                }`}
              >
                Time Left
              </span>
              <span
                className={`font-mono text-sm sm:text-base font-black px-3 py-1 rounded-xl border tabular-nums ${
                  isHoldUrgent
                    ? 'bg-white border-amber-300 text-amber-900'
                    : 'bg-white border-emerald-200 text-emerald-900'
                }`}
              >
                {formatHoldCountdown(remainingMs)}
              </span>
            </div>
          </div>
          <div
            className={`w-full h-1.5 rounded-full overflow-hidden ${
              isHoldUrgent ? 'bg-amber-200/80' : 'bg-emerald-200/70'
            }`}
          >
            <div
              className={`h-full rounded-full transition-all duration-1000 ease-linear ${
                isHoldUrgent ? 'bg-amber-600' : 'bg-emerald-600'
              }`}
              style={{ width: `${holdProgressPercent}%` }}
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Summary Column */}
        <div className="lg:col-span-5 order-first lg:order-last">
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-zinc-200 lg:sticky lg:top-20 shadow-xs space-y-3">
            {/* Compact Sticky Hold Countdown inside Order Summary */}
            <div
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                isHoldExpired
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : isHoldUrgent
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-zinc-50 border-zinc-200 text-zinc-700'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 font-bold">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>{isHoldExpired ? 'Hold Expired' : 'Reservation Hold'}</span>
              </span>
              <span className="font-mono font-black tabular-nums">
                {reacquiringHold ? '...' : isHoldExpired ? '00:00' : formatHoldCountdown(remainingMs)}
              </span>
            </div>

            <div className="border-b border-zinc-100 pb-3 space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wide text-emerald-700">
                <span>{product?.category || 'Malaysia Experience'}</span>
                {isInstantVoucher && <span>Instant E-Voucher</span>}
              </div>
              <h2 className="text-sm sm:text-base font-extrabold text-zinc-950 leading-snug">
                {productTitle}
              </h2>
              <p className="text-xs text-zinc-500">
                {date} · {timeSlot} · {pax} Pax · From {customisations?.originCountry || originCountry}
                {optionName ? ` · ${optionName}` : ''}
                {customisations?.hotelTierLabel
                  ? ` · ${customisations.hotelName || customisations.hotelTierLabel}`
                  : ''}
              </p>
            </div>

            {/* Collapsible Promo Code */}
            <div>
              {!showPromo && !appliedPromoCode ? (
                <button
                  type="button"
                  onClick={() => setShowPromo(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                >
                  <Tag className="w-3.5 h-3.5" />
                  <span>Have a promo code?</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value)}
                      placeholder="Promo code (e.g. MYTRULYASIA)"
                      className="flex-1 px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs font-bold uppercase text-zinc-900 outline-none focus:border-emerald-600"
                    />
                    <button
                      type="button"
                      onClick={handleApplyPromo}
                      className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded-lg text-xs font-bold cursor-pointer shrink-0"
                    >
                      Apply
                    </button>
                  </div>
                  {promoFeedback && (
                    <p className={`text-[11px] font-semibold ${promoFeedback.ok ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {promoFeedback.text}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Compact Price Breakdown */}
            <div className="border-t border-zinc-100 pt-3 space-y-1.5 text-xs">
              <div className="flex justify-between text-zinc-600">
                <span>Base Fare ({pax} pax · {formattedUnit}/adult)</span>
                <span className="font-bold text-zinc-900 tabular-nums">
                  {formatExact(convertToCurrencyExact(computedBreakdown.baseAmountMyr, paymentCurrency), paymentCurrency)}
                </span>
              </div>
              {computedBreakdown.hotelUpgradeMyr > 0 && (
                <div className="flex justify-between text-zinc-600">
                  <span>Hotel Upgrade ({customisations?.rooms || 1}R &times; {customisations?.nights || 1}N)</span>
                  <span className="font-bold text-zinc-900 tabular-nums">
                    +{formatExact(convertToCurrencyExact(computedBreakdown.hotelUpgradeMyr, paymentCurrency), paymentCurrency)}
                  </span>
                </div>
              )}
              {computedBreakdown.addonsTotalMyr > 0 && (
                <div className="flex justify-between text-zinc-600">
                  <span>Add-Ons ({customisations?.activities?.length || 0})</span>
                  <span className="font-bold text-zinc-900 tabular-nums">
                    +{formatExact(convertToCurrencyExact(computedBreakdown.addonsTotalMyr, paymentCurrency), paymentCurrency)}
                  </span>
                </div>
              )}
              {computedBreakdown.transportTotalMyr > 0 && (
                <div className="flex justify-between text-zinc-600">
                  <span>Private Transfer</span>
                  <span className="font-bold text-zinc-900 tabular-nums">
                    +{formatExact(convertToCurrencyExact(computedBreakdown.transportTotalMyr, paymentCurrency), paymentCurrency)}
                  </span>
                </div>
              )}
              {computedBreakdown.discountAmountMyr > 0 && (
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>Promo ({computedBreakdown.promoCode})</span>
                  <span className="tabular-nums">
                    -{formatExact(convertToCurrencyExact(computedBreakdown.discountAmountMyr, paymentCurrency), paymentCurrency)}
                  </span>
                </div>
              )}
              {computedBreakdown.tourismTaxMyr > 0 && (
                <div className="flex justify-between text-zinc-500">
                  <span>Malaysia Tourism Tax</span>
                  <span className="font-semibold text-zinc-800 tabular-nums">
                    {formatExact(convertToCurrencyExact(computedBreakdown.tourismTaxMyr, paymentCurrency), paymentCurrency)}
                  </span>
                </div>
              )}
              {computedBreakdown.sstAndFeesMyr > 0 && (
                <div className="flex justify-between text-zinc-500">
                  <span>SST &amp; Handling (6%)</span>
                  <span className="font-semibold text-zinc-800 tabular-nums">
                    {formatExact(convertToCurrencyExact(computedBreakdown.sstAndFeesMyr, paymentCurrency), paymentCurrency)}
                  </span>
                </div>
              )}
              {(computedBreakdown.stripeFeeMyr || 0) > 0 ? (
                <div className="flex justify-between text-zinc-500">
                  <span>Stripe Card &amp; FX ({computedBreakdown.stripeFeePercent ?? stripeFeePercent}%)</span>
                  <span className="font-semibold text-zinc-800 tabular-nums">
                    +{formatExact(convertToCurrencyExact(computedBreakdown.stripeFeeMyr || 0, paymentCurrency), paymentCurrency)}
                  </span>
                </div>
              ) : (
                !isAvailabilityInquiry && (
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>Stripe Fee (Bank Transfer)</span>
                    <span>Waived</span>
                  </div>
                )
              )}
              {userRole === 'agent' && commission > 0 && (
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>B2B Net Margin</span>
                  <span>Applied</span>
                </div>
              )}

              <div className="pt-2.5 border-t border-zinc-200 flex justify-between items-baseline gap-2">
                <div className="min-w-0">
                  <span className="text-xs font-extrabold text-zinc-950 block">
                    {isAvailabilityInquiry
                      ? 'Due Today'
                      : paymentMethod === 'bank_transfer'
                      ? 'Total Agreed'
                      : isCompletePackage && paymentMethod === 'stripe' && paymentPlan === 'deposit_30'
                      ? 'Pay Today (30% Deposit)'
                      : 'Total Payable Now'}
                  </span>
                  <span className="text-[11px] text-zinc-500 block">
                    {isAvailabilityInquiry ? `Est. ${formattedGrandTotal} · ` : ''}
                    {activeCurrencyMeta.label}
                  </span>
                  {!isAvailabilityInquiry && isCompletePackage && paymentMethod === 'stripe' && paymentPlan === 'deposit_30' && (
                    <span className="text-[11px] font-bold text-indigo-700 block tabular-nums">
                      Balance {formatExact(convertToCurrencyExact(computedBreakdown.balanceDueMyr, paymentCurrency), paymentCurrency)} due 7d prior
                    </span>
                  )}
                </div>
                <span className="text-2xl font-black text-zinc-950 tracking-tight tabular-nums shrink-0">
                  {isAvailabilityInquiry
                    ? formatExact(0, paymentCurrency)
                    : formattedPayableNow}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Left Form Column */}
        <div className="lg:col-span-7 order-last lg:order-first">
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Compact 2x2 Traveler Details */}
            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-zinc-200 shadow-xs space-y-3">
              <h3 className="text-sm font-extrabold text-zinc-950">Lead Traveler Details</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-zinc-600 mb-1">
                    First Name *
                  </label>
                  <input
                    required
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-900 outline-none focus:bg-white focus:border-emerald-600"
                    placeholder="First name"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-600 mb-1">
                    Last Name *
                  </label>
                  <input
                    required
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-900 outline-none focus:bg-white focus:border-emerald-600"
                    placeholder="Last name"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-600 mb-1">
                    Email (E-Voucher &amp; Receipt) *
                  </label>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-900 outline-none focus:bg-white focus:border-emerald-600"
                    placeholder="name@example.com"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-600 mb-1">
                    Mobile / WhatsApp *
                  </label>
                  <input
                    required
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-900 outline-none focus:bg-white focus:border-emerald-600"
                    placeholder="+91 98765 43210"
                  />
                </div>
              </div>
            </div>

            {/* Dynamic Attraction Entry Details required by GlobalTix (questionList) */}
            {supplierQuestions.length > 0 && (
              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-zinc-200 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-zinc-950">
                      Attraction Entry Details
                    </h3>
                    <p className="text-[11px] text-zinc-500">
                      Required by the venue for official GlobalTix gate ticket issuance
                    </p>
                  </div>
                  <span className="text-[11px] font-bold text-zinc-500">
                    {supplierQuestions.filter((q) => q.required).length} required
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {supplierQuestions.map((q) => {
                    const value = questionAnswers[q.id] || '';
                    return (
                      <div
                        key={q.id}
                        className={supplierQuestions.length === 1 ? 'sm:col-span-2' : ''}
                      >
                        <label className="block text-[11px] font-bold text-zinc-700 mb-1">
                          {q.question} {q.required ? '*' : ''}
                        </label>
                        {q.type === 'OPTION' && q.optionList && q.optionList.length > 0 ? (
                          <select
                            required={q.required}
                            value={value}
                            onChange={(e) =>
                              setQuestionAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                            }
                            className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-900 outline-none focus:bg-white focus:border-emerald-600"
                          >
                            {q.optionList.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            required={q.required}
                            type={
                              q.type === 'DATE'
                                ? 'date'
                                : q.type === 'NUMBER'
                                ? 'number'
                                : q.type === 'EMAIL'
                                ? 'email'
                                : 'text'
                            }
                            value={value}
                            onChange={(e) =>
                              setQuestionAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                            }
                            placeholder={q.placeholder || 'Enter detail'}
                            className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-900 outline-none focus:bg-white focus:border-emerald-600"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Payment Method OR Payment Bypassed (Availability Verification First) */}
            {isAvailabilityInquiry ? (
              <div className="bg-emerald-50/70 p-4 sm:p-5 rounded-2xl border border-emerald-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-emerald-950 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>
                      {isHotelInquiry
                        ? 'Payment Step Bypassed · Hotel Availability Check First'
                        : 'Payment Step Bypassed · Availability Check Required'}
                    </span>
                  </h3>
                  <span className="text-xs font-extrabold text-emerald-800">RM 0 Charged Now</span>
                </div>
                <p className="text-xs text-emerald-900 leading-relaxed">
                  No payment is taken at checkout. Submitting creates an <strong>Inquiry Submitted</strong> record for{' '}
                  <strong>{productTitle}</strong>. Once our operations team confirms availability, they trigger a direct payment link for your Booking ID.
                </p>
                <input
                  type="text"
                  value={arrangementNote}
                  onChange={(e) => setArrangementNote(e.target.value)}
                  placeholder={
                    isHotelInquiry
                      ? 'Optional: bed type, connecting room, or late check-in note'
                      : 'Optional: preferred entry slot or special timing request'
                  }
                  className="w-full px-3 py-2 bg-white border border-emerald-200 rounded-xl text-xs font-medium text-zinc-900 outline-none focus:border-emerald-600"
                />
              </div>
            ) : (
              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-zinc-200 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-zinc-950">Payment Method</h3>
                    <p className="text-[11px] text-zinc-500">
                      {isCompletePackage
                        ? '30% deposit or full settlement'
                        : isInstantVoucher
                        ? `Instant E-Voucher · ${ticketPolicy.validityLabel} · ${ticketPolicy.resaleLabel}`
                        : '100% online settlement or bank transfer'}
                    </p>
                  </div>

                  {/* Inline Segmented Currency Control */}
                  {paymentMethod === 'stripe' && (
                    <div className="inline-flex items-center bg-zinc-100 p-0.5 rounded-lg border border-zinc-200">
                      {CURRENCY_ORDER.map((code) => {
                        const active = paymentCurrency === code;
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => {
                              setPaymentCurrency(code);
                              setHasCustomCurrencyChoice(true);
                            }}
                            className={`px-2 py-1 rounded-md text-[11px] font-extrabold transition-colors cursor-pointer ${
                              active
                                ? 'bg-white text-indigo-700 shadow-xs'
                                : 'text-zinc-600 hover:text-zinc-900'
                            }`}
                          >
                            {code}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2">
                  {/* Option 1: Pay 100% Online via Stripe */}
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('stripe');
                      setPaymentPlan('full');
                    }}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                      paymentMethod === 'stripe' && paymentPlan === 'full'
                        ? 'border-indigo-600 bg-indigo-50/50 text-zinc-950'
                        : 'border-zinc-200 hover:bg-zinc-50 bg-white text-zinc-700'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CreditCard className="w-4 h-4 shrink-0 text-indigo-700" />
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-zinc-950">
                          Pay 100% via Stripe ({paymentCurrency})
                        </p>
                        <p className="text-[11px] text-zinc-500 truncate">
                          {isInstantVoucher
                            ? 'Card payment — Instant E-Voucher issued immediately'
                            : 'Instant card settlement (Visa / Mastercard)'}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-black text-indigo-700 tabular-nums shrink-0">
                      {formatExact(
                        convertToCurrencyExact(stripeQuoteBreakdown.grandTotalMyr, paymentCurrency),
                        paymentCurrency
                      )}
                    </span>
                  </button>

                  {/* Option 2: 30% Deposit Online via Stripe (STRICTLY COMPLETE PACKAGES ONLY) */}
                  {isCompletePackage && (
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('stripe');
                        setPaymentPlan('deposit_30');
                      }}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                        paymentMethod === 'stripe' && paymentPlan === 'deposit_30'
                          ? 'border-indigo-600 bg-indigo-50/50 text-zinc-950'
                          : 'border-zinc-200 hover:bg-zinc-50 bg-white text-zinc-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-700" />
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-zinc-950">
                            Pay 30% Package Deposit ({paymentCurrency})
                          </p>
                          <p className="text-[11px] text-zinc-500 truncate">
                            Remaining 70% balance due 7 days before travel
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-black text-emerald-700 tabular-nums shrink-0">
                        {formatExact(
                          convertToCurrencyExact(
                            Math.max(1, Math.round(stripeQuoteBreakdown.grandTotalMyr * 0.3)),
                            paymentCurrency
                          ),
                          paymentCurrency
                        )}
                      </span>
                    </button>
                  )}

                  {/* Option 3: Bank Transfer */}
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('bank_transfer');
                      setPaymentPlan('approved_arrangement');
                    }}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                      paymentMethod === 'bank_transfer'
                        ? 'border-amber-600 bg-amber-50/60 text-zinc-950'
                        : 'border-zinc-200 hover:bg-zinc-50 bg-white text-zinc-700'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 shrink-0 text-amber-700" />
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-zinc-950">
                          Bank Transfer (NEFT / IMPS / Wire)
                        </p>
                        <p className="text-[11px] text-zinc-500 truncate">
                          Proforma invoice · Waives {stripeFeePercent}% Stripe card/FX fee
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-bold text-amber-800 shrink-0">
                      0% Fee
                    </span>
                  </button>

                  {paymentMethod === 'bank_transfer' && (
                    <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-2 text-xs">
                      <div className="flex flex-wrap gap-x-5 gap-y-1 text-amber-950">
                        <span><strong>Beneficiary:</strong> {bankAccountName}</span>
                        <span><strong>Bank:</strong> {bankPartner}</span>
                        <span><strong>Acc:</strong> <span className="font-mono">{bankAccountNumber}</span></span>
                      </div>
                      <input
                        type="text"
                        value={arrangementNote}
                        onChange={(e) => setArrangementNote(e.target.value)}
                        placeholder="Optional: UTR / remittance note"
                        className="w-full px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs text-zinc-900 outline-none focus:border-amber-600"
                      />
                    </div>
                  )}

                  {userRole === 'agent' && (
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('credit');
                        setPaymentPlan('full');
                      }}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                        paymentMethod === 'credit'
                          ? 'border-emerald-600 bg-emerald-50/60 text-zinc-950'
                          : 'border-zinc-200 hover:bg-zinc-50 bg-white text-zinc-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-700" />
                        <div>
                          <p className="text-xs font-bold text-zinc-900">Agent B2B Wallet Credit</p>
                          <p className="text-[11px] text-zinc-500 tabular-nums">
                            Balance: RM {(Number(currentUser?.wallet?.credit) || 0).toLocaleString()}
                          </p>
                        </div>
                      </div>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Compact Single-Line Tick Box with Activity Terms & Conditions Link */}
            <div className="bg-zinc-50 border border-zinc-200 rounded-xl px-3.5 py-3 flex items-start gap-2.5 text-xs text-zinc-700">
              <input
                id="checkout-terms-checkbox"
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="w-4 h-4 accent-emerald-700 mt-0.5 shrink-0 cursor-pointer"
              />
              <label htmlFor="checkout-terms-checkbox" className="cursor-pointer leading-snug">
                I agree to the{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setShowTermsModal(true);
                  }}
                  className="font-extrabold text-emerald-700 hover:text-emerald-900 underline underline-offset-2 cursor-pointer"
                >
                  Terms &amp; Conditions
                </button>{' '}
                and Strict No-Cancellation Policy.
                {isInstantVoucher && product?.allowResale && (
                  <span className="text-zinc-500"> ({ticketPolicy.validityLabel} · Transferable unused)</span>
                )}
              </label>
            </div>

            {/* Confirm Action */}
            <button
              type="submit"
              disabled={submitting || !acceptedTerms || isHoldExpired || reacquiringHold}
              className={`w-full ${
                isAvailabilityInquiry
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-indigo-600 hover:bg-indigo-700'
              } disabled:bg-zinc-400 text-white py-3 px-5 rounded-xl font-bold text-sm shadow-sm transition-colors flex justify-center items-center gap-2 cursor-pointer disabled:cursor-not-allowed`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {isHoldExpired
                  ? 'Reservation Timer Expired — Re-Reserve Above to Continue'
                  : reacquiringHold
                  ? 'Locking Live Inventory...'
                  : submitting
                  ? isAvailabilityInquiry
                    ? 'Submitting Inquiry...'
                    : 'Processing...'
                  : isAvailabilityInquiry
                  ? 'Submit Inquiry (Payment Bypassed · RM 0 Now)'
                  : paymentMethod === 'credit'
                  ? `Confirm with Agent Wallet · RM ${safeGrandTotalMyr.toLocaleString()}`
                  : paymentMethod === 'bank_transfer'
                  ? `Submit Bank Transfer Request · ${formattedGrandTotal}`
                  : isCompletePackage && paymentPlan === 'deposit_30'
                  ? `Pay 30% Deposit via Stripe · ${formattedPayableNow}`
                  : `Pay 100% via Stripe · ${formattedPayableNow}`}
              </span>
            </button>
          </form>
        </div>
      </div>

      {/* Activity-Specific & Company Terms Modal */}
      {showTermsModal && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowTermsModal(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full max-h-[85vh] flex flex-col border border-zinc-200 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-200">
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-zinc-950 truncate">
                  Terms &amp; Conditions — {productTitle}
                </h3>
                <p className="text-[11px] text-zinc-500">
                  GFK Holidays Sdn Bhd · Activity &amp; Settlement Rules
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs text-zinc-700 leading-relaxed">
              {/* Editable Per-Activity Policy */}
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 space-y-1.5">
                <div className="font-extrabold text-emerald-950 text-xs">
                  Activity Policy
                </div>
                <p className="text-emerald-950 whitespace-pre-line">
                  {activityTermsText ||
                    (isCompletePackage
                      ? 'Strict No-Cancellation Policy once paid. Complete Holiday Packages qualify for a 30% online deposit (remaining 70% due 7 days before travel).'
                      : isAvailabilityInquiry
                      ? 'Availability is verified directly before payment (RM 0 charged upfront). Strict No-Cancellation applies once confirmed and paid.'
                      : 'Strict No-Cancellation Policy once paid (100% full settlement or Bank Transfer only).')}
                </p>
                {isInstantVoucher && (
                  <p className="text-[11px] font-bold text-emerald-800 pt-1">
                    {ticketPolicy.validityLabel} · {ticketPolicy.resaleLabel}
                  </p>
                )}
              </div>

              {/* Concise Universal Rules */}
              <div className="space-y-2.5 divide-y divide-zinc-100">
                {conciseClauses.map((clause) => (
                  <div key={clause.id} className="pt-2.5 first:pt-0 space-y-1">
                    <div className="font-extrabold text-zinc-900">{clause.title}</div>
                    {clause.points.map((pt, i) => (
                      <p key={i} className="text-zinc-600 text-[11.5px]">
                        • {pt}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-zinc-200 bg-zinc-50 flex flex-wrap items-center justify-between gap-2">
              {onOpenFullTerms ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowTermsModal(false);
                    onOpenFullTerms();
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-zinc-600 hover:text-zinc-950 cursor-pointer"
                >
                  <span>Full Policy Page</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              ) : (
                <a
                  href="/terms"
                  className="inline-flex items-center gap-1 text-xs font-bold text-zinc-600 hover:text-zinc-950"
                >
                  <span>Full Policy Page</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setAcceptedTerms(true);
                  setShowTermsModal(false);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
              >
                Accept &amp; Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface BookingSuccessProps {
  booking: Booking;
  product: any;
  userRole: 'guest' | 'customer' | 'agent' | 'admin';
  globalSettings?: Partial<GlobalSettings>;
  bookingEmail?: string;
  flightsEmail?: string;
  assignedDeskEmail?: string;
  serviceHierarchyLabel?: string;
  bankAccountName?: string;
  bankPartner?: string;
  bankAccountNumber?: string;
  onRefreshSupplierTicket?: (booking: Booking) => Promise<void>;
  onNavigate: (path: string, params?: any) => void;
}

export function BookingSuccess({
  booking,
  product,
  userRole,
  globalSettings,
  bookingEmail = 'booking@gfkholidays.com',
  flightsEmail = 'flights@gfkholidays.com',
  assignedDeskEmail,
  serviceHierarchyLabel,
  bankAccountName,
  bankPartner,
  bankAccountNumber,
  onRefreshSupplierTicket,
  onNavigate
}: BookingSuccessProps) {
  const [refreshingTicket, setRefreshingTicket] = useState(false);
  const isInquirySubmitted = booking.status === 'PENDING' && booking.paymentStatus === 'UNPAID';
  const isPaidAndSettled =
    booking.paymentStatus === 'PAID' ||
    booking.paymentStatus === 'CREDIT_CHARGED' ||
    booking.status === 'PAID';
  const isDepositConfirmed = booking.paymentStatus === 'PARTIAL_DEPOSIT';
  const ticketPdfUrl = booking.supplierTicketPdfUrl || booking.supplierVoucherUrl;
  const hasSafeTicketPdfUrl = Boolean(
    ticketPdfUrl &&
      (/^https:\/\//i.test(ticketPdfUrl) || ticketPdfUrl.startsWith('/api/suppliers/ticket-pdf/'))
  );

  const invoiceModel = useMemo(
    () =>
      resolveInvoiceModel(booking, product, {
        ...globalSettings,
        bookingEmail,
        flightsEmail,
        bankAccountName,
        bankPartner,
        bankAccountNumber
      }),
    [
      booking,
      product,
      globalSettings,
      bookingEmail,
      flightsEmail,
      bankAccountName,
      bankPartner,
      bankAccountNumber
    ]
  );

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 sm:pt-10 pb-16 animate-fade-in w-full font-sans space-y-6">
      <div className="text-center max-w-2xl mx-auto">
        <div
          className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4 border shadow-xs ${
            isPaidAndSettled || isDepositConfirmed
              ? 'bg-emerald-50 border-emerald-200'
              : 'bg-amber-50 border-amber-200'
          }`}
        >
          <CheckCircle
            className={`w-7 h-7 ${
              isPaidAndSettled || isDepositConfirmed ? 'text-emerald-700' : 'text-amber-700'
            }`}
          />
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-zinc-950 mb-2 tracking-tight">
          {isInquirySubmitted
            ? 'Inquiry Submitted — Checking Availability'
            : isPaidAndSettled
            ? 'Booking Confirmed — Invoice Paid & Settled'
            : isDepositConfirmed
            ? 'Booking Confirmed — 30% Deposit Paid'
            : booking.paymentMethod === 'bank_transfer'
            ? 'Invoice Issued — Pending Bank Remittance (Unpaid)'
            : 'Availability Confirmed — Awaiting Stripe Payment'}
        </h1>
        <p className="text-zinc-600 font-medium text-sm leading-relaxed">
          {isInquirySubmitted ? (
            <>
              Payment was bypassed because this item requires an availability check. Booking Reference{' '}
              <strong className="font-mono text-zinc-950">{booking.id}</strong> is logged at{' '}
              <strong>RM 0 charged today</strong> — once confirmed, our team will email your invoice and Stripe payment link for{' '}
              <strong className="font-mono text-zinc-950">{booking.id}</strong> to{' '}
              <strong>{booking.email || 'your email'}</strong>.
            </>
          ) : isPaidAndSettled ? (
            <>
              Your Stripe payment of <strong>{formatMyr(invoiceModel.grandTotalMyr)}</strong> has been verified. Booking{' '}
              <strong className="font-mono text-zinc-950">#{booking.id}</strong> is now{' '}
              <strong className="text-emerald-700">BOOKING CONFIRMED</strong> and Invoice{' '}
              <strong className="font-mono text-zinc-950">#{invoiceModel.invoiceNumber}</strong> is stamped{' '}
              <strong className="text-emerald-700">PAID &amp; SETTLED</strong>.
            </>
          ) : isDepositConfirmed ? (
            <>
              Your 30% deposit of <strong>{formatMyr(invoiceModel.paidMyr)}</strong> is confirmed for Booking{' '}
              <strong className="font-mono text-zinc-950">#{booking.id}</strong>. Remaining balance due:{' '}
              <strong>{formatMyr(invoiceModel.balanceDueMyr)}</strong>.
            </>
          ) : (
            <>
              Booking reference <strong className="font-mono text-zinc-950">#{booking.id}</strong> is saved, but payment is{' '}
              <strong className="text-amber-800">not yet paid and settled</strong>. Complete payment of{' '}
              <strong>{formatMyr(invoiceModel.balanceDueMyr || invoiceModel.grandTotalMyr)}</strong> via your Stripe invoice payment link to confirm the booking.
            </>
          )}
        </p>
      </div>

      {/* Paid & Settled Official Invoice Card (or Unpaid Payment Link Banner) */}
      {!isInquirySubmitted && (
        <div
          className={`rounded-3xl border-2 p-5 sm:p-6 shadow-sm ${
            isPaidAndSettled
              ? 'bg-emerald-50/70 border-emerald-600'
              : 'bg-amber-50/70 border-amber-500'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-3 py-1 rounded-lg text-[11px] font-extrabold uppercase tracking-wider border ${
                    isPaidAndSettled
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-amber-100 text-amber-950 border-amber-300'
                  }`}
                >
                  {isPaidAndSettled
                    ? 'INVOICE PAID & SETTLED'
                    : isDepositConfirmed
                    ? '30% DEPOSIT PAID'
                    : 'UNPAID · AWAITING STRIPE SETTLEMENT'}
                </span>
                <span className="text-xs font-extrabold font-mono text-zinc-700">
                  Invoice #{invoiceModel.invoiceNumber}
                </span>
              </div>
              <h2 className="text-lg font-extrabold text-zinc-950 pt-1">
                {isPaidAndSettled
                  ? `Official Tax Invoice & Paid Receipt (#${invoiceModel.invoiceNumber})`
                  : `Invoice #${invoiceModel.invoiceNumber} — Payment Required to Confirm Booking`}
              </h2>
              <p className="text-xs text-zinc-600">
                Billed to <strong>{invoiceModel.clientName}</strong> ({invoiceModel.clientEmail}) &middot; Issue Date: {invoiceModel.issueDate}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {!isPaidAndSettled && (
                <button
                  type="button"
                  onClick={() =>
                    onNavigate('/my-bookings', {
                      bookingId: booking.id,
                      autoOpenStripe: true
                    })
                  }
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>
                    Open Stripe Payment Link ({formatMyr(invoiceModel.balanceDueMyr || invoiceModel.grandTotalMyr)})
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  downloadInvoicePdf(booking, product, {
                    ...globalSettings,
                    bookingEmail,
                    flightsEmail,
                    bankAccountName,
                    bankPartner,
                    bankAccountNumber
                  })
                }
                className="px-4 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <FileText className="w-4 h-4" />
                <span>
                  {isPaidAndSettled
                    ? 'Download Paid & Settled Invoice (PDF)'
                    : 'Download Invoice (PDF)'}
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 pt-4 border-t border-zinc-200/80 text-xs">
            <div className="bg-white border border-zinc-200 rounded-2xl p-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                Invoice Grand Total
              </span>
              <span className="text-base font-black text-zinc-950 tabular-nums mt-0.5 block">
                {formatMyr(invoiceModel.grandTotalMyr)}
              </span>
            </div>
            <div className="bg-white border border-zinc-200 rounded-2xl p-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                Amount Paid &amp; Settled
              </span>
              <span className="text-base font-black text-emerald-700 tabular-nums mt-0.5 block">
                {formatMyr(isPaidAndSettled ? invoiceModel.grandTotalMyr : invoiceModel.paidMyr)}
              </span>
            </div>
            <div className="bg-white border border-zinc-200 rounded-2xl p-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                Balance Due
              </span>
              <span
                className={`text-base font-black tabular-nums mt-0.5 block ${
                  isPaidAndSettled ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatMyr(isPaidAndSettled ? 0 : invoiceModel.balanceDueMyr)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Supplier API E-Ticket & QR Redemption Card (Issued / Processing / Fallback / Cancelled) */}
      {isPaidAndSettled && booking.supplierProvider && (
        <div className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6">
          {booking.supplierFulfillmentStatus === 'ISSUED' ||
          booking.supplierFulfillmentStatus === 'MANUALLY_RESOLVED' ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-emerald-700">
                  <QrCode className="w-4 h-4 shrink-0" />
                  <span>
                    Official Attraction E-Ticket Issued ·{' '}
                    {booking.supplierProvider.toUpperCase()}
                    {booking.supplierMode === 'sandbox_test' ? ' (Sandbox Test Mode)' : ''}
                  </span>
                </div>
                <h2 className="text-lg font-extrabold text-zinc-950 tracking-tight">
                  Ready for Gate Scanning — Present QR or Official PDF at Turnstile
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                  <div className="bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                      GlobalTix Reference
                    </span>
                    <span className="font-mono font-extrabold text-zinc-950 text-sm">
                      {booking.supplierReferenceNumber ||
                        booking.supplierBookingRef ||
                        booking.supplierRef ||
                        booking.id}
                    </span>
                  </div>
                  <div className="bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                      Gate Voucher Code
                    </span>
                    <span className="font-mono font-extrabold text-emerald-800 text-sm">
                      {booking.supplierVoucherCode || booking.supplierBookingRef || booking.id}
                    </span>
                  </div>
                </div>
                {booking.supplierQuestionAnswers && booking.supplierQuestionAnswers.length > 0 && (
                  <div className="bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2 text-xs space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                      Submitted Attraction Details
                    </span>
                    {booking.supplierQuestionAnswers.map((qa) => (
                      <div key={qa.questionId} className="flex justify-between gap-3">
                        <span className="text-zinc-500">{qa.question}</span>
                        <span className="font-bold text-zinc-900">{qa.answer}</span>
                      </div>
                    ))}
                  </div>
                )}
                {booking.supplierRedemptionInfo && (
                  <p className="text-xs text-zinc-600 leading-relaxed pt-1">
                    {booking.supplierRedemptionInfo}
                  </p>
                )}
                {hasSafeTicketPdfUrl && ticketPdfUrl && (
                  <div className="pt-1 flex flex-wrap gap-2">
                    <a
                      href={ticketPdfUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold transition-colors"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Download Official GlobalTix Ticket PDF</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
              </div>

              {/* Crisp Deterministic Visual QR Matrix Block */}
              <div className="bg-zinc-50 border border-zinc-200 rounded-2xl p-4 flex flex-col items-center justify-center shrink-0">
                <div className="w-28 h-28 bg-white border border-zinc-200 rounded-xl p-2 flex items-center justify-center">
                  <svg viewBox="0 0 21 21" className="w-full h-full text-zinc-950" aria-label="Supplier Gate QR Code">
                    {(() => {
                      const seedStr =
                        booking.supplierQrData ||
                        booking.supplierVoucherCode ||
                        booking.supplierBookingRef ||
                        booking.id;
                      const cells: React.ReactElement[] = [];
                      const isFinder = (r: number, c: number) =>
                        (r < 7 && c < 7) || (r < 7 && c >= 14) || (r >= 14 && c < 7);
                      for (let r = 0; r < 21; r++) {
                        for (let c = 0; c < 21; c++) {
                          let filled = false;
                          if (isFinder(r, c)) {
                            const lr = r >= 14 ? r - 14 : r;
                            const lc = c >= 14 ? c - 14 : c;
                            filled =
                              lr === 0 ||
                              lr === 6 ||
                              lc === 0 ||
                              lc === 6 ||
                              (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4);
                          } else {
                            const idx = (r * 21 + c) % seedStr.length;
                            const code = seedStr.charCodeAt(idx);
                            filled = ((code + r * 7 + c * 13) % 3) !== 0;
                          }
                          if (filled) {
                            cells.push(
                              <rect
                                key={`${r}-${c}`}
                                x={c}
                                y={r}
                                width={1}
                                height={1}
                                fill="currentColor"
                              />
                            );
                          }
                        }
                      }
                      return cells;
                    })()}
                  </svg>
                </div>
                <span className="mt-2 font-mono text-[10px] font-bold text-zinc-600">
                  {booking.supplierVoucherCode || booking.supplierBookingRef}
                </span>
              </div>
            </div>
          ) : booking.supplierFulfillmentStatus === 'PROCESSING_TICKET' ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5 text-indigo-700" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm sm:text-base font-extrabold text-zinc-950">
                    Preparing Your Official GlobalTix Ticket PDF
                  </h2>
                  <p className="text-xs text-zinc-600 leading-relaxed">
                    Your booking is confirmed with GlobalTix (Reference{' '}
                    <strong className="font-mono text-zinc-900">
                      {booking.supplierReferenceNumber || booking.supplierBookingRef || booking.id}
                    </strong>
                    ). This attraction generates official gate PDFs asynchronously — click refresh to fetch your PDF as soon as it is ready.
                  </p>
                </div>
              </div>
              {onRefreshSupplierTicket && (
                <button
                  type="button"
                  disabled={refreshingTicket}
                  onClick={async () => {
                    setRefreshingTicket(true);
                    try {
                      await onRefreshSupplierTicket(booking);
                    } finally {
                      setRefreshingTicket(false);
                    }
                  }}
                  className="px-4 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshingTicket ? 'animate-spin' : ''}`} />
                  <span>{refreshingTicket ? 'Checking Status...' : 'Refresh Ticket Status'}</span>
                </button>
              )}
            </div>
          ) : booking.supplierFulfillmentStatus === 'CANCELLED' ? (
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
                <XCircle className="w-5 h-5 text-rose-700" />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm sm:text-base font-extrabold text-rose-950">
                  Supplier Ticket Cancelled via GlobalTix
                </h2>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  Reference{' '}
                  <strong className="font-mono text-zinc-900">
                    {booking.supplierReferenceNumber || booking.supplierBookingRef || booking.id}
                  </strong>{' '}
                  was cancelled
                  {booking.supplierCancelledAt
                    ? ` on ${new Date(booking.supplierCancelledAt).toLocaleString()}`
                    : ''}
                  {booking.supplierCancellationReason
                    ? ` · Reason: ${booking.supplierCancellationReason}`
                    : ''}
                  .
                </p>
              </div>
            </div>
          ) : booking.supplierFulfillmentStatus === 'OPS_FALLBACK_REQUIRED' ? (
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5 text-amber-700" />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm sm:text-base font-extrabold text-zinc-950">
                  Payment Confirmed — Operations Desk Finalizing Your Supplier E-Ticket
                </h2>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  Your Stripe payment is verified and Booking{' '}
                  <strong className="font-mono text-zinc-900">#{booking.id}</strong> is confirmed.
                  Our Kuala Lumpur Operations Desk has been notified to finalize your supplier e-ticket
                  and email your gate QR pass to <strong>{booking.email || 'your email'}</strong> shortly.
                </p>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <OfficialVoucherCard
        booking={booking}
        product={product}
        globalSettings={globalSettings}
        bookingEmail={bookingEmail}
        flightsEmail={flightsEmail}
        assignedDeskEmail={assignedDeskEmail}
        serviceHierarchyLabel={serviceHierarchyLabel}
        bankAccountName={bankAccountName}
        bankPartner={bankPartner}
        bankAccountNumber={bankAccountNumber}
        onRefreshSupplierTicket={onRefreshSupplierTicket}
      />

      <div className="flex flex-wrap gap-3 justify-center mt-8 print:hidden">
        <button
          type="button"
          onClick={() => onNavigate('/my-bookings', { bookingId: booking.id })}
          className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-3.5 px-6 rounded-xl text-xs uppercase tracking-wider transition-all shadow-sm cursor-pointer"
        >
          Open My Trips &amp; All Vouchers
        </button>
        <button
          type="button"
          onClick={() => onNavigate(userRole === 'agent' ? '/agent' : '/')}
          className="bg-zinc-950 hover:bg-zinc-800 text-white font-bold py-3.5 px-6 rounded-xl text-xs uppercase tracking-wider transition-all shadow-sm cursor-pointer"
        >
          {userRole === 'agent' ? 'Return to Agent Hub' : 'Go to Homepage'}
        </button>
        <button
          type="button"
          onClick={() => onNavigate('/search')}
          className="bg-zinc-100 hover:bg-zinc-200 text-zinc-900 font-bold py-3.5 px-6 rounded-xl text-xs uppercase tracking-wider transition-all cursor-pointer"
        >
          Browse More Packages
        </button>
      </div>
    </div>
  );
}

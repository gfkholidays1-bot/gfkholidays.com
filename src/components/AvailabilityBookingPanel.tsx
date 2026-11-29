import { useState, useMemo, useRef, useEffect, type ReactNode, type RefObject } from 'react';
import {
  Users,
  Calendar,
  Globe,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  Clock,
  MapPin,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  ArrowRight,
  X
} from 'lucide-react';
import { Allotment } from '../types';
import { ORIGIN_COUNTRY_OPTIONS } from '../lib/pricing';
import {
  evaluateCalendarDay,
  formatCompactCalendarPrice,
  formatIsoDateLocal,
  formatReadableDate,
  formatShortDate,
  LANGUAGE_OPTIONS,
  UnifiedTimeSlot
} from '../lib/availabilityEngine';

export interface ProductOptionCardItem {
  id: string;
  optionIndex: number; // -1 for standard/default option, >=0 for category index
  transportKey?: 'car' | 'mpv' | 'van7' | 'van13';
  title: string;
  description: string;
  adultPriceMyr: number;
  childPriceMyr: number;
  totalEstimatedMyr: number;
  originalPriceMyr?: number;
  slots: UnifiedTimeSlot[];
  isSoldOut: boolean;
  spotsLeftSummary: number | null;
  sourceLabel: string;
}

interface AvailabilitySidebarCardProps {
  baseAdultPriceMyr: number;
  originalAdultPriceMyr?: number;
  childPriceMyr: number;
  adults: number;
  childrenCount: number;
  infants: number;
  onChangeAdults: (n: number) => void;
  onChangeChildren: (n: number) => void;
  onChangeInfants: (n: number) => void;
  travelDate: string;
  tomorrowStr: string;
  onSelectDate: (isoDate: string) => void;
  language: string;
  onChangeLanguage: (lang: string) => void;
  originCountry: string;
  onChangeOriginCountry: (country: string) => void;
  productAllotments: Allotment[];
  isSupplierTicket: boolean;
  needsAvailabilityCheck?: boolean;
  liveSupplierLoading: boolean;
  liveSupplierAvailable: boolean;
  availabilityChecked: boolean;
  onCheckAvailability: () => void;
  onDirectCheckout: () => void;
  lockingHold: boolean;
  holdConflictMsg: string | null;
  onRefreshHold: () => void;
  policyTitle: string;
  policySubtitle: string;
  onViewPolicy: () => void;
  formatPrice: (myr: number) => string;
  priceBreakdownSlot?: ReactNode;
  extraFooterSlot?: ReactNode;
  isPackage?: boolean;
  pkgStep?: 1 | 2 | 3;
  onNextPackageStep?: () => void;
  selectedOptionLabel?: string;
  selectedSlot?: string;
  unitLabel?: string;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function getMonthGrid(year: number, month0: number) {
  const firstDay = new Date(year, month0, 1);
  // Monday = 0 ... Sunday = 6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month0 + 1, 0).getDate();
  const cells: Array<number | null> = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  const label = firstDay.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return { year, month0, label, cells };
}

export function AvailabilitySidebarCard({
  baseAdultPriceMyr,
  originalAdultPriceMyr,
  childPriceMyr,
  adults,
  childrenCount,
  infants,
  onChangeAdults,
  onChangeChildren,
  onChangeInfants,
  travelDate,
  tomorrowStr,
  onSelectDate,
  language,
  onChangeLanguage,
  originCountry,
  onChangeOriginCountry,
  productAllotments,
  isSupplierTicket,
  needsAvailabilityCheck = false,
  liveSupplierLoading,
  liveSupplierAvailable,
  availabilityChecked,
  onCheckAvailability,
  onDirectCheckout,
  lockingHold,
  holdConflictMsg,
  onRefreshHold,
  policyTitle,
  policySubtitle,
  onViewPolicy,
  formatPrice,
  priceBreakdownSlot,
  extraFooterSlot,
  isPackage = false,
  pkgStep = 1,
  onNextPackageStep,
  selectedOptionLabel,
  selectedSlot,
  unitLabel = 'per person'
}: AvailabilitySidebarCardProps) {
  const [openPopover, setOpenPopover] = useState<'none' | 'travelers' | 'calendar' | 'language'>('none');
  const [isScrolledFloating, setIsScrolledFloating] = useState(false);
  const [cardInViewport, setCardInViewport] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);

  const initialCalDate = useMemo(() => {
    const base = travelDate || tomorrowStr;
    const parts = base.split('-').map(Number);
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      return { year: parts[0], month0: parts[1] - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month0: now.getMonth() };
  }, [travelDate, tomorrowStr]);

  const [calView, setCalView] = useState(initialCalDate);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenPopover('none');
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPopover('none');
    };
    const handleScroll = () => {
      setIsScrolledFloating(window.scrollY > 140);
    };
    handleScroll();
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setCardInViewport(entry.isIntersecting);
      },
      { threshold: 0.12 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const shiftMonth = (delta: number) => {
    setCalView((prev) => {
      const next = new Date(prev.year, prev.month0 + delta, 1);
      return { year: next.getFullYear(), month0: next.getMonth() };
    });
  };

  const month1 = useMemo(() => getMonthGrid(calView.year, calView.month0), [calView]);
  const month2 = useMemo(() => {
    const next = new Date(calView.year, calView.month0 + 1, 1);
    return getMonthGrid(next.getFullYear(), next.getMonth());
  }, [calView]);

  const totalPax = adults + childrenCount + infants;
  const travelersLabel = useMemo(() => {
    const parts: string[] = [`Adult x ${adults}`];
    if (childrenCount > 0) parts.push(`Child x ${childrenCount}`);
    if (infants > 0) parts.push(`Infant x ${infants}`);
    return parts.join(', ');
  }, [adults, childrenCount, infants]);

  const inventoryModeLabel =
    isSupplierTicket && productAllotments.length > 0
      ? 'Live API + Manual Allotments synced'
      : isSupplierTicket
      ? 'Live Supplier API rates & slots'
      : productAllotments.length > 0
      ? 'Manual Allotments & Open-Date stock'
      : 'Instant E-Voucher stock available';

  const renderCalendarMonth = (grid: ReturnType<typeof getMonthGrid>) => (
    <div className="flex-1 min-w-[250px]">
      <div className="text-center text-sm font-extrabold text-zinc-950 mb-3">{grid.label}</div>
      <div className="grid grid-cols-7 gap-1 mb-1.5">
        {WEEKDAYS.map((wd) => (
          <div key={wd} className="text-center text-[11px] font-bold text-zinc-400 py-1">
            {wd}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {grid.cells.map((day, idx) => {
          if (day === null) {
            return <div key={`empty-${idx}`} className="h-11" />;
          }
          const iso = formatIsoDateLocal(grid.year, grid.month0, day);
          const info = evaluateCalendarDay(iso, tomorrowStr, {
            productAllotments,
            baseAdultPriceMyr,
            requestedPax: totalPax,
            isSupplierTicket
          });
          const isSelected = travelDate === iso;
          const isDisabled = info.status === 'past' || info.status === 'sold_out';
          const compactPrice = formatCompactCalendarPrice(info.unitPriceMyr, formatPrice);

          return (
            <button
              key={iso}
              type="button"
              disabled={isDisabled}
              onClick={() => {
                onSelectDate(iso);
                setOpenPopover('none');
              }}
              title={
                info.status === 'past'
                  ? 'Past date'
                  : info.status === 'sold_out'
                  ? `${iso} — Sold out`
                  : info.status === 'limited'
                  ? `${iso} — Only ${info.remainingSpots} spots left (${formatPrice(info.unitPriceMyr)})`
                  : `${iso} — Available (${formatPrice(info.unitPriceMyr)}/person)`
              }
              className={`h-11 rounded-xl flex flex-col items-center justify-center leading-tight transition-colors tabular-nums ${
                isSelected
                  ? 'bg-zinc-950 text-white shadow-xs cursor-pointer'
                  : info.status === 'past'
                  ? 'text-zinc-300 cursor-not-allowed'
                  : info.status === 'sold_out'
                  ? 'bg-rose-50/80 text-rose-400 border border-rose-200/70 cursor-not-allowed'
                  : info.status === 'limited'
                  ? 'bg-amber-50/70 hover:bg-amber-100/80 text-zinc-950 border border-amber-200 cursor-pointer'
                  : 'hover:bg-emerald-50 text-zinc-950 border border-transparent hover:border-emerald-200 cursor-pointer'
              }`}
            >
              <span
                className={`text-xs font-bold ${
                  info.status === 'sold_out' ? 'line-through text-rose-500' : ''
                }`}
              >
                {day}
              </span>
              {info.status === 'past' ? null : info.status === 'sold_out' ? (
                <span className="text-[9px] font-extrabold text-rose-600">Full</span>
              ) : (
                <span
                  className={`text-[9px] font-extrabold truncate max-w-full px-0.5 ${
                    isSelected
                      ? 'text-emerald-300'
                      : info.status === 'limited'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {compactPrice}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  const primaryCheckoutLabel = lockingHold
    ? 'Opening Checkout...'
    : isSupplierTicket && !liveSupplierLoading && !liveSupplierAvailable
    ? 'Selected Date Sold Out'
    : needsAvailabilityCheck
    ? 'Request Confirmation (RM 0 Now)'
    : 'Continue to Checkout';

  const scrollCardIntoView = () => {
    containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <>
    <div
      ref={containerRef}
      className={`bg-white p-5 rounded-2xl border max-lg:relative lg:sticky lg:top-24 lg:z-20 space-y-4 transition-[box-shadow,border-color,transform] duration-300 ease-out will-change-transform ${
        isScrolledFloating
          ? 'border-zinc-300/90 lg:shadow-xl lg:shadow-zinc-950/10 lg:ring-1 lg:ring-zinc-950/5'
          : 'border-zinc-200 shadow-xs'
      }`}
    >
      {/* Top Price Header (GYG-inspired clean typographic hierarchy) */}
      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-xs font-semibold text-zinc-500">From</span>
              {originalAdultPriceMyr && originalAdultPriceMyr > baseAdultPriceMyr && (
                <span className="text-xs font-bold text-zinc-400 line-through tabular-nums">
                  {formatPrice(originalAdultPriceMyr)}
                </span>
              )}
            </div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-2xl sm:text-[26px] font-black text-zinc-950 tracking-tight tabular-nums">
                {formatPrice(baseAdultPriceMyr)}
              </span>
              <span className="text-xs font-semibold text-zinc-500">{unitLabel}</span>
            </div>
          </div>
          {isPackage && (
            <span className="text-xs font-bold text-emerald-700">Step {pkgStep} of 3</span>
          )}
        </div>
      </div>

      {/* Stacked Interactive Selector Rows (Travelers, Date, Language/Nationality) */}
      <div className="space-y-2 relative">
        {/* 1. Travelers Selector Row */}
        <div className="relative">
          <button
            type="button"
            onClick={() =>
              setOpenPopover((prev) => (prev === 'travelers' ? 'none' : 'travelers'))
            }
            className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
              openPopover === 'travelers'
                ? 'border-zinc-950 bg-white ring-2 ring-zinc-950/10'
                : 'border-zinc-200 bg-zinc-50/70 hover:bg-zinc-100/70'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Users className="w-4 h-4 text-zinc-600 shrink-0" />
              <span className="text-sm font-bold text-zinc-900 truncate tabular-nums">
                {travelersLabel}
              </span>
            </span>
            <ChevronDown
              className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform ${
                openPopover === 'travelers' ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openPopover === 'travelers' && (
            <div className="absolute left-0 right-0 top-full mt-2 z-40 bg-white rounded-2xl border border-zinc-200 shadow-xl p-4 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-zinc-100">
                <span className="text-xs font-extrabold text-zinc-900 uppercase tracking-wider">
                  Select Participants
                </span>
                <button
                  type="button"
                  onClick={() => setOpenPopover('none')}
                  className="text-zinc-400 hover:text-zinc-900 cursor-pointer"
                  aria-label="Close travelers"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-bold text-zinc-900">Adult</div>
                  <div className="text-[11px] text-zinc-500 tabular-nums">
                    Age 12+ · {formatPrice(baseAdultPriceMyr)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onChangeAdults(Math.max(1, adults - 1))}
                    className="w-8 h-8 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 font-bold text-zinc-900 cursor-pointer"
                  >
                    −
                  </button>
                  <span className="w-6 text-center text-sm font-extrabold tabular-nums">
                    {adults}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeAdults(Math.min(30, adults + 1))}
                    className="w-8 h-8 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 font-bold text-zinc-900 cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-bold text-zinc-900">Child</div>
                  <div className="text-[11px] text-emerald-700 font-semibold tabular-nums">
                    Age 3–11 · {formatPrice(childPriceMyr)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onChangeChildren(Math.max(0, childrenCount - 1))}
                    className="w-8 h-8 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 font-bold text-zinc-900 cursor-pointer"
                  >
                    −
                  </button>
                  <span className="w-6 text-center text-sm font-extrabold tabular-nums">
                    {childrenCount}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeChildren(Math.min(20, childrenCount + 1))}
                    className="w-8 h-8 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 font-bold text-zinc-900 cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-bold text-zinc-900">Infant</div>
                  <div className="text-[11px] text-zinc-500">Age 0–2 · Free</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onChangeInfants(Math.max(0, infants - 1))}
                    className="w-8 h-8 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 font-bold text-zinc-900 cursor-pointer"
                  >
                    −
                  </button>
                  <span className="w-6 text-center text-sm font-extrabold tabular-nums">
                    {infants}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeInfants(Math.min(10, infants + 1))}
                    className="w-8 h-8 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 font-bold text-zinc-900 cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setOpenPopover('none')}
                className="w-full py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-extrabold cursor-pointer"
              >
                Done
              </button>
            </div>
          )}
        </div>

        {/* 2. Date Selector Row + 2-Month Green/Red Calendar Popover */}
        <div className="relative">
          <button
            type="button"
            onClick={() =>
              setOpenPopover((prev) => (prev === 'calendar' ? 'none' : 'calendar'))
            }
            className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
              openPopover === 'calendar'
                ? 'border-zinc-950 bg-white ring-2 ring-zinc-950/10'
                : travelDate
                ? 'border-emerald-300 bg-emerald-50/40 hover:bg-emerald-50'
                : 'border-zinc-200 bg-zinc-50/70 hover:bg-zinc-100/70'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Calendar
                className={`w-4 h-4 shrink-0 ${
                  travelDate ? 'text-emerald-700' : 'text-zinc-600'
                }`}
              />
              <span className="text-sm font-bold text-zinc-900 truncate tabular-nums">
                {travelDate ? formatShortDate(travelDate) : 'Select date'}
              </span>
            </span>
            <ChevronDown
              className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform ${
                openPopover === 'calendar' ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openPopover === 'calendar' && (
            <div className="fixed inset-x-3 top-20 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 z-50 bg-white rounded-2xl border border-zinc-200 shadow-2xl p-4 sm:p-5 sm:w-[600px] max-h-[82vh] overflow-y-auto">
              <div className="flex items-center justify-between gap-2 mb-3 pb-2.5 border-b border-zinc-100">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="p-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-100 text-zinc-700 cursor-pointer"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="text-center">
                  <div className="text-xs font-extrabold text-zinc-950">
                    Select Visit Date · Prices Per Person
                  </div>
                  <div className="text-[11px] font-semibold text-zinc-500">
                    {inventoryModeLabel}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    className="p-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-100 text-zinc-700 cursor-pointer"
                    aria-label="Next month"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenPopover('none')}
                    className="p-1.5 rounded-lg hover:bg-zinc-100 text-zinc-500 sm:hidden cursor-pointer"
                    aria-label="Close calendar"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-5">
                {renderCalendarMonth(month1)}
                <div className="hidden sm:block w-px bg-zinc-100 shrink-0" />
                {renderCalendarMonth(month2)}
              </div>

              <div className="mt-4 pt-3 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-3 text-[11px] font-bold">
                <div className="flex flex-wrap items-center gap-3.5">
                  <span className="inline-flex items-center gap-1.5 text-emerald-700">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                    Available (Price shown)
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-amber-700">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                    Few spots left
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-rose-600">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                    Sold out
                  </span>
                </div>
                <span className="text-zinc-400 font-semibold">
                  Tap any green date to view slots
                </span>
              </div>
            </div>
          )}
        </div>

        {/* 3. Language & Nationality Row */}
        <div className="relative">
          <button
            type="button"
            onClick={() =>
              setOpenPopover((prev) => (prev === 'language' ? 'none' : 'language'))
            }
            className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
              openPopover === 'language'
                ? 'border-zinc-950 bg-white ring-2 ring-zinc-950/10'
                : 'border-zinc-200 bg-zinc-50/70 hover:bg-zinc-100/70'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Globe className="w-4 h-4 text-zinc-600 shrink-0" />
              <span className="text-sm font-bold text-zinc-900 truncate">
                {language} · {originCountry}
              </span>
            </span>
            <ChevronDown
              className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform ${
                openPopover === 'language' ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openPopover === 'language' && (
            <div className="absolute left-0 right-0 top-full mt-2 z-40 bg-white rounded-2xl border border-zinc-200 shadow-xl p-4 space-y-3">
              <div>
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Guide / Voucher Language
                </label>
                <div className="grid grid-cols-1 gap-1">
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeLanguage(opt.id)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                        language === opt.id
                          ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                          : 'hover:bg-zinc-50 text-zinc-800 border border-transparent'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {language === opt.id && <Check className="w-3.5 h-3.5 text-emerald-700" />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-zinc-100">
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Guest Nationality (Tourism Tax)
                </label>
                <select
                  value={originCountry}
                  onChange={(e) => onChangeOriginCountry(e.target.value)}
                  className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2 text-xs font-bold text-zinc-900 outline-none focus:border-emerald-600"
                >
                  {ORIGIN_COUNTRY_OPTIONS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => setOpenPopover('none')}
                className="w-full py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-extrabold cursor-pointer"
              >
                Apply
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Selected Option & Slot Compact Confirmation Line (once checked) */}
      {travelDate && (selectedOptionLabel || selectedSlot) && (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl px-3.5 py-2.5 text-xs space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-extrabold text-emerald-900 truncate">
              {selectedOptionLabel || 'Standard Entry'}
            </span>
            <span className="font-bold text-emerald-700 shrink-0 tabular-nums">
              {selectedSlot || 'Flexible Entry'}
            </span>
          </div>
          <div className="text-[11px] font-semibold text-emerald-800">
            Available · {formatShortDate(travelDate)}
          </div>
        </div>
      )}

      {/* Optional Price Breakdown (shown when date selected or package) */}
      {priceBreakdownSlot}

      {/* Clean Availability Error (only on genuine sold-out conflict) */}
      {travelDate && holdConflictMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 space-y-2 text-xs text-rose-950">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
            <p className="text-[11px] font-semibold leading-relaxed text-rose-900">
              {holdConflictMsg}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshHold}
            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-900 bg-white hover:bg-rose-100 border border-rose-200 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Refresh Availability</span>
          </button>
        </div>
      )}

      {/* Primary Action Button */}
      {isPackage && pkgStep < 3 && onNextPackageStep ? (
        <div className="space-y-2">
          <button
            type="button"
            onClick={onNextPackageStep}
            className="w-full bg-emerald-700 hover:bg-emerald-800 text-white py-3.5 px-4 rounded-xl font-extrabold text-sm shadow-sm transition-colors flex justify-center items-center gap-2 cursor-pointer"
          >
            <span>
              {pkgStep === 1 ? 'Step 2: Customise Hotel & Passes' : 'Step 3: Pick Dates & Review'}
            </span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
          <button
            type="button"
            disabled={lockingHold}
            onClick={() => {
              if (!travelDate) {
                setOpenPopover('calendar');
                return;
              }
              onDirectCheckout();
            }}
            className="w-full py-2 text-xs font-bold text-zinc-600 hover:text-zinc-950 cursor-pointer disabled:opacity-50"
          >
            {lockingHold ? 'Opening Checkout...' : 'Check availability & direct checkout →'}
          </button>
        </div>
      ) : !travelDate || !availabilityChecked ? (
        <button
          type="button"
          onClick={() => {
            if (!travelDate) {
              setOpenPopover('calendar');
            } else {
              onCheckAvailability();
            }
          }}
          className="w-full bg-emerald-700 hover:bg-emerald-800 text-white py-3.5 px-4 rounded-xl font-extrabold text-sm shadow-sm transition-colors flex justify-center items-center gap-2 cursor-pointer"
        >
          <span>Check availability</span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </button>
      ) : (
        <div className="space-y-2">
          <button
            type="button"
            disabled={
              lockingHold ||
              (isSupplierTicket && Boolean(travelDate) && (liveSupplierLoading || !liveSupplierAvailable))
            }
            onClick={onDirectCheckout}
            className="w-full bg-zinc-950 hover:bg-zinc-800 disabled:bg-zinc-300 disabled:text-zinc-500 text-white py-3.5 px-4 rounded-xl font-extrabold text-sm shadow-sm transition-colors flex justify-center items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
          >
            <span>{primaryCheckoutLabel}</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
          <button
            type="button"
            onClick={onCheckAvailability}
            className="w-full py-1.5 text-xs font-bold text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            Change option or starting time
          </button>
        </div>
      )}

      {/* Quiet Policy Footer (GYG-style) */}
      <div className="pt-2 border-t border-zinc-100 flex items-start gap-2.5 text-xs">
        <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="font-bold text-zinc-900">{policyTitle}</div>
          <p className="text-[11px] text-zinc-500 leading-relaxed mt-0.5">{policySubtitle}</p>
          <button
            type="button"
            onClick={onViewPolicy}
            className="text-[11px] font-bold text-emerald-700 hover:underline mt-1 cursor-pointer"
          >
            View policy details
          </button>
        </div>
      </div>

      {extraFooterSlot}
    </div>

    {/* Smooth Scroll-Following Mobile Bottom Booking Bar (shows while scrolling above/past the card) */}
    <div
      className={`lg:hidden fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] inset-x-3 z-30 transition-all duration-300 ease-out ${
        isScrolledFloating && !cardInViewport
          ? 'translate-y-0 opacity-100'
          : 'translate-y-6 opacity-0 pointer-events-none'
      }`}
    >
      <div className="bg-white/95 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-950/15 rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={scrollCardIntoView}
          className="min-w-0 text-left cursor-pointer"
        >
          <div className="flex items-baseline gap-1.5">
            <span className="text-base font-black text-zinc-950 tabular-nums">
              {formatPrice(baseAdultPriceMyr)}
            </span>
            <span className="text-[11px] font-semibold text-zinc-500">/ person</span>
          </div>
          <div className="text-[11px] font-bold text-zinc-600 truncate">
            {travelersLabel} · {travelDate ? formatShortDate(travelDate) : 'Select date'} · {language}
          </div>
        </button>

        <button
          type="button"
          disabled={lockingHold}
          onClick={() => {
            if (!travelDate || !availabilityChecked) {
              scrollCardIntoView();
              if (!travelDate) setOpenPopover('calendar');
              else onCheckAvailability();
            } else {
              onDirectCheckout();
            }
          }}
          className={`shrink-0 px-3.5 py-2.5 rounded-xl font-extrabold text-xs shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
            !travelDate || !availabilityChecked
              ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
              : 'bg-zinc-950 hover:bg-zinc-800 text-white'
          }`}
        >
          <span>
            {!travelDate || !availabilityChecked
              ? 'Check availability'
              : needsAvailabilityCheck
              ? 'Request (RM 0)'
              : 'Checkout'}
          </span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>
    </div>
    </>
  );
}

interface AvailableOptionsSectionProps {
  sectionRef?: RefObject<HTMLDivElement | null>;
  travelDate: string;
  adults: number;
  childrenCount: number;
  language: string;
  locationLabel: string;
  policyShortLine: string;
  options: ProductOptionCardItem[];
  selectedOptionIndex: number;
  selectedTransportKey?: 'car' | 'mpv' | 'van7' | 'van13';
  selectedSlot: string;
  loading: boolean;
  lockingHold: boolean;
  onSelectOption: (opt: ProductOptionCardItem, defaultSlot?: string) => void;
  onSelectTimeSlot: (opt: ProductOptionCardItem, slot: UnifiedTimeSlot) => void;
  onContinueWithOption: (opt: ProductOptionCardItem, slot?: UnifiedTimeSlot) => void;
  formatPrice: (myr: number) => string;
}

export function AvailableOptionsSection({
  sectionRef,
  travelDate,
  adults,
  childrenCount,
  language,
  locationLabel,
  policyShortLine,
  options,
  selectedOptionIndex,
  selectedTransportKey,
  selectedSlot,
  loading,
  lockingHold,
  onSelectOption,
  onSelectTimeSlot,
  onContinueWithOption,
  formatPrice
}: AvailableOptionsSectionProps) {
  if (!travelDate) return null;

  const availableCount = options.filter((o) => !o.isSoldOut).length;

  return (
    <div
      ref={sectionRef}
      className="bg-white p-5 sm:p-6 rounded-2xl border border-zinc-200 shadow-xs space-y-4 scroll-mt-24"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-100">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-zinc-950 tracking-tight">
            {loading
              ? 'Checking live availability...'
              : availableCount > 0
              ? `Choose from ${availableCount} available ${
                  availableCount === 1 ? 'option' : 'options'
                }`
              : 'No available options on this date'}
          </h2>
          <p className="text-xs font-semibold text-zinc-500 mt-0.5 tabular-nums">
            {formatReadableDate(travelDate)} · {adults} Adult{adults > 1 ? 's' : ''}
            {childrenCount > 0 ? `, ${childrenCount} Child${childrenCount > 1 ? 'ren' : ''}` : ''} ·{' '}
            {language}
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-bold">
          {loading ? (
            <span className="inline-flex items-center gap-1.5 text-zinc-600">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              Syncing live slots...
            </span>
          ) : availableCount > 0 ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
              <span className="w-2 h-2 rounded-full bg-emerald-600" />
              Available
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-lg">
              <span className="w-2 h-2 rounded-full bg-rose-600" />
              Sold Out
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[0, 1].map((skeleton) => (
            <div
              key={skeleton}
              className="rounded-2xl border border-zinc-200 p-5 space-y-3 animate-pulse"
            >
              <div className="h-4 w-28 bg-zinc-200 rounded" />
              <div className="h-5 w-3/4 bg-zinc-200 rounded" />
              <div className="h-10 w-full bg-zinc-100 rounded-xl" />
              <div className="h-9 w-full bg-zinc-200 rounded-xl" />
            </div>
          ))}
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 ${
            options.length === 1
              ? 'md:grid-cols-1'
              : options.length === 2
              ? 'md:grid-cols-2'
              : 'md:grid-cols-2 xl:grid-cols-3'
          } gap-4`}
        >
          {options.map((opt) => {
            const isSelected = opt.transportKey
              ? selectedTransportKey === opt.transportKey
              : selectedOptionIndex === opt.optionIndex ||
                (options.length === 1 && selectedOptionIndex === -1);

            const activeSlotObj =
              opt.slots.find((s) => s.timeSlot === selectedSlot && s.available) ||
              opt.slots.find((s) => s.available);

            const lowStock =
              !opt.isSoldOut &&
              opt.spotsLeftSummary !== null &&
              opt.spotsLeftSummary > 0 &&
              opt.spotsLeftSummary <= 4;

            return (
              <div
                key={opt.id}
                className={`rounded-2xl border-2 p-4 sm:p-5 flex flex-col justify-between gap-4 transition-all ${
                  opt.isSoldOut
                    ? 'border-rose-200 bg-rose-50/20 opacity-80'
                    : isSelected
                    ? 'border-emerald-600 bg-white shadow-sm'
                    : 'border-zinc-200 bg-white hover:border-zinc-300'
                }`}
              >
                <div className="space-y-3">
                  {/* Accessible Status Header (Color + Explicit Text Label) */}
                  <div className="flex items-center justify-between gap-2">
                    {opt.isSoldOut ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-rose-800 bg-rose-100 px-2.5 py-0.5 rounded-md">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                        Sold out
                      </span>
                    ) : lowStock ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-rose-800 bg-rose-100 px-2.5 py-0.5 rounded-md tabular-nums">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                        Only {opt.spotsLeftSummary}{' '}
                        {opt.spotsLeftSummary === 1 ? 'spot' : 'spots'} left
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-md tabular-nums">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                        {opt.spotsLeftSummary !== null
                          ? `Available · ${opt.spotsLeftSummary} spots`
                          : 'Available'}
                      </span>
                    )}

                    {isSelected && !opt.isSoldOut && (
                      <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>

                  {/* Option Title & Description */}
                  <div>
                    <h3 className="text-sm sm:text-base font-extrabold text-zinc-950 leading-snug">
                      {opt.title}
                    </h3>
                    {opt.description && (
                      <p className="text-xs text-zinc-600 mt-1 leading-relaxed line-clamp-3">
                        {opt.description}
                      </p>
                    )}
                  </div>

                  {/* Metadata Details (Guide, Location, Policy) */}
                  <div className="space-y-1.5 text-xs text-zinc-700 pt-1">
                    <div className="flex items-center gap-2">
                      <Globe className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      <span>Language: {language}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      <span className="truncate">{locationLabel}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">{policyShortLine}</span>
                    </div>
                  </div>

                  {/* Time Slots Selector (Dual Manual + API merged) */}
                  <div className="pt-2 border-t border-zinc-100 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-zinc-900 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-zinc-500" />
                        Select a starting time
                      </span>
                      <span className="text-[10px] font-bold text-zinc-400">{opt.sourceLabel}</span>
                    </div>

                    {opt.slots.length === 0 ? (
                      <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                        No open time slots remaining for this date.
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {opt.slots.map((slot) => {
                          const slotActive = isSelected && selectedSlot === slot.timeSlot;
                          return (
                            <button
                              key={`${opt.id}-${slot.timeSlot}`}
                              type="button"
                              disabled={!slot.available}
                              onClick={() => onSelectTimeSlot(opt, slot)}
                              className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors tabular-nums ${
                                !slot.available
                                  ? 'bg-rose-50 text-rose-400 border-rose-200 line-through cursor-not-allowed'
                                  : slotActive
                                  ? 'bg-zinc-950 text-white border-zinc-950 cursor-pointer'
                                  : 'bg-white hover:bg-emerald-50 text-zinc-900 border-zinc-300 hover:border-emerald-500 cursor-pointer'
                              }`}
                            >
                              <span>{slot.timeSlot}</span>
                              {slot.available ? (
                                <span
                                  className={`ml-1.5 text-[10px] font-semibold ${
                                    slotActive ? 'text-emerald-300' : 'text-emerald-700'
                                  }`}
                                >
                                  ({slot.spotsLeft})
                                </span>
                              ) : (
                                <span className="ml-1 text-[10px] font-semibold text-rose-600 no-underline">
                                  Full
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Price + Select / Continue CTA */}
                <div className="pt-3 border-t border-zinc-100 space-y-2.5">
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-xl font-black text-zinc-950 tabular-nums">
                        {formatPrice(opt.totalEstimatedMyr)}
                      </span>
                      {opt.originalPriceMyr && opt.originalPriceMyr > opt.totalEstimatedMyr && (
                        <span className="text-xs font-bold text-zinc-400 line-through tabular-nums">
                          {formatPrice(opt.originalPriceMyr)}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-zinc-500 tabular-nums">
                      {adults} Adult{adults > 1 ? 's' : ''} × {formatPrice(opt.adultPriceMyr)}
                      {childrenCount > 0
                        ? ` + ${childrenCount} Child × ${formatPrice(opt.childPriceMyr)}`
                        : ''}{' '}
                      · incl. taxes &amp; fees
                    </div>
                  </div>

                  {opt.isSoldOut ? (
                    <button
                      type="button"
                      disabled
                      className="w-full py-2.5 rounded-xl bg-zinc-100 text-zinc-400 text-xs font-extrabold cursor-not-allowed"
                    >
                      Sold Out for {formatShortDate(travelDate)}
                    </button>
                  ) : isSelected ? (
                    <button
                      type="button"
                      disabled={lockingHold}
                      onClick={() => onContinueWithOption(opt, activeSlotObj)}
                      className="w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-zinc-300 text-white text-sm font-extrabold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>{lockingHold ? 'Opening Checkout...' : 'Continue'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectOption(opt, activeSlotObj?.timeSlot)}
                      className="w-full py-2.5 rounded-xl bg-white hover:bg-emerald-50 text-emerald-800 border-2 border-emerald-700 text-sm font-extrabold transition-colors cursor-pointer"
                    >
                      Select
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

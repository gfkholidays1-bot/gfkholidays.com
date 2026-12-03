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
  X,
  CalendarX2,
  SlidersHorizontal
} from 'lucide-react';
import { Allotment, BookingLanguageOption, GlobalSettings } from '../types';
import { ORIGIN_COUNTRY_OPTIONS } from '../lib/pricing';
import { DEFAULT_BOOKING_LANGUAGES, getSiteCopy } from '../lib/siteConfig';
import GfkBrandLoader from './GfkBrandLoader';
import {
  evaluateCalendarDay,
  formatCompactCalendarPrice,
  formatIsoDateLocal,
  formatReadableDate,
  formatShortDate,
  UnifiedTimeSlot
} from '../lib/availabilityEngine';

export interface ProductOptionCardItem {
  id: string;
  optionIndex: number; // -1 for standard/default option, >=0 for category index
  transportKey?: 'car' | 'mpv' | 'van7' | 'van13';
  packageTierId?: string;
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
  durationLabel?: string;
  locationLabel?: string;
  operatingHours?: string;
  reservePolicy?: string;
  cancellationPolicy?: string;
  policyLabel?: string;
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
  languageOptions?: BookingLanguageOption[];
  globalSettings?: GlobalSettings;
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
  variant?: 'sidebar' | 'gyg-inline';
  openCalendarNonce?: number;
  onNeedHelpDates?: () => void;
}

const WEEKDAYS_SUN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_MON = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function getMonthGrid(year: number, month0: number, weekStartsSunday = false) {
  const firstDay = new Date(year, month0, 1);
  const startOffset = weekStartsSunday ? firstDay.getDay() : (firstDay.getDay() + 6) % 7;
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
  languageOptions,
  globalSettings,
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
  unitLabel = 'per person',
  variant = 'sidebar',
  openCalendarNonce = 0,
  onNeedHelpDates
}: AvailabilitySidebarCardProps) {
  const siteCopy = useMemo(() => getSiteCopy(globalSettings), [globalSettings]);
  const resolvedLanguageOptions = useMemo(
    () =>
      languageOptions && languageOptions.length > 0
        ? languageOptions
        : DEFAULT_BOOKING_LANGUAGES,
    [languageOptions]
  );
  const [openPopover, setOpenPopover] = useState<'none' | 'travelers' | 'calendar' | 'language'>('none');
  const [isScrolledFloating, setIsScrolledFloating] = useState(false);
  const [mobileMonthsCount, setMobileMonthsCount] = useState(3);
  const [showDatesHelpBanner, setShowDatesHelpBanner] = useState(true);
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

  // Allow parent sticky bar ("Check availability") to open the Add Dates modal directly
  useEffect(() => {
    if (openCalendarNonce > 0) {
      setOpenPopover('calendar');
    }
  }, [openCalendarNonce]);

  // Lock body scroll when full-screen mobile modal is open
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isMobileModal =
      (openPopover === 'calendar' || openPopover === 'travelers' || openPopover === 'language') &&
      window.innerWidth < 640;
    if (!isMobileModal) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [openPopover]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (typeof window !== 'undefined' && window.innerWidth < 640) return;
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

  const shiftMonth = (delta: number) => {
    setCalView((prev) => {
      const next = new Date(prev.year, prev.month0 + delta, 1);
      return { year: next.getFullYear(), month0: next.getMonth() };
    });
  };

  const month1 = useMemo(() => getMonthGrid(calView.year, calView.month0, false), [calView]);
  const month2 = useMemo(() => {
    const next = new Date(calView.year, calView.month0 + 1, 1);
    return getMonthGrid(next.getFullYear(), next.getMonth(), false);
  }, [calView]);

  const mobileMonthGrids = useMemo(() => {
    const now = new Date();
    const startYear = Math.min(calView.year, now.getFullYear());
    const startMonth =
      calView.year > now.getFullYear() ? calView.month0 : Math.max(now.getMonth(), calView.month0);
    const list: Array<ReturnType<typeof getMonthGrid>> = [];
    for (let i = 0; i < mobileMonthsCount; i++) {
      const d = new Date(startYear, startMonth + i, 1);
      list.push(getMonthGrid(d.getFullYear(), d.getMonth(), true));
    }
    return list;
  }, [calView, mobileMonthsCount]);

  const totalPax = adults + childrenCount + infants;
  const travelersLabel = useMemo(() => {
    const parts: string[] = [`Adult × ${adults}`];
    if (childrenCount > 0) parts.push(`Child × ${childrenCount}`);
    if (infants > 0) parts.push(`Infant × ${infants}`);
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

  const todayIso = useMemo(() => {
    const now = new Date();
    return formatIsoDateLocal(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const renderDesktopCalendarMonth = (grid: ReturnType<typeof getMonthGrid>) => (
    <div className="flex-1 min-w-[250px]">
      <div className="text-center text-sm font-extrabold text-slate-950 mb-3">{grid.label}</div>
      <div className="grid grid-cols-7 gap-1 mb-1.5">
        {WEEKDAYS_MON.map((wd) => (
          <div key={wd} className="text-center text-[11px] font-bold text-slate-400 py-1">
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
              className={`h-11 rounded-xl flex flex-col items-center justify-center leading-tight transition-colors tabular-nums ${
                isSelected
                  ? 'bg-blue-600 text-white shadow-xs cursor-pointer'
                  : info.status === 'past'
                  ? 'text-slate-300 cursor-not-allowed'
                  : info.status === 'sold_out'
                  ? 'bg-rose-50/80 text-rose-400 border border-rose-200/70 cursor-not-allowed'
                  : info.status === 'limited'
                  ? 'bg-amber-50/70 hover:bg-amber-100/80 text-slate-950 border border-amber-200 cursor-pointer'
                  : 'hover:bg-blue-50 text-slate-950 border border-transparent hover:border-blue-200 cursor-pointer'
              }`}
            >
              <span
                className={`text-xs font-bold ${
                  info.status === 'sold_out' || info.status === 'past' ? 'line-through' : ''
                }`}
              >
                {day}
              </span>
              {info.status === 'past' ? null : info.status === 'sold_out' ? (
                <span className="text-[9px] font-bold text-rose-600">Full</span>
              ) : (
                <span
                  className={`text-[9px] font-bold truncate max-w-full px-0.5 ${
                    isSelected
                      ? 'text-blue-100'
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

  // Full-Screen Mobile "Add dates" Modal (Matches GetYourGuide Mobile Calendar Step)
  const renderMobileCalendarModal = () => (
    <div
      className="sm:hidden fixed inset-0 z-[95] bg-white text-slate-950 flex flex-col animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Add dates"
    >
      {/* Top Modal Header */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 shrink-0 bg-white">
        <button
          type="button"
          onClick={() => setOpenPopover('none')}
          aria-label="Close calendar"
          className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-800 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
        <h2 className="text-base font-extrabold text-slate-950 tracking-tight">Add dates</h2>
        <div className="w-10" aria-hidden="true" />
      </div>

      {/* Sticky Weekday Row (Sun -> Sat) */}
      <div className="grid grid-cols-7 px-3 py-2.5 border-b border-slate-200 bg-slate-50/80 shrink-0">
        {WEEKDAYS_SUN.map((wd) => (
          <div key={wd} className="text-center text-xs font-semibold text-slate-500">
            {wd}
          </div>
        ))}
      </div>

      {/* Scrollable Multi-Month Calendar */}
      <div className="flex-1 overflow-y-auto px-3 py-5 space-y-7">
        {mobileMonthGrids.map((grid) => (
          <div key={`${grid.year}-${grid.month0}`} className="space-y-3">
            <h3 className="text-base font-extrabold text-slate-950 px-1.5">{grid.label}</h3>
            <div className="grid grid-cols-7 gap-y-2 gap-x-1">
              {grid.cells.map((day, idx) => {
                if (day === null) {
                  return <div key={`m-empty-${idx}`} className="h-12" />;
                }
                const iso = formatIsoDateLocal(grid.year, grid.month0, day);
                const info = evaluateCalendarDay(iso, tomorrowStr, {
                  productAllotments,
                  baseAdultPriceMyr,
                  requestedPax: totalPax,
                  isSupplierTicket
                });
                const isToday = iso === todayIso;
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
                    className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center leading-tight transition-colors tabular-nums ${
                      isSelected
                        ? 'bg-blue-600 text-white shadow-sm cursor-pointer'
                        : isToday
                        ? 'border-2 border-slate-400 text-slate-400 cursor-not-allowed'
                        : info.status === 'past'
                        ? 'text-slate-300 cursor-not-allowed'
                        : info.status === 'sold_out'
                        ? 'text-slate-300 bg-slate-50 cursor-not-allowed'
                        : info.status === 'limited'
                        ? 'bg-amber-50/70 hover:bg-amber-100 text-slate-950 cursor-pointer'
                        : 'hover:bg-blue-50 active:bg-blue-100 text-slate-950 cursor-pointer'
                    }`}
                  >
                    <span
                      className={`text-sm font-bold ${
                        isDisabled ? 'line-through font-medium' : ''
                      }`}
                    >
                      {day}
                    </span>
                    {!isDisabled && (
                      <span
                        className={`text-[9.5px] font-bold truncate max-w-full px-0.5 mt-0.5 ${
                          isSelected
                            ? 'text-blue-100'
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
        ))}

        <div className="pt-1 pb-6 flex justify-center">
          <button
            type="button"
            onClick={() => setMobileMonthsCount((c) => Math.min(12, c + 3))}
            className="px-5 py-2.5 rounded-full border border-slate-300 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            Load more months
          </button>
        </div>
      </div>

      {/* Bottom Helper Strip (Matches Screenshot 4) */}
      {showDatesHelpBanner && (
        <div className="px-4 py-3 border-t border-slate-200 bg-white pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] shrink-0">
          <div className="rounded-2xl bg-[#1E3A6D] text-white px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <CalendarX2 className="w-5 h-5 text-blue-200 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs font-extrabold leading-snug">Dates not available?</div>
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopover('none');
                    onNeedHelpDates?.();
                  }}
                  className="text-xs text-blue-100 underline text-left mt-0.5 cursor-pointer"
                >
                  Ask our Malaysia team for custom dates
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowDatesHelpBanner(false)}
              aria-label="Dismiss tip"
              className="p-1.5 rounded-full text-blue-200 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );

  // Shared Participants Sheet / Popover Content
  const renderTravelersContent = () => (
    <div className="space-y-4">
      <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
        <span className="text-sm font-extrabold text-slate-950">Select participants</span>
        <button
          type="button"
          onClick={() => setOpenPopover('none')}
          className="p-1.5 rounded-full bg-slate-100 text-slate-600 hover:text-slate-950 cursor-pointer"
          aria-label="Close participants"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-950">Adult</div>
            <div className="text-xs text-slate-500 tabular-nums">
              Age 12+ · {formatPrice(baseAdultPriceMyr)}
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onChangeAdults(Math.max(1, adults - 1))}
              className="w-10 h-10 rounded-full border border-slate-300 bg-white hover:bg-slate-50 font-bold text-lg text-slate-900 flex items-center justify-center cursor-pointer"
            >
              −
            </button>
            <span className="w-6 text-center text-sm font-extrabold text-slate-950 tabular-nums">
              {adults}
            </span>
            <button
              type="button"
              onClick={() => onChangeAdults(Math.min(30, adults + 1))}
              className="w-10 h-10 rounded-full border border-slate-300 bg-white hover:bg-slate-50 font-bold text-lg text-slate-900 flex items-center justify-center cursor-pointer"
            >
              +
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-950">Child</div>
            <div className="text-xs text-emerald-700 font-semibold tabular-nums">
              Age 3–11 · {formatPrice(childPriceMyr)}
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onChangeChildren(Math.max(0, childrenCount - 1))}
              className="w-10 h-10 rounded-full border border-slate-300 bg-white hover:bg-slate-50 font-bold text-lg text-slate-900 flex items-center justify-center cursor-pointer"
            >
              −
            </button>
            <span className="w-6 text-center text-sm font-extrabold text-slate-950 tabular-nums">
              {childrenCount}
            </span>
            <button
              type="button"
              onClick={() => onChangeChildren(Math.min(20, childrenCount + 1))}
              className="w-10 h-10 rounded-full border border-slate-300 bg-white hover:bg-slate-50 font-bold text-lg text-slate-900 flex items-center justify-center cursor-pointer"
            >
              +
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-950">Infant</div>
            <div className="text-xs text-slate-500">Age 0–2 · Free</div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onChangeInfants(Math.max(0, infants - 1))}
              className="w-10 h-10 rounded-full border border-slate-300 bg-white hover:bg-slate-50 font-bold text-lg text-slate-900 flex items-center justify-center cursor-pointer"
            >
              −
            </button>
            <span className="w-6 text-center text-sm font-extrabold text-slate-950 tabular-nums">
              {infants}
            </span>
            <button
              type="button"
              onClick={() => onChangeInfants(Math.min(10, infants + 1))}
              className="w-10 h-10 rounded-full border border-slate-300 bg-white hover:bg-slate-50 font-bold text-lg text-slate-900 flex items-center justify-center cursor-pointer"
            >
              +
            </button>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setOpenPopover('none')}
        className="w-full py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold cursor-pointer"
      >
        Apply
      </button>
    </div>
  );

  // Shared Language & Nationality Sheet / Popover Content
  const renderLanguageContent = () => (
    <div className="space-y-4">
      <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
        <span className="text-sm font-extrabold text-slate-950">Language &amp; Nationality</span>
        <button
          type="button"
          onClick={() => setOpenPopover('none')}
          className="p-1.5 rounded-full bg-slate-100 text-slate-600 hover:text-slate-950 cursor-pointer"
          aria-label="Close language"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div>
        <label className="block text-xs font-bold text-slate-500 mb-2">
          Guide / Voucher Language
        </label>
        <div className="grid grid-cols-1 gap-1.5">
          {resolvedLanguageOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeLanguage(opt.id)}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-bold cursor-pointer ${
                language === opt.id
                  ? 'bg-blue-50 text-blue-900 border border-blue-200'
                  : 'hover:bg-slate-50 text-slate-800 border border-slate-200/70'
              }`}
            >
              <span>{opt.label}</span>
              {language === opt.id && <Check className="w-4 h-4 text-blue-600" />}
            </button>
          ))}
        </div>
      </div>

      <div className="pt-2 border-t border-slate-100">
        <label className="block text-xs font-bold text-slate-500 mb-1.5">
          Guest Nationality (Tourism Tax)
        </label>
        <select
          value={originCountry}
          onChange={(e) => onChangeOriginCountry(e.target.value)}
          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 outline-none focus:border-blue-600"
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
        className="w-full py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold cursor-pointer"
      >
        Apply
      </button>
    </div>
  );

  // =========================================================================
  // VARIANT A: GETYOURGUIDE-STYLE MOBILE INLINE NAVY CARD (Matches Screenshots 3 & 5)
  // =========================================================================
  if (variant === 'gyg-inline') {
    return (
      <>
        <div
          ref={containerRef}
          className="bg-[#152541] text-white rounded-3xl p-5 shadow-md border border-slate-700/60 space-y-3.5"
        >
          <h2 className="text-center text-lg font-extrabold tracking-tight text-white">
            Select participants and date
          </h2>

          <div className="space-y-2.5">
            {/* 1. Participants Pill Button */}
            <button
              type="button"
              onClick={() => setOpenPopover('travelers')}
              className="w-full flex items-center justify-between gap-2 px-4 py-3 rounded-full bg-[#0E192D] border border-slate-500/70 hover:border-slate-300 text-left transition-colors cursor-pointer min-h-[48px]"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Users className="w-4 h-4 text-slate-200 shrink-0" />
                <span className="text-sm font-bold text-white truncate tabular-nums">
                  {travelersLabel}
                </span>
              </span>
              <ChevronDown className="w-4 h-4 text-slate-300 shrink-0" />
            </button>

            {/* 2. Date Pill Button */}
            <button
              type="button"
              onClick={() => setOpenPopover('calendar')}
              className="w-full flex items-center justify-between gap-2 px-4 py-3 rounded-full bg-[#0E192D] border border-slate-500/70 hover:border-slate-300 text-left transition-colors cursor-pointer min-h-[48px]"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Calendar className="w-4 h-4 text-slate-200 shrink-0" />
                <span className="text-sm font-bold text-white truncate tabular-nums">
                  {travelDate ? formatShortDate(travelDate) : 'Select date'}
                </span>
              </span>
              <ChevronDown className="w-4 h-4 text-slate-300 shrink-0" />
            </button>
          </div>

          {/* Primary Blue Pill CTA (Shown cleanly before availability is loaded, or to refresh) */}
          {(!travelDate || !availabilityChecked) && (
            <button
              type="button"
              onClick={() => {
                if (!travelDate) {
                  setOpenPopover('calendar');
                } else {
                  onCheckAvailability();
                }
              }}
              className="w-full py-3.5 px-5 rounded-full bg-[#4FA3FF] hover:bg-[#3B93F5] active:scale-[0.99] text-slate-950 font-extrabold text-[15px] shadow-sm transition-all cursor-pointer min-h-[48px]"
            >
              {siteCopy.productCheckAvailabilityCta}
            </button>
          )}

          {/* Subtle Language / Nationality Toggle Row */}
          <div className="flex items-center justify-between pt-1 text-xs text-slate-300">
            <button
              type="button"
              onClick={() => setOpenPopover('language')}
              className="inline-flex items-center gap-1.5 text-blue-200 hover:text-white font-semibold cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {language} · {originCountry}
              </span>
            </button>
            <span className="text-[11px] font-bold text-slate-300 tabular-nums shrink-0">
              From {formatPrice(baseAdultPriceMyr)}
            </span>
          </div>

          {travelDate && holdConflictMsg && (
            <div className="bg-rose-950/70 border border-rose-400/50 rounded-2xl p-3 space-y-2 text-xs text-rose-100">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                <p className="text-xs leading-relaxed break-words">{holdConflictMsg}</p>
              </div>
              <button
                type="button"
                onClick={onRefreshHold}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-rose-700 hover:bg-rose-600 px-3 py-1.5 rounded-full cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh Availability</span>
              </button>
            </div>
          )}
        </div>

        {/* Full-screen Mobile Modals / Bottom Sheets */}
        {openPopover === 'calendar' && renderMobileCalendarModal()}

        {openPopover === 'travelers' && (
          <div
            className="fixed inset-0 z-[95] bg-black/60 backdrop-blur-xs flex flex-col justify-end sm:items-center sm:justify-center"
            onClick={() => setOpenPopover('none')}
          >
            <div
              className="w-full sm:max-w-md bg-white text-slate-950 rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1 rounded-full bg-slate-200 mx-auto mb-4 sm:hidden" />
              {renderTravelersContent()}
            </div>
          </div>
        )}

        {openPopover === 'language' && (
          <div
            className="fixed inset-0 z-[95] bg-black/60 backdrop-blur-xs flex flex-col justify-end sm:items-center sm:justify-center"
            onClick={() => setOpenPopover('none')}
          >
            <div
              className="w-full sm:max-w-md bg-white text-slate-950 rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] shadow-2xl max-h-[85vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1 rounded-full bg-slate-200 mx-auto mb-4 sm:hidden" />
              {renderLanguageContent()}
            </div>
          </div>
        )}
      </>
    );
  }

  // =========================================================================
  // VARIANT B: DESKTOP STICKY RIGHT-HAND BOOKING SIDEBAR
  // =========================================================================
  const primaryCheckoutLabel = lockingHold
    ? 'Opening Checkout...'
    : isSupplierTicket && !liveSupplierLoading && !liveSupplierAvailable
    ? 'Selected Date Sold Out'
    : needsAvailabilityCheck
    ? 'Request Confirmation (RM 0 Now)'
    : 'Continue to Checkout';

  return (
    <>
      <div
        ref={containerRef}
        className={`bg-white p-5 rounded-2xl border max-lg:relative lg:sticky lg:top-24 lg:z-20 space-y-4 transition-[box-shadow,border-color,transform] duration-300 ease-out will-change-transform ${
          isScrolledFloating
            ? 'border-slate-300/90 lg:shadow-xl lg:shadow-slate-950/10 lg:ring-1 lg:ring-slate-950/5'
            : 'border-slate-200 shadow-xs'
        }`}
      >
        {/* Top Price Header */}
        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-semibold text-slate-500">From</span>
                {originalAdultPriceMyr && originalAdultPriceMyr > baseAdultPriceMyr && (
                  <span className="text-xs font-bold text-slate-400 line-through tabular-nums">
                    {formatPrice(originalAdultPriceMyr)}
                  </span>
                )}
              </div>
              <div className="flex items-baseline gap-1.5 mt-0.5 flex-wrap">
                <span className="text-2xl sm:text-[26px] font-extrabold text-slate-950 tracking-tight tabular-nums">
                  {formatPrice(baseAdultPriceMyr)}
                </span>
                <span className="text-xs font-semibold text-slate-500">{unitLabel}</span>
              </div>
            </div>
            {isPackage && (
              <span className="text-xs font-bold text-emerald-700 shrink-0">Step {pkgStep} of 3</span>
            )}
          </div>
        </div>

        {/* Stacked Interactive Selector Rows */}
        <div className="space-y-2 relative">
          {/* 1. Travelers Selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() =>
                setOpenPopover((prev) => (prev === 'travelers' ? 'none' : 'travelers'))
              }
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                openPopover === 'travelers'
                  ? 'border-slate-950 bg-white ring-2 ring-slate-950/10'
                  : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/70'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Users className="w-4 h-4 text-slate-600 shrink-0" />
                <span className="text-sm font-bold text-slate-900 truncate tabular-nums">
                  {travelersLabel}
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                  openPopover === 'travelers' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {openPopover === 'travelers' && (
              <div className="hidden sm:block absolute left-0 right-0 top-full mt-2 z-40 bg-white rounded-2xl border border-slate-200 shadow-xl p-4">
                {renderTravelersContent()}
              </div>
            )}
          </div>

          {/* 2. Date Selector + 2-Month Desktop Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() =>
                setOpenPopover((prev) => (prev === 'calendar' ? 'none' : 'calendar'))
              }
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                openPopover === 'calendar'
                  ? 'border-slate-950 bg-white ring-2 ring-slate-950/10'
                  : travelDate
                  ? 'border-blue-300 bg-blue-50/40 hover:bg-blue-50'
                  : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/70'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Calendar
                  className={`w-4 h-4 shrink-0 ${
                    travelDate ? 'text-blue-700' : 'text-slate-600'
                  }`}
                />
                <span className="text-sm font-bold text-slate-900 truncate tabular-nums">
                  {travelDate ? formatShortDate(travelDate) : 'Select date'}
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                  openPopover === 'calendar' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {openPopover === 'calendar' && (
              <div className="hidden sm:block absolute right-0 top-full mt-2 z-50 bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 w-[600px] max-h-[82vh] overflow-y-auto">
                <div className="flex items-center justify-between gap-2 mb-3 pb-2.5 border-b border-slate-100">
                  <button
                    type="button"
                    onClick={() => shiftMonth(-1)}
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                    aria-label="Previous month"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <div className="text-center">
                    <div className="text-xs font-extrabold text-slate-950">
                      Select Visit Date · Prices Per Person
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500">
                      {inventoryModeLabel}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                    aria-label="Next month"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-row gap-5">
                  {renderDesktopCalendarMonth(month1)}
                  <div className="w-px bg-slate-100 shrink-0" />
                  {renderDesktopCalendarMonth(month2)}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-[11px] font-bold">
                  <div className="flex flex-wrap items-center gap-3.5">
                    <span className="inline-flex items-center gap-1.5 text-emerald-700">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                      Available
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
                  <span className="text-slate-400 font-semibold">
                    Click a date to see options &amp; slots
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* 3. Language & Nationality Selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() =>
                setOpenPopover((prev) => (prev === 'language' ? 'none' : 'language'))
              }
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                openPopover === 'language'
                  ? 'border-slate-950 bg-white ring-2 ring-slate-950/10'
                  : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/70'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Globe className="w-4 h-4 text-slate-600 shrink-0" />
                <span className="text-sm font-bold text-slate-900 truncate">
                  {language} · {originCountry}
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                  openPopover === 'language' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {openPopover === 'language' && (
              <div className="hidden sm:block absolute left-0 right-0 top-full mt-2 z-40 bg-white rounded-2xl border border-slate-200 shadow-xl p-4">
                {renderLanguageContent()}
              </div>
            )}
          </div>
        </div>

        {/* Selected Option & Slot Confirmation Box (Cleanly Stacked — Zero Truncation Glitch) */}
        {travelDate && (selectedOptionLabel || selectedSlot) && (
          <div className="bg-emerald-50/75 border border-emerald-200 rounded-xl px-3.5 py-2.5 text-xs space-y-1">
            <div className="font-extrabold text-emerald-950 leading-snug break-words">
              {selectedOptionLabel || 'Standard Entry'}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-semibold text-emerald-800">
              <span className="tabular-nums break-words">{selectedSlot || 'Flexible Entry'}</span>
              <span className="shrink-0">Available · {formatShortDate(travelDate)}</span>
            </div>
          </div>
        )}

        {/* Optional Price Breakdown */}
        {priceBreakdownSlot}

        {/* Availability Conflict Message */}
        {travelDate && holdConflictMsg && (
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 space-y-2 text-xs text-rose-950">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <p className="text-[11px] font-semibold leading-relaxed text-rose-900 break-words">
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
              className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3.5 px-4 rounded-full font-bold text-sm shadow-sm transition-colors flex justify-center items-center gap-2 cursor-pointer"
            >
              <span>
                {pkgStep === 1 ? 'Customise Hotel & Passes' : 'Pick Dates & Review'}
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
              className="w-full py-2 text-xs font-bold text-slate-600 hover:text-slate-950 cursor-pointer disabled:opacity-50"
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
            className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3.5 px-4 rounded-full font-bold text-sm shadow-sm transition-colors flex justify-center items-center gap-2 cursor-pointer"
          >
            <span>{siteCopy.productCheckAvailabilityCta}</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        ) : (
          <div className="space-y-2">
            <button
              type="button"
              disabled={
                lockingHold ||
                (isSupplierTicket &&
                  Boolean(travelDate) &&
                  (liveSupplierLoading || !liveSupplierAvailable))
              }
              onClick={onDirectCheckout}
              className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 text-white py-3.5 px-4 rounded-full font-bold text-sm shadow-sm transition-colors flex justify-center items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
            >
              <span>{primaryCheckoutLabel}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
            <button
              type="button"
              onClick={onCheckAvailability}
              className="w-full py-1.5 text-xs font-bold text-blue-700 hover:text-blue-900 cursor-pointer"
            >
              View options &amp; starting times
            </button>
          </div>
        )}

        {/* Quiet Policy Footer */}
        <div className="pt-2.5 border-t border-slate-100 flex items-start gap-2.5 text-xs">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="font-bold text-slate-900">{policyTitle}</div>
            <p className="text-[11px] text-slate-500 leading-relaxed mt-0.5 break-words">
              {policySubtitle}
            </p>
            <button
              type="button"
              onClick={onViewPolicy}
              className="text-[11px] font-bold text-blue-700 hover:underline mt-1 cursor-pointer"
            >
              View policy details
            </button>
          </div>
        </div>

        {extraFooterSlot}
      </div>

      {/* Fallback Mobile Modals if sidebar is ever triggered on < sm */}
      {openPopover === 'calendar' && renderMobileCalendarModal()}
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
  durationLabel?: string;
  options: ProductOptionCardItem[];
  selectedOptionIndex: number;
  selectedTransportKey?: 'car' | 'mpv' | 'van7' | 'van13';
  selectedPackageTierId?: string;
  selectedSlot: string;
  loading: boolean;
  lockingHold: boolean;
  isPackage?: boolean;
  onCustomizePackage?: () => void;
  onSelectOption: (opt: ProductOptionCardItem, defaultSlot?: string) => void;
  onSelectTimeSlot: (opt: ProductOptionCardItem, slot: UnifiedTimeSlot) => void;
  onContinueWithOption: (opt: ProductOptionCardItem, slot?: UnifiedTimeSlot) => void;
  formatPrice: (myr: number) => string;
  globalSettings?: GlobalSettings;
}

export function AvailableOptionsSection({
  sectionRef,
  travelDate,
  adults,
  childrenCount,
  language,
  locationLabel,
  policyShortLine,
  durationLabel,
  options,
  selectedOptionIndex,
  selectedTransportKey,
  selectedPackageTierId,
  selectedSlot,
  loading,
  lockingHold,
  isPackage = false,
  onCustomizePackage,
  onSelectOption,
  onSelectTimeSlot,
  onContinueWithOption,
  formatPrice,
  globalSettings
}: AvailableOptionsSectionProps) {
  const siteCopy = useMemo(() => getSiteCopy(globalSettings), [globalSettings]);
  if (!travelDate) return null;

  const availableCount = options.filter((o) => !o.isSoldOut).length;
  const multipleOnMobile = options.length > 1;

  return (
    <div ref={sectionRef} className="space-y-3.5 scroll-mt-20 min-w-0">
      {/* Clean Header (Matches GetYourGuide "Choose from N available options") */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-950 tracking-tight leading-snug">
            {loading
              ? 'Checking live availability...'
              : availableCount > 0
              ? `Choose from ${availableCount} available ${
                  availableCount === 1 ? 'option' : 'options'
                }`
              : 'No available options on this date'}
          </h2>
          <p className="text-xs font-medium text-slate-500 mt-0.5 tabular-nums break-words">
            {formatReadableDate(travelDate)} · {adults} Adult{adults > 1 ? 's' : ''}
            {childrenCount > 0 ? `, ${childrenCount} Child${childrenCount > 1 ? 'ren' : ''}` : ''} ·{' '}
            {language}
          </p>
        </div>

        {loading && (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>Syncing live slots...</span>
          </span>
        )}
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white">
          <GfkBrandLoader
            settings={globalSettings}
            variant="section"
            label="Checking live availability & time slots..."
          />
        </div>
      ) : (
        /* Mobile: Horizontal swipeable snap cards when >1 option (exact GYG Screenshot 3), Desktop: Clean responsive grid */
        <div
          className={
            multipleOnMobile
              ? 'flex md:grid md:grid-cols-2 gap-3.5 overflow-x-auto md:overflow-visible snap-x snap-mandatory pb-2 md:pb-0 -mx-3.5 px-3.5 md:mx-0 md:px-0 no-scrollbar'
              : 'grid grid-cols-1 gap-4'
          }
        >
          {options.map((opt) => {
            const isSelected = opt.packageTierId
              ? selectedPackageTierId === opt.packageTierId
              : opt.transportKey
              ? selectedTransportKey === opt.transportKey
              : selectedOptionIndex === opt.optionIndex ||
                (selectedOptionIndex === -1 && (opt.optionIndex === 0 || options.length === 1));

            const activeSlotObj =
              opt.slots.find((s) => s.timeSlot === selectedSlot && s.available) ||
              opt.slots.find((s) => s.available);

            const lowStock =
              !opt.isSoldOut &&
              opt.spotsLeftSummary !== null &&
              opt.spotsLeftSummary > 0 &&
              opt.spotsLeftSummary <= 8;

            const discountPct =
              opt.originalPriceMyr && opt.originalPriceMyr > opt.totalEstimatedMyr
                ? Math.round(
                    ((opt.originalPriceMyr - opt.totalEstimatedMyr) / opt.originalPriceMyr) * 100
                  )
                : 0;

            return (
              <div
                key={opt.id}
                onClick={() => {
                  if (!opt.isSoldOut && !isSelected) {
                    onSelectOption(opt, activeSlotObj?.timeSlot);
                  }
                }}
                className={`${
                  multipleOnMobile
                    ? 'w-[86vw] max-w-[345px] md:w-auto md:max-w-none shrink-0 snap-start'
                    : 'w-full'
                } min-w-0 rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 bg-white transition-all ${
                  opt.isSoldOut
                    ? 'border-rose-200 bg-rose-50/20 opacity-80'
                    : isSelected
                    ? 'border-blue-600 ring-1 ring-blue-600/20 shadow-sm'
                    : 'border-slate-200 hover:border-slate-300 shadow-xs'
                }`}
              >
                <div className="space-y-3 min-w-0">
                  {/* Availability Badge + Selected Indicator */}
                  <div className="flex items-center justify-between gap-2">
                    {opt.isSoldOut ? (
                      <span className="inline-block text-xs font-bold text-rose-800 bg-rose-100 px-2.5 py-1 rounded-md">
                        Sold out
                      </span>
                    ) : lowStock ? (
                      <span className="inline-block text-xs font-bold text-rose-900 bg-rose-100 px-2.5 py-1 rounded-md tabular-nums">
                        Only {opt.spotsLeftSummary}{' '}
                        {opt.spotsLeftSummary === 1 ? 'spot' : 'spots'} left
                      </span>
                    ) : (
                      <span className="inline-block text-xs font-bold text-emerald-900 bg-emerald-100 px-2.5 py-1 rounded-md tabular-nums">
                        {opt.spotsLeftSummary !== null
                          ? `Available · ${opt.spotsLeftSummary} spots`
                          : 'Available'}
                      </span>
                    )}

                    {isSelected && !opt.isSoldOut && (
                      <span className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>

                  {/* Option Title & Description (Never Clipped) */}
                  <div className="min-w-0">
                    <h3 className="text-base font-extrabold text-slate-950 leading-snug break-words">
                      {opt.title}
                    </h3>
                    {opt.description && (
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed line-clamp-3 break-words">
                        {opt.description}
                      </p>
                    )}
                  </div>

                  {/* Clean Icon Metadata Rows (Matches Screenshot 3) */}
                  <div className="space-y-2 text-[13px] text-slate-700 pt-1">
                    {(opt.durationLabel || durationLabel) && (
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Clock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                        <span className="break-words leading-snug">
                          {opt.durationLabel || durationLabel}
                        </span>
                      </div>
                    )}
                    <div className="flex items-start gap-2.5 min-w-0">
                      <MapPin className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                      <span className="break-words leading-snug">{opt.locationLabel || locationLabel}</span>
                    </div>
                    <div className="flex items-start gap-2.5 min-w-0">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span className="break-words leading-snug">
                        {opt.reservePolicy || opt.policyLabel || policyShortLine}
                      </span>
                    </div>
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Calendar className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                      <span className="break-words leading-snug">
                        {opt.cancellationPolicy || `Instant booking confirmation · ${language}`}
                      </span>
                    </div>
                  </div>

                  {/* Operating Hours / Starting Time Slots */}
                  <div className="pt-3 border-t border-slate-200/80 space-y-2">
                    <div className="text-xs font-extrabold text-slate-900">
                      {opt.slots.length > 1 ? 'Select a starting time:' : 'Operating hours:'}
                    </div>
                    <div className="text-xs text-slate-600 font-medium">
                      {formatReadableDate(travelDate)}
                    </div>
                    {opt.operatingHours && (
                      <div className="text-xs font-bold text-slate-900 tabular-nums">
                        {opt.operatingHours}
                      </div>
                    )}

                    {opt.slots.length === 0 ? (
                      <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                        No open time slots remaining for this date.
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {opt.slots.map((slot) => {
                          const slotActive =
                            isSelected &&
                            (selectedSlot === slot.timeSlot ||
                              (!selectedSlot && activeSlotObj?.timeSlot === slot.timeSlot));
                          return (
                            <button
                              key={`${opt.id}-${slot.timeSlot}`}
                              type="button"
                              disabled={!slot.available}
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectTimeSlot(opt, slot);
                              }}
                              className={`px-3 py-2 rounded-xl border text-xs font-bold transition-colors text-left leading-snug break-words tabular-nums max-w-full ${
                                !slot.available
                                  ? 'bg-slate-50 text-slate-400 border-slate-200 line-through cursor-not-allowed'
                                  : slotActive
                                  ? 'bg-slate-950 text-white border-slate-950 cursor-pointer'
                                  : 'bg-slate-50 hover:bg-blue-50 text-slate-900 border-slate-200 hover:border-blue-400 cursor-pointer'
                              }`}
                            >
                              <span>{slot.timeSlot}</span>
                              {slot.available && slot.source !== 'standard' && (
                                <span
                                  className={`ml-1.5 text-[10.5px] font-semibold ${
                                    slotActive ? 'text-blue-200' : 'text-emerald-700'
                                  }`}
                                >
                                  ({slot.spotsLeft} left)
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Price Summary + Full-Width Blue "Continue" Pill Button (Matches Screenshot 3) */}
                <div className="pt-3 border-t border-slate-200/80 space-y-3">
                  <div className="space-y-0.5">
                    <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5 tabular-nums">
                      <span className="text-xl font-extrabold text-slate-950 tracking-tight">
                        {formatPrice(opt.totalEstimatedMyr)}
                      </span>
                      {opt.originalPriceMyr && opt.originalPriceMyr > opt.totalEstimatedMyr && (
                        <span className="text-xs font-semibold text-slate-400 line-through">
                          {formatPrice(opt.originalPriceMyr)}
                        </span>
                      )}
                      {discountPct > 0 && (
                        <span className="text-xs font-bold text-rose-600">−{discountPct}%</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 tabular-nums break-words">
                      {adults} Adult{adults > 1 ? 's' : ''} × {formatPrice(opt.adultPriceMyr)}
                      {childrenCount > 0
                        ? ` + ${childrenCount} Child × ${formatPrice(opt.childPriceMyr)}`
                        : ''}
                    </div>
                    <div className="text-[11px] text-slate-500">All taxes and fees included</div>
                  </div>

                  {opt.isSoldOut ? (
                    <button
                      type="button"
                      disabled
                      className="w-full py-3 rounded-full bg-slate-100 text-slate-400 text-sm font-bold cursor-not-allowed"
                    >
                      Sold out for {formatShortDate(travelDate)}
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={lockingHold}
                        onClick={(e) => {
                          e.stopPropagation();
                          onContinueWithOption(opt, activeSlotObj);
                        }}
                        className="w-full py-3 px-4 rounded-full bg-[#3B82F6] hover:bg-blue-600 active:scale-[0.99] disabled:bg-slate-300 text-white text-sm font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer min-h-[46px]"
                      >
                        <span>{lockingHold ? 'Opening Checkout...' : siteCopy.productContinueCheckoutCta}</span>
                      </button>

                      {isPackage && onCustomizePackage && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectOption(opt, activeSlotObj?.timeSlot);
                            onCustomizePackage();
                          }}
                          className="w-full py-2 px-3 rounded-full border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Customise hotel, passes &amp; ride</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {multipleOnMobile && !loading && (
        <p className="md:hidden text-[11px] text-center text-slate-500 font-medium">
          Swipe left or right to compare all {options.length} options
        </p>
      )}
    </div>
  );
}

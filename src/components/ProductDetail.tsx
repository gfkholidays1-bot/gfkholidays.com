import { useState, useMemo, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Star,
  MapPin,
  Info,
  ArrowRight,
  Briefcase,
  Clock,
  Calendar,
  Check,
  Car,
  Flame,
  ExternalLink,
  ShieldCheck,
  Camera,
  Building2,
  Ticket as TicketIcon,
  Globe,
  Plus,
  Minus,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Users,
  UtensilsCrossed,
  X,
  Maximize2
} from 'lucide-react';
import {
  acquireInventoryHold,
  fetchSlotHoldStatus,
  SlotHoldStatus
} from '../lib/inventoryHold';
import {
  buildUnifiedTimeSlots,
  getProductAllotments,
  UnifiedTimeSlot
} from '../lib/availabilityEngine';
import {
  AvailabilitySidebarCard,
  AvailableOptionsSection,
  ProductOptionCardItem
} from './AvailabilityBookingPanel';
import {
  extractInclusionsExclusions,
  formatDaysNights,
  formatItineraryDayDetails
} from '../lib/editorialCopy';
import {
  Allotment,
  BookingAddonSelection,
  BookingCustomisations,
  GlobalSettings,
  Hotel,
  Ticket,
  TransportRoute
} from '../types';
import {
  getMergedSupplierConfig,
  resolveEffectiveTicketPrice,
  resolveEffectiveOptionPrice,
  applyMarkupToLiveNetRate
} from '../lib/supplierPricing';
import { apiFetch } from '../lib/csrf';
import { useCurrencyRate } from '../lib/currency';
import {
  getOptimizedImageUrl,
  parsePhotoPosition,
  resolveCatalogGallery,
  resolveCatalogPhoto
} from '../lib/photoStorage';
import PhotoLightboxModal from './PhotoLightboxModal';
import {
  calculateTripPricing,
  estimateAddonMyrSum,
  getTicketPolicyBadge,
  HOTEL_TIER_OPTIONS,
  isCompletePackageProduct,
  isHotelProduct,
  isInstantVoucherProduct,
  ORIGIN_COUNTRY_OPTIONS,
  requiresAvailabilityCheckFirst,
  TRANSPORT_CHOICE_OPTIONS
} from '../lib/pricing';

interface ProductDetailProps {
  pkgId: string;
  userRole: 'guest' | 'customer' | 'agent' | 'admin';
  agentCommission: number;
  allotments: Allotment[];
  hotels?: Hotel[];
  tickets?: Ticket[];
  transport?: TransportRoute[];
  initialOriginCountry?: string;
  initialPax?: number;
  initialDate?: string;
  initialTab?: 'overview' | 'policies';
  getNormalizedItem: (id: string) => any;
  onNavigate: (path: string, params?: any) => void;
  onBack?: () => void;
  backLabel?: string;
  imageMap: Record<string, string>;
  stripeFeePercent?: number;
  stripeGrossUpEnabled?: boolean;
  globalSettings?: Partial<GlobalSettings>;
  showToast: (msg: string) => void;
}

const REQUEST_CHIPS = [
  'Indian Vegetarian Meals',
  'Adjoining / Family Rooms',
  'Early Check-In Request',
  'Honeymoon Room Decor',
  'Private Guide Language: English'
];

export default function ProductDetail({
  pkgId,
  userRole,
  agentCommission,
  allotments = [],
  hotels = [],
  tickets = [],
  transport: _transport = [],
  initialOriginCountry = 'India',
  initialPax,
  initialDate,
  initialTab,
  getNormalizedItem,
  onNavigate,
  onBack,
  backLabel,
  imageMap,
  stripeFeePercent = 8,
  stripeGrossUpEnabled = true,
  globalSettings,
  showToast
}: ProductDetailProps) {
  const { formatPrice, geoInfo } = useCurrencyRate();
  const [travelDate, setTravelDate] = useState(initialDate || '');
  const [selectedSlot, setSelectedSlot] = useState('');
  const [adults, setAdults] = useState(Math.max(1, Number(initialPax) || 2));
  const [children, setChildren] = useState(0);
  const [infants, setInfants] = useState(0);
  const [selectedOption, setSelectedOption] = useState(-1);
  const [transportType, setTransportType] = useState<'car' | 'mpv' | 'van7' | 'van13'>('car');
  const [bags, setBags] = useState(2);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [showPromoVideo, setShowPromoVideo] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Multi-stage flow for Holiday Packages (eliminates endless scrolling)
  // Step 1: Explore & Day-by-Day | Step 2: Customise Stays, Attractions & Rides | Step 3: Dates, Travelers & Review
  const [pkgStep, setPkgStep] = useState<1 | 2 | 3>(1);
  const [customTab, setCustomTab] = useState<'stay' | 'addons' | 'transport'>('stay');
  const [activeDayIdx, setActiveDayIdx] = useState(0);
  const [showAllDays, setShowAllDays] = useState(false);
  const [infoTab, setInfoTab] = useState<'overview' | 'policies'>(
    initialTab === 'policies' ? 'policies' : 'overview'
  );

  // Customise State
  const [originCountry, setOriginCountry] = useState<string>(() => {
    if (initialOriginCountry) return initialOriginCountry;
    if (geoInfo?.countryCode === 'MY') return 'Malaysia';
    if (geoInfo?.countryCode === 'SG') return 'Singapore';
    return 'India';
  });
  const [selectedHotelTierId, setSelectedHotelTierId] = useState<'3-star' | '4-star' | '5-star'>('3-star');
  const [selectedContractedHotelId, setSelectedContractedHotelId] = useState<string>('');
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [selectedTransportTierId, setSelectedTransportTierId] = useState<
    'shared_included' | 'private_sedan' | 'private_mpv' | 'private_van' | 'luxury_coach'
  >('shared_included');
  const [selectedLanguage, setSelectedLanguage] = useState('English');
  const [availabilityChecked, setAvailabilityChecked] = useState(Boolean(initialDate));
  const optionsSectionRef = useRef<HTMLDivElement | null>(null);
  const [specialRequests, setSpecialRequests] = useState('');

  useEffect(() => {
    setActivePhotoIdx(0);
    setShowPromoVideo(false);
    setLightboxOpen(false);
    setPkgStep(1);
    setCustomTab('stay');
    setActiveDayIdx(0);
    setShowAllDays(false);
    setInfoTab(initialTab === 'policies' ? 'policies' : 'overview');
    setAvailabilityChecked(Boolean(initialDate));
    if (initialTab === 'policies' && typeof document !== 'undefined') {
      const timer = setTimeout(() => {
        document
          .getElementById('product-info-tabs')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [pkgId, initialDate, initialTab]);

  useEffect(() => {
    if (initialOriginCountry) setOriginCountry(initialOriginCountry);
  }, [initialOriginCountry]);

  useEffect(() => {
    if (initialDate) {
      setTravelDate(initialDate);
      setAvailabilityChecked(true);
    }
  }, [initialDate]);

  useEffect(() => {
    if (initialPax && initialPax > 0) setAdults(Math.max(1, initialPax));
  }, [initialPax]);

  const goToPackageStep = (step: 1 | 2 | 3) => {
    setPkgStep(step);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const product = useMemo(() => {
    return getNormalizedItem(pkgId);
  }, [pkgId, getNormalizedItem]);

  const supplierCfg = useMemo(
    () => getMergedSupplierConfig(globalSettings),
    [globalSettings]
  );

  const isSupplierTicket = Boolean(product?.supplierProvider && product?.supplierProductId);

  const [liveSupplierAvail, setLiveSupplierAvail] = useState<{
    loading: boolean;
    available: boolean;
    reason?: string;
    dynamicPricingApplied?: boolean;
    slots: Array<{
      timeSlot: string;
      spotsLeft: number;
      available: boolean;
      wholesaleNetMyr: number;
      dynamicRateLabel?: string;
    }>;
  }>({ loading: false, available: true, slots: [] });

  const [liveCalendar, setLiveCalendar] = useState<{
    loading: boolean;
    days: Array<{
      date: string;
      available: boolean;
      closedReason?: string;
      lowestNetMyr: number;
      dynamicPricingApplied: boolean;
      rateLabel?: string;
      totalSpotsLeft: number;
    }>;
  }>({ loading: false, days: [] });

  useEffect(() => {
    if (!isSupplierTicket || !product?.supplierProductId) {
      setLiveCalendar({ loading: false, days: [] });
      return;
    }
    let cancelled = false;
    const chosenCat =
      selectedOption >= 0 && product.ticketCategories?.[selectedOption]
        ? product.ticketCategories[selectedOption]
        : product.ticketCategories?.[0];
    const fallbackNet =
      Number(chosenCat?.wholesaleNetMyr || product.wholesaleNetMyr || (product.price || 80) * 0.8) || 80;
    const start = new Date();
    start.setDate(start.getDate() + 1);
    const fromDate = start.toISOString().split('T')[0];

    setLiveCalendar((prev) => ({ ...prev, loading: true }));
    apiFetch('/api/suppliers/availability-calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: supplierCfg.mode,
        supplierProductId: product.supplierProductId,
        supplierTicketTypeId: chosenCat?.supplierTicketTypeId || product.supplierTicketTypeId,
        fromDate,
        days: 14,
        fallbackNetMyr: fallbackNet
      })
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setLiveCalendar({
          loading: false,
          days: Array.isArray(data?.days) ? data.days : []
        });
      })
      .catch(() => {
        if (!cancelled) {
          setLiveCalendar({ loading: false, days: [] });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    isSupplierTicket,
    product?.supplierProductId,
    product?.supplierTicketTypeId,
    product?.wholesaleNetMyr,
    product?.price,
    product?.ticketCategories,
    selectedOption,
    supplierCfg.mode
  ]);

  useEffect(() => {
    if (!isSupplierTicket || !travelDate || !product?.supplierProductId) {
      setLiveSupplierAvail({ loading: false, available: true, slots: [] });
      return;
    }
    let cancelled = false;
    const chosenCat =
      selectedOption >= 0 && product.ticketCategories?.[selectedOption]
        ? product.ticketCategories[selectedOption]
        : product.ticketCategories?.[0];
    const fallbackNet =
      Number(chosenCat?.wholesaleNetMyr || product.wholesaleNetMyr || (product.price || 80) * 0.8) || 80;

    setLiveSupplierAvail((prev) => ({ ...prev, loading: true, reason: undefined }));
    apiFetch('/api/suppliers/availability', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: supplierCfg.mode,
        supplierProductId: product.supplierProductId,
        supplierTicketTypeId: chosenCat?.supplierTicketTypeId || product.supplierTicketTypeId,
        travelDate,
        quantity: Math.max(1, adults + children),
        fallbackNetMyr: fallbackNet
      })
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        const slots = Array.isArray(data?.slots) ? data.slots : [];
        const available = Boolean(data?.available) && slots.some((s: any) => s.available);
        setLiveSupplierAvail({
          loading: false,
          available,
          reason: data?.rateNote || data?.error,
          dynamicPricingApplied: Boolean(data?.dynamicPricingApplied),
          slots
        });
        if (available) {
          const firstAvail = slots.find((s: any) => s.available);
          if (firstAvail) {
            setSelectedSlot((prev) =>
              slots.some((s: any) => s.timeSlot === prev && s.available) ? prev : firstAvail.timeSlot
            );
          }
        } else {
          setSelectedSlot('');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLiveSupplierAvail({
            loading: false,
            available: true,
            reason: 'Live rate feed temporarily unavailable; standard contracted rate applied.',
            slots: []
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    isSupplierTicket,
    product?.supplierProductId,
    product?.supplierTicketTypeId,
    product?.wholesaleNetMyr,
    product?.price,
    product?.ticketCategories,
    selectedOption,
    travelDate,
    adults,
    children,
    supplierCfg.mode
  ]);

  const activeAllotments = useMemo(() => {
    if (!product) return [];
    return getProductAllotments(allotments, product.id);
  }, [allotments, product]);

  const slotsForSelectedDate = useMemo(() => {
    if (!travelDate) return [];
    return activeAllotments.filter((al) => al.date === travelDate);
  }, [activeAllotments, travelDate]);

  const tomorrowStr = useMemo(() => {
    const today = new Date();
    today.setDate(today.getDate() + 1);
    return today.toISOString().split('T')[0];
  }, []);

  // Server-authoritative 5-minute reservation hold awareness & concurrency tracking
  const [slotHoldStatus, setSlotHoldStatus] = useState<SlotHoldStatus | null>(null);
  const [holdConflictMsg, setHoldConflictMsg] = useState<string | null>(null);
  const [lockingHold, setLockingHold] = useState(false);
  const [holdRefreshNonce, setHoldRefreshNonce] = useState(0);

  if (!product) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-24 text-center font-sans">
        <h2 className="text-2xl font-bold text-zinc-900">Product not found</h2>
        <button
          onClick={() => onNavigate('/')}
          className="mt-6 bg-zinc-900 hover:bg-zinc-800 text-white px-6 py-2.5 rounded-xl font-semibold transition-colors cursor-pointer"
        >
          Return Home
        </button>
      </div>
    );
  }

  const fallbackPhotoKey = pkgId.startsWith('tr-')
    ? 'transfer'
    : pkgId.startsWith('ht-')
    ? 'hotel'
    : pkgId.startsWith('tk-')
    ? 'petronas'
    : 'kl';
  const galleryImages = resolveCatalogGallery(product.image, product.mediaUrls, imageMap, fallbackPhotoKey);
  const safePhotoIdx = Math.min(activePhotoIdx, Math.max(0, galleryImages.length - 1));
  const img = galleryImages[safePhotoIdx] || imageMap[fallbackPhotoKey] || imageMap.petronas;
  const displayTitle = product.title || product.name || 'Malaysia Travel Service';
  const displayLocation = product.destination || product.location || 'Malaysia';
  const isAgent = userRole === 'agent';

  const isPackage = isCompletePackageProduct(product);
  const isHotel = isHotelProduct(product);
  const isTransport = pkgId.startsWith('tr-');
  const isDining =
    !isPackage &&
    !isHotel &&
    !isTransport &&
    /rest|dining|tea|buffet|lunch|dinner|cafe/i.test(
      `${product.category || ''} ${product.id || ''} ${displayTitle}`
    );
  const needsAvailabilityCheck = requiresAvailabilityCheckFirst(product);
  const isInstantVoucher = isInstantVoucherProduct(product);
  const ticketPolicyBadge = getTicketPolicyBadge(product);
  const hasOptions =
    (product.roomCategories && product.roomCategories.length > 0) ||
    (product.ticketCategories && product.ticketCategories.length > 0) ||
    isTransport;

  let basePrice = product.base_price || product.price || 0;
  let optionName = '';
  let chosenTicketCategory: any = null;
  if (isTransport) {
    basePrice = product[transportType] || 0;
    const typeNames = {
      car: 'Sedan (1-3 Pax)',
      mpv: 'MPV (4-5 Pax)',
      van7: 'Van (6-7 Pax)',
      van13: 'Van (8-13 Pax)'
    };
    optionName = typeNames[transportType];
  } else if (selectedOption >= 0) {
    if (product.roomCategories && product.roomCategories.length > selectedOption) {
      basePrice = product.roomCategories[selectedOption].price;
      optionName = product.roomCategories[selectedOption].name;
    } else if (product.ticketCategories && product.ticketCategories.length > selectedOption) {
      chosenTicketCategory = product.ticketCategories[selectedOption];
      basePrice = chosenTicketCategory.price;
      optionName = chosenTicketCategory.name;
    }
  }

  const matchedLiveSlot = isSupplierTicket
    ? liveSupplierAvail.slots.find((s) => s.timeSlot === selectedSlot && s.available) ||
      liveSupplierAvail.slots.find((s) => s.available)
    : undefined;

  let displayPrice = isAgent
    ? Math.round(basePrice * (1 - agentCommission / 100))
    : basePrice;

  if (isSupplierTicket) {
    if (matchedLiveSlot && matchedLiveSlot.wholesaleNetMyr > 0) {
      displayPrice = applyMarkupToLiveNetRate(
        matchedLiveSlot.wholesaleNetMyr,
        product,
        userRole,
        supplierCfg
      ).sellMyr;
    } else if (chosenTicketCategory) {
      displayPrice = resolveEffectiveOptionPrice(
        chosenTicketCategory,
        product,
        userRole,
        agentCommission,
        supplierCfg
      );
    } else {
      displayPrice = resolveEffectiveTicketPrice(product, userRole, agentCommission, supplierCfg);
    }
  }

  const childPrice = product.childPrice !== undefined ? product.childPrice : Math.round(displayPrice * 0.75);
  const childDisplayPrice = isSupplierTicket
    ? Math.round(displayPrice * 0.75)
    : isAgent
    ? Math.round(childPrice * (1 - agentCommission / 100))
    : childPrice;
  const b2bDiscount = Math.max(0, basePrice - displayPrice);
  const basePaxTotalMyr = displayPrice * adults + childDisplayPrice * children;
  const totalDiscount = b2bDiscount * adults + Math.round(b2bDiscount * 0.75) * children;
  const totalPax = adults + children + infants;
  const payingPax = Math.max(1, adults + children);

  const durationDays = Number(product.duration_days) || (isHotel ? 2 : 1);
  const packageNights = isPackage ? Math.max(1, durationDays - 1) : isHotel ? 1 : 0;
  const roomsNeeded = Math.max(1, Math.ceil((adults + children * 0.5) / 2));

  const selectedHotelTier =
    HOTEL_TIER_OPTIONS.find((t) => t.id === selectedHotelTierId) || HOTEL_TIER_OPTIONS[0];
  const matchingContractedHotels = useMemo(() => {
    if (!hotels || hotels.length === 0) return [];
    const destLower = String(displayLocation || '').toLowerCase();
    const tierKeyword = selectedHotelTierId.toLowerCase();
    const filtered = hotels.filter((h) => {
      const catMatch =
        h.cat.toLowerCase().includes(tierKeyword) ||
        (selectedHotelTierId === '5-star' && h.cat === 'Resort');
      const locMatch =
        !destLower ||
        destLower === 'malaysia' ||
        (h.location || h.name).toLowerCase().includes(destLower.split(' ')[0]);
      return catMatch && locMatch;
    });
    return (filtered.length > 0 ? filtered : hotels).slice(0, 4);
  }, [hotels, displayLocation, selectedHotelTierId]);

  const chosenHotelObj = matchingContractedHotels.find((h) => h.id === selectedContractedHotelId);
  const hotelUpgradeMyr = isPackage
    ? selectedHotelTier.nightlySupplementPerRoomMyr * roomsNeeded * packageNights
    : 0;

  const recommendedAddons = useMemo(() => {
    if (!tickets || tickets.length === 0) return [];
    const destToken = String(displayLocation || '')
      .toLowerCase()
      .split(',')[0]
      .split('&')[0]
      .trim();
    const sorted = [...tickets].sort((a, b) => {
      const aMatch = (a.location || a.name).toLowerCase().includes(destToken) ? 1 : 0;
      const bMatch = (b.location || b.name).toLowerCase().includes(destToken) ? 1 : 0;
      return bMatch - aMatch;
    });
    return sorted.slice(0, 6);
  }, [tickets, displayLocation]);

  const selectedAddons: BookingAddonSelection[] = useMemo(() => {
    return selectedAddonIds
      .map((id) => tickets.find((t) => t.id === id))
      .filter(Boolean)
      .map((tk) => {
        const unit = isAgent ? Math.round(tk!.price * (1 - agentCommission / 100)) : tk!.price;
        return {
          id: tk!.id,
          name: tk!.name,
          unitPriceMyr: unit,
          pax: payingPax,
          totalMyr: unit * payingPax
        };
      });
  }, [selectedAddonIds, tickets, payingPax, isAgent, agentCommission]);

  const addonsTotalMyr = estimateAddonMyrSum(selectedAddons);

  const selectedTransportOption =
    TRANSPORT_CHOICE_OPTIONS.find((tr) => tr.id === selectedTransportTierId) ||
    TRANSPORT_CHOICE_OPTIONS[0];
  const transportUpgradeMyr = isPackage ? selectedTransportOption.supplementMyr : 0;

  const pricingBreakdown = useMemo(
    () =>
      calculateTripPricing({
        baseAmountMyr: basePaxTotalMyr,
        hotelUpgradeMyr,
        addonsTotalMyr,
        transportTotalMyr: transportUpgradeMyr,
        nights: packageNights,
        rooms: roomsNeeded,
        originCountry,
        isHotelStay: isHotel,
        includeTaxes: true,
        paymentMethod: 'stripe',
        stripeFeePercent,
        stripeGrossUpEnabled
      }),
    [
      basePaxTotalMyr,
      hotelUpgradeMyr,
      addonsTotalMyr,
      transportUpgradeMyr,
      packageNights,
      roomsNeeded,
      originCountry,
      isHotel,
      stripeFeePercent,
      stripeGrossUpEnabled
    ]
  );

  const toggleAddon = (ticketId: string) => {
    setSelectedAddonIds((prev) =>
      prev.includes(ticketId) ? prev.filter((x) => x !== ticketId) : [...prev, ticketId]
    );
  };

  const toggleRequestChip = (chip: string) => {
    setSpecialRequests((prev) => {
      const parts = prev
        .split('·')
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.includes(chip)) {
        return parts.filter((s) => s !== chip).join(' · ');
      }
      return [...parts, chip].join(' · ');
    });
  };

  const handleSelectPresetAllotment = (al: Allotment) => {
    setTravelDate(al.date);
    setSelectedSlot(al.timeSlot);
    setHoldConflictMsg(null);
    showToast(`Selected slot: ${al.date} at ${al.timeSlot}`);
  };

  const effectiveTimeSlot = selectedSlot || 'Standard Admission Slot';
  const effectiveHoldOptionName = isPackage
    ? `${durationDays}D/${packageNights}N · ${selectedHotelTier.shortLabel}${
        selectedAddons.length > 0 ? ` + ${selectedAddons.length} Add-on` : ''
      }`
    : optionName;
  const activeMatchedAllotment = useMemo(() => {
    if (!travelDate || activeAllotments.length === 0) return undefined;
    const dateAllots = activeAllotments.filter((al) => al.date === travelDate);
    if (dateAllots.length === 0) return undefined;
    if (selectedSlot) {
      return dateAllots.find((al) => al.timeSlot === selectedSlot);
    }
    return dateAllots.length === 1 ? dateAllots[0] : undefined;
  }, [activeAllotments, travelDate, selectedSlot]);

  const reportedLiveSpots =
    isSupplierTicket && matchedLiveSlot && typeof matchedLiveSlot.spotsLeft === 'number'
      ? matchedLiveSlot.spotsLeft
      : undefined;

  // Fetch real-time server hold status whenever date/slot/option changes
  useEffect(() => {
    if (!product?.id || !travelDate) {
      setSlotHoldStatus(null);
      setHoldConflictMsg(null);
      return;
    }
    let cancelled = false;
    setHoldConflictMsg(null);
    fetchSlotHoldStatus({
      itemId: product.id,
      date: travelDate,
      timeSlot: effectiveTimeSlot,
      optionName: effectiveHoldOptionName,
      allotmentId: activeMatchedAllotment?.id,
      reportedSpotsLeft: reportedLiveSpots
    }).then((status) => {
      if (cancelled) return;
      setSlotHoldStatus(status);
    });
    return () => {
      cancelled = true;
    };
  }, [
    product?.id,
    travelDate,
    effectiveTimeSlot,
    effectiveHoldOptionName,
    activeMatchedAllotment?.id,
    reportedLiveSpots,
    holdRefreshNonce
  ]);

  // Listen to real-time SSE hold_update events so concurrent shoppers see locks/releases instantly
  useEffect(() => {
    if (typeof window === 'undefined' || !product?.id || !travelDate) return;
    let source: EventSource | null = null;
    try {
      source = new EventSource('/api/cms-stream');
      source.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data);
          if (parsed?.type === 'hold_update' && String(parsed.itemId || '') === String(product.id)) {
            setHoldRefreshNonce((n) => n + 1);
          }
        } catch {
          // Ignore non-JSON heartbeat payloads
        }
      };
    } catch {
      // EventSource unsupported fallback: status still refreshes on interaction
    }
    return () => {
      source?.close();
    };
  }, [product?.id, travelDate]);

  // Build GYG-style unified option cards merging Manual Allotments + Live Supplier API simultaneously
  const unifiedOptionCards: ProductOptionCardItem[] = useMemo(() => {
    const computeCardTotal = (adultUnitMyr: number, childUnitMyr: number) => {
      const baseSum = adultUnitMyr * adults + childUnitMyr * children;
      return calculateTripPricing({
        baseAmountMyr: baseSum,
        hotelUpgradeMyr: isPackage ? hotelUpgradeMyr : 0,
        addonsTotalMyr: isPackage ? addonsTotalMyr : 0,
        transportTotalMyr: isPackage ? transportUpgradeMyr : 0,
        nights: packageNights,
        rooms: roomsNeeded,
        originCountry,
        isHotelStay: isHotel,
        includeTaxes: true,
        paymentMethod: 'stripe',
        stripeFeePercent,
        stripeGrossUpEnabled
      }).grandTotalMyr;
    };

    const sourceLabel =
      isSupplierTicket && slotsForSelectedDate.length > 0
        ? 'API + Manual synced'
        : isSupplierTicket
        ? 'Live Supplier API'
        : slotsForSelectedDate.length > 0
        ? 'Manual Allotment'
        : 'Instant Availability';

    const buildCardForPrice = (cfg: {
      id: string;
      optionIndex: number;
      transportKey?: 'car' | 'mpv' | 'van7' | 'van13';
      title: string;
      description: string;
      rawAdultMyr: number;
      rawChildMyr?: number;
      isActiveForApiSlots: boolean;
    }): ProductOptionCardItem => {
      const adultUnit = isAgent
        ? Math.round(cfg.rawAdultMyr * (1 - agentCommission / 100))
        : cfg.rawAdultMyr;
      const childUnit =
        cfg.rawChildMyr !== undefined
          ? isAgent
            ? Math.round(cfg.rawChildMyr * (1 - agentCommission / 100))
            : cfg.rawChildMyr
          : Math.round(adultUnit * 0.75);

      const slots = buildUnifiedTimeSlots({
        date: travelDate,
        manualSlotsForDate: slotsForSelectedDate,
        apiSlots: cfg.isActiveForApiSlots ? liveSupplierAvail.slots : [],
        isSupplierTicket,
        apiAvailable: liveSupplierAvail.available,
        defaultUnitPriceMyr: adultUnit,
        requestedPax: totalPax,
        product,
        userRole,
        supplierCfg,
        isHotel,
        isTransport
      });

      const availableSlots = slots.filter((s) => s.available);
      const isSoldOut = availableSlots.length === 0;
      const bestSlotPrice = availableSlots[0]?.unitPriceMyr || adultUnit;
      const effectiveAdult = isSupplierTicket && cfg.isActiveForApiSlots ? bestSlotPrice : adultUnit;
      const effectiveChild = isSupplierTicket ? Math.round(effectiveAdult * 0.75) : childUnit;

      const finiteSpots = availableSlots
        .filter((s) => s.source !== 'standard')
        .map((s) => s.spotsLeft);
      const spotsLeftSummary =
        finiteSpots.length > 0 ? Math.max(...finiteSpots) : null;

      return {
        id: cfg.id,
        optionIndex: cfg.optionIndex,
        transportKey: cfg.transportKey,
        title: cfg.title,
        description: cfg.description,
        adultPriceMyr: effectiveAdult,
        childPriceMyr: effectiveChild,
        totalEstimatedMyr: computeCardTotal(effectiveAdult, effectiveChild),
        slots,
        isSoldOut,
        spotsLeftSummary,
        sourceLabel
      };
    };

    if (isTransport) {
      const rawVehicles: Array<{
        key: 'car' | 'mpv' | 'van7' | 'van13';
        title: string;
        desc: string;
        price: number;
      }> = [
        { key: 'car', title: 'Private Sedan (1–3 Pax)', desc: 'Air-conditioned private sedan with professional driver & hotel/airport pickup.', price: Number(product.car || 0) },
        { key: 'mpv', title: 'Private MPV (4–5 Pax)', desc: 'Spacious family MPV with generous luggage space & direct door-to-door transfer.', price: Number(product.mpv || 0) },
        { key: 'van7', title: 'Executive Van (6–7 Pax)', desc: 'Comfortable tourist van ideal for small groups and family luggage.', price: Number(product.van7 || 0) },
        { key: 'van13', title: 'Large Group Van (8–13 Pax)', desc: 'High-roof commuter van with dedicated chauffeur and luggage compartment.', price: Number(product.van13 || 0) }
      ];
      const vehicles = rawVehicles.filter((v) => v.price > 0);

      return vehicles.map((v, idx) =>
        buildCardForPrice({
          id: `veh-${v.key}`,
          optionIndex: idx,
          transportKey: v.key,
          title: v.title,
          description: v.desc,
          rawAdultMyr: v.price,
          rawChildMyr: 0,
          isActiveForApiSlots: false
        })
      );
    }

    if (Array.isArray(product.ticketCategories) && product.ticketCategories.length > 0) {
      return product.ticketCategories.map((cat: any, idx: number) => {
        const effPrice = isSupplierTicket
          ? resolveEffectiveOptionPrice(cat, product, userRole, agentCommission, supplierCfg)
          : Number(cat.price || basePrice);
        return buildCardForPrice({
          id: `tcat-${idx}`,
          optionIndex: idx,
          title: cat.name || `${displayTitle} — Option ${idx + 1}`,
          description:
            cat.description ||
            `Official entry ticket for ${displayTitle}. Instant mobile QR e-voucher with confirmed entry slot.`,
          rawAdultMyr: effPrice,
          isActiveForApiSlots: selectedOption === idx || (selectedOption === -1 && idx === 0)
        });
      });
    }

    if (Array.isArray(product.roomCategories) && product.roomCategories.length > 0) {
      return product.roomCategories.map((room: any, idx: number) =>
        buildCardForPrice({
          id: `rcat-${idx}`,
          optionIndex: idx,
          title: room.name || `Room Category ${idx + 1}`,
          description:
            room.description ||
            `Verified hotel stay at ${displayTitle} with daily housekeeping & concierge support.`,
          rawAdultMyr: Number(room.price || basePrice),
          isActiveForApiSlots: false
        })
      );
    }

    return [
      buildCardForPrice({
        id: 'default-standard',
        optionIndex: -1,
        title: `${displayTitle} — Standard Admission`,
        description:
          product.shortDescription ||
          product.description ||
          `Confirmed entry & full local operator support in ${displayLocation}.`,
        rawAdultMyr: isSupplierTicket
          ? resolveEffectiveTicketPrice(product, userRole, agentCommission, supplierCfg)
          : Number(product.base_price || product.price || 0),
        isActiveForApiSlots: true
      })
    ];
  }, [
    adults,
    children,
    isPackage,
    hotelUpgradeMyr,
    addonsTotalMyr,
    transportUpgradeMyr,
    packageNights,
    roomsNeeded,
    originCountry,
    isHotel,
    stripeFeePercent,
    stripeGrossUpEnabled,
    isSupplierTicket,
    slotsForSelectedDate,
    isAgent,
    agentCommission,
    travelDate,
    liveSupplierAvail.slots,
    liveSupplierAvail.available,
    totalPax,
    product,
    userRole,
    supplierCfg,
    isTransport,
    selectedOption,
    displayTitle,
    displayLocation,
    basePrice
  ]);

  // Auto-select first available time slot when date changes so customers never hit a missing-slot snag
  useEffect(() => {
    if (!travelDate || unifiedOptionCards.length === 0) return;
    const activeCard =
      unifiedOptionCards.find((c) =>
        c.transportKey ? c.transportKey === transportType : c.optionIndex === selectedOption
      ) || unifiedOptionCards[0];
    if (!activeCard) return;
    const availableSlots = activeCard.slots.filter((s) => s.available);
    if (availableSlots.length === 0) return;
    const stillValid = availableSlots.some((s) => s.timeSlot === selectedSlot);
    if (!stillValid) {
      setSelectedSlot(availableSlots[0].timeSlot);
    }
  }, [travelDate, unifiedOptionCards, selectedOption, transportType, selectedSlot]);

  const handleSelectDateFromCalendar = (isoDate: string) => {
    setTravelDate(isoDate);
    setSelectedSlot('');
    setHoldConflictMsg(null);
    setAvailabilityChecked(true);
    if (!isPackage) {
      setTimeout(() => {
        optionsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    }
  };

  const handleCheckAvailabilityAction = () => {
    setAvailabilityChecked(true);
    setHoldRefreshNonce((n) => n + 1);
    setTimeout(() => {
      optionsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  const handleBooking = async (override?: {
    optionCard?: ProductOptionCardItem;
    slotObj?: UnifiedTimeSlot;
  }) => {
    if (!travelDate) {
      if (isPackage && pkgStep !== 3) {
        goToPackageStep(3);
        showToast('Select your departure date & travelers to complete your custom trip');
        return;
      }
      showToast('Please select your travel date to proceed');
      return;
    }

    const chosenCard =
      override?.optionCard ||
      unifiedOptionCards.find((c) =>
        c.transportKey ? c.transportKey === transportType : c.optionIndex === selectedOption
      ) ||
      unifiedOptionCards[0];

    const chosenSlotObj =
      override?.slotObj ||
      chosenCard?.slots.find((s) => s.timeSlot === selectedSlot && s.available) ||
      chosenCard?.slots.find((s) => s.available);

    const finalTimeSlot =
      chosenSlotObj?.timeSlot || selectedSlot || 'Standard Admission Slot';

    let matchedAllotmentId: string | undefined = chosenSlotObj?.allotmentId;
    if (!matchedAllotmentId && activeAllotments.length > 0) {
      const dateAllotments = activeAllotments.filter((al) => al.date === travelDate);
      if (dateAllotments.length > 0) {
        const selectedAllotmentObj =
          dateAllotments.find((al) => al.timeSlot === finalTimeSlot) ||
          (dateAllotments.length === 1 ? dateAllotments[0] : undefined);
        if (selectedAllotmentObj) {
          const spotsLeft = selectedAllotmentObj.totalSlots - selectedAllotmentObj.bookedSlots;
          if (totalPax > spotsLeft) {
            showToast(
              `Only ${spotsLeft} spots are left for this slot. Adjust your travelers count or pick another time.`
            );
            return;
          }
          matchedAllotmentId = selectedAllotmentObj.id;
        }
      }
    }

    const finalDisplayPrice = chosenCard?.adultPriceMyr ?? displayPrice;
    const finalChildPrice = chosenCard?.childPriceMyr ?? childDisplayPrice;
    const finalBasePaxTotal = finalDisplayPrice * adults + finalChildPrice * children;
    const finalPricingBreakdown =
      override?.optionCard
        ? calculateTripPricing({
            baseAmountMyr: finalBasePaxTotal,
            hotelUpgradeMyr,
            addonsTotalMyr,
            transportTotalMyr: transportUpgradeMyr,
            nights: packageNights,
            rooms: roomsNeeded,
            originCountry,
            isHotelStay: isHotel,
            includeTaxes: true,
            paymentMethod: 'stripe',
            stripeFeePercent,
            stripeGrossUpEnabled
          })
        : pricingBreakdown;

    const finalOptionName = isPackage
      ? effectiveHoldOptionName
      : override?.optionCard?.title || effectiveHoldOptionName || chosenCard?.title || '';

    const finalReportedSpots =
      typeof chosenSlotObj?.spotsLeft === 'number' && chosenSlotObj.source !== 'standard'
        ? chosenSlotObj.spotsLeft
        : reportedLiveSpots;

    const customisations: BookingCustomisations = {
      originCountry,
      hotelTierId: isPackage ? selectedHotelTier.id : undefined,
      hotelTierLabel: isPackage ? selectedHotelTier.shortLabel : undefined,
      hotelName: chosenHotelObj?.name,
      nights: packageNights,
      rooms: roomsNeeded,
      activities: selectedAddons,
      transportTierId: isPackage ? selectedTransportOption.id : undefined,
      transportName: isPackage
        ? selectedTransportOption.label
        : isTransport
        ? `${finalOptionName} · ${bags} Bags`
        : undefined,
      transportPriceMyr: transportUpgradeMyr,
      specialRequests: [
        selectedLanguage ? `Language: ${selectedLanguage}` : '',
        specialRequests.trim()
      ]
        .filter(Boolean)
        .join(' · ') || undefined
    };

    if (
      isSupplierTicket &&
      slotsForSelectedDate.length === 0 &&
      !liveSupplierAvail.loading &&
      !liveSupplierAvail.available
    ) {
      showToast(
        liveSupplierAvail.reason ||
          'Selected date is closed or sold out at the attraction. Please choose another date.'
      );
      return;
    }

    // Acquire a 5-minute reservation hold before entering checkout
    setLockingHold(true);
    setHoldConflictMsg(null);
    let acquiredHold = null;
    try {
      const holdResult = await acquireInventoryHold({
        itemId: product.id,
        itemTitle: displayTitle,
        date: travelDate,
        timeSlot: finalTimeSlot,
        optionName: finalOptionName,
        allotmentId: matchedAllotmentId,
        quantity: totalPax,
        reportedSpotsLeft: finalReportedSpots
      });

      if (!holdResult.ok || !holdResult.hold) {
        const errMsg = holdResult.error || 'Selected slot is sold out. Please pick another time slot.';
        setHoldConflictMsg(errMsg);
        if (holdResult.code === 'INSUFFICIENT_HOLD_CAPACITY') {
          setSlotHoldStatus((prev) => ({
            resourceKey: prev?.resourceKey || '',
            baseCapacity:
              prev?.baseCapacity ||
              (holdResult.availableSpots || 0) + (holdResult.heldByOthersQty || 0),
            capacitySource: prev?.capacitySource || 'default_pool',
            heldByOthersQty: holdResult.heldByOthersQty ?? prev?.heldByOthersQty ?? 0,
            activeOtherHolders: holdResult.activeOtherHolders ?? prev?.activeOtherHolders ?? 1,
            availableSpots: holdResult.availableSpots ?? 0,
            nextReleaseAt: holdResult.nextReleaseAt ?? null,
            nextReleaseInSeconds: holdResult.nextReleaseInSeconds ?? null,
            serverOffsetMs: holdResult.serverOffsetMs
          }));
        }
        showToast(errMsg);
        return;
      }

      acquiredHold = holdResult.hold;
    } finally {
      setLockingHold(false);
    }

    const activeCatForQuote =
      override?.optionCard &&
      override.optionCard.optionIndex >= 0 &&
      product.ticketCategories?.[override.optionCard.optionIndex]
        ? product.ticketCategories[override.optionCard.optionIndex]
        : chosenTicketCategory;

    const supplierQuote =
      isSupplierTicket && product.supplierProductId
        ? {
            supplierProvider: product.supplierProvider,
            supplierProductId: product.supplierProductId,
            supplierOptionId: activeCatForQuote?.supplierOptionId || product.supplierOptionId,
            supplierTicketTypeId:
              activeCatForQuote?.supplierTicketTypeId || product.supplierTicketTypeId,
            wholesaleNetUnitMyr:
              chosenSlotObj?.wholesaleNetMyr ||
              matchedLiveSlot?.wholesaleNetMyr ||
              activeCatForQuote?.wholesaleNetMyr ||
              product.wholesaleNetMyr ||
              Math.round(finalDisplayPrice * 0.8),
            dynamicPricingApplied: Boolean(liveSupplierAvail.dynamicPricingApplied),
            mode: supplierCfg.mode
          }
        : undefined;

    onNavigate('/checkout', {
      product,
      pax: totalPax,
      adults,
      children,
      infants,
      originCountry,
      durationDays,
      date: travelDate,
      timeSlot: finalTimeSlot,
      optionName: finalOptionName,
      displayPrice: finalDisplayPrice,
      childDisplayPrice: finalChildPrice,
      customisations,
      pricingBreakdown: finalPricingBreakdown,
      matchedAllotmentId,
      reportedSpotsLeft: finalReportedSpots,
      activeHold: acquiredHold,
      total: finalPricingBreakdown.grandTotalMyr,
      commission: totalDiscount,
      supplierQuote
    });
  };

  const itineraryDays: any[] = Array.isArray(product.itinerary) ? product.itinerary : [];
  const safeDayIdx = Math.min(activeDayIdx, Math.max(0, itineraryDays.length - 1));
  const activeDay = itineraryDays[safeDayIdx];

  // Shared Date + Travelers selector block (used on Step 3 for Packages, and Sidebar/Form for non-packages)
  const renderDateAndTravelers = (compact = false) => (
    <div className="space-y-3.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-zinc-600 uppercase tracking-wider mb-1">
            Departure / Travel Date *
          </label>
          <input
            type="date"
            min={tomorrowStr}
            value={travelDate}
            onChange={(e) => {
              setTravelDate(e.target.value);
              setSelectedSlot('');
            }}
            className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2 text-xs font-bold text-zinc-900 outline-none focus:bg-white focus:border-emerald-600"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-zinc-600 uppercase tracking-wider mb-1">
            Guest Nationality (Tourism Tax)
          </label>
          <select
            value={originCountry}
            onChange={(e) => setOriginCountry(e.target.value)}
            className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2 text-xs font-bold text-zinc-900 outline-none focus:bg-white focus:border-emerald-600"
          >
            {ORIGIN_COUNTRY_OPTIONS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 14-Day GlobalTix CEA Dynamic Pricing & Availability Calendar Strip */}
      {isSupplierTicket && (liveCalendar.loading || liveCalendar.days.length > 0) && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-zinc-600 uppercase tracking-wider">
              14-Day Live Rate Calendar
            </span>
            <span className="text-[10px] font-semibold text-zinc-500">
              {liveCalendar.loading ? 'Loading CEA rates...' : 'Tap a date for instant slot rates'}
            </span>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1.5 -mx-0.5 px-0.5">
            {liveCalendar.days.map((day) => {
              const dt = new Date(`${day.date}T00:00:00`);
              const weekday = Number.isNaN(dt.getTime())
                ? ''
                : dt.toLocaleDateString('en-MY', { weekday: 'short' });
              const dayNum = Number.isNaN(dt.getTime())
                ? day.date.slice(-2)
                : dt.toLocaleDateString('en-MY', { day: 'numeric', month: 'short' });
              const isSelectedDay = travelDate === day.date;
              const sellingRate =
                day.available && day.lowestNetMyr > 0
                  ? applyMarkupToLiveNetRate(day.lowestNetMyr, product, userRole, supplierCfg).sellMyr
                  : 0;

              return (
                <button
                  key={day.date}
                  type="button"
                  disabled={!day.available}
                  onClick={() => {
                    setTravelDate(day.date);
                    setAvailabilityChecked(true);
                  }}
                  title={
                    day.available
                      ? `${day.date} · ${day.rateLabel || 'Standard Rate'} · ${day.totalSpotsLeft} spots`
                      : day.closedReason || 'Closed / Sold Out'
                  }
                  className={`shrink-0 min-w-[78px] px-2.5 py-2 rounded-xl border text-center transition-colors tabular-nums ${
                    isSelectedDay
                      ? 'bg-zinc-950 text-white border-zinc-950 cursor-pointer'
                      : !day.available
                      ? 'bg-zinc-100 text-zinc-400 border-zinc-200 cursor-not-allowed'
                      : 'bg-white hover:bg-zinc-50 text-zinc-900 border-zinc-200 hover:border-zinc-400 cursor-pointer'
                  }`}
                >
                  <div className={`text-[10px] font-semibold ${isSelectedDay ? 'text-zinc-300' : 'text-zinc-500'}`}>
                    {weekday}
                  </div>
                  <div className="text-[11px] font-extrabold leading-tight mt-0.5">{dayNum}</div>
                  <div
                    className={`text-[10px] font-bold mt-1 ${
                      !day.available
                        ? 'text-rose-500'
                        : isSelectedDay
                        ? 'text-emerald-300'
                        : day.dynamicPricingApplied
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {day.available ? formatPrice(sellingRate) : 'Closed'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Dynamic Time Slot Selector */}
      {travelDate && (
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="block text-[11px] font-bold text-zinc-600 uppercase tracking-wider">
              {isSupplierTicket ? 'Live Supplier Entry Slots' : 'Session / Departure Time'}
            </label>
            {isSupplierTicket && (
              <span className="text-[11px] font-semibold text-emerald-700">
                {liveSupplierAvail.loading
                  ? 'Checking live inventory...'
                  : liveSupplierAvail.available
                  ? liveSupplierAvail.dynamicPricingApplied
                    ? 'Live Rate · Peak / Weekend'
                    : 'Live Inventory Confirmed'
                  : 'Date Unavailable'}
              </span>
            )}
          </div>

          {isSupplierTicket ? (
            liveSupplierAvail.loading ? (
              <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-semibold text-zinc-600">
                Checking live GlobalTix availability &amp; rates for {travelDate}...
              </div>
            ) : !liveSupplierAvail.available ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
                {liveSupplierAvail.reason ||
                  'No available slots on this date. Please select another visit date.'}
              </div>
            ) : liveSupplierAvail.slots.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {liveSupplierAvail.slots.map((slot) => {
                  const isSelected = selectedSlot === slot.timeSlot;
                  const slotSelling = applyMarkupToLiveNetRate(
                    slot.wholesaleNetMyr,
                    product,
                    userRole,
                    supplierCfg
                  ).sellMyr;
                  return (
                    <button
                      key={slot.timeSlot}
                      type="button"
                      disabled={!slot.available}
                      onClick={() => setSelectedSlot(slot.timeSlot)}
                      className={`p-2 rounded-xl border text-xs font-semibold text-center transition-colors cursor-pointer tabular-nums ${
                        isSelected
                          ? 'bg-zinc-950 text-white border-zinc-950'
                          : !slot.available
                          ? 'bg-zinc-100 text-zinc-400 border-zinc-200 cursor-not-allowed'
                          : 'bg-zinc-50 hover:bg-zinc-100 text-zinc-800 border-zinc-200'
                      }`}
                    >
                      <div className="truncate">{slot.timeSlot}</div>
                      <div className={`text-[10px] ${isSelected ? 'text-emerald-300' : 'text-zinc-500'}`}>
                        {slot.available
                          ? `${slot.spotsLeft} spots · ${formatPrice(slotSelling)}`
                          : 'Sold Out'}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <select
                value={selectedSlot}
                onChange={(e) => setSelectedSlot(e.target.value)}
                className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2 text-xs font-semibold text-zinc-900 outline-none focus:border-emerald-600"
              >
                <option value="">Standard Admission Hours</option>
                <option value="09:30 AM">Morning Entry (09:30 AM)</option>
                <option value="01:00 PM">Afternoon Entry (01:00 PM)</option>
                <option value="04:00 PM">Late Afternoon Entry (04:00 PM)</option>
              </select>
            )
          ) : slotsForSelectedDate.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {slotsForSelectedDate.map((al) => {
                const spotsLeft = al.totalSlots - al.bookedSlots;
                const isSoldOut = spotsLeft <= 0;
                const isSelected = selectedSlot === al.timeSlot;
                return (
                  <button
                    key={al.id}
                    type="button"
                    disabled={isSoldOut}
                    onClick={() => setSelectedSlot(al.timeSlot)}
                    className={`p-2 rounded-xl border text-xs font-semibold text-center transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : isSoldOut
                        ? 'bg-zinc-100 text-zinc-400 border-zinc-200 cursor-not-allowed'
                        : 'bg-zinc-50 hover:bg-zinc-100 text-zinc-800 border-zinc-200'
                    }`}
                  >
                    <div>{al.timeSlot}</div>
                    <div className={`text-[10px] ${isSelected ? 'text-indigo-200' : 'text-zinc-400'}`}>
                      {isSoldOut ? 'Sold Out' : `${spotsLeft} left`}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : activeAllotments.length > 0 ? (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl">
              No preset slots on this date — supplier confirmation will verify your request.
            </p>
          ) : (
            <select
              value={selectedSlot}
              onChange={(e) => setSelectedSlot(e.target.value)}
              className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2 text-xs font-semibold text-zinc-900 outline-none focus:border-emerald-600"
            >
              <option value="">Standard Departure / Admission Hours</option>
              <option value="09:00 AM">Morning Arrival / Session (09:00 AM)</option>
              <option value="01:00 PM">Afternoon Arrival / Session (01:00 PM)</option>
              <option value="04:00 PM">Evening Arrival / Session (04:00 PM)</option>
            </select>
          )}
        </div>
      )}

      {/* Compact 3-Column Traveler Counter Grid */}
      <div>
        <label className="block text-[11px] font-bold text-zinc-600 uppercase tracking-wider mb-1.5">
          Travelers ({totalPax} Pax{isPackage ? ` · ${roomsNeeded} Room${roomsNeeded > 1 ? 's' : ''}` : ''})
        </label>
        <div className={`grid ${compact ? 'grid-cols-1 gap-2' : 'grid-cols-1 sm:grid-cols-3 gap-2.5'}`}>
          <div className="flex items-center justify-between bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2">
            <div>
              <span className="text-xs font-bold text-zinc-900 block">Adults 12+</span>
              <span className="text-[10px] text-zinc-500 tabular-nums">{formatPrice(displayPrice)}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAdults(Math.max(1, adults - 1))}
                className="w-7 h-7 flex items-center justify-center bg-white border border-zinc-200 rounded-lg font-bold text-zinc-900 cursor-pointer hover:bg-zinc-100"
              >
                -
              </button>
              <span className="w-5 text-center font-bold text-xs tabular-nums">{adults}</span>
              <button
                type="button"
                onClick={() => setAdults(adults + 1)}
                className="w-7 h-7 flex items-center justify-center bg-white border border-zinc-200 rounded-lg font-bold text-zinc-900 cursor-pointer hover:bg-zinc-100"
              >
                +
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2">
            <div>
              <span className="text-xs font-bold text-zinc-900 block">Children 3–11</span>
              <span className="text-[10px] text-emerald-700 font-semibold tabular-nums">
                {formatPrice(childDisplayPrice)}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setChildren(Math.max(0, children - 1))}
                className="w-7 h-7 flex items-center justify-center bg-white border border-zinc-200 rounded-lg font-bold text-zinc-900 cursor-pointer hover:bg-zinc-100"
              >
                -
              </button>
              <span className="w-5 text-center font-bold text-xs tabular-nums">{children}</span>
              <button
                type="button"
                onClick={() => setChildren(children + 1)}
                className="w-7 h-7 flex items-center justify-center bg-white border border-zinc-200 rounded-lg font-bold text-zinc-900 cursor-pointer hover:bg-zinc-100"
              >
                +
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2">
            <div>
              <span className="text-xs font-bold text-zinc-900 block">Infants 0–2</span>
              <span className="text-[10px] text-indigo-700 font-semibold">Free</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setInfants(Math.max(0, infants - 1))}
                className="w-7 h-7 flex items-center justify-center bg-white border border-zinc-200 rounded-lg font-bold text-zinc-900 cursor-pointer hover:bg-zinc-100"
              >
                -
              </button>
              <span className="w-5 text-center font-bold text-xs tabular-nums">{infants}</span>
              <button
                type="button"
                onClick={() => setInfants(infants + 1)}
                className="w-7 h-7 flex items-center justify-center bg-white border border-zinc-200 rounded-lg font-bold text-zinc-900 cursor-pointer hover:bg-zinc-100"
              >
                +
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  // Reusable Live Price Breakdown
  const renderPriceBreakdown = () => (
    <div className="pt-3 border-t border-zinc-200 space-y-1.5 text-xs">
      <div className="flex justify-between text-zinc-600">
        <span>
          Base Fare ({adults}A{children > 0 ? `, ${children}C` : ''})
        </span>
        <span className="font-bold text-zinc-900 tabular-nums">
          {formatPrice(pricingBreakdown.baseAmountMyr)}
        </span>
      </div>
      {pricingBreakdown.hotelUpgradeMyr > 0 && (
        <div className="flex justify-between text-zinc-600">
          <span>
            {selectedHotelTier.shortLabel} ({roomsNeeded}R &times; {packageNights}N)
          </span>
          <span className="font-bold text-zinc-900 tabular-nums">
            +{formatPrice(pricingBreakdown.hotelUpgradeMyr)}
          </span>
        </div>
      )}
      {pricingBreakdown.addonsTotalMyr > 0 && (
        <div className="flex justify-between text-zinc-600">
          <span>Add-On Passes ({selectedAddons.length})</span>
          <span className="font-bold text-zinc-900 tabular-nums">
            +{formatPrice(pricingBreakdown.addonsTotalMyr)}
          </span>
        </div>
      )}
      {pricingBreakdown.transportTotalMyr > 0 && (
        <div className="flex justify-between text-zinc-600">
          <span>{selectedTransportOption.label}</span>
          <span className="font-bold text-zinc-900 tabular-nums">
            +{formatPrice(pricingBreakdown.transportTotalMyr)}
          </span>
        </div>
      )}
      {pricingBreakdown.tourismTaxMyr > 0 && (
        <div className="flex justify-between text-zinc-500">
          <span>Tourism Tax</span>
          <span className="font-semibold text-zinc-800 tabular-nums">
            {formatPrice(pricingBreakdown.tourismTaxMyr)}
          </span>
        </div>
      )}
      <div className="flex justify-between text-zinc-500">
        <span>SST &amp; Handling (6%)</span>
        <span className="font-semibold text-zinc-800 tabular-nums">
          {formatPrice(pricingBreakdown.sstAndFeesMyr)}
        </span>
      </div>
      {(pricingBreakdown.stripeFeeMyr || 0) > 0 && (
        <div className="flex justify-between text-zinc-500">
          <span>Card &amp; FX Recovery ({pricingBreakdown.stripeFeePercent ?? stripeFeePercent}%)</span>
          <span className="font-semibold text-zinc-800 tabular-nums">
            +{formatPrice(pricingBreakdown.stripeFeeMyr || 0)}
          </span>
        </div>
      )}

      <div className="pt-2.5 border-t border-zinc-200 flex justify-between items-baseline gap-2">
        <div className="min-w-0">
          <span className="text-[11px] uppercase tracking-wider font-extrabold text-zinc-500 block">
            {needsAvailabilityCheck ? 'Estimated Total' : 'Calculated Total'}
          </span>
          <span className="text-[11px] text-emerald-700 font-semibold block">
            {needsAvailabilityCheck
              ? 'RM 0 upfront · verify first'
              : isPackage
              ? '30% deposit or bank wire available'
              : 'Stripe full pay or 0%-fee bank wire'}
          </span>
        </div>
        <span className="text-2xl font-black text-zinc-950 tracking-tight tabular-nums shrink-0">
          {formatPrice(pricingBreakdown.grandTotalMyr)}
        </span>
      </div>
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-5 pb-14 animate-fade-in w-full font-sans text-zinc-900">
      {/* Compact Top Bar + Metadata */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (isPackage && pkgStep > 1) {
                goToPackageStep((pkgStep - 1) as 1 | 2);
                return;
              }
              if (onBack) {
                onBack();
                return;
              }
              if (pkgId.startsWith('pkg-')) onNavigate('/search');
              else if (pkgId.startsWith('tr-')) onNavigate('/transport');
              else if (pkgId.startsWith('ht-')) onNavigate('/hotels');
              else if (pkgId.startsWith('tk-')) onNavigate('/tickets');
              else onNavigate('/');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-600 hover:text-zinc-950 bg-white hover:bg-zinc-100 px-3 py-1.5 rounded-lg border border-zinc-200 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isPackage && pkgStep > 1 ? `Back to Step ${pkgStep - 1}` : backLabel || 'Back'}</span>
          </button>

          {/* Clean Hairline Typographic Metadata (Zero static pills) */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold text-zinc-500 min-w-0">
            <span className="font-bold text-emerald-700 uppercase tracking-wide">
              {product.category || 'Malaysia'}
            </span>
            <span>·</span>
            <span className="inline-flex items-center gap-1 text-zinc-700">
              <MapPin className="w-3.5 h-3.5 text-zinc-400" />
              {displayLocation}
            </span>
            {isPackage && (
              <>
                <span>·</span>
                <span className="tabular-nums font-bold text-zinc-800">
                  {durationDays}D/{packageNights}N
                </span>
              </>
            )}
            <span>·</span>
            <span className="inline-flex items-center gap-1 font-bold text-zinc-800 tabular-nums">
              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
              {product.rating || 4.8}
            </span>
            {product.trending && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 font-bold text-amber-700">
                  <Flame className="w-3.5 h-3.5" />
                  Trending
                </span>
              </>
            )}
          </div>
        </div>

        {/* Policy Mode Cue */}
        <div className="text-[11px] font-bold text-emerald-800">
          {isInstantVoucher
            ? `${ticketPolicyBadge.modeLabel} · ${ticketPolicyBadge.validityLabel}`
            : needsAvailabilityCheck
            ? 'Verified Before Charging (RM 0 Now)'
            : isPackage
            ? '30% Package Deposit Eligible'
            : ''}
        </div>
      </div>

      {/* Title + Interactive 3-Page Package Journey Stepper */}
      <div className="mb-5 space-y-3">
        <div className="space-y-1">
          {isPackage && (
            <p className="font-accent text-sm text-emerald-700">
              {formatDaysNights(durationDays)} · {product.destination || 'Malaysia'}
            </p>
          )}
          <h1
            className="font-editorial font-bold text-zinc-950 tracking-tight leading-[1.15]"
            style={{ fontSize: 'clamp(1.65rem, 3vw, 2.35rem)' }}
          >
            {displayTitle}
          </h1>
        </div>

        {isPackage && (
          <div className="grid grid-cols-3 gap-2 bg-zinc-100/90 p-1.5 rounded-2xl border border-zinc-200">
            {[
              {
                step: 1 as const,
                title: '1. Explore & Itinerary',
                sub: `${itineraryDays.length || durationDays} Days Plan`
              },
              {
                step: 2 as const,
                title: '2. Customise Trip',
                sub: `${selectedHotelTier.shortLabel} · ${selectedAddons.length} Add-Ons`
              },
              {
                step: 3 as const,
                title: '3. Dates & Final Review',
                sub: travelDate ? `${travelDate} · ${totalPax} Pax` : `${totalPax} Pax · Pick Date`
              }
            ].map((item) => {
              const active = pkgStep === item.step;
              const completed = pkgStep > item.step;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => goToPackageStep(item.step)}
                  className={`text-left px-3 py-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-white text-zinc-950 shadow-xs border border-zinc-200'
                      : 'text-zinc-600 hover:text-zinc-950 hover:bg-white/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className={`text-xs font-extrabold truncate ${active ? 'text-emerald-800' : ''}`}>
                      {item.title}
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate hidden sm:block">
                      {item.sub}
                    </div>
                  </div>
                  {completed && (
                    <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:items-stretch">
        {/* Main Interactive Stage (Left 8 Columns) */}
        <div className="lg:col-span-8 space-y-5">
          {/* ================================================================= */}
          {/* HOLIDAY PACKAGE PAGE 1: INTERACTIVE PHOTOS + DAY-BY-DAY EXPLORER   */}
          {/* ================================================================= */}
          {(!isPackage || pkgStep === 1) && (
            <>
              {/* Viator / GetYourGuide-Style Balanced 16:10 & Bento Mosaic Photo Gallery */}
              {(() => {
                const activeRaw = galleryImages[safePhotoIdx] || img;
                const activeParsed = parsePhotoPosition(activeRaw);
                const activeHeroSrc = getOptimizedImageUrl(activeRaw, 1200, 82);
                const fallbackUrl = imageMap[fallbackPhotoKey] || imageMap.kl;
                const secondaryIdx1 = galleryImages.length > 1 ? (safePhotoIdx + 1) % galleryImages.length : -1;
                const secondaryIdx2 = galleryImages.length > 2 ? (safePhotoIdx + 2) % galleryImages.length : -1;
                const showDesktopMosaic = !showPromoVideo && galleryImages.length >= 2;

                return (
                  <div className="bg-white p-3 sm:p-4 rounded-2xl border border-zinc-200 shadow-xs space-y-3">
                    {showDesktopMosaic ? (
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                        {/* Primary 16:10 Feature Photo */}
                        <div
                          onClick={() => setLightboxOpen(true)}
                          title="Click to view full uncropped photo"
                          className="group md:col-span-8 aspect-[16/10] rounded-xl overflow-hidden relative bg-zinc-900 cursor-zoom-in"
                        >
                          <img
                            src={activeHeroSrc}
                            alt={displayTitle}
                            loading="eager"
                            decoding="async"
                            fetchPriority="high"
                            referrerPolicy="no-referrer"
                            style={{ objectPosition: activeParsed.objectPosition }}
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = fallbackUrl;
                            }}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          />

                          {/* Prev / Next Controls */}
                          <button
                            type="button"
                            aria-label="Previous photo"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActivePhotoIdx((prev) =>
                                prev === 0 ? galleryImages.length - 1 : prev - 1
                              );
                            }}
                            className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white text-zinc-900 shadow-md flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            aria-label="Next photo"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActivePhotoIdx((prev) => (prev + 1) % galleryImages.length);
                            }}
                            className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white text-zinc-900 shadow-md flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>

                          <div className="absolute bottom-3 left-3 bg-zinc-950/75 backdrop-blur-xs text-white px-2.5 py-1 rounded-lg flex items-center gap-1.5 text-[11px] font-bold tabular-nums pointer-events-none">
                            <Camera className="w-3.5 h-3.5 text-emerald-400" />
                            <span>
                              {safePhotoIdx + 1} / {galleryImages.length}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLightboxOpen(true);
                            }}
                            className="absolute bottom-3 right-3 bg-zinc-950/80 hover:bg-zinc-950 text-white px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 text-[11px] font-bold backdrop-blur-xs cursor-pointer transition-colors"
                          >
                            <Maximize2 className="w-3.5 h-3.5 text-emerald-300" />
                            <span>Full View</span>
                          </button>
                        </div>

                        {/* Secondary Bento Side Tiles (Desktop) */}
                        <div className="hidden md:grid md:col-span-4 gap-2.5 grid-rows-2">
                          {secondaryIdx1 >= 0 && (() => {
                            const p1 = parsePhotoPosition(galleryImages[secondaryIdx1]);
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  setActivePhotoIdx(secondaryIdx1);
                                  setLightboxOpen(true);
                                }}
                                className={`group relative rounded-xl overflow-hidden bg-zinc-900 cursor-zoom-in ${
                                  secondaryIdx2 < 0 ? 'row-span-2' : ''
                                }`}
                              >
                                <img
                                  src={getOptimizedImageUrl(galleryImages[secondaryIdx1], 640, 76)}
                                  alt={`${displayTitle} preview 2`}
                                  loading="lazy"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  style={{ objectPosition: p1.objectPosition }}
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src = fallbackUrl;
                                  }}
                                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                                />
                              </button>
                            );
                          })()}

                          {secondaryIdx2 >= 0 && (() => {
                            const p2 = parsePhotoPosition(galleryImages[secondaryIdx2]);
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  setActivePhotoIdx(secondaryIdx2);
                                  setLightboxOpen(true);
                                }}
                                className="group relative rounded-xl overflow-hidden bg-zinc-900 cursor-zoom-in"
                              >
                                <img
                                  src={getOptimizedImageUrl(galleryImages[secondaryIdx2], 640, 76)}
                                  alt={`${displayTitle} preview 3`}
                                  loading="lazy"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  style={{ objectPosition: p2.objectPosition }}
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src = fallbackUrl;
                                  }}
                                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                                />
                                {galleryImages.length > 3 && (
                                  <div className="absolute inset-0 bg-zinc-950/50 group-hover:bg-zinc-950/40 transition-colors flex flex-col items-center justify-center text-white p-2">
                                    <span className="text-base font-black tabular-nums">
                                      +{galleryImages.length - 3}
                                    </span>
                                    <span className="text-[11px] font-bold">View all {galleryImages.length} photos</span>
                                  </div>
                                )}
                              </button>
                            );
                          })()}
                        </div>
                      </div>
                    ) : (
                      /* Single Photo or Promo Video — Clean Balanced 16:10 Frame */
                      <div
                        onClick={() => {
                          if (!showPromoVideo) setLightboxOpen(true);
                        }}
                        title={!showPromoVideo ? 'Click to view full uncropped photo' : undefined}
                        className={`group w-full aspect-[16/10] max-h-[480px] rounded-xl overflow-hidden relative bg-zinc-900 ${
                          !showPromoVideo ? 'cursor-zoom-in' : ''
                        }`}
                      >
                        {showPromoVideo && product.videoUrl ? (
                          <iframe
                            src={product.videoUrl.replace('watch?v=', 'embed/')}
                            className="w-full h-full border-none"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                            title="Service Video"
                          />
                        ) : (
                          <>
                            <img
                              src={activeHeroSrc}
                              alt={displayTitle}
                              loading="eager"
                              decoding="async"
                              fetchPriority="high"
                              referrerPolicy="no-referrer"
                              style={{ objectPosition: activeParsed.objectPosition }}
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = fallbackUrl;
                              }}
                              className="w-full h-full object-cover"
                            />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxOpen(true);
                              }}
                              className="absolute bottom-3 left-3 bg-zinc-950/80 hover:bg-zinc-950 text-white px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 text-[11px] font-bold backdrop-blur-xs cursor-pointer transition-colors"
                            >
                              <Maximize2 className="w-3.5 h-3.5 text-emerald-300" />
                              <span>View Full Photo</span>
                            </button>
                          </>
                        )}

                        {product.videoUrl && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowPromoVideo((v) => !v);
                            }}
                            className="absolute bottom-3 right-3 bg-zinc-950/85 hover:bg-zinc-950 text-white px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer"
                          >
                            {showPromoVideo ? 'Back to Photos' : 'Watch Promo Video'}
                          </button>
                        )}
                      </div>
                    )}

                    {/* Video toggle bar when in Bento Mosaic mode */}
                    {showDesktopMosaic && product.videoUrl && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setShowPromoVideo(true)}
                          className="bg-zinc-900 hover:bg-zinc-800 text-white px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          Watch Promo Video
                        </button>
                      </div>
                    )}

                    {/* Thumbnail Strip */}
                    {galleryImages.length > 1 && (
                      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                        {galleryImages.map((photoUrl, idx) => {
                          const thumbParsed = parsePhotoPosition(photoUrl);
                          return (
                            <button
                              key={`${thumbParsed.src}-${idx}`}
                              type="button"
                              onClick={() => {
                                setShowPromoVideo(false);
                                setActivePhotoIdx(idx);
                              }}
                              className={`relative w-20 h-14 rounded-lg overflow-hidden shrink-0 border-2 transition-all cursor-pointer bg-zinc-100 ${
                                !showPromoVideo && safePhotoIdx === idx
                                  ? 'border-emerald-600 opacity-100'
                                  : 'border-zinc-200 opacity-65 hover:opacity-100'
                              }`}
                            >
                              <img
                                src={getOptimizedImageUrl(photoUrl, 240, 72)}
                                alt={`${displayTitle} view ${idx + 1}`}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                style={{ objectPosition: thumbParsed.objectPosition }}
                                onError={(e) => {
                                  (e.target as HTMLImageElement).src = fallbackUrl;
                                }}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Full-Frame Uncropped Photo Lightbox */}
                    {lightboxOpen && (
                      <PhotoLightboxModal
                        images={galleryImages}
                        initialIndex={safePhotoIdx}
                        title={displayTitle}
                        fallbackUrl={fallbackUrl}
                        onClose={() => setLightboxOpen(false)}
                      />
                    )}
                  </div>
                );
              })()}

              {/* GetYourGuide-Inspired Live Available Options & Time Slots (Dual API + Manual Inventory) */}
              {!isPackage && travelDate && availabilityChecked && (
                <AvailableOptionsSection
                  sectionRef={optionsSectionRef}
                  travelDate={travelDate}
                  adults={adults}
                  childrenCount={children}
                  language={selectedLanguage}
                  locationLabel={displayLocation}
                  policyShortLine={
                    needsAvailabilityCheck
                      ? 'Availability confirmed before payment'
                      : isInstantVoucher || isSupplierTicket
                      ? 'Instant mobile QR E-Voucher'
                      : 'Verified local operator confirmation'
                  }
                  options={unifiedOptionCards}
                  selectedOptionIndex={selectedOption}
                  selectedTransportKey={transportType}
                  selectedSlot={selectedSlot}
                  loading={isSupplierTicket && liveSupplierAvail.loading}
                  lockingHold={lockingHold}
                  onSelectOption={(opt, defaultSlot) => {
                    if (opt.transportKey) {
                      setTransportType(opt.transportKey);
                    } else {
                      setSelectedOption(opt.optionIndex);
                    }
                    if (defaultSlot) setSelectedSlot(defaultSlot);
                  }}
                  onSelectTimeSlot={(opt, slot) => {
                    if (opt.transportKey) {
                      setTransportType(opt.transportKey);
                    } else {
                      setSelectedOption(opt.optionIndex);
                    }
                    setSelectedSlot(slot.timeSlot);
                  }}
                  onContinueWithOption={(opt, slotObj) => {
                    if (opt.transportKey) {
                      setTransportType(opt.transportKey);
                    } else {
                      setSelectedOption(opt.optionIndex);
                    }
                    if (slotObj?.timeSlot) setSelectedSlot(slotObj.timeSlot);
                    handleBooking({ optionCard: opt, slotObj });
                  }}
                  formatPrice={formatPrice}
                />
              )}

              {/* Pre-Date Quick Options Selector for Hotels / Tickets */}
              {(!travelDate || !availabilityChecked) &&
                hasOptions &&
                !isTransport &&
                (product.roomCategories || product.ticketCategories) && (
                  <div className="bg-white p-4 sm:p-5 rounded-2xl border border-zinc-200 shadow-xs space-y-3">
                    <h3 className="text-sm font-extrabold text-zinc-950 flex items-center gap-2">
                      <Check className="w-4 h-4 text-emerald-700" />
                      <span>
                        {isHotel
                          ? 'Available Room Categories'
                          : isDining
                          ? 'Available Dining & Table Options'
                          : 'Available Ticket & Option Tiers'}
                      </span>
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(product.roomCategories || product.ticketCategories).map((opt: any, idx: number) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setSelectedOption(idx)}
                          className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                            selectedOption === idx
                              ? 'border-emerald-600 bg-emerald-50/50'
                              : 'border-zinc-200 bg-zinc-50 hover:bg-zinc-100'
                          }`}
                        >
                          <div className="flex justify-between items-start gap-2">
                            <span className="font-bold text-xs text-zinc-950">{opt.name}</span>
                            <span className="font-black text-xs text-emerald-700 tabular-nums shrink-0">
                              {formatPrice(opt.price)}
                            </span>
                          </div>
                          {opt.description && (
                            <p className="text-[11px] text-zinc-500 mt-1">{opt.description}</p>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              {isTransport && (
                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-zinc-200 shadow-xs space-y-3">
                  <h3 className="text-sm font-extrabold text-zinc-950 flex items-center gap-2">
                    <Car className="w-4 h-4 text-indigo-600" />
                    <span>Select Vehicle &amp; Luggage</span>
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {[
                      { id: 'car', name: 'Sedan', cap: '1-3 Pax', price: product.car },
                      { id: 'mpv', name: 'MPV', cap: '4-5 Pax', price: product.mpv },
                      { id: 'van7', name: 'Van', cap: '6-7 Pax', price: product.van7 },
                      { id: 'van13', name: 'Large Van', cap: '8-13 Pax', price: product.van13 }
                    ].map((veh) => (
                      <button
                        key={veh.id}
                        type="button"
                        onClick={() => setTransportType(veh.id as any)}
                        className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                          transportType === veh.id
                            ? 'border-indigo-600 bg-indigo-50/60'
                            : 'border-zinc-200 bg-zinc-50 hover:bg-zinc-100'
                        }`}
                      >
                        <div className="font-bold text-xs text-zinc-950">{veh.name}</div>
                        <div className="text-[11px] text-zinc-500">{veh.cap}</div>
                        <div className="font-black text-xs text-indigo-700 mt-1 tabular-nums">
                          {formatPrice(veh.price)}
                        </div>
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-zinc-100">
                    <span className="text-xs font-bold text-zinc-700">Luggage Count</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setBags(Math.max(0, bags - 1))}
                        className="w-8 h-8 flex items-center justify-center bg-zinc-100 rounded-lg font-bold cursor-pointer"
                      >
                        -
                      </button>
                      <span className="w-6 text-center font-bold text-xs tabular-nums">{bags}</span>
                      <button
                        type="button"
                        onClick={() => setBags(bags + 1)}
                        className="w-8 h-8 flex items-center justify-center bg-zinc-100 rounded-lg font-bold cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Interactive Day-by-Day Story Explorer (Packages) */}
              {itineraryDays.length > 0 && (
                <div className="bg-white p-5 sm:p-6 rounded-2xl border border-zinc-200 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-100">
                    <div>
                      <p className="font-accent text-xs text-emerald-700">
                        Structured Day-by-Day Schedule
                      </p>
                      <h3 className="font-editorial text-lg sm:text-xl font-bold text-zinc-950 flex items-center gap-2 mt-0.5">
                        <MapPin className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span>Day-by-Day Itinerary ({formatDaysNights(itineraryDays.length)})</span>
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAllDays((v) => !v)}
                      className="text-xs font-bold text-emerald-700 hover:text-emerald-900 cursor-pointer whitespace-nowrap"
                    >
                      {showAllDays ? 'Focus Single Day' : 'Expand All Days'}
                    </button>
                  </div>

                  {!showAllDays ? (
                    <>
                      {/* Day Tabs */}
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        {itineraryDays.map((day, idx) => {
                          const active = safeDayIdx === idx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setActiveDayIdx(idx)}
                              className={`px-3.5 py-2 rounded-lg text-xs font-bold shrink-0 transition-colors cursor-pointer whitespace-nowrap ${
                                active
                                  ? 'bg-zinc-950 text-white'
                                  : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 hover:text-zinc-950'
                              }`}
                            >
                              Day {day.day || idx + 1}
                            </button>
                          );
                        })}
                      </div>

                      {/* Focused Active Day Card */}
                      {activeDay && (() => {
                        const formatted = formatItineraryDayDetails(
                          activeDay,
                          safeDayIdx,
                          itineraryDays.length,
                          product
                        );
                        return (
                          <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-5 space-y-4">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-emerald-700 tabular-nums">
                                Day {formatted.day} of {itineraryDays.length}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={safeDayIdx === 0}
                                  onClick={() => setActiveDayIdx((d) => Math.max(0, d - 1))}
                                  aria-label="Previous day"
                                  className="p-1.5 rounded-md bg-white border border-zinc-200 disabled:opacity-40 cursor-pointer"
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={safeDayIdx >= itineraryDays.length - 1}
                                  onClick={() =>
                                    setActiveDayIdx((d) => Math.min(itineraryDays.length - 1, d + 1))
                                  }
                                  aria-label="Next day"
                                  className="p-1.5 rounded-md bg-white border border-zinc-200 disabled:opacity-40 cursor-pointer"
                                >
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <h4 className="font-editorial text-lg font-bold text-zinc-950 leading-snug">
                              Day {formatted.day}: {formatted.title}
                            </h4>

                            <ul className="space-y-2 text-sm text-zinc-700 leading-[1.68]">
                              {formatted.bullets.map((b, bIdx) => (
                                <li key={bIdx} className="flex items-start gap-2.5">
                                  <span
                                    aria-hidden="true"
                                    className="w-1.5 h-1.5 rounded-full bg-emerald-600 mt-2.5 shrink-0"
                                  />
                                  <span>{b}</span>
                                </li>
                              ))}
                            </ul>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-zinc-200/80 text-xs">
                              <div className="flex items-start gap-2 text-zinc-700">
                                <UtensilsCrossed className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                                <div>
                                  <span className="font-bold text-zinc-900 block">Meals</span>
                                  <span className="text-zinc-600">{formatted.meals}</span>
                                </div>
                              </div>
                              <div className="flex items-start gap-2 text-zinc-700">
                                <Car className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                                <div>
                                  <span className="font-bold text-zinc-900 block">Transport</span>
                                  <span className="text-zinc-600">{formatted.transport}</span>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </>
                  ) : (
                    <div className="divide-y divide-zinc-200">
                      {itineraryDays.map((day, idx) => {
                        const formatted = formatItineraryDayDetails(
                          day,
                          idx,
                          itineraryDays.length,
                          product
                        );
                        return (
                          <div key={idx} className="py-4 first:pt-1 last:pb-1 space-y-2.5">
                            <h4 className="font-editorial text-base font-bold text-zinc-950">
                              Day {formatted.day}: {formatted.title}
                            </h4>
                            <ul className="space-y-1.5 text-sm text-zinc-700 leading-[1.68]">
                              {formatted.bullets.map((b, bIdx) => (
                                <li key={bIdx} className="flex items-start gap-2.5">
                                  <span
                                    aria-hidden="true"
                                    className="w-1.5 h-1.5 rounded-full bg-emerald-600 mt-2.5 shrink-0"
                                  />
                                  <span>{b}</span>
                                </li>
                              ))}
                            </ul>
                            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-1 text-xs text-zinc-600">
                              <span className="inline-flex items-center gap-1.5">
                                <UtensilsCrossed className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                <strong className="text-zinc-800">Meals:</strong> {formatted.meals}
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <Car className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                <strong className="text-zinc-800">Transport:</strong> {formatted.transport}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Compact Tabbed Overview, Inclusions vs Exclusions & Plain-Language Policies */}
              {(() => {
                const { inclusions, exclusions } = extractInclusionsExclusions(product);
                return (
                  <div
                    id="product-info-tabs"
                    className="scroll-mt-24 bg-white p-5 sm:p-6 rounded-2xl border border-zinc-200 space-y-4"
                  >
                    <div className="flex items-center gap-5 border-b border-zinc-100 pb-3 text-xs sm:text-sm font-bold">
                      <button
                        type="button"
                        onClick={() => setInfoTab('overview')}
                        className={`pb-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                          infoTab === 'overview'
                            ? 'border-emerald-700 text-zinc-950'
                            : 'border-transparent text-zinc-400 hover:text-zinc-700'
                        }`}
                      >
                        Overview &amp; Inclusions
                      </button>
                      <button
                        type="button"
                        onClick={() => setInfoTab('policies')}
                        className={`pb-1.5 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                          infoTab === 'policies'
                            ? 'border-emerald-700 text-zinc-950'
                            : 'border-transparent text-zinc-400 hover:text-zinc-700'
                        }`}
                      >
                        <Info className="w-3.5 h-3.5" />
                        <span>Booking &amp; Cancellation Terms</span>
                      </button>
                    </div>

                    {infoTab === 'overview' ? (
                      <div className="space-y-5">
                        <p className="text-sm sm:text-[15px] text-zinc-700 leading-[1.72] prose-travel">
                          {product.description}
                        </p>

                        {/* Clear Inclusions vs Exclusions Grid */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                          <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4 space-y-2.5">
                            <h4 className="text-xs font-bold text-emerald-800">What’s Included</h4>
                            <ul className="space-y-2 text-xs sm:text-[13px] text-zinc-700 leading-relaxed">
                              {inclusions.map((inc, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <Check className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                                  <span>{inc}</span>
                                </li>
                              ))}
                            </ul>
                          </div>

                          <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4 space-y-2.5">
                            <h4 className="text-xs font-bold text-zinc-800">What’s Excluded</h4>
                            <ul className="space-y-2 text-xs sm:text-[13px] text-zinc-600 leading-relaxed">
                              {exclusions.map((exc, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <X className="w-3.5 h-3.5 text-rose-500 mt-0.5 shrink-0" />
                                  <span>{exc}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>

                        {product.importantInfo && (
                          <div className="bg-zinc-50 border border-zinc-200/80 rounded-xl p-4 text-xs sm:text-[13px] text-zinc-700 leading-relaxed">
                            <strong className="text-zinc-900 block mb-1">Traveler Notes</strong>
                            <span className="whitespace-pre-line">{product.importantInfo}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3.5 text-sm text-zinc-600 leading-[1.7]">
                        {product.timings && (
                          <div>
                            <strong className="text-zinc-950 block text-xs mb-0.5">Departure &amp; Timings</strong>
                            <span>{product.timings}</span>
                          </div>
                        )}
                        {product.childPolicy && (
                          <div>
                            <strong className="text-zinc-950 block text-xs mb-0.5">Child &amp; Family Policy</strong>
                            <span>{product.childPolicy}</span>
                          </div>
                        )}
                        {product.termsAndConditions && (
                          <div>
                            <strong className="text-zinc-950 block text-xs mb-0.5">Cancellation &amp; Booking Terms</strong>
                            <span className="whitespace-pre-line">{product.termsAndConditions}</span>
                          </div>
                        )}
                        {product.instructions && (
                          <div>
                            <strong className="text-zinc-950 block text-xs mb-0.5">Practical Guidelines</strong>
                            <span className="whitespace-pre-line">{product.instructions}</span>
                          </div>
                        )}
                        {!product.timings &&
                          !product.childPolicy &&
                          !product.termsAndConditions &&
                          !product.instructions && (
                            <p>
                              All paid bookings are confirmed directly with local partners at wholesale Malaysian rates and follow our transparent no-cancellation and reschedule-support policy.
                            </p>
                          )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Next Step Bar for Holiday Packages */}
              {isPackage && (
                <div className="bg-zinc-950 text-white rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-extrabold text-emerald-400 uppercase tracking-wider">
                      Next · Step 2 of 3
                    </div>
                    <div className="text-sm font-bold">
                      Customise your Hotel Tier, Add-On Passes &amp; Chauffeur Ride
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => goToPackageStep(2)}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer shrink-0"
                  >
                    <span>Customise My Holiday</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </>
          )}

          {/* ================================================================= */}
          {/* HOLIDAY PACKAGE PAGE 2: VISUAL STAY, ATTRACTIONS & RIDES BUILDER  */}
          {/* ================================================================= */}
          {isPackage && pkgStep === 2 && (
            <div className="bg-white p-4 sm:p-6 rounded-2xl border border-zinc-200 shadow-xs space-y-5">
              {/* Sub-Tab Selector inside Step 2 (Eliminates vertical scroll inside Customise!) */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3.5">
                <div>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 block">
                    Step 2 · Interactive Trip Studio
                  </span>
                  <h2 className="text-base sm:text-lg font-extrabold text-zinc-950">
                    Shape Your Stay, Passes &amp; Transport
                  </h2>
                </div>

                <div className="inline-flex items-center bg-zinc-100 p-1 rounded-xl border border-zinc-200 gap-1">
                  {[
                    {
                      id: 'stay' as const,
                      label: `Stay (${selectedHotelTier.shortLabel.split(' ')[0]})`,
                      icon: Building2
                    },
                    {
                      id: 'addons' as const,
                      label: `Passes (${selectedAddons.length})`,
                      icon: TicketIcon
                    },
                    {
                      id: 'transport' as const,
                      label: 'Rides & Notes',
                      icon: Car
                    }
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = customTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setCustomTab(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                          active
                            ? 'bg-white text-zinc-950 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-950'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 text-emerald-700" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* SUB-TAB A: HOTEL TIER & VISUAL HOTEL PICKER */}
              {customTab === 'stay' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>
                      Comparing hotel categories for <strong>{packageNights} Nights · {roomsNeeded} Room{roomsNeeded > 1 ? 's' : ''}</strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {HOTEL_TIER_OPTIONS.map((tier) => {
                      const active = selectedHotelTierId === tier.id;
                      const upgradeCost =
                        tier.nightlySupplementPerRoomMyr * roomsNeeded * packageNights;
                      return (
                        <button
                          key={tier.id}
                          type="button"
                          onClick={() => {
                            setSelectedHotelTierId(tier.id);
                            setSelectedContractedHotelId('');
                          }}
                          className={`text-left p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                            active
                              ? 'border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-500/15'
                              : 'border-zinc-200 bg-zinc-50 hover:bg-zinc-100'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="font-extrabold text-xs text-zinc-950">
                                {tier.shortLabel}
                              </span>
                              <span className="text-xs font-black text-emerald-700 tabular-nums">
                                {upgradeCost === 0 ? 'Included' : `+${formatPrice(upgradeCost)}`}
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-600 font-medium leading-snug">
                              {tier.sampleHotels}
                            </p>
                          </div>
                          <p className="text-[10.5px] text-zinc-500 mt-2.5 pt-2 border-t border-zinc-200/70">
                            {tier.highlights}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {matchingContractedHotels.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <label className="block text-xs font-extrabold text-zinc-800">
                        Pick Preferred Property in {displayLocation} (Optional)
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {matchingContractedHotels.map((h) => {
                          const selected = selectedContractedHotelId === h.id;
                          const hImg = resolveCatalogPhoto(h.image, imageMap, 'hotel');
                          return (
                            <button
                              key={h.id}
                              type="button"
                              onClick={() =>
                                setSelectedContractedHotelId((prev) => (prev === h.id ? '' : h.id))
                              }
                              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                                selected
                                  ? 'border-emerald-600 bg-emerald-50/70'
                                  : 'border-zinc-200 bg-white hover:bg-zinc-50'
                              }`}
                            >
                              <img
                                src={hImg}
                                alt={h.name}
                                className="w-14 h-14 rounded-lg object-cover shrink-0 bg-zinc-100"
                                referrerPolicy="no-referrer"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-xs text-zinc-950 truncate">{h.name}</div>
                                <div className="text-[11px] text-zinc-500 truncate">
                                  {h.cat} · {h.location || displayLocation}
                                </div>
                              </div>
                              <div
                                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                                  selected
                                    ? 'bg-emerald-700 text-white'
                                    : 'border border-zinc-300 text-zinc-400'
                                }`}
                              >
                                <Check className="w-3.5 h-3.5" />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={() => setCustomTab('addons')}
                      className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Next: Add Attraction Passes</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* SUB-TAB B: VISUAL ADD-ON ATTRACTIONS */}
              {customTab === 'addons' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
                    <span>
                      Tap any attraction pass to bundle for <strong>{payingPax} Paying Pax</strong>
                    </span>
                    <span className="font-bold text-emerald-700 tabular-nums">
                      {selectedAddons.length} selected · +{formatPrice(addonsTotalMyr)}
                    </span>
                  </div>

                  {recommendedAddons.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {recommendedAddons.map((tk) => {
                        const active = selectedAddonIds.includes(tk.id);
                        const unitRate = isAgent
                          ? Math.round(tk.price * (1 - agentCommission / 100))
                          : tk.price;
                        const tkImg = resolveCatalogPhoto(tk.image, imageMap, 'petronas');
                        return (
                          <button
                            key={tk.id}
                            type="button"
                            onClick={() => toggleAddon(tk.id)}
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                              active
                                ? 'border-purple-600 bg-purple-50/70'
                                : 'border-zinc-200 bg-zinc-50 hover:bg-zinc-100'
                            }`}
                          >
                            <img
                              src={tkImg}
                              alt={tk.name}
                              className="w-14 h-14 rounded-lg object-cover shrink-0 bg-zinc-100"
                              referrerPolicy="no-referrer"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-xs text-zinc-950 line-clamp-1">
                                {tk.name}
                              </div>
                              <div className="text-[11px] text-zinc-500 mt-0.5 tabular-nums">
                                {formatPrice(unitRate)} / pax · {tk.location || 'Malaysia'}
                              </div>
                            </div>
                            <div
                              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                active
                                  ? 'bg-purple-600 text-white'
                                  : 'bg-white border border-zinc-300 text-zinc-700'
                              }`}
                            >
                              {active ? <Minus className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">No extra passes configured for this route.</p>
                  )}

                  <div className="flex justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => setCustomTab('stay')}
                      className="px-4 py-2 rounded-xl border border-zinc-200 hover:bg-zinc-100 text-zinc-700 text-xs font-bold cursor-pointer"
                    >
                      ← Back to Stays
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomTab('transport')}
                      className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Next: Transfers &amp; Requests</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* SUB-TAB C: CHAUFFEUR VEHICLE & QUICK REQUEST CHIPS */}
              {customTab === 'transport' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {TRANSPORT_CHOICE_OPTIONS.map((tr) => {
                      const active = selectedTransportTierId === tr.id;
                      return (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={() => setSelectedTransportTierId(tr.id)}
                          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-start justify-between gap-3 ${
                            active
                              ? 'border-indigo-600 bg-indigo-50/70'
                              : 'border-zinc-200 bg-zinc-50 hover:bg-zinc-100'
                          }`}
                        >
                          <div>
                            <div className="font-bold text-xs text-zinc-950">{tr.label}</div>
                            <div className="text-[11px] text-zinc-500 mt-0.5">
                              {tr.capacityLabel} · {tr.highlights}
                            </div>
                          </div>
                          <span className="text-xs font-black text-indigo-700 shrink-0 tabular-nums">
                            {tr.supplementMyr === 0 ? 'Included' : `+${formatPrice(tr.supplementMyr)}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-2 pt-1">
                    <label className="block text-xs font-extrabold text-zinc-800">
                      Quick Preferences &amp; Flight Notes (Tap to toggle)
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {REQUEST_CHIPS.map((chip) => {
                        const selected = specialRequests.includes(chip);
                        return (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => toggleRequestChip(chip)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                              selected
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                            }`}
                          >
                            {selected ? '✓ ' : '+ '}
                            {chip}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="text"
                      value={specialRequests}
                      onChange={(e) => setSpecialRequests(e.target.value)}
                      placeholder="Add flight number or custom request (e.g. KUL arrival 07:00 AM)"
                      className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-zinc-900 outline-none focus:bg-white focus:border-emerald-600"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100">
                    <button
                      type="button"
                      onClick={() => setCustomTab('addons')}
                      className="px-4 py-2 rounded-xl border border-zinc-200 hover:bg-zinc-100 text-zinc-700 text-xs font-bold cursor-pointer"
                    >
                      ← Back to Passes
                    </button>
                    <button
                      type="button"
                      onClick={() => goToPackageStep(3)}
                      className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer"
                    >
                      <span>Step 3: Pick Dates &amp; Review</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================================================================= */}
          {/* HOLIDAY PACKAGE PAGE 3: DATES, TRAVELERS & FINAL TRIP SNAPSHOT    */}
          {/* ================================================================= */}
          {isPackage && pkgStep === 3 && (
            <div className="space-y-4">
              <div className="bg-white p-4 sm:p-6 rounded-2xl border border-zinc-200 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <div>
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 block">
                      Step 3 · Finalise Schedule &amp; Guests
                    </span>
                    <h2 className="text-base sm:text-lg font-extrabold text-zinc-950">
                      Departure Date, Origin &amp; Travelers
                    </h2>
                  </div>
                  <Users className="w-5 h-5 text-emerald-700" />
                </div>

                {renderDateAndTravelers(false)}
              </div>

              {/* Compact Customisation Snapshot Review */}
              <div className="bg-zinc-50 p-4 sm:p-5 rounded-2xl border border-zinc-200 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-zinc-950 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-emerald-700" />
                    <span>Your Customised Malaysia Holiday</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => goToPackageStep(2)}
                    className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
                  >
                    Edit Customisations
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="bg-white border border-zinc-200 rounded-xl p-3">
                    <span className="text-[10px] font-bold uppercase text-zinc-400 block">Stay</span>
                    <strong className="text-zinc-900 block mt-0.5">{selectedHotelTier.shortLabel}</strong>
                    <span className="text-[11px] text-zinc-500 block truncate">
                      {chosenHotelObj?.name || 'Best Available Property'}
                    </span>
                  </div>
                  <div className="bg-white border border-zinc-200 rounded-xl p-3">
                    <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                      Add-On Passes
                    </span>
                    <strong className="text-zinc-900 block mt-0.5">
                      {selectedAddons.length > 0
                        ? `${selectedAddons.length} Selected`
                        : 'No Extra Passes'}
                    </strong>
                    <span className="text-[11px] text-zinc-500 block truncate">
                      {selectedAddons.length > 0
                        ? selectedAddons.map((a) => a.name).join(', ')
                        : 'Core itinerary included'}
                    </span>
                  </div>
                  <div className="bg-white border border-zinc-200 rounded-xl p-3">
                    <span className="text-[10px] font-bold uppercase text-zinc-400 block">
                      Transport
                    </span>
                    <strong className="text-zinc-900 block mt-0.5 truncate">
                      {selectedTransportOption.label}
                    </strong>
                    <span className="text-[11px] text-zinc-500 block truncate">
                      {specialRequests || 'Standard transfer timing'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Guaranteed Allotted Slots (for tickets/tours/packages when configured) */}
          {activeAllotments.length > 0 && (!isPackage || pkgStep === 3) && (
            <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-xs border border-zinc-200 space-y-3">
              <h3 className="text-sm font-extrabold text-zinc-950 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-600" />
                <span>Guaranteed Allotted Slots</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeAllotments.map((al) => {
                  const spotsLeft = al.totalSlots - al.bookedSlots;
                  const isSelected = travelDate === al.date && selectedSlot === al.timeSlot;
                  const isSoldOut = spotsLeft <= 0;
                  return (
                    <button
                      key={al.id}
                      type="button"
                      disabled={isSoldOut}
                      onClick={() => handleSelectPresetAllotment(al)}
                      className={`text-left p-3 rounded-xl border transition-colors flex justify-between items-center cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-50 border-indigo-500'
                          : isSoldOut
                          ? 'bg-zinc-50 border-zinc-200 opacity-60 cursor-not-allowed'
                          : 'bg-white border-zinc-200 hover:bg-zinc-50'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold text-zinc-900">
                          {al.date} · {al.timeSlot}
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          {isSoldOut ? 'Sold Out' : `${spotsLeft} of ${al.totalSlots} slots left`}
                        </div>
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Sticky Availability & Booking Card (GYG-inspired compact selector + 2-month Green/Red calendar) */}
        <div className="lg:col-span-4 lg:self-stretch">
          <AvailabilitySidebarCard
            baseAdultPriceMyr={displayPrice}
            childPriceMyr={childDisplayPrice}
            adults={adults}
            childrenCount={children}
            infants={infants}
            onChangeAdults={setAdults}
            onChangeChildren={setChildren}
            onChangeInfants={setInfants}
            travelDate={travelDate}
            tomorrowStr={tomorrowStr}
            onSelectDate={handleSelectDateFromCalendar}
            language={selectedLanguage}
            onChangeLanguage={setSelectedLanguage}
            originCountry={originCountry}
            onChangeOriginCountry={setOriginCountry}
            productAllotments={activeAllotments}
            isSupplierTicket={isSupplierTicket}
            needsAvailabilityCheck={needsAvailabilityCheck}
            liveSupplierLoading={liveSupplierAvail.loading}
            liveSupplierAvailable={
              liveSupplierAvail.available || slotsForSelectedDate.length > 0
            }
            availabilityChecked={availabilityChecked}
            onCheckAvailability={handleCheckAvailabilityAction}
            onDirectCheckout={() => handleBooking()}
            lockingHold={lockingHold}
            holdConflictMsg={holdConflictMsg}
            onRefreshHold={() => {
              setHoldConflictMsg(null);
              setHoldRefreshNonce((n) => n + 1);
            }}
            policyTitle={
              needsAvailabilityCheck
                ? 'Verified before charging'
                : isInstantVoucher || isSupplierTicket
                ? 'Instant mobile E-Voucher'
                : 'Guaranteed local support'
            }
            policySubtitle={
              needsAvailabilityCheck
                ? 'RM 0 upfront — we verify live availability before sending payment link.'
                : 'Confirmed digital voucher delivered to your email & WhatsApp right after checkout.'
            }
            onViewPolicy={() => onNavigate('/terms')}
            formatPrice={formatPrice}
            isPackage={isPackage}
            pkgStep={pkgStep}
            onNextPackageStep={() => goToPackageStep((pkgStep + 1) as 2 | 3)}
            selectedOptionLabel={optionName || (isPackage ? selectedHotelTier.shortLabel : '')}
            selectedSlot={selectedSlot}
            unitLabel={
              isHotel ? 'per room / night' : isTransport ? 'per vehicle' : 'per person'
            }
            priceBreakdownSlot={
              <>
                {isAgent && (
                  <div className="bg-indigo-50 border border-indigo-200 px-3.5 py-2.5 rounded-xl flex items-center justify-between text-xs">
                    <span className="font-bold text-indigo-800 inline-flex items-center gap-1.5">
                      <Briefcase className="w-3.5 h-3.5" /> B2B Net Margin
                    </span>
                    <span className="font-extrabold text-emerald-700 tabular-nums">
                      +RM {b2bDiscount} / pax
                    </span>
                  </div>
                )}

                {isPackage && (
                  <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Hotel Tier</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomTab('stay');
                          goToPackageStep(2);
                        }}
                        className="font-bold text-emerald-700 hover:underline cursor-pointer"
                      >
                        {selectedHotelTier.shortLabel}
                      </button>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Add-Ons &amp; Ride</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomTab('addons');
                          goToPackageStep(2);
                        }}
                        className="font-bold text-zinc-900 hover:text-emerald-700 cursor-pointer"
                      >
                        {selectedAddons.length} passes · {selectedTransportOption.label.split(' ')[0]}
                      </button>
                    </div>
                  </div>
                )}

                {(Boolean(travelDate) || isPackage) && renderPriceBreakdown()}
              </>
            }
            extraFooterSlot={
              pkgId.startsWith('tk-') &&
              Boolean(product?.marketplaceEnabled || product?.trending) ? (
                <div className="pt-3 border-t border-zinc-100 space-y-2">
                  <div className="text-[11px] font-bold text-emerald-700 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Also Available on Marketplace</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <a
                      href={
                        product.getyourguideUrl ||
                        `https://www.getyourguide.com/s/?q=${encodeURIComponent(
                          `${product.title || product.name || 'Malaysia'} Malaysia`
                        )}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-1.5 px-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[10px] font-bold inline-flex items-center justify-center gap-1"
                    >
                      <span className="truncate">GYG</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    </a>
                    <a
                      href={
                        product.viatorUrl ||
                        `https://www.viator.com/searchResults/all?text=${encodeURIComponent(
                          `${product.title || product.name || 'Malaysia'} Malaysia`
                        )}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-1.5 px-2 rounded-lg bg-emerald-950 hover:bg-emerald-900 text-[#34E0A1] text-[10px] font-bold inline-flex items-center justify-center gap-1"
                    >
                      <span className="truncate">Viator</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    </a>
                    <a
                      href={
                        product.tripadvisorUrl ||
                        `https://www.tripadvisor.com/Search?q=${encodeURIComponent(
                          `${product.title || product.name || 'Malaysia'} Malaysia`
                        )}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-1.5 px-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-[#34E0A1] text-[10px] font-bold inline-flex items-center justify-center gap-1"
                    >
                      <span className="truncate">TripAdv</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    </a>
                  </div>
                </div>
              ) : null
            }
          />
        </div>
      </div>
    </div>
  );
}

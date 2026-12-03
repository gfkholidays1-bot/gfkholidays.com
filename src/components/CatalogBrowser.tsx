import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Package, TransportRoute, Hotel, Ticket, AvailableFlight, GlobalSettings, FlightInquiry } from '../types';
import { DEFAULT_AVAILABLE_FLIGHTS } from '../data';
import FlightFinderSection from './FlightFinderSection';
import { useCurrencyRate } from '../lib/currency';
import {
  MapPin,
  Star,
  Compass,
  Car,
  Building2,
  Ticket as TicketIcon,
  Search,
  CheckCircle2,
  Clock,
  Calendar,
  Users,
  Shield,
  Tag,
  ArrowRight,
  Filter,
  Check,
  X,
  ChevronDown,
  ChevronUp,
  Wifi,
  Waves,
  Info,
  DollarSign,
  Coffee,
  HelpCircle,
  SlidersHorizontal,
  Plus,
  Minus,
  Layers,
  Palmtree,
  UtensilsCrossed,
  FileText,
  QrCode,
  Plane,
  Flame,
  ExternalLink,
  Eye,
  Camera,
  GitCompare,
  Maximize2
} from 'lucide-react';
import PackageQuickViewModal from './PackageQuickViewModal';
import CardPhotoCarousel from './CardPhotoCarousel';
import PhotoLightboxModal from './PhotoLightboxModal';
import {
  getOptimizedImageUrl,
  handleSmartPhotoError,
  parsePhotoPosition,
  resolveCatalogGallery,
  resolveCatalogPhoto
} from '../lib/photoStorage';
import { evaluateCatalogSearch, scoreCatalogTextMatch } from '../lib/smartSearchEngine';
import { getServiceModuleState } from '../lib/serviceModules';
import {
  getMergedSupplierConfig,
  resolveEffectiveTicketPrice,
  resolveEffectiveOptionPrice,
  applyMarkupToLiveNetRate
} from '../lib/supplierPricing';
import { getStartingCatalogPriceMyr, isCatalogItemLive } from '../lib/catalogOptions';
import { SUPPORTED_OTAS, getServiceListedOtas, getServiceOtaUrl } from '../lib/ota';
import { apiFetch } from '../lib/csrf';
import {
  extractPackageHighlights,
  formatDaysNights,
  formatItineraryDayDetails,
  getPackageSeasonLabel
} from '../lib/editorialCopy';
import { GygCatalogCard, useWishlist } from './GygCatalogCard';
import { computeProductReviewStats, useApprovedReviews } from '../lib/reviews';

interface CatalogBrowserProps {
  viewType: 'packages' | 'transport' | 'hotels' | 'tickets' | 'restaurants' | 'cruises' | 'flights';
  packages: Package[];
  transport: TransportRoute[];
  hotels: Hotel[];
  tickets: Ticket[];
  globalSettings?: Partial<GlobalSettings>;
  userRole: 'guest' | 'customer' | 'agent' | 'admin';
  agentCommission: number;
  initialQuery?: string;
  initialDestination?: string;
  initialDuration?: string;
  initialOrigin?: string;
  initialPax?: number;
  fromExplore?: boolean;
  presetLabel?: string;
  onNavigate: (path: string, params?: any) => void;
  imageMap: Record<string, string>;
  onSubmitFlightInquiry?: (
    inquiry: Omit<FlightInquiry, 'id' | 'status' | 'createdAt' | 'targetEmail'>
  ) => Promise<FlightInquiry | null>;
}

export default function CatalogBrowser({
  viewType,
  packages,
  transport,
  hotels,
  tickets,
  globalSettings,
  userRole,
  agentCommission,
  initialQuery = '',
  initialDestination = 'ALL',
  initialDuration = 'ALL',
  initialOrigin = 'India',
  initialPax = 2,
  fromExplore = false,
  presetLabel,
  onNavigate,
  imageMap,
  onSubmitFlightInquiry
}: CatalogBrowserProps) {
  const { currency, baseRates, fxConfig, formatPrice } = useCurrencyRate();
  const { reviews: approvedReviews } = useApprovedReviews();
  const { has: isWishlisted, toggle: toggleWishlist } = useWishlist();

  // Explicit helper converting base MYR pricing to INR using the admin-configured rate and +1 INR safety buffer
  const convertMyrToInr = useCallback(
    (myrAmount: number) => {
      const safeMyr = Number(myrAmount) || 0;
      const useManual = Boolean(globalSettings?.fxUseManualRate);
      const manualRate = Number(globalSettings?.fxManualRateOverride);
      const adminMarkupInr =
        globalSettings?.fxMarkupInr !== undefined
          ? Number(globalSettings.fxMarkupInr)
          : fxConfig.markupInr ?? 1;
      const adminMarkupPct =
        globalSettings?.fxMarkupPercent !== undefined
          ? Math.max(0, Number(globalSettings.fxMarkupPercent))
          : fxConfig.markupPercent ?? 0;

      const bufferedRate =
        useManual && Number.isFinite(manualRate) && manualRate > 5
          ? manualRate
          : (Number(baseRates.INR) || 19.65) * (1 + adminMarkupPct / 100) +
            (Number.isFinite(adminMarkupInr) ? adminMarkupInr : 1);

      return Math.round(safeMyr * bufferedRate);
    },
    [
      globalSettings?.fxUseManualRate,
      globalSettings?.fxManualRateOverride,
      globalSettings?.fxMarkupInr,
      globalSettings?.fxMarkupPercent,
      fxConfig.markupInr,
      fxConfig.markupPercent,
      baseRates.INR
    ]
  );

  const formatCatalogPrice = useCallback(
    (myrAmount: number) => {
      const safeMyr = Number(myrAmount) || 0;
      if (currency === 'INR') {
        return `₹${convertMyrToInr(safeMyr).toLocaleString('en-IN')}`;
      }
      return formatPrice(safeMyr);
    },
    [currency, convertMyrToInr, formatPrice]
  );

  // Search & Filter state synced from Discover parameters
  const [searchQuery, setSearchQuery] = useState(initialQuery || '');
  const [selectedDestination, setSelectedDestination] = useState(initialDestination || 'ALL');
  const [selectedSort, setSelectedSort] = useState<'recommended' | 'price_asc' | 'price_desc' | 'rating'>('recommended');
  const [selectedOriginCountry, setSelectedOriginCountry] = useState(initialOrigin || 'India');

  // Specific filters
  const [selectedHotelClass, setSelectedHotelClass] = useState('ALL');
  const [selectedDuration, setSelectedDuration] = useState(initialDuration || 'ALL');
  const [selectedBudget, setSelectedBudget] = useState<'ALL' | 'budget' | 'mid' | 'luxury'>('ALL');
  const [selectedStyle, setSelectedStyle] = useState('ALL');
  const [onlyTrending, setOnlyTrending] = useState(false);
  const [ticketFeedFilter, setTicketFeedFilter] = useState<'all' | 'instant' | 'live_supplier'>('all');
  const [expandedItineraryId, setExpandedItineraryId] = useState<string | null>(null);

  const supplierCfg = useMemo(
    () => getMergedSupplierConfig(globalSettings),
    [globalSettings]
  );

  // Side-by-Side Comparison state (up to 3 packages)
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);

  useEffect(() => {
    setSearchQuery(initialQuery || '');
  }, [initialQuery]);

  useEffect(() => {
    if (initialDestination) setSelectedDestination(initialDestination);
  }, [initialDestination]);

  useEffect(() => {
    if (initialDuration) setSelectedDuration(initialDuration);
  }, [initialDuration]);

  useEffect(() => {
    if (initialOrigin) setSelectedOriginCountry(initialOrigin);
  }, [initialOrigin]);

  useEffect(() => {
    if (initialPax && initialPax > 0) {
      setCustomAdults(Math.max(1, initialPax));
      setModalPax(Math.max(1, initialPax));
    }
  }, [initialPax]);

  const toggleComparePkg = (pkgId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(pkgId)) return prev.filter((id) => id !== pkgId);
      if (prev.length >= 3) return [...prev.slice(1), pkgId];
      return [...prev, pkgId];
    });
  };

  // Self-Search & Custom Filters Drawer (Mobile & Desktop)
  const [customSearchOpen, setCustomSearchOpen] = useState(false);
  const [customTravelDate, setCustomTravelDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  });
  const [customNights, setCustomNights] = useState(3);
  const [customAdults, setCustomAdults] = useState(Math.max(1, initialPax || 2));
  const [customKids, setCustomKids] = useState(0);

  // Quick-Booking / Detail Drawer Modals
  const [activePackageModal, setActivePackageModal] = useState<Package | null>(null);
  const [quickViewPackage, setQuickViewPackage] = useState<Package | null>(null);
  const [activeTicketModal, setActiveTicketModal] = useState<Ticket | null>(null);
  const [activeHotelModal, setActiveHotelModal] = useState<Hotel | null>(null);

  // Modal interaction state
  const [modalTab, setModalTab] = useState<'options' | 'terms'>('options');
  const [modalDate, setModalDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  });
  const [modalPax, setModalPax] = useState(2);
  const [modalLiveAvail, setModalLiveAvail] = useState<{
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
  const [modalLiveCalendar, setModalLiveCalendar] = useState<{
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
  const [modalSelectedVariantIdx, setModalSelectedVariantIdx] = useState(0);
  const [modalNights, setModalNights] = useState(2);
  const [modalSlot, setModalSlot] = useState('10:00 AM');
  const [modalPhotoIdx, setModalPhotoIdx] = useState(0);
  const [lightboxState, setLightboxState] = useState<{
    images: string[];
    index: number;
    title: string;
    fallbackUrl?: string;
  } | null>(null);

  const diningMod = useMemo(() => getServiceModuleState(globalSettings, 'dining'), [globalSettings]);
  const visaMod = useMemo(() => getServiceModuleState(globalSettings, 'visa'), [globalSettings]);
  const [diningInquiryTarget, setDiningInquiryTarget] = useState<{
    kind: 'dining' | 'cruise';
    title: string;
    location?: string;
  } | null>(null);
  const [diningInqName, setDiningInqName] = useState('');
  const [diningInqEmail, setDiningInqEmail] = useState('');
  const [diningInqPhone, setDiningInqPhone] = useState('');
  const [diningInqPax, setDiningInqPax] = useState(2);
  const [diningInqDate, setDiningInqDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    return d.toISOString().split('T')[0];
  });
  const [diningInqNotes, setDiningInqNotes] = useState('');
  const [diningInqSubmitting, setDiningInqSubmitting] = useState(false);
  const [diningInqDone, setDiningInqDone] = useState(false);

  const handleDiningInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!diningInquiryTarget || diningInqSubmitting) return;
    setDiningInqSubmitting(true);
    try {
      await apiFetch('/api/mail/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: globalSettings?.bookingEmail || 'booking@gfkholidays.com',
          subject: `[DINING/CRUISE INQUIRY] ${diningInquiryTarget.title} (${diningInqPax} pax)`,
          html: `<div style="font-family:sans-serif;font-size:13px;color:#0f172a;">
            <h3>${diningInquiryTarget.kind === 'cruise' ? 'Cruise & Charter Inquiry' : 'Dining & Table Inquiry'}</h3>
            <p><strong>Experience:</strong> ${diningInquiryTarget.title}</p>
            <p><strong>Guest:</strong> ${diningInqName} · ${diningInqEmail} · ${diningInqPhone}</p>
            <p><strong>Date & Pax:</strong> ${diningInqDate} (${diningInqPax} guests)</p>
            ${diningInqNotes ? `<p><strong>Notes:</strong> ${diningInqNotes}</p>` : ''}
          </div>`
        })
      }).catch(() => {});
      setDiningInqDone(true);
    } finally {
      setDiningInqSubmitting(false);
    }
  };

  useEffect(() => {
    setModalPhotoIdx(0);
  }, [activeTicketModal?.id, activeHotelModal?.id, activePackageModal?.id]);

  useEffect(() => {
    if (!activeTicketModal?.supplierProvider || !activeTicketModal?.supplierProductId) {
      setModalLiveCalendar({ loading: false, days: [] });
      return;
    }
    let cancelled = false;
    const chosenCat = activeTicketModal.ticketCategories?.[modalSelectedVariantIdx];
    const fallbackNet =
      Number(
        chosenCat?.wholesaleNetMyr || activeTicketModal.wholesaleNetMyr || activeTicketModal.price * 0.8
      ) || 80;
    const start = new Date();
    start.setDate(start.getDate() + 1);
    const fromDate = start.toISOString().split('T')[0];

    setModalLiveCalendar((prev) => ({ ...prev, loading: true }));
    apiFetch('/api/suppliers/availability-calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: supplierCfg.mode,
        supplierProductId: activeTicketModal.supplierProductId,
        supplierTicketTypeId: chosenCat?.supplierTicketTypeId || activeTicketModal.supplierTicketTypeId,
        fromDate,
        days: 14,
        fallbackNetMyr: fallbackNet
      })
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setModalLiveCalendar({
          loading: false,
          days: Array.isArray(data?.days) ? data.days : []
        });
      })
      .catch(() => {
        if (!cancelled) {
          setModalLiveCalendar({ loading: false, days: [] });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeTicketModal?.id,
    activeTicketModal?.supplierProvider,
    activeTicketModal?.supplierProductId,
    activeTicketModal?.supplierTicketTypeId,
    activeTicketModal?.wholesaleNetMyr,
    activeTicketModal?.price,
    activeTicketModal?.ticketCategories,
    modalSelectedVariantIdx,
    supplierCfg.mode
  ]);

  useEffect(() => {
    if (!activeTicketModal?.supplierProvider || !activeTicketModal?.supplierProductId || !modalDate) {
      setModalLiveAvail({ loading: false, available: true, slots: [] });
      return;
    }
    let cancelled = false;
    const chosenCat = activeTicketModal.ticketCategories?.[modalSelectedVariantIdx];
    const fallbackNet =
      Number(chosenCat?.wholesaleNetMyr || activeTicketModal.wholesaleNetMyr || activeTicketModal.price * 0.8) || 80;
    setModalLiveAvail((prev) => ({ ...prev, loading: true, reason: undefined }));
    apiFetch('/api/suppliers/availability', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: supplierCfg.mode,
        supplierProductId: activeTicketModal.supplierProductId,
        supplierTicketTypeId: chosenCat?.supplierTicketTypeId || activeTicketModal.supplierTicketTypeId,
        travelDate: modalDate,
        quantity: Math.max(1, modalPax),
        fallbackNetMyr: fallbackNet
      })
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        const slots = Array.isArray(data?.slots) ? data.slots : [];
        const available = Boolean(data?.available) && slots.some((s: any) => s.available);
        setModalLiveAvail({
          loading: false,
          available,
          reason: data?.rateNote || data?.error,
          dynamicPricingApplied: Boolean(data?.dynamicPricingApplied),
          slots
        });
        if (available) {
          const firstAvail = slots.find((s: any) => s.available);
          if (firstAvail) {
            setModalSlot((prev) =>
              slots.some((s: any) => s.timeSlot === prev && s.available) ? prev : firstAvail.timeSlot
            );
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setModalLiveAvail({ loading: false, available: true, slots: [] });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    activeTicketModal?.id,
    activeTicketModal?.supplierProvider,
    activeTicketModal?.supplierProductId,
    activeTicketModal?.supplierTicketTypeId,
    activeTicketModal?.wholesaleNetMyr,
    activeTicketModal?.price,
    activeTicketModal?.ticketCategories,
    modalSelectedVariantIdx,
    modalDate,
    modalPax,
    supplierCfg.mode
  ]);

  // Helper to adjust prices for logged B2B Agent
  const getB2BRate = useCallback(
    (basePrice: number) => {
      if (userRole === 'agent') {
        return Math.round(basePrice * (1 - agentCommission / 100));
      }
      return basePrice;
    },
    [userRole, agentCommission]
  );

  const flightsList: AvailableFlight[] = useMemo(
    () =>
      Array.isArray(globalSettings?.availableFlights) && globalSettings.availableFlights.length > 0
        ? globalSettings.availableFlights
        : DEFAULT_AVAILABLE_FLIGHTS,
    [globalSettings?.availableFlights]
  );

  // Dynamic Price Range Bounds computed from active catalog items (in base MYR)
  const priceBounds = useMemo(() => {
    let prices: number[] = [];
    if (viewType === 'packages' || viewType === 'cruises') {
      prices = packages
        .filter(isCatalogItemLive)
        .map((p) => getB2BRate(getStartingCatalogPriceMyr(p, 'packages')))
        .filter((n) => n > 0);
    } else if (viewType === 'flights') {
      prices = flightsList.map((f) => getB2BRate(Number(f.farePerPax) || 0)).filter((n) => n > 0);
    } else if (viewType === 'hotels') {
      prices = hotels
        .filter(isCatalogItemLive)
        .map((h) => getB2BRate(getStartingCatalogPriceMyr(h, 'hotels')))
        .filter((n) => n > 0);
    } else if (viewType === 'tickets' || viewType === 'restaurants') {
      prices = tickets
        .filter(isCatalogItemLive)
        .map((t) => resolveEffectiveTicketPrice(t, userRole, agentCommission, supplierCfg))
        .filter((n) => n > 0);
    } else if (viewType === 'transport') {
      prices = transport
        .filter(isCatalogItemLive)
        .map((tr) => getB2BRate(getStartingCatalogPriceMyr(tr, 'transport')))
        .filter((n) => n > 0);
    }

    if (prices.length === 0) {
      return { min: 0, max: 2000 };
    }
    const rawMin = Math.min(...prices);
    const rawMax = Math.max(...prices);
    const min = Math.max(0, Math.floor(rawMin / 10) * 10);
    const max = Math.max(min + 50, Math.ceil(rawMax / 10) * 10);
    return { min, max };
  }, [viewType, packages, flightsList, hotels, tickets, transport, getB2BRate, userRole, agentCommission, supplierCfg]);

  const [priceRangeMin, setPriceRangeMin] = useState<number>(priceBounds.min);
  const [priceRangeMax, setPriceRangeMax] = useState<number>(priceBounds.max);

  useEffect(() => {
    setPriceRangeMin(priceBounds.min);
    setPriceRangeMax(priceBounds.max);
  }, [viewType, priceBounds.min, priceBounds.max]);

  const isPriceSliderActive =
    priceRangeMin > priceBounds.min || priceRangeMax < priceBounds.max;

  const matchesDynamicPrice = useCallback(
    (baseAmount: number) => {
      if (!isPriceSliderActive) return true;
      const effectivePrice = getB2BRate(Number(baseAmount) || 0);
      return effectivePrice >= priceRangeMin && effectivePrice <= priceRangeMax;
    },
    [getB2BRate, isPriceSliderActive, priceRangeMin, priceRangeMax]
  );

  const resolveImage = (keyOrUrl?: string, fallbackKey = 'kl') =>
    resolveCatalogPhoto(keyOrUrl, imageMap, fallbackKey);

  const destinations = [
    { id: 'ALL', label: 'All Malaysia' },
    { id: 'Kuala Lumpur', label: 'Kuala Lumpur' },
    { id: 'Langkawi', label: 'Langkawi' },
    { id: 'Penang', label: 'Penang' },
    { id: 'Sabah', label: 'Sabah & Borneo' },
    { id: 'Genting', label: 'Genting Highlands' },
    { id: 'Cameron', label: 'Cameron Highlands' },
    { id: 'Semporna', label: 'Semporna & Mabul' },
    { id: 'Melaka', label: 'Melaka' }
  ];

  const travelStyles = [
    { id: 'ALL', label: 'All Styles' },
    { id: 'island', label: 'Islands & Beaches' },
    { id: 'theme', label: 'Theme Parks' },
    { id: 'highland', label: 'Highland Escapes' },
    { id: 'city', label: 'City & Culture' },
    { id: 'wildlife', label: 'Rainforest & Eco' }
  ];

  const matchesDest = (text?: string) => {
    if (selectedDestination === 'ALL') return true;
    if (!text) return false;
    return text.toLowerCase().includes(selectedDestination.toLowerCase());
  };

  const matchesBudget = (price: number) => {
    if (selectedBudget === 'ALL') return true;
    if (selectedBudget === 'budget') return price <= 200;
    if (selectedBudget === 'mid') return price > 200 && price <= 500;
    if (selectedBudget === 'luxury') return price > 500;
    return true;
  };

  const matchesStyle = (item: any) => {
    if (selectedStyle === 'ALL') return true;
    const combined = `${item.title || ''} ${item.name || ''} ${item.description || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
    if (selectedStyle === 'island') return combined.includes('island') || combined.includes('beach') || combined.includes('langkawi') || combined.includes('semporna') || combined.includes('mabul') || combined.includes('snorkel');
    if (selectedStyle === 'theme') return combined.includes('park') || combined.includes('theme') || combined.includes('skyworld') || combined.includes('sunway') || combined.includes('legoland') || combined.includes('aquaria');
    if (selectedStyle === 'highland') return combined.includes('highland') || combined.includes('cameron') || combined.includes('genting') || combined.includes('tea') || combined.includes('cable car');
    if (selectedStyle === 'city') return combined.includes('kuala lumpur') || combined.includes('penang') || combined.includes('melaka') || combined.includes('city') || combined.includes('heritage') || combined.includes('tower');
    if (selectedStyle === 'wildlife') return combined.includes('borneo') || combined.includes('sabah') || combined.includes('kinabalu') || combined.includes('jungle') || combined.includes('rainforest') || combined.includes('wildlife');
    return true;
  };

  // Dynamic self-trained catalog search & availability advisor (zero external AI calls)
  const smartSearchEval = useMemo(
    () =>
      evaluateCatalogSearch(
        searchQuery,
        { packages, tickets, hotels, transport },
        viewType
      ),
    [searchQuery, packages, tickets, hotels, transport, viewType]
  );

  // 1. Packages Filter & Sort (uses live self-trained token & synonym scoring)
  const filteredPackages = useMemo(() => {
    const qRaw = searchQuery.trim().toLowerCase();
    const dayMatch = qRaw.match(/(\d+)\s*[- ]?\s*days?/i);
    const inferredDays = dayMatch ? Number(dayMatch[1]) : null;

    let result = packages.filter((p) => {
      if (!isCatalogItemLive(p)) return false;
      const startPrice = getStartingCatalogPriceMyr(p, 'packages');
      const fullText = `${p.description || ''} ${p.category || ''} ${(p.tags || []).join(' ')} ${(p.itinerary || [])
        .map((d) => `${d.title} ${d.activities}`)
        .join(' ')}`;
      const matchSearch =
        !qRaw ||
        scoreCatalogTextMatch(searchQuery, p.title, p.destination, fullText).isDirect;
      const matchLoc = matchesDest(p.destination) || matchesDest(p.title);

      let matchDur = true;
      if (selectedDuration === '1-3') matchDur = p.duration_days <= 3;
      else if (selectedDuration === '4-5') matchDur = p.duration_days >= 4 && p.duration_days <= 5;
      else if (selectedDuration === '6+') matchDur = p.duration_days >= 6;
      else if (inferredDays) matchDur = Math.abs(p.duration_days - inferredDays) <= 1;

      const matchBud = matchesBudget(startPrice);
      const matchSlider = matchesDynamicPrice(startPrice);
      const matchSty = matchesStyle(p);
      const matchTrending = !onlyTrending || Boolean(p.trending);

      return matchSearch && matchLoc && matchDur && matchBud && matchSlider && matchSty && matchTrending;
    });

    if (selectedSort === 'price_asc') {
      result.sort((a, b) => getStartingCatalogPriceMyr(a, 'packages') - getStartingCatalogPriceMyr(b, 'packages'));
    } else if (selectedSort === 'price_desc') {
      result.sort((a, b) => getStartingCatalogPriceMyr(b, 'packages') - getStartingCatalogPriceMyr(a, 'packages'));
    } else if (selectedSort === 'rating') {
      result.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    }

    return result;
  }, [packages, searchQuery, selectedDestination, selectedDuration, selectedBudget, selectedStyle, selectedSort, onlyTrending, matchesDynamicPrice]);

  // 2. Hotels Filter & Sort
  const hotelClasses = ['ALL', '5-Star', '4-Star', '3-Star', 'Resort', 'Regional'];
  const filteredHotels = useMemo(() => {
    const qRaw = searchQuery.trim();
    let result = hotels.filter((h) => {
      if (!isCatalogItemLive(h)) return false;
      const startPrice = getStartingCatalogPriceMyr(h, 'hotels');
      const matchClass = selectedHotelClass === 'ALL' || h.cat === selectedHotelClass;
      const fullText = `${h.cat || ''} ${h.instructions || ''} ${(h.roomCategories || []).map((r) => r.name).join(' ')}`;
      const matchSearch =
        !qRaw ||
        scoreCatalogTextMatch(searchQuery, h.name, h.location || 'Malaysia', fullText).isDirect;
      const matchLoc = matchesDest(h.location) || matchesDest(h.name);
      const matchBud = matchesBudget(startPrice);
      const matchSlider = matchesDynamicPrice(startPrice);
      const matchSty = matchesStyle(h);
      const matchTrending = !onlyTrending || Boolean(h.trending);
      return matchClass && matchSearch && matchLoc && matchBud && matchSlider && matchSty && matchTrending;
    });

    if (selectedSort === 'price_asc') {
      result.sort((a, b) => getStartingCatalogPriceMyr(a, 'hotels') - getStartingCatalogPriceMyr(b, 'hotels'));
    } else if (selectedSort === 'price_desc') {
      result.sort((a, b) => getStartingCatalogPriceMyr(b, 'hotels') - getStartingCatalogPriceMyr(a, 'hotels'));
    } else if (selectedSort === 'rating') {
      result.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    }

    return result;
  }, [hotels, selectedHotelClass, searchQuery, selectedDestination, selectedBudget, selectedStyle, selectedSort, onlyTrending, matchesDynamicPrice]);

  // 3. Tickets Filter & Sort
  const filteredTickets = useMemo(() => {
    const qRaw = searchQuery.trim();
    let result = tickets.filter((t) => {
      if (!isCatalogItemLive(t)) return false;
      const effectivePrice = resolveEffectiveTicketPrice(t, userRole, agentCommission, supplierCfg);
      const fullText = `${t.category || ''} ${t.info || ''} ${t.addInfo || ''} ${t.instructions || ''} ${(t.ticketCategories || [])
        .map((c) => c.name)
        .join(' ')}`;
      const matchSearch =
        !qRaw ||
        scoreCatalogTextMatch(searchQuery, t.name, t.location || 'Malaysia', fullText).isDirect;
      const matchLoc = matchesDest(t.location) || matchesDest(t.name);
      const matchBud = matchesBudget(effectivePrice);
      const matchSlider = matchesDynamicPrice(effectivePrice);
      const matchSty = matchesStyle(t);
      const matchTrending = !onlyTrending || Boolean(t.trending);
      const matchFeed =
        ticketFeedFilter === 'all' ||
        (ticketFeedFilter === 'instant' && Boolean(t.instantVoucher || t.instantApiFulfillment)) ||
        (ticketFeedFilter === 'live_supplier' && Boolean(t.supplierProvider));
      return matchSearch && matchLoc && matchBud && matchSlider && matchSty && matchTrending && matchFeed;
    });

    if (selectedSort === 'price_asc') {
      result.sort(
        (a, b) =>
          resolveEffectiveTicketPrice(a, userRole, agentCommission, supplierCfg) -
          resolveEffectiveTicketPrice(b, userRole, agentCommission, supplierCfg)
      );
    } else if (selectedSort === 'price_desc') {
      result.sort(
        (a, b) =>
          resolveEffectiveTicketPrice(b, userRole, agentCommission, supplierCfg) -
          resolveEffectiveTicketPrice(a, userRole, agentCommission, supplierCfg)
      );
    } else if (selectedSort === 'rating') {
      result.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    }

    return result;
  }, [
    tickets,
    searchQuery,
    selectedDestination,
    selectedBudget,
    selectedStyle,
    selectedSort,
    onlyTrending,
    ticketFeedFilter,
    matchesDynamicPrice,
    userRole,
    agentCommission,
    supplierCfg
  ]);

  // 4. Transport Filter & Sort
  const filteredTransport = useMemo(() => {
    const qRaw = searchQuery.trim();
    return transport.filter((t) => {
      if (!isCatalogItemLive(t)) return false;
      const startPrice = getStartingCatalogPriceMyr(t, 'transport');
      const fullText = `${t.instructions || ''} ${(t.transferOptions || []).map((o) => o.name).join(' ')} private transfer car mpv van airport`;
      const matchSearch =
        !qRaw ||
        scoreCatalogTextMatch(searchQuery, t.name, 'Malaysia', fullText).isDirect;
      const matchLoc = matchesDest(t.name);
      const matchSlider = matchesDynamicPrice(startPrice);
      const matchTrending = !onlyTrending || Boolean(t.trending);
      return matchSearch && matchLoc && matchSlider && matchTrending;
    });
  }, [transport, searchQuery, selectedDestination, onlyTrending, matchesDynamicPrice]);

  // 5. Restaurants Filter & Sort
  const filteredRestaurants = useMemo(() => {
    return tickets.filter(t => {
      if (!isCatalogItemLive(t)) return false;
      const effectivePrice = resolveEffectiveTicketPrice(t, userRole, agentCommission, supplierCfg);
      const combined = `${t.name} ${t.location || ''} ${t.info || ''}`.toLowerCase();
      const matchSearch = combined.includes(searchQuery.toLowerCase());
      const matchLoc = matchesDest(t.location) || matchesDest(t.name);
      const matchBud = matchesBudget(effectivePrice);
      const matchSlider = matchesDynamicPrice(effectivePrice);
      const matchTrending = !onlyTrending || Boolean(t.trending);
      return matchSearch && matchLoc && matchBud && matchSlider && matchTrending;
    });
  }, [tickets, searchQuery, selectedDestination, selectedBudget, onlyTrending, matchesDynamicPrice, userRole, agentCommission, supplierCfg]);

  // 6. Cruises Filter & Sort
  const filteredCruises = useMemo(() => {
    return packages.filter(p => {
      if (!isCatalogItemLive(p)) return false;
      const startPrice = getStartingCatalogPriceMyr(p, 'packages');
      const combined = `${p.title} ${p.description} ${p.destination} ${p.tags.join(' ')}`.toLowerCase();
      const matchSearch = combined.includes(searchQuery.toLowerCase());
      const matchLoc = matchesDest(p.destination) || matchesDest(p.title);
      const matchBud = matchesBudget(startPrice);
      const matchSlider = matchesDynamicPrice(startPrice);
      const matchTrending = !onlyTrending || Boolean(p.trending);
      return matchSearch && matchLoc && matchBud && matchSlider && matchTrending;
    });
  }, [packages, searchQuery, selectedDestination, selectedBudget, onlyTrending, matchesDynamicPrice]);

  // Direct checkout handlers
  const handleCheckoutPackage = (pkg: Package) => {
    const unitPrice = getB2BRate(pkg.base_price);
    const total = unitPrice * modalPax;
    onNavigate('/checkout', {
      product: pkg,
      pax: modalPax,
      date: modalDate,
      timeSlot: 'Morning Tour Departure',
      optionName: `${pkg.duration_days}D/${pkg.duration_days - 1}N Guided Package`,
      displayPrice: unitPrice,
      total,
      commission: 0
    });
    setActivePackageModal(null);
  };

  const handleCheckoutTicket = (tk: Ticket) => {
    const cats = tk.ticketCategories || [];
    const chosenCat = cats[modalSelectedVariantIdx];
    const activeLiveSlot = modalLiveAvail.slots.find((s) => s.timeSlot === modalSlot);
    let unitPrice = resolveEffectiveOptionPrice(chosenCat, tk, userRole, agentCommission, supplierCfg);
    if (tk.supplierProvider && activeLiveSlot && activeLiveSlot.wholesaleNetMyr > 0) {
      unitPrice = applyMarkupToLiveNetRate(
        activeLiveSlot.wholesaleNetMyr,
        tk,
        userRole,
        supplierCfg
      ).sellMyr;
    }
    const total = unitPrice * modalPax;

    const supplierQuote = tk.supplierProvider && tk.supplierProductId
      ? {
          supplierProvider: tk.supplierProvider,
          supplierProductId: tk.supplierProductId,
          supplierOptionId: chosenCat?.supplierOptionId || tk.supplierOptionId,
          supplierTicketTypeId: chosenCat?.supplierTicketTypeId || tk.supplierTicketTypeId,
          wholesaleNetUnitMyr:
            activeLiveSlot?.wholesaleNetMyr ||
            chosenCat?.wholesaleNetMyr ||
            tk.wholesaleNetMyr ||
            Math.round(unitPrice * 0.8),
          dynamicPricingApplied: Boolean(modalLiveAvail.dynamicPricingApplied),
          mode: supplierCfg.mode
        }
      : undefined;

    onNavigate('/checkout', {
      product: tk,
      pax: modalPax,
      date: modalDate,
      timeSlot: modalSlot,
      optionName: chosenCat?.name || 'Standard Admission Pass',
      displayPrice: unitPrice,
      total,
      commission: 0,
      supplierQuote
    });
    setActiveTicketModal(null);
  };

  const handleCheckoutHotel = (ht: Hotel) => {
    const rooms = ht.roomCategories || [];
    const chosenRoom = rooms[modalSelectedVariantIdx] || {
      name: 'Standard Room',
      price: ht.price,
      pax: 2
    };
    const nightlyPrice = getB2BRate(chosenRoom.price || ht.price);
    const total = nightlyPrice * modalNights;

    onNavigate('/checkout', {
      product: ht,
      pax: modalPax,
      date: modalDate,
      timeSlot: `${modalNights} Night(s) Stay`,
      optionName: `${chosenRoom.name} (${modalNights} Nights)`,
      displayPrice: nightlyPrice,
      total,
      commission: 0
    });
    setActiveHotelModal(null);
  };

  const hasActiveCustomFilters =
    searchQuery !== '' ||
    selectedDestination !== 'ALL' ||
    selectedBudget !== 'ALL' ||
    selectedStyle !== 'ALL' ||
    selectedHotelClass !== 'ALL' ||
    selectedDuration !== 'ALL' ||
    onlyTrending ||
    isPriceSliderActive;

  const resetAllCustomFilters = () => {
    setSearchQuery('');
    setSelectedDestination('ALL');
    setSelectedBudget('ALL');
    setSelectedStyle('ALL');
    setSelectedHotelClass('ALL');
    setSelectedDuration('ALL');
    setOnlyTrending(false);
    setSelectedSort('recommended');
    setPriceRangeMin(priceBounds.min);
    setPriceRangeMax(priceBounds.max);
  };

  const renderDynamicPriceRangeBar = () => {
    const span = Math.max(1, priceBounds.max - priceBounds.min);
    const minPct = Math.max(0, Math.min(100, ((priceRangeMin - priceBounds.min) / span) * 100));
    const maxPct = Math.max(0, Math.min(100, ((priceRangeMax - priceBounds.min) / span) * 100));
    const stepSize = span >= 1000 ? 25 : 10;

    return (
      <div className="bg-white border border-zinc-200 rounded-2xl p-3.5 sm:p-4 mb-4 sm:mb-6 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-zinc-950">
              <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-700" />
              <span>Dynamic Price Range</span>
            </span>
            <span className="text-[11px] font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg tabular-nums">
              {formatCatalogPrice(priceRangeMin)} – {formatCatalogPrice(priceRangeMax)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {isPriceSliderActive && (
              <button
                type="button"
                onClick={() => {
                  setPriceRangeMin(priceBounds.min);
                  setPriceRangeMax(priceBounds.max);
                }}
                className="text-[11px] font-bold text-rose-700 hover:underline px-1.5 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Dual-Handle Interactive Range Slider */}
        <div className="pt-1 pb-0.5">
          <div className="relative h-6 flex items-center">
            <div className="w-full h-2 bg-zinc-200 rounded-full relative overflow-hidden">
              <div
                className="absolute top-0 bottom-0 bg-emerald-600 rounded-full"
                style={{
                  left: `${minPct}%`,
                  right: `${100 - maxPct}%`
                }}
              />
            </div>
            <input
              type="range"
              min={priceBounds.min}
              max={priceBounds.max}
              step={stepSize}
              value={priceRangeMin}
              onChange={(e) => {
                const val = Number(e.target.value);
                setPriceRangeMin(Math.min(val, priceRangeMax - stepSize));
              }}
              aria-label="Minimum price slider"
              className="gfk-range-input absolute inset-0 w-full h-6 m-0"
            />
            <input
              type="range"
              min={priceBounds.min}
              max={priceBounds.max}
              step={stepSize}
              value={priceRangeMax}
              onChange={(e) => {
                const val = Number(e.target.value);
                setPriceRangeMax(Math.max(val, priceRangeMin + stepSize));
              }}
              aria-label="Maximum price slider"
              className="gfk-range-input absolute inset-0 w-full h-6 m-0"
            />
          </div>

          <div className="flex items-center justify-between text-[10.5px] font-bold text-zinc-500 tabular-nums mt-0.5">
            <span>Min: {formatCatalogPrice(priceBounds.min)}</span>
            <span>Max: {formatCatalogPrice(priceBounds.max)}</span>
          </div>
        </div>
      </div>
    );
  };

  const activeFilterCount =
    (selectedDestination !== 'ALL' ? 1 : 0) +
    (selectedBudget !== 'ALL' ? 1 : 0) +
    (selectedStyle !== 'ALL' ? 1 : 0) +
    (selectedHotelClass !== 'ALL' ? 1 : 0) +
    (selectedDuration !== 'ALL' ? 1 : 0) +
    (onlyTrending ? 1 : 0) +
    (isPriceSliderActive ? 1 : 0);

  return (
    <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-8 animate-fade-in w-full font-sans text-slate-900">

      {/* =====================================================================
          1. GETYOURGUIDE-STYLE SYSTEMATIC CATEGORY TABS
      ===================================================================== */}
      <div className="border-b border-slate-200 mb-4 sm:mb-5 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1 sm:gap-2">
          {[
            { id: 'packages', serviceKey: 'packages', route: '/search', icon: Palmtree, label: 'Packages', count: packages.length },
            { id: 'tickets', serviceKey: 'tickets', route: '/tickets', icon: TicketIcon, label: 'Tickets', count: tickets.length },
            { id: 'hotels', serviceKey: 'hotels', route: '/hotels', icon: Building2, label: 'Hotels', count: hotels.length },
            { id: 'transport', serviceKey: 'transport', route: '/transport', icon: Car, label: 'Transfers', count: transport.length },
            { id: 'restaurants', serviceKey: 'dining', route: '/restaurants', icon: UtensilsCrossed, label: 'Dining', count: null },
            { id: 'cruises', serviceKey: 'dining', route: '/cruises', icon: Waves, label: 'Cruises', count: null },
            {
              id: 'flights',
              serviceKey: 'flights',
              route: '/flights',
              icon: Plane,
              label: 'Flights',
              count: globalSettings?.availableFlights?.length || DEFAULT_AVAILABLE_FLIGHTS.length
            },
            { id: 'visa', serviceKey: 'visa', route: '/visa', icon: FileText, label: 'Visa Desk', count: null }
          ]
            .filter(
              (tab) =>
                tab.id === viewType ||
                getServiceModuleState(globalSettings, tab.serviceKey).visible
            )
            .map((tab) => {
              const IconComp = tab.icon;
              const isActive = viewType === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() =>
                    onNavigate(
                      tab.route,
                      searchQuery &&
                        tab.id !== 'restaurants' &&
                        tab.id !== 'cruises' &&
                        tab.id !== 'flights' &&
                        tab.id !== 'visa'
                        ? { query: searchQuery }
                        : undefined
                    )
                  }
                  className={`px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-bold whitespace-nowrap transition-colors flex items-center gap-1.5 border-b-2 -mb-px cursor-pointer ${
                    isActive
                      ? 'border-[#0066FF] text-[#0D1B3E]'
                      : 'border-transparent text-slate-500 hover:text-[#0D1B3E] hover:border-slate-300'
                  }`}
                >
                  <IconComp className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#0066FF]' : 'text-slate-400'}`} />
                  <span>{tab.label}</span>
                  {tab.count !== null && (
                    <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
        </div>

        {userRole === 'agent' && (
          <span className="text-[#0066FF] font-bold text-[11px] sm:text-xs px-2.5 py-1 shrink-0 whitespace-nowrap">
            Agent Net ({agentCommission}% Off)
          </span>
        )}
      </div>

      {/* Flights keeps its own dedicated dynamic price range bar */}
      {viewType === 'flights' && renderDynamicPriceRangeBar()}

      {/* =====================================================================
          2. GETYOURGUIDE-STYLE SYSTEMATIC SEARCH PILL & FILTER STRIP
      ===================================================================== */}
      {viewType !== 'flights' && (
        <div className="mb-5 space-y-3">
          {/* Row 1: Clean Rounded Search Input + Title Context on Desktop */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-2xl">
              <Search className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  viewType === 'packages'
                    ? 'Search Malaysia packages, cities, islands...'
                    : viewType === 'tickets'
                    ? 'Search Petronas Towers, Sunway Lagoon, Genting...'
                    : viewType === 'hotels'
                    ? 'Search Kuala Lumpur, Langkawi, Penang hotels...'
                    : 'Search KLIA transfers, Genting, Melaka routes...'
                }
                className="w-full bg-white border border-slate-300 hover:border-slate-400 focus:border-slate-900 rounded-full pl-11 pr-10 py-2.5 sm:py-3 text-sm font-medium text-slate-900 placeholder-slate-400 shadow-xs outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Desktop Sort Dropdown */}
            <div className="hidden md:flex items-center gap-2 shrink-0">
              <span className="text-xs font-semibold text-slate-500">Sort by</span>
              <select
                value={selectedSort}
                onChange={(e) => setSelectedSort(e.target.value as any)}
                className="bg-white border border-slate-300 text-slate-900 rounded-full px-3.5 py-2 text-xs font-bold outline-none hover:border-slate-400 cursor-pointer"
              >
                <option value="recommended">Recommended</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="rating">Highest Rated</option>
              </select>
            </div>
          </div>

          {/* Row 2: Horizontal Scrollable Filter Controls (Matches GetYourGuide Mobile & Desktop) */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {/* Filters Drawer Button */}
            <button
              type="button"
              onClick={() => setCustomSearchOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                customSearchOpen || activeFilterCount > 0
                  ? 'bg-slate-950 text-white border-slate-950'
                  : 'bg-white text-slate-800 border-slate-300 hover:border-slate-500'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-white text-slate-950 text-[10px] font-extrabold tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {/* Quick Dates Chip */}
            <button
              type="button"
              onClick={() => setCustomSearchOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold border border-slate-300 bg-white text-slate-800 hover:border-slate-500 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <span>{customTravelDate || 'Dates'}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {/* Trending Toggle */}
            <button
              type="button"
              onClick={() => setOnlyTrending((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                onlyTrending
                  ? 'bg-slate-950 text-white border-slate-950'
                  : 'bg-white text-slate-800 border-slate-300 hover:border-slate-500'
              }`}
            >
              <Flame className={`w-3.5 h-3.5 ${onlyTrending ? 'text-amber-400' : 'text-[#FF5533]'}`} />
              <span>Top rated</span>
            </button>

            {/* Destination Filter Pills */}
            {destinations.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelectedDestination(d.id)}
                className={`px-3.5 py-2 rounded-full text-xs font-bold border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedDestination === d.id
                    ? 'bg-slate-950 text-white border-slate-950'
                    : 'bg-white text-slate-700 border-slate-300 hover:border-slate-500'
                }`}
              >
                {d.label}
              </button>
            ))}

            {/* Mobile Sort Chip */}
            <div className="md:hidden shrink-0">
              <select
                value={selectedSort}
                onChange={(e) => setSelectedSort(e.target.value as any)}
                className="bg-white border border-slate-300 text-slate-800 rounded-full px-3 py-2 text-xs font-bold outline-none"
              >
                <option value="recommended">Sort: Recommended</option>
                <option value="price_asc">Price: Low–High</option>
                <option value="price_desc">Price: High–Low</option>
                <option value="rating">Top Rated</option>
              </select>
            </div>
          </div>

          {/* Expandable Unified Filter Panel (Price Range + Dates + Guests + Category Filters) */}
          {customSearchOpen && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-md space-y-4 animate-fade-in">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="text-sm font-extrabold text-slate-950">Filter &amp; Personalize</div>
                <button
                  type="button"
                  onClick={() => setCustomSearchOpen(false)}
                  className="p-1.5 rounded-full text-slate-400 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Dynamic Price Range Slider */}
              {renderDynamicPriceRangeBar()}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                  <label className="text-[11px] font-bold text-slate-500 block mb-1.5">
                    Preferred Travel Date
                  </label>
                  <input
                    type="date"
                    value={customTravelDate}
                    onChange={(e) => setCustomTravelDate(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none"
                  />
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-slate-500 block">Travelers</span>
                    <span className="font-extrabold text-slate-900 text-xs">
                      {customAdults} Adults{customKids > 0 ? `, ${customKids} Kids` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCustomAdults(Math.max(1, customAdults - 1))}
                      className="w-7 h-7 rounded-full bg-white border border-slate-300 font-bold text-xs flex items-center justify-center text-slate-700 cursor-pointer"
                    >
                      -
                    </button>
                    <span className="font-bold text-xs w-5 text-center tabular-nums">{customAdults}</span>
                    <button
                      type="button"
                      onClick={() => setCustomAdults(customAdults + 1)}
                      className="w-7 h-7 rounded-full bg-slate-950 text-white font-bold text-xs flex items-center justify-center cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                  <span className="text-[11px] font-bold text-slate-500 block mb-1.5">
                    Quick Budget Tier
                  </span>
                  <div className="grid grid-cols-4 gap-1">
                    {[
                      { id: 'ALL', label: 'Any' },
                      { id: 'budget', label: 'Value' },
                      { id: 'mid', label: 'Mid' },
                      { id: 'luxury', label: 'Luxury' }
                    ].map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setSelectedBudget(b.id as any)}
                        className={`py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                          selectedBudget === b.id
                            ? 'bg-slate-950 text-white border-slate-950'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-400'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* View-Specific Sub-Filters */}
              {viewType === 'packages' && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-500 font-bold mr-1">Duration:</span>
                  {[
                    { id: 'ALL', label: 'Any Duration' },
                    { id: '1-3', label: '1–3 Days' },
                    { id: '4-5', label: '4–5 Days' },
                    { id: '6+', label: '6+ Days' }
                  ].map((dur) => (
                    <button
                      key={dur.id}
                      type="button"
                      onClick={() => setSelectedDuration(dur.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                        selectedDuration === dur.id
                          ? 'bg-slate-950 text-white border-slate-950'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {dur.label}
                    </button>
                  ))}
                </div>
              )}

              {viewType === 'hotels' && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-500 font-bold mr-1">Hotel Class:</span>
                  {hotelClasses.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setSelectedHotelClass(c)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                        selectedHotelClass === c
                          ? 'bg-slate-950 text-white border-slate-950'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}

              {/* Travel Styles */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <span className="text-xs font-bold text-slate-500 shrink-0 mr-1">Style:</span>
                {travelStyles.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedStyle(s.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border shrink-0 cursor-pointer ${
                      selectedStyle === s.id
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={resetAllCustomFilters}
                  className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  Clear all filters
                </button>
                <button
                  type="button"
                  onClick={() => setCustomSearchOpen(false)}
                  className="px-5 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  Show results
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          2C. SELF-TRAINED AVAILABILITY & ALTERNATIVE ADVISOR BANNER
          (Zero external AI API — indexed directly from live packages/tickets/hotels/transport)
      ===================================================================== */}
      {viewType !== 'flights' && smartSearchEval.hasQuery && (
        <div
          className={`mb-5 rounded-2xl border p-4 sm:p-5 space-y-3 ${
            smartSearchEval.isDirectlyAvailable
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider">
                {smartSearchEval.isDirectlyAvailable ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <Info className="w-4 h-4 text-amber-700 shrink-0" />
                )}
                <span>
                  {fromExplore
                    ? smartSearchEval.isDirectlyAvailable
                      ? 'Live Inventory Availability Verified'
                      : 'Unavailable Directly — Smart Alternatives & Partner Options'
                    : smartSearchEval.isDirectlyAvailable
                    ? 'Matching Direct Inventory'
                    : 'Not Found in Direct Inventory'}
                </span>
              </div>
              <h3 className="text-sm sm:text-base font-extrabold leading-snug">
                {smartSearchEval.headline}
              </h3>
              <p className="text-xs opacity-90 leading-relaxed">
                {smartSearchEval.detailMessage}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="self-start px-3 py-1.5 rounded-lg bg-white/80 hover:bg-white border border-zinc-200 text-zinc-700 text-xs font-bold shrink-0 cursor-pointer"
            >
              Show All Services
            </button>
          </div>

          {/* Cross-Category Direct Match Switcher */}
          {smartSearchEval.isDirectlyAvailable && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {(
                [
                  { key: 'packages', label: 'Holiday Packages', route: '/search' },
                  { key: 'tickets', label: 'Attraction Tickets', route: '/tickets' },
                  { key: 'hotels', label: 'Hotels & Resorts', route: '/hotels' },
                  { key: 'transport', label: 'Private Transfers', route: '/transport' }
                ] as const
              )
                .filter((cat) => smartSearchEval.counts[cat.key] > 0)
                .map((cat) => {
                  const isCurrent = viewType === cat.key;
                  return (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => onNavigate(cat.route, { query: searchQuery })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        isCurrent
                          ? 'bg-emerald-700 text-white'
                          : 'bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-200'
                      }`}
                    >
                      <span>{cat.label}</span>
                      <span className="tabular-nums opacity-85">({smartSearchEval.counts[cat.key]})</span>
                      {!isCurrent && <ArrowRight className="w-3 h-3" />}
                    </button>
                  );
                })}
            </div>
          )}

          {/* Closest GFK Alternatives + Partner Marketplace Options (GYG, TripAdvisor, Viator) */}
          {!smartSearchEval.isDirectlyAvailable && (
            <div className="space-y-3 pt-2 border-t border-amber-200/80">
              {smartSearchEval.alternatives.length > 0 && (
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-amber-900 mb-2">
                    Recommended Alternatives in Our Live Malaysia Catalog
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {smartSearchEval.alternatives.map((alt) => (
                      <button
                        key={alt.id}
                        type="button"
                        onClick={() => onNavigate('/package', { id: alt.id })}
                        className="text-left p-3 rounded-xl bg-white hover:bg-emerald-50/40 border border-amber-200 hover:border-emerald-500 transition-colors cursor-pointer flex flex-col justify-between gap-2"
                      >
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                            {alt.instantVoucher ? 'Instant E-Voucher' : 'Confirm Availability First'}
                          </div>
                          <div className="text-xs font-extrabold text-zinc-950 line-clamp-2 mt-0.5">
                            {alt.title}
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                            {alt.subtitle}
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-1.5 border-t border-zinc-100 text-xs font-extrabold text-zinc-900">
                          <span>{formatCatalogPrice(getB2BRate(alt.priceMyr))}</span>
                          <span className="text-emerald-700 inline-flex items-center gap-0.5 text-[11px]">
                            View <ArrowRight className="w-3 h-3" />
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-900 mb-2">
                  Check Partner Alternatives (GetYourGuide, TripAdvisor &amp; Viator)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {smartSearchEval.partnerLinks.map((partner) => (
                    <a
                      key={partner.name}
                      href={partner.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-3 rounded-xl bg-white hover:bg-zinc-50 border border-amber-200 hover:border-zinc-400 transition-colors flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-zinc-950">
                          Search on {partner.name}
                        </div>
                        <div className="text-[11px] text-zinc-500 truncate">
                          {partner.description}
                        </div>
                      </div>
                      <ExternalLink className="w-4 h-4 text-zinc-500 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          3. HOLIDAYS & TOUR PACKAGES PAGE (GetYourGuide Systematic Cards)
      ===================================================================== */}
      {viewType === 'packages' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs sm:text-sm font-bold text-slate-600 tabular-nums">
              <span className="text-slate-950 font-extrabold">{filteredPackages.length}</span>{' '}
              {filteredPackages.length === 1 ? 'result' : 'results'}
              {selectedDestination !== 'ALL' ? ` in ${selectedDestination}` : ' across Malaysia'}
            </div>
            <div className="flex items-center gap-2">
              {compareIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCompareModalOpen(true)}
                  className="px-3.5 py-1.5 rounded-full bg-slate-950 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <GitCompare className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Compare ({compareIds.length}/3)</span>
                </button>
              )}
              {hasActiveCustomFilters && (
                <button
                  type="button"
                  onClick={resetAllCustomFilters}
                  className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  Reset filters
                </button>
              )}
            </div>
          </div>

          {filteredPackages.length === 0 ? (
            <div className="text-center py-16 bg-white rounded-2xl border border-slate-200 p-6">
              <Compass className="w-10 h-10 text-slate-300 mx-auto mb-2.5" />
              <h3 className="text-base font-extrabold text-slate-900">No holiday packages match your filters</h3>
              <p className="text-slate-500 text-xs mt-1">Try resetting destination or duration filters</p>
              <button
                type="button"
                onClick={resetAllCustomFilters}
                className="mt-4 px-5 py-2.5 bg-slate-950 text-white rounded-full text-xs font-bold cursor-pointer"
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
              {filteredPackages.map((pkg) => {
                const startBase = getStartingCatalogPriceMyr(pkg, 'packages');
                const displayPrice = getB2BRate(startBase);
                const origPrice = pkg.original_price || Math.round(startBase * 1.22);
                const revStats = computeProductReviewStats(approvedReviews, pkg.id);
                const durationLabel = `${pkg.duration_days}D/${Math.max(1, pkg.duration_days - 1)}N`;

                return (
                  <GygCatalogCard
                    key={pkg.id}
                    id={pkg.id}
                    title={pkg.title}
                    kicker={`${(pkg.destination || 'Malaysia').toUpperCase()} · ${durationLabel}`}
                    highlightText="Hotels, Sightseeing & Private Transfers"
                    secondaryLine={getPackageSeasonLabel(pkg)}
                    badgeText={pkg.trending ? 'Top rated' : 'Certified'}
                    badgeVariant={pkg.trending ? 'amber' : 'dark'}
                    primaryImage={pkg.image}
                    mediaUrls={pkg.mediaUrls}
                    imageMap={imageMap}
                    fallbackKey="langkawi"
                    priceFormatted={formatCatalogPrice(Number(displayPrice) || 0)}
                    originalPriceFormatted={
                      origPrice > displayPrice ? formatCatalogPrice(Number(origPrice)) : undefined
                    }
                    priceUnit="per person"
                    reviewAverage={revStats.average}
                    reviewCount={revStats.count}
                    isSaved={isWishlisted(pkg.id)}
                    onToggleSave={toggleWishlist}
                    onOpen={() =>
                      onNavigate('/package', {
                        id: pkg.id,
                        originCountry: selectedOriginCountry,
                        pax: customAdults,
                        date: customTravelDate
                      })
                    }
                    footerActions={
                      <>
                        <button
                          type="button"
                          onClick={() => setQuickViewPackage(pkg)}
                          className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 hover:text-blue-600 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Quick view</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleComparePkg(pkg.id)}
                          className={`inline-flex items-center gap-1 text-xs font-bold cursor-pointer ${
                            compareIds.includes(pkg.id)
                              ? 'text-blue-600'
                              : 'text-slate-500 hover:text-slate-900'
                          }`}
                        >
                          <GitCompare className="w-3.5 h-3.5" />
                          <span>{compareIds.includes(pkg.id) ? 'Comparing ✓' : 'Compare'}</span>
                        </button>
                      </>
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          4. ATTRACTION TICKETS PAGE (GetYourGuide Systematic Cards)
      ===================================================================== */}
      {viewType === 'tickets' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs sm:text-sm font-bold text-slate-600 tabular-nums">
              <span className="text-slate-950 font-extrabold">{filteredTickets.length}</span>{' '}
              {filteredTickets.length === 1 ? 'result' : 'results'}
              {selectedDestination !== 'ALL' ? ` in ${selectedDestination}` : ''}
            </div>
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-full border border-slate-200">
              {([
                { id: 'all', label: 'All Tickets' },
                { id: 'instant', label: 'Instant E-Ticket' },
                { id: 'live_supplier', label: 'Live Feed' }
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTicketFeedFilter(tab.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer ${
                    ticketFeedFilter === tab.id
                      ? 'bg-slate-950 text-white'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredTickets.length === 0 ? (
            <div className="text-center py-12 bg-white rounded-2xl border border-slate-200 p-6">
              <TicketIcon className="w-9 h-9 text-slate-300 mx-auto mb-2" />
              <h3 className="text-sm font-extrabold text-slate-900">
                No direct attraction tickets match "{searchQuery || selectedDestination}"
              </h3>
              <p className="text-slate-500 text-xs mt-1">
                See suggested GFK alternatives above, or browse all tickets.
              </p>
              <button
                type="button"
                onClick={() => {
                  setTicketFeedFilter('all');
                  resetAllCustomFilters();
                }}
                className="mt-3 px-5 py-2.5 bg-slate-950 text-white rounded-full text-xs font-bold cursor-pointer"
              >
                Show All {tickets.length} Tickets
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
              {filteredTickets.map((tk) => {
                const displayPrice = resolveEffectiveTicketPrice(tk, userRole, agentCommission, supplierCfg);
                const origPrice = Math.max(tk.originalPrice || 0, Math.round(displayPrice * 1.18));
                const isSupplierLive = Boolean(tk.supplierProvider);
                const revStats = computeProductReviewStats(approvedReviews, tk.id);

                return (
                  <GygCatalogCard
                    key={tk.id}
                    id={tk.id}
                    title={tk.name}
                    kicker={`${(tk.location || 'Malaysia').toUpperCase()} · ${isSupplierLive ? 'LIVE E-TICKET' : 'INSTANT GATE QR'}`}
                    highlightText="Skip the line · Instant mobile voucher"
                    secondaryLine={tk.timings || tk.info || 'Daily 09:00 AM – 09:00 PM'}
                    badgeText={tk.trending ? 'Top rated' : isSupplierLive ? 'Live Pass' : 'Certified'}
                    badgeVariant={tk.trending ? 'amber' : 'dark'}
                    primaryImage={tk.image}
                    mediaUrls={tk.mediaUrls}
                    imageMap={imageMap}
                    fallbackKey="petronas"
                    priceFormatted={formatCatalogPrice(Number(displayPrice) || 0)}
                    originalPriceFormatted={
                      origPrice > displayPrice ? formatCatalogPrice(Number(origPrice)) : undefined
                    }
                    priceUnit="per person"
                    reviewAverage={revStats.average}
                    reviewCount={revStats.count}
                    isSaved={isWishlisted(tk.id)}
                    onToggleSave={toggleWishlist}
                    onOpen={() =>
                      onNavigate('/package', {
                        id: tk.id,
                        originCountry: selectedOriginCountry,
                        pax: customAdults,
                        date: customTravelDate
                      })
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          5. HOTELS & STAYS PAGE (GetYourGuide Systematic Cards)
      ===================================================================== */}
      {viewType === 'hotels' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs sm:text-sm font-bold text-slate-600 tabular-nums">
              <span className="text-slate-950 font-extrabold">{filteredHotels.length}</span>{' '}
              {filteredHotels.length === 1 ? 'result' : 'results'}
              {selectedDestination !== 'ALL' ? ` in ${selectedDestination}` : ''}
            </div>
            <span className="text-xs font-semibold text-emerald-700">
              Direct Contracted Rates · Confirm Availability First
            </span>
          </div>

          {filteredHotels.length === 0 ? (
            <div className="text-center py-12 bg-white rounded-2xl border border-slate-200 p-6">
              <Building2 className="w-9 h-9 text-slate-300 mx-auto mb-2" />
              <h3 className="text-sm font-extrabold text-slate-900">
                No contracted hotels match "{searchQuery || selectedDestination}"
              </h3>
              <p className="text-slate-500 text-xs mt-1">
                Try clearing filters to explore all Malaysia partner hotels.
              </p>
              <button
                type="button"
                onClick={resetAllCustomFilters}
                className="mt-3 px-5 py-2.5 bg-slate-950 text-white rounded-full text-xs font-bold cursor-pointer"
              >
                Show All {hotels.length} Hotels
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
              {filteredHotels.map((ht) => {
                const startHotel = getStartingCatalogPriceMyr(ht, 'hotels');
                const displayPrice = getB2BRate(startHotel);
                const origPrice = ht.originalPrice || Math.round(startHotel * 1.25);
                const revStats = computeProductReviewStats(approvedReviews, ht.id);

                return (
                  <GygCatalogCard
                    key={ht.id}
                    id={ht.id}
                    title={ht.name}
                    kicker={`${(ht.location || 'Malaysia').toUpperCase()} · ${(ht.cat || 'DIRECT CONTRACT').toUpperCase()}`}
                    highlightText="Free WiFi · Pool · Breakfast Options"
                    secondaryLine={ht.timings || 'Check-in 3:00 PM · Verified DMC Allotment'}
                    badgeText={ht.trending ? 'Top rated' : 'Certified Stay'}
                    badgeVariant={ht.trending ? 'amber' : 'dark'}
                    primaryImage={ht.image}
                    mediaUrls={ht.mediaUrls}
                    imageMap={imageMap}
                    fallbackKey="hotel"
                    priceFormatted={formatCatalogPrice(Number(displayPrice) || 0)}
                    originalPriceFormatted={
                      origPrice > displayPrice ? formatCatalogPrice(Number(origPrice)) : undefined
                    }
                    priceUnit="per room / night"
                    reviewAverage={revStats.average}
                    reviewCount={revStats.count}
                    isSaved={isWishlisted(ht.id)}
                    onToggleSave={toggleWishlist}
                    onOpen={() =>
                      onNavigate('/package', {
                        id: ht.id,
                        originCountry: selectedOriginCountry,
                        pax: customAdults,
                        date: customTravelDate
                      })
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          6. TRANSPORT & TRANSFERS VIEW (GetYourGuide Systematic Cards)
      ===================================================================== */}
      {viewType === 'transport' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs sm:text-sm font-bold text-slate-600 tabular-nums">
              <span className="text-slate-950 font-extrabold">{filteredTransport.length}</span>{' '}
              {filteredTransport.length === 1 ? 'result' : 'results'}
            </div>
            <span className="text-xs font-semibold text-blue-700">
              Private Chauffeur · Fixed Tolls &amp; Fuel Included
            </span>
          </div>

          {filteredTransport.length === 0 ? (
            <div className="text-center py-12 bg-white rounded-2xl border border-slate-200 p-6">
              <Car className="w-9 h-9 text-slate-300 mx-auto mb-2" />
              <h3 className="text-sm font-extrabold text-slate-900">
                No transfer routes match "{searchQuery || selectedDestination}"
              </h3>
              <p className="text-slate-500 text-xs mt-1">
                Reset filters to view all airport and intercity transfer routes.
              </p>
              <button
                type="button"
                onClick={resetAllCustomFilters}
                className="mt-3 px-5 py-2.5 bg-slate-950 text-white rounded-full text-xs font-bold cursor-pointer"
              >
                Show All {transport.length} Routes
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
              {filteredTransport.map((tr) => {
                const startRate = getB2BRate(getStartingCatalogPriceMyr(tr, 'transport'));
                const revStats = computeProductReviewStats(approvedReviews, tr.id);
                const trSecondary =
                  Array.isArray(tr.transferOptions) && tr.transferOptions.length > 0
                    ? tr.transferOptions
                        .slice(0, 3)
                        .map((o) => `${o.name.split('(')[0].trim()} ${formatCatalogPrice(getB2BRate(o.price))}`)
                        .join(' · ')
                    : `Sedan ${formatCatalogPrice(getB2BRate(tr.car))} · MPV ${formatCatalogPrice(getB2BRate(tr.mpv))} · Van ${formatCatalogPrice(getB2BRate(tr.van7))}`;

                return (
                  <GygCatalogCard
                    key={tr.id}
                    id={tr.id}
                    title={tr.name}
                    kicker="MALAYSIA · PRIVATE CHAUFFEUR TRANSFER"
                    highlightText="Door-to-door pickup · Flight tracking included"
                    secondaryLine={trSecondary}
                    badgeText={tr.trending ? 'Popular Route' : 'Private Vehicle'}
                    badgeVariant={tr.trending ? 'amber' : 'dark'}
                    primaryImage={tr.image}
                    mediaUrls={tr.mediaUrls}
                    imageMap={imageMap}
                    fallbackKey="transfer"
                    priceFormatted={formatCatalogPrice(Number(startRate) || 0)}
                    priceUnit="per vehicle"
                    reviewAverage={revStats.average}
                    reviewCount={revStats.count}
                    isSaved={isWishlisted(tr.id)}
                    onToggleSave={toggleWishlist}
                    onOpen={() =>
                      onNavigate('/package', {
                        id: tr.id,
                        originCountry: selectedOriginCountry,
                        pax: customAdults,
                        date: customTravelDate
                      })
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          7. RESTAURANTS & DINING VIEW
      ===================================================================== */}
      {viewType === 'restaurants' && (
        <div className="space-y-3 sm:space-y-4">
          {!diningMod.bookable && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-amber-950">
                <strong>Dining Reservations Desk (Opening Soon for Direct Booking):</strong>{' '}
                {diningMod.config.comingSoonNote ||
                  'Select any venue below to submit a priority table or group dining inquiry.'}
              </div>
              <button
                type="button"
                onClick={() => {
                  setDiningInqDone(false);
                  setDiningInquiryTarget({ kind: 'dining', title: 'Custom Dining & High-Tea Table Request' });
                }}
                className="px-4 py-2 rounded-full bg-zinc-950 text-white text-xs font-bold whitespace-nowrap cursor-pointer self-start sm:self-auto"
              >
                Request Table Inquiry
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-xs font-bold text-zinc-600 tabular-nums">
              {filteredRestaurants.length} Dining &amp; High-Tea Passes
            </span>
            <span className="text-[11px] font-semibold text-rose-700">
              {diningMod.bookable ? 'Instant Table Voucher' : 'Priority Inquiry Desk'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-5">
            {filteredRestaurants.map(tk => {
              const displayPrice = getB2BRate(tk.price);
              return (
                <div
                  key={tk.id}
                  onClick={() => {
                    if (!diningMod.bookable) {
                      setDiningInqDone(false);
                      setDiningInquiryTarget({ kind: 'dining', title: tk.name, location: tk.location });
                      return;
                    }
                    onNavigate('/package', {
                      id: tk.id,
                      originCountry: selectedOriginCountry,
                      pax: customAdults,
                      date: customTravelDate
                    });
                  }}
                  className="bg-white rounded-2xl border border-zinc-200 hover:border-rose-500/60 transition-colors overflow-hidden flex flex-col justify-between cursor-pointer group"
                >
                  <div>
                    <CardPhotoCarousel
                      primaryImage={tk.image}
                      mediaUrls={tk.mediaUrls}
                      imageMap={imageMap}
                      fallbackKey="petronas"
                      alt={tk.name}
                      className="aspect-[4/3] bg-zinc-950"
                      accentColorClass="text-rose-300"
                      counterPositionClass="top-2.5 right-2.5"
                    >
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent p-3.5 flex items-end pointer-events-none">
                        <div>
                          <div className="text-[10px] font-bold text-rose-300 mb-0.5">Dining Experience</div>
                          <h3 className="font-extrabold text-white text-sm leading-snug">{tk.name}</h3>
                        </div>
                      </div>
                    </CardPhotoCarousel>

                    <div className="p-3.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 mb-1.5">
                        <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        <span className="truncate">{tk.location || 'Kuala Lumpur'}</span>
                      </div>
                      <p className="text-xs text-zinc-600 line-clamp-2">
                        {tk.info || tk.instructions || 'Authentic Malaysian dining experience with instant voucher.'}
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 pt-2.5 border-t border-zinc-100 flex items-center justify-between">
                    <div className="tabular-nums">
                      <span className="text-[10px] text-zinc-400 block leading-none">From</span>
                      <span className="text-base font-extrabold text-zinc-950">
                        {formatCatalogPrice(Number(displayPrice) || 0)} <span className="text-[11px] font-normal text-zinc-500">/pax</span>
                      </span>
                    </div>
                    <span className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs py-2 px-3.5 rounded-xl inline-flex items-center gap-1 whitespace-nowrap">
                      <span>{diningMod.bookable ? 'Reserve Table' : 'Send Inquiry'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =====================================================================
          8. CRUISES & YACHT CHARTERS VIEW
      ===================================================================== */}
      {viewType === 'cruises' && (
        <div className="space-y-3 sm:space-y-4">
          {!diningMod.bookable && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-amber-950">
                <strong>Cruises &amp; Charters Desk (Opening Soon for Direct Checkout):</strong>{' '}
                {diningMod.config.comingSoonNote ||
                  'Request private yacht slots, sunset dinner cruises & seasonal charters below.'}
              </div>
              <button
                type="button"
                onClick={() => {
                  setDiningInqDone(false);
                  setDiningInquiryTarget({ kind: 'cruise', title: 'Custom Cruise & Yacht Charter Inquiry' });
                }}
                className="px-4 py-2 rounded-full bg-zinc-950 text-white text-xs font-bold whitespace-nowrap cursor-pointer self-start sm:self-auto"
              >
                Request Charter Quote
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-xs font-bold text-zinc-600 tabular-nums">
              {filteredCruises.length} Sunset Cruises &amp; Yacht Charters
            </span>
            <span className="text-[11px] font-semibold text-cyan-700">
              {diningMod.bookable ? 'Langkawi & Marina Charters' : 'Priority Charter Inquiry'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-5">
            {filteredCruises.map(pkg => {
              const displayPrice = getB2BRate(pkg.base_price);
              return (
                <div
                  key={pkg.id}
                  onClick={() => {
                    if (!diningMod.bookable) {
                      setDiningInqDone(false);
                      setDiningInquiryTarget({ kind: 'cruise', title: pkg.title, location: pkg.destination });
                      return;
                    }
                    onNavigate('/package', { id: pkg.id });
                  }}
                  className="bg-white rounded-2xl border border-zinc-200 hover:border-cyan-500/60 transition-colors overflow-hidden flex flex-col justify-between cursor-pointer group"
                >
                  <div>
                    <CardPhotoCarousel
                      primaryImage={pkg.image}
                      mediaUrls={pkg.mediaUrls}
                      imageMap={imageMap}
                      fallbackKey="langkawi"
                      alt={pkg.title}
                      className="aspect-[16/10] bg-zinc-950"
                      accentColorClass="text-cyan-300"
                      counterPositionClass="top-2.5 right-2.5"
                    >
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent p-3.5 flex items-end pointer-events-none">
                        <div>
                          <div className="text-[10px] font-bold text-cyan-300 mb-0.5">Cruise Charter</div>
                          <h3 className="font-extrabold text-white text-sm leading-snug">{pkg.title}</h3>
                        </div>
                      </div>
                    </CardPhotoCarousel>

                    <div className="p-3.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 mb-1.5">
                        <MapPin className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                        <span className="truncate">{pkg.destination}</span>
                      </div>
                      <p className="text-xs text-zinc-600 line-clamp-2">
                        {pkg.description}
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 pt-2.5 border-t border-zinc-100 flex items-center justify-between gap-2">
                    <div className="tabular-nums">
                      <span className="text-[10px] text-zinc-400 block leading-none">From</span>
                      <span className="text-base font-extrabold text-zinc-950">
                        {formatCatalogPrice(Number(displayPrice) || 0)} <span className="text-[11px] font-normal text-zinc-500">/pax</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setQuickViewPackage(pkg);
                        }}
                        className="px-2.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-800 text-xs font-bold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5 text-cyan-700 shrink-0" />
                        <span>Quick View</span>
                      </button>
                      <span className="bg-cyan-700 hover:bg-cyan-800 text-white font-bold text-xs py-2 px-3 rounded-xl inline-flex items-center gap-1 whitespace-nowrap">
                        <span>{diningMod.bookable ? 'Book Cruise' : 'Inquire'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =====================================================================
          9. AVAILABLE FLIGHTS & UPCOMING TRIP FLIGHT SEARCH + QUOTE REQUEST
      ===================================================================== */}
      {viewType === 'flights' && (
        <FlightFinderSection
          flights={flightsList}
          variant="full"
          flightsEmail={globalSettings?.flightsEmail || 'flights@gfkholidays.com'}
          bookingEmail={globalSettings?.bookingEmail || 'booking@gfkholidays.com'}
          priceRange={[priceRangeMin, priceRangeMax]}
          onResetPriceRange={() => {
            setPriceRangeMin(priceBounds.min);
            setPriceRangeMax(priceBounds.max);
          }}
          getFareRate={(baseFare) => getB2BRate(baseFare)}
          onReserveFlight={(fl) => {
            const unitFare = getB2BRate(fl.farePerPax);
            onNavigate('/checkout', {
              product: {
                id: fl.id,
                title: `${fl.airline} ${fl.flightNumber} (${fl.originCode} → ${fl.destinationCode})`,
                name: `${fl.airline} ${fl.flightNumber}`,
                destination: fl.destinationCity,
                image: 'kl',
                base_price: unitFare,
                category: 'Flight',
                isFlight: true
              },
              pax: 1,
              date: fl.departureDate,
              timeSlot: `${fl.departureTime} – ${fl.arrivalTime}`,
              optionName: `${fl.cabinClass || 'Economy'} · ${fl.baggage || '20kg Baggage'}`,
              displayPrice: unitFare,
              total: unitFare,
              commission: 0
            });
          }}
          onNavigate={onNavigate}
          onSubmitInquiry={onSubmitFlightInquiry}
        />
      )}

      {/* =====================================================================
          INTERACTIVE QUICK BOOKING MODALS FOR PACKAGES, TICKETS & HOTELS
      ===================================================================== */}
      {/* 1. PACKAGE DETAIL & QUICK BOOK MODAL */}
      {activePackageModal && (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl h-[88vh] sm:h-auto sm:max-h-[85vh] flex flex-col overflow-hidden text-zinc-900 shadow-2xl">
            <div className="p-4 sm:p-5 border-b border-zinc-200 flex items-start justify-between bg-zinc-50 shrink-0">
              <div>
                <span className="bg-amber-500 text-zinc-950 font-black text-[10px] px-2 py-0.5 rounded uppercase">
                  {activePackageModal.duration_days}D/{activePackageModal.duration_days - 1}N Guided Tour
                </span>
                <h3 className="text-base sm:text-lg font-black text-zinc-950 mt-1 line-clamp-1">
                  {activePackageModal.title}
                </h3>
                <div className="flex items-center gap-2 text-xs text-zinc-500 mt-0.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{activePackageModal.destination}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActivePackageModal(null)}
                className="p-1.5 rounded-full bg-zinc-200 text-zinc-600 hover:text-zinc-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex border-b border-zinc-200 bg-zinc-100 px-4 shrink-0">
              <button
                type="button"
                onClick={() => setModalTab('options')}
                className={`py-2.5 px-4 text-xs font-bold border-b-2 cursor-pointer ${
                  modalTab === 'options' ? 'border-amber-600 text-amber-800' : 'border-transparent text-zinc-500'
                }`}
              >
                1. Itinerary &amp; Dates
              </button>
              <button
                type="button"
                onClick={() => setModalTab('terms')}
                className={`py-2.5 px-4 text-xs font-bold border-b-2 cursor-pointer ${
                  modalTab === 'terms' ? 'border-amber-600 text-amber-800' : 'border-transparent text-zinc-500'
                }`}
              >
                2. Inclusions &amp; T&amp;C
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-4 flex-1 text-xs">
              {modalTab === 'options' ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-zinc-50 p-3.5 rounded-2xl border border-zinc-200">
                    <div>
                      <label className="block text-[11px] font-bold text-zinc-700 mb-1 flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-emerald-600" /> Select Travel Date
                      </label>
                      <input
                        type="date"
                        value={modalDate}
                        onChange={(e) => setModalDate(e.target.value)}
                        className="w-full bg-white border border-zinc-300 rounded-xl px-3 py-2 text-xs font-bold outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-zinc-700 mb-1 flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-emerald-600" /> Number of Travelers (Pax)
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setModalPax(Math.max(1, modalPax - 1))}
                          className="w-8 h-8 rounded-lg bg-zinc-200 font-black text-sm flex items-center justify-center cursor-pointer"
                        >
                          -
                        </button>
                        <span className="font-black text-sm w-8 text-center">{modalPax}</span>
                        <button
                          type="button"
                          onClick={() => setModalPax(modalPax + 1)}
                          className="w-8 h-8 rounded-lg bg-emerald-600 font-black text-white text-sm flex items-center justify-center cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h4 className="font-black text-zinc-900 text-sm mb-2">Day-by-Day Itinerary</h4>
                    <div className="space-y-2">
                      {(activePackageModal.itinerary && activePackageModal.itinerary.length > 0
                        ? activePackageModal.itinerary
                        : [
                            { day: 1, title: 'Arrival & Welcome Dinner', activities: 'Airport pickup and transfer to hotel.' },
                            { day: 2, title: 'Guided Tour', activities: 'Full day city tour and key sights.' }
                          ]
                      ).map((day, idx) => (
                        <div key={idx} className="p-3 bg-zinc-50 border border-zinc-200/80 rounded-xl">
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-amber-500 text-zinc-950 font-black text-[10px] flex items-center justify-center">
                              {day.day || idx + 1}
                            </span>
                            <span className="font-bold text-zinc-900 text-xs">{day.title}</span>
                          </div>
                          <p className="text-[11px] text-zinc-600 pl-7 mt-1">{day.activities}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl">
                    <h4 className="font-black text-emerald-900 text-xs mb-1 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" /> Package Inclusions
                    </h4>
                    <p className="text-[11px] text-emerald-800 leading-relaxed">
                      {activePackageModal.instructions ||
                        'Includes roundtrip airport transfers, daily gourmet breakfast, accommodations, licensed guide, and attraction admission.'}
                    </p>
                  </div>

                  <div className="p-3.5 bg-zinc-50 border border-zinc-200 rounded-2xl">
                    <h4 className="font-black text-zinc-900 text-xs mb-1 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-zinc-700" /> Terms and Conditions (T&amp;C)
                    </h4>
                    <p className="text-[11px] text-zinc-600 leading-relaxed">
                      {activePackageModal.termsAndConditions ||
                        'Strict No-Cancellation Policy once paid. 30% booking deposit or 100% full payment accepted on complete packages. Date reschedule subject to supplier approval. Excursions remain subject to weather safety.'}
                    </p>
                  </div>

                  {activePackageModal.childPolicy && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl">
                      <h4 className="font-bold text-amber-900 text-xs mb-1">Child Policy</h4>
                      <p className="text-[11px] text-amber-800">{activePackageModal.childPolicy}</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sticky Safe-Area Footer (Never Clipped by Bottom Bar) */}
            <div className="sticky bottom-0 bg-white border-t border-zinc-200 p-4 sm:p-5 flex items-center justify-between shadow-[0_-8px_20px_rgba(0,0,0,0.06)] z-30 shrink-0 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
              <div>
                <span className="text-[10px] text-zinc-500 block font-semibold">Total Price ({modalPax} Travelers)</span>
                <span className="text-xl font-black text-zinc-950">
                  {formatCatalogPrice(getB2BRate(activePackageModal.base_price) * modalPax)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleCheckoutPackage(activePackageModal)}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs py-3 px-5 rounded-xl shadow-md cursor-pointer flex items-center gap-1.5"
              >
                <span>Proceed to Booking</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. TICKET OPTION & QUICK BOOK MODAL */}
      {activeTicketModal && (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-xl bg-white rounded-t-3xl sm:rounded-3xl h-[88vh] sm:h-auto sm:max-h-[85vh] flex flex-col overflow-hidden text-zinc-900 shadow-2xl">
            <div className="p-4 sm:p-5 border-b border-zinc-200 flex items-start justify-between bg-zinc-50 shrink-0">
              <div>
                <span className="bg-purple-600 text-white font-black text-[10px] px-2 py-0.5 rounded">
                  Instant Gate QR E-Ticket
                </span>
                <h3 className="text-base sm:text-lg font-black text-zinc-950 mt-1 line-clamp-1">
                  {activeTicketModal.name}
                </h3>
                <div className="flex items-center gap-2 text-xs text-zinc-500 mt-0.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{activeTicketModal.location}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTicketModal(null)}
                className="p-1.5 rounded-full bg-zinc-200 text-zinc-600 hover:text-zinc-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex border-b border-zinc-200 bg-zinc-100 px-4 shrink-0">
              <button
                type="button"
                onClick={() => setModalTab('options')}
                className={`py-2.5 px-4 text-xs font-bold border-b-2 cursor-pointer ${
                  modalTab === 'options' ? 'border-purple-600 text-purple-800' : 'border-transparent text-zinc-500'
                }`}
              >
                1. Select Variant &amp; Date
              </button>
              <button
                type="button"
                onClick={() => setModalTab('terms')}
                className={`py-2.5 px-4 text-xs font-bold border-b-2 cursor-pointer ${
                  modalTab === 'terms' ? 'border-purple-600 text-purple-800' : 'border-transparent text-zinc-500'
                }`}
              >
                2. Terms &amp; Conditions (T&amp;C)
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-4 flex-1 text-xs">
              {(() => {
                const tkGallery = resolveCatalogGallery(activeTicketModal.image, activeTicketModal.mediaUrls, imageMap, 'petronas');
                const safeIdx = Math.min(modalPhotoIdx, Math.max(0, tkGallery.length - 1));
                const activeParsed = parsePhotoPosition(tkGallery[safeIdx]);
                return (
                  <div className="space-y-2">
                    <div
                      onClick={() =>
                        setLightboxState({
                          images: tkGallery,
                          index: safeIdx,
                          title: activeTicketModal.name,
                          fallbackUrl: imageMap.petronas
                        })
                      }
                      title="Click to view full uncropped photo"
                      className="relative aspect-[16/10] max-h-[300px] w-full rounded-2xl overflow-hidden bg-zinc-950 border border-zinc-200 cursor-zoom-in"
                    >
                      <img
                        src={getOptimizedImageUrl(tkGallery[safeIdx], 1000, 80)}
                        alt={activeTicketModal.name}
                        decoding="async"
                        referrerPolicy="no-referrer"
                        style={{ objectPosition: activeParsed.objectPosition }}
                        onError={(e) =>
                          handleSmartPhotoError(
                            e.currentTarget,
                            tkGallery[safeIdx],
                            tkGallery.find((_, i) => i !== safeIdx) || imageMap.petronas || imageMap.kl
                          )
                        }
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-md bg-zinc-950/75 text-white text-[10.5px] font-bold inline-flex items-center gap-1 tabular-nums">
                        <Maximize2 className="w-3 h-3 text-purple-300" />
                        {tkGallery.length > 1 ? `${safeIdx + 1} / ${tkGallery.length} · Full View` : 'Full Photo'}
                      </span>
                    </div>
                    {tkGallery.length > 1 && (
                      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                        {tkGallery.map((url, idx) => {
                          const p = parsePhotoPosition(url);
                          return (
                            <button
                              key={`${p.src}-${idx}`}
                              type="button"
                              onClick={() => setModalPhotoIdx(idx)}
                              className={`w-16 h-12 rounded-lg overflow-hidden shrink-0 border-2 cursor-pointer ${
                                safeIdx === idx ? 'border-purple-600 opacity-100' : 'border-zinc-200 opacity-70 hover:opacity-100'
                              }`}
                            >
                              <img
                                src={getOptimizedImageUrl(url, 240, 72)}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onError={(e) => handleSmartPhotoError(e.currentTarget, url, imageMap.petronas)}
                                style={{ objectPosition: p.objectPosition }}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
              {modalTab === 'options' ? (
                <>
                  <div>
                    <label className="block text-[11px] font-extrabold text-zinc-700 uppercase tracking-wider mb-1.5">
                      Select Ticket Variant / Category
                    </label>
                    <div className="space-y-1.5">
                      {(activeTicketModal.ticketCategories && activeTicketModal.ticketCategories.length > 0
                        ? activeTicketModal.ticketCategories
                        : [
                            { name: 'Standard Gate Pass', price: activeTicketModal.price, description: 'Direct turnstile entry' }
                          ]
                      ).map((cat, idx) => (
                        <div
                          key={idx}
                          onClick={() => setModalSelectedVariantIdx(idx)}
                          className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                            modalSelectedVariantIdx === idx
                              ? 'bg-purple-50 border-purple-500 ring-2 ring-purple-500/20'
                              : 'bg-zinc-50 border-zinc-200 hover:border-zinc-300'
                          }`}
                        >
                          <div className="flex-1 pr-2">
                            <div className="font-bold text-zinc-900 text-xs">{cat.name}</div>
                            {cat.description && (
                              <div className="text-[10px] text-zinc-500 mt-0.5">{cat.description}</div>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-sm font-black text-purple-700 tabular-nums">
                              {formatCatalogPrice(
                                resolveEffectiveOptionPrice(
                                  cat,
                                  activeTicketModal,
                                  userRole,
                                  agentCommission,
                                  supplierCfg
                                )
                              )}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 bg-zinc-50 p-3 rounded-2xl border border-zinc-200">
                    <div>
                      <label className="block text-[11px] font-bold text-zinc-700 mb-1">
                        Visit Date
                      </label>
                      <input
                        type="date"
                        value={modalDate}
                        onChange={(e) => setModalDate(e.target.value)}
                        className="w-full bg-white border border-zinc-300 rounded-xl px-2.5 py-2 text-xs font-bold outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-zinc-700 mb-1">
                        Number of Passes
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setModalPax(Math.max(1, modalPax - 1))}
                          className="w-8 h-8 rounded-lg bg-zinc-200 font-black text-sm flex items-center justify-center cursor-pointer"
                        >
                          -
                        </button>
                        <span className="font-black text-sm w-6 text-center tabular-nums">{modalPax}</span>
                        <button
                          type="button"
                          onClick={() => setModalPax(modalPax + 1)}
                          className="w-8 h-8 rounded-lg bg-purple-600 font-black text-white text-sm flex items-center justify-center cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>

                  {activeTicketModal.supplierProvider &&
                    (modalLiveCalendar.loading || modalLiveCalendar.days.length > 0) && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-zinc-700">
                            14-Day Live Rate Calendar
                          </span>
                          <span className="text-[10px] font-semibold text-zinc-500">
                            {modalLiveCalendar.loading ? 'Refreshing rates...' : 'Select an open date'}
                          </span>
                        </div>
                        <div className="flex gap-1.5 overflow-x-auto pb-1">
                          {modalLiveCalendar.days.map((day) => {
                            const dt = new Date(`${day.date}T00:00:00`);
                            const weekday = Number.isNaN(dt.getTime())
                              ? ''
                              : dt.toLocaleDateString('en-MY', { weekday: 'short' });
                            const dayNum = Number.isNaN(dt.getTime())
                              ? day.date.slice(-2)
                              : dt.toLocaleDateString('en-MY', { day: 'numeric', month: 'short' });
                            const isSelectedDay = modalDate === day.date;
                            const daySell =
                              day.available && day.lowestNetMyr > 0
                                ? applyMarkupToLiveNetRate(
                                    day.lowestNetMyr,
                                    activeTicketModal,
                                    userRole,
                                    supplierCfg
                                  ).sellMyr
                                : 0;
                            return (
                              <button
                                key={day.date}
                                type="button"
                                disabled={!day.available}
                                onClick={() => setModalDate(day.date)}
                                title={
                                  day.available
                                    ? `${day.date} · ${day.rateLabel || 'Standard Rate'}`
                                    : day.closedReason || 'Closed'
                                }
                                className={`shrink-0 min-w-[74px] px-2 py-1.5 rounded-xl border text-center transition-colors tabular-nums ${
                                  isSelectedDay
                                    ? 'bg-zinc-950 text-white border-zinc-950 cursor-pointer'
                                    : !day.available
                                    ? 'bg-zinc-100 text-zinc-400 border-zinc-200 cursor-not-allowed'
                                    : 'bg-white hover:bg-zinc-50 text-zinc-900 border-zinc-200 hover:border-zinc-400 cursor-pointer'
                                }`}
                              >
                                <div
                                  className={`text-[10px] font-semibold ${
                                    isSelectedDay ? 'text-zinc-300' : 'text-zinc-500'
                                  }`}
                                >
                                  {weekday}
                                </div>
                                <div className="text-[11px] font-extrabold leading-tight">
                                  {dayNum}
                                </div>
                                <div
                                  className={`text-[10px] font-bold mt-0.5 ${
                                    !day.available
                                      ? 'text-rose-500'
                                      : isSelectedDay
                                      ? 'text-emerald-300'
                                      : day.dynamicPricingApplied
                                      ? 'text-amber-700'
                                      : 'text-emerald-700'
                                  }`}
                                >
                                  {day.available ? formatCatalogPrice(daySell) : 'Closed'}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] font-bold text-zinc-700">
                        {activeTicketModal.supplierProvider ? 'Live Supplier Entry Slots' : 'Preferred Entry Time Slot'}
                      </label>
                      {activeTicketModal.supplierProvider && (
                        <span className="text-[11px] font-semibold text-emerald-700">
                          {modalLiveAvail.loading
                            ? 'Checking live stock...'
                            : modalLiveAvail.available
                            ? modalLiveAvail.dynamicPricingApplied
                              ? 'Live rate · Peak/Weekend'
                              : 'Live stock confirmed'
                            : 'Unavailable on date'}
                        </span>
                      )}
                    </div>
                    {activeTicketModal.supplierProvider && !modalLiveAvail.loading && !modalLiveAvail.available ? (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
                        {modalLiveAvail.reason || 'This attraction is closed or sold out on the selected date. Please pick another date.'}
                      </div>
                    ) : activeTicketModal.supplierProvider && modalLiveAvail.slots.length > 0 ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {modalLiveAvail.slots.map((slot) => {
                          const slotPrice = applyMarkupToLiveNetRate(
                            slot.wholesaleNetMyr,
                            activeTicketModal,
                            userRole,
                            supplierCfg
                          ).sellMyr;
                          return (
                            <button
                              key={slot.timeSlot}
                              type="button"
                              disabled={!slot.available}
                              onClick={() => setModalSlot(slot.timeSlot)}
                              className={`py-2 px-2 rounded-lg text-xs font-bold border transition-all cursor-pointer tabular-nums ${
                                modalSlot === slot.timeSlot
                                  ? 'bg-zinc-950 text-white border-zinc-950'
                                  : !slot.available
                                  ? 'bg-zinc-100 text-zinc-400 border-zinc-200 cursor-not-allowed'
                                  : 'bg-white border-zinc-200 text-zinc-800 hover:border-zinc-400'
                              }`}
                            >
                              <div className="truncate">{slot.timeSlot}</div>
                              <div className={`text-[10px] font-semibold ${modalSlot === slot.timeSlot ? 'text-emerald-300' : 'text-zinc-500'}`}>
                                {slot.available ? `${slot.spotsLeft} left · ${formatCatalogPrice(slotPrice)}` : 'Sold out'}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="grid grid-cols-4 gap-1.5">
                        {['09:30 AM', '11:30 AM', '02:00 PM', '04:30 PM'].map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setModalSlot(s)}
                            className={`py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                              modalSlot === s
                                ? 'bg-purple-600 text-white border-purple-600'
                                : 'bg-white border-zinc-200 text-zinc-700'
                            }`}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="p-3.5 bg-purple-50 border border-purple-200 rounded-2xl">
                    <h4 className="font-black text-purple-900 text-xs mb-1 flex items-center gap-1.5">
                      <QrCode className="w-3.5 h-3.5 text-purple-700" />
                      Gate QR Redemption &amp; T&amp;Cs
                    </h4>
                    <p className="text-[11px] text-purple-800 leading-relaxed">
                      {activeTicketModal.termsAndConditions ||
                        'Pass valid for 90 days from purchase date. Scan mobile QR barcode directly at the turnstiles. Non-refundable once scanned or redeemed at gates.'}
                    </p>
                  </div>

                  {activeTicketModal.childPolicy && (
                    <div className="p-3.5 bg-zinc-50 border border-zinc-200 rounded-2xl">
                      <h4 className="font-bold text-zinc-900 text-xs mb-1">Child Policy</h4>
                      <p className="text-[11px] text-zinc-600">{activeTicketModal.childPolicy}</p>
                    </div>
                  )}

                  {activeTicketModal.instructions && (
                    <div className="p-3.5 bg-zinc-50 border border-zinc-200 rounded-2xl">
                      <h4 className="font-bold text-zinc-900 text-xs mb-1">Redemption Notes</h4>
                      <p className="text-[11px] text-zinc-600">{activeTicketModal.instructions}</p>
                    </div>
                  )}
                </div>
              )}

              {(() => {
                const modalOtas = getServiceListedOtas(activeTicketModal);
                if (modalOtas.length === 0) return null;
                return (
                  <div className="p-3 bg-[#F8FAFC] border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#0D1B3E]">Also verified on:</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {SUPPORTED_OTAS.filter((o) => modalOtas.includes(o.id)).map((ota) => (
                        <a
                          key={ota.id}
                          href={getServiceOtaUrl(activeTicketModal, ota.id)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`px-2.5 py-1.5 rounded-lg ${ota.badgeBg} ${ota.badgeText} text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap hover:opacity-90`}
                        >
                          <span>{ota.name}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Sticky Safe-Area Footer (Never Clipped by Bottom Bar) */}
            <div className="sticky bottom-0 bg-white border-t border-zinc-200 p-4 sm:p-5 flex items-center justify-between shadow-[0_-8px_20px_rgba(0,0,0,0.06)] z-30 shrink-0 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
              <div className="tabular-nums">
                <span className="text-[10px] text-zinc-500 block font-semibold">Total Price ({modalPax} Passes)</span>
                <span className="text-xl font-black text-zinc-950">
                  {(() => {
                    const chosenCat = activeTicketModal.ticketCategories?.[modalSelectedVariantIdx];
                    const activeSlot = modalLiveAvail.slots.find((s) => s.timeSlot === modalSlot);
                    const unit =
                      activeTicketModal.supplierProvider && activeSlot && activeSlot.wholesaleNetMyr > 0
                        ? applyMarkupToLiveNetRate(
                            activeSlot.wholesaleNetMyr,
                            activeTicketModal,
                            userRole,
                            supplierCfg
                          ).sellMyr
                        : resolveEffectiveOptionPrice(
                            chosenCat,
                            activeTicketModal,
                            userRole,
                            agentCommission,
                            supplierCfg
                          );
                    return formatCatalogPrice(unit * modalPax);
                  })()}
                </span>
              </div>
              <button
                type="button"
                disabled={
                  Boolean(activeTicketModal.supplierProvider) &&
                  (modalLiveAvail.loading || !modalLiveAvail.available)
                }
                onClick={() => handleCheckoutTicket(activeTicketModal)}
                className="bg-zinc-950 hover:bg-zinc-800 disabled:bg-zinc-300 disabled:text-zinc-500 text-white font-black text-xs py-3 px-5 rounded-xl shadow-md cursor-pointer disabled:cursor-not-allowed flex items-center gap-1.5"
              >
                <span>
                  {activeTicketModal.supplierProvider && !modalLiveAvail.available
                    ? 'Date Unavailable'
                    : 'Instant Book Passes'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. HOTEL ROOM OPTION & QUICK BOOK MODAL */}
      {activeHotelModal && (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-xl bg-white rounded-t-3xl sm:rounded-3xl h-[88vh] sm:h-auto sm:max-h-[85vh] flex flex-col overflow-hidden text-zinc-900 shadow-2xl">
            <div className="p-4 sm:p-5 border-b border-zinc-200 flex items-start justify-between bg-zinc-50 shrink-0">
              <div>
                <span className="bg-emerald-600 text-white font-black text-[10px] px-2 py-0.5 rounded">
                  {activeHotelModal.cat || 'Contracted Stay'}
                </span>
                <h3 className="text-base sm:text-lg font-black text-zinc-950 mt-1 line-clamp-1">
                  {activeHotelModal.name}
                </h3>
                <div className="flex items-center gap-2 text-xs text-zinc-500 mt-0.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{activeHotelModal.location}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveHotelModal(null)}
                className="p-1.5 rounded-full bg-zinc-200 text-zinc-600 hover:text-zinc-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex border-b border-zinc-200 bg-zinc-100 px-4 shrink-0">
              <button
                type="button"
                onClick={() => setModalTab('options')}
                className={`py-2.5 px-4 text-xs font-bold border-b-2 cursor-pointer ${
                  modalTab === 'options' ? 'border-emerald-600 text-emerald-800' : 'border-transparent text-zinc-500'
                }`}
              >
                1. Choose Room Type &amp; Nights
              </button>
              <button
                type="button"
                onClick={() => setModalTab('terms')}
                className={`py-2.5 px-4 text-xs font-bold border-b-2 cursor-pointer ${
                  modalTab === 'terms' ? 'border-emerald-600 text-emerald-800' : 'border-transparent text-zinc-500'
                }`}
              >
                2. Stay Policies &amp; T&amp;C
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-4 flex-1 text-xs">
              {(() => {
                const htGallery = resolveCatalogGallery(activeHotelModal.image, activeHotelModal.mediaUrls, imageMap, 'hotel');
                const safeIdx = Math.min(modalPhotoIdx, Math.max(0, htGallery.length - 1));
                const activeParsed = parsePhotoPosition(htGallery[safeIdx]);
                return (
                  <div className="space-y-2">
                    <div
                      onClick={() =>
                        setLightboxState({
                          images: htGallery,
                          index: safeIdx,
                          title: activeHotelModal.name,
                          fallbackUrl: imageMap.hotel
                        })
                      }
                      title="Click to view full uncropped photo"
                      className="relative aspect-[16/10] max-h-[300px] w-full rounded-2xl overflow-hidden bg-zinc-950 border border-zinc-200 cursor-zoom-in"
                    >
                      <img
                        src={getOptimizedImageUrl(htGallery[safeIdx], 1000, 80)}
                        alt={activeHotelModal.name}
                        decoding="async"
                        referrerPolicy="no-referrer"
                        style={{ objectPosition: activeParsed.objectPosition }}
                        onError={(e) =>
                          handleSmartPhotoError(
                            e.currentTarget,
                            htGallery[safeIdx],
                            htGallery.find((_, i) => i !== safeIdx) || imageMap.hotel || imageMap.kl
                          )
                        }
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-md bg-zinc-950/75 text-white text-[10.5px] font-bold inline-flex items-center gap-1 tabular-nums">
                        <Maximize2 className="w-3 h-3 text-emerald-300" />
                        {htGallery.length > 1 ? `${safeIdx + 1} / ${htGallery.length} · Full View` : 'Full Photo'}
                      </span>
                    </div>
                    {htGallery.length > 1 && (
                      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                        {htGallery.map((url, idx) => {
                          const p = parsePhotoPosition(url);
                          return (
                            <button
                              key={`${p.src}-${idx}`}
                              type="button"
                              onClick={() => setModalPhotoIdx(idx)}
                              className={`w-16 h-12 rounded-lg overflow-hidden shrink-0 border-2 cursor-pointer ${
                                safeIdx === idx ? 'border-emerald-600 opacity-100' : 'border-zinc-200 opacity-70 hover:opacity-100'
                              }`}
                            >
                              <img
                                src={getOptimizedImageUrl(url, 240, 72)}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onError={(e) => handleSmartPhotoError(e.currentTarget, url, imageMap.hotel)}
                                style={{ objectPosition: p.objectPosition }}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
              {modalTab === 'options' ? (
                <>
                  <div>
                    <label className="block text-[11px] font-extrabold text-zinc-700 uppercase tracking-wider mb-1.5">
                      Select Room Category
                    </label>
                    <div className="space-y-1.5">
                      {(activeHotelModal.roomCategories && activeHotelModal.roomCategories.length > 0
                        ? activeHotelModal.roomCategories
                        : [
                            { name: 'Standard Room', price: activeHotelModal.price, pax: 2 }
                          ]
                      ).map((room, idx) => (
                        <div
                          key={idx}
                          onClick={() => setModalSelectedVariantIdx(idx)}
                          className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                            modalSelectedVariantIdx === idx
                              ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/20'
                              : 'bg-zinc-50 border-zinc-200 hover:border-zinc-300'
                          }`}
                        >
                          <div className="flex-1 pr-2">
                            <div className="font-bold text-zinc-900 text-xs">{room.name}</div>
                            <div className="text-[10px] text-zinc-500 mt-0.5">
                              Capacity: Max {room.pax || 2} Guests • Twin/King Bed
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-sm font-black text-emerald-700">
                              {formatCatalogPrice(getB2BRate(room.price))}
                            </span>
                            <span className="text-[9px] text-zinc-400 block">/night</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 bg-zinc-50 p-3 rounded-2xl border border-zinc-200">
                    <div>
                      <label className="block text-[11px] font-bold text-zinc-700 mb-1">
                        Check-in Date
                      </label>
                      <input
                        type="date"
                        value={modalDate}
                        onChange={(e) => setModalDate(e.target.value)}
                        className="w-full bg-white border border-zinc-300 rounded-xl px-2.5 py-2 text-xs font-bold outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-zinc-700 mb-1">
                        Nights Count
                      </label>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setModalNights(n)}
                            className={`flex-1 py-2 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                              modalNights === n
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white border-zinc-200 text-zinc-700'
                            }`}
                          >
                            {n}N
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl">
                    <h4 className="font-black text-emerald-900 text-xs mb-1 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                      Stay Policies &amp; T&amp;C
                    </h4>
                    <p className="text-[11px] text-emerald-800 leading-relaxed">
                      {activeHotelModal.termsAndConditions ||
                        'Room availability verified BEFORE payment is collected (RM 0 inquiry first). Strict No-Cancellation Policy once paid. Tourism tax of RM10/room/night applies to non-Malaysian passports payable at hotel reception.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-3 bg-zinc-50 border border-zinc-200 rounded-xl">
                      <span className="text-zinc-500 font-bold block text-[10px]">Check-in Time</span>
                      <span className="font-black text-zinc-900 text-xs mt-0.5 block">From 3:00 PM</span>
                    </div>
                    <div className="p-3 bg-zinc-50 border border-zinc-200 rounded-xl">
                      <span className="text-zinc-500 font-bold block text-[10px]">Check-out Time</span>
                      <span className="font-black text-zinc-900 text-xs mt-0.5 block">Until 12:00 PM</span>
                    </div>
                  </div>

                  {activeHotelModal.childPolicy && (
                    <div className="p-3.5 bg-zinc-50 border border-zinc-200 rounded-2xl">
                      <h4 className="font-bold text-zinc-900 text-xs mb-1">Child Policy</h4>
                      <p className="text-[11px] text-zinc-600">{activeHotelModal.childPolicy}</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sticky Safe-Area Footer (Never Clipped by Bottom Bar) */}
            <div className="sticky bottom-0 bg-white border-t border-zinc-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-[0_-8px_20px_rgba(0,0,0,0.06)] z-30 shrink-0 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
              <div className="min-w-0">
                <span className="text-[10px] text-zinc-500 block font-semibold">
                  Estimated Total ({modalNights} Nights)
                </span>
                <span className="text-xl font-black text-zinc-950 tabular-nums block">
                  {formatCatalogPrice(
                    getB2BRate(
                      activeHotelModal.roomCategories?.[modalSelectedVariantIdx]?.price ||
                        activeHotelModal.price
                    ) * modalNights
                  )}
                </span>
                <span className="text-[10px] text-emerald-700 font-bold block">
                  RM 0 charged until hotel confirms
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleCheckoutHotel(activeHotelModal)}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs py-3 px-5 rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 shrink-0"
              >
                <span>Check Room Availability</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      )}

      <PackageQuickViewModal
        pkg={quickViewPackage}
        imageUrl={quickViewPackage ? resolveImage(quickViewPackage.image, 'langkawi') : ''}
        galleryImages={
          quickViewPackage
            ? resolveCatalogGallery(quickViewPackage.image, quickViewPackage.mediaUrls, imageMap, 'langkawi')
            : []
        }
        fallbackImageUrl={imageMap.kl}
        displayPrice={quickViewPackage ? Number(getB2BRate(quickViewPackage.base_price)) || 0 : 0}
        originalPrice={quickViewPackage?.original_price}
        formatPrice={formatCatalogPrice}
        onClose={() => setQuickViewPackage(null)}
        onSelectBook={(p) => {
          setActivePackageModal(p);
          setModalTab('options');
        }}
        onViewFullDetails={(p) =>
          onNavigate('/package', {
            id: p.id,
            originCountry: selectedOriginCountry,
            pax: customAdults,
            date: customTravelDate
          })
        }
      />

      {/* Sticky Compare Floating Bar */}
      {viewType === 'packages' && compareIds.length > 0 && (
        <div className="fixed bottom-16 md:bottom-5 left-1/2 -translate-x-1/2 z-40 bg-zinc-950 text-white px-4 py-3 rounded-2xl shadow-2xl border border-zinc-800 flex items-center gap-3 max-w-[95vw]">
          <GitCompare className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="text-xs font-bold whitespace-nowrap">
            {compareIds.length} Package{compareIds.length > 1 ? 's' : ''} Selected
          </div>
          <button
            type="button"
            onClick={() => setCompareModalOpen(true)}
            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
          >
            Compare Side-by-Side
          </button>
          <button
            type="button"
            onClick={() => {
              setCompareIds([]);
              setCompareModalOpen(false);
            }}
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
            aria-label="Clear compare list"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Side-by-Side Package Comparison Modal */}
      {compareModalOpen && compareIds.length > 0 && (() => {
        const comparedPackages = compareIds
          .map((id) => packages.find((p) => p.id === id))
          .filter(Boolean) as Package[];
        if (comparedPackages.length === 0) return null;

        return (
          <div
            className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-fade-in"
            onClick={() => setCompareModalOpen(false)}
          >
            <div
              className="bg-white rounded-3xl max-w-5xl w-full max-h-[90vh] overflow-hidden shadow-2xl border border-zinc-200 flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 bg-zinc-950 text-white flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <GitCompare className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-base font-extrabold tracking-tight">
                    Compare Malaysia Packages ({comparedPackages.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCompareModalOpen(false)}
                  className="p-1.5 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="overflow-auto p-5">
                <table className="w-full text-left border-collapse min-w-[600px]">
                  <thead>
                    <tr className="border-b border-zinc-200">
                      <th className="py-3 pr-4 text-xs font-extrabold text-zinc-500 uppercase tracking-wider w-40">
                        Feature
                      </th>
                      {comparedPackages.map((pkg) => (
                        <th key={pkg.id} className="py-3 px-4 align-top">
                          <div className="font-extrabold text-sm text-zinc-950 leading-snug">
                            {pkg.title}
                          </div>
                          <div className="text-xs text-emerald-700 font-bold mt-1">
                            {pkg.destination}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 text-xs">
                    <tr>
                      <td className="py-3 pr-4 font-bold text-zinc-500">Base Rate / Pax</td>
                      {comparedPackages.map((pkg) => (
                        <td key={pkg.id} className="py-3 px-4 font-black text-base text-zinc-950 tabular-nums">
                          {formatCatalogPrice(getB2BRate(pkg.base_price))}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-bold text-zinc-500">Duration</td>
                      {comparedPackages.map((pkg) => (
                        <td key={pkg.id} className="py-3 px-4 font-bold text-zinc-900 tabular-nums">
                          {pkg.duration_days} Days / {Math.max(1, pkg.duration_days - 1)} Nights
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-bold text-zinc-500">Hotel Category</td>
                      {comparedPackages.map((pkg) => (
                        <td key={pkg.id} className="py-3 px-4 text-zinc-700 font-semibold">
                          3-Star Included (Upgradeable to 4★ / 5★)
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-bold text-zinc-500">Transfers &amp; Cabs</td>
                      {comparedPackages.map((pkg) => (
                        <td key={pkg.id} className="py-3 px-4 text-zinc-700 font-semibold">
                          Shared Coach Included · Private Sedan/MPV/Van option
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-bold text-zinc-500">Highlights &amp; Passes</td>
                      {comparedPackages.map((pkg) => (
                        <td key={pkg.id} className="py-3 px-4 text-zinc-700 leading-relaxed">
                          {pkg.itinerary && pkg.itinerary.length > 0
                            ? pkg.itinerary.slice(0, 3).map((d) => `Day ${d.day}: ${d.title}`).join(' · ')
                            : pkg.description}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-bold text-zinc-500">Child Policy</td>
                      {comparedPackages.map((pkg) => (
                        <td key={pkg.id} className="py-3 px-4 text-zinc-600">
                          {pkg.childPolicy || 'Children 3–11 yrs at 25% discount; Infants under 3 yrs travel free.'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-4 pr-4 font-bold text-zinc-500">Next Step</td>
                      {comparedPackages.map((pkg) => (
                        <td key={pkg.id} className="py-4 px-4">
                          <button
                            type="button"
                            onClick={() => {
                              setCompareModalOpen(false);
                              onNavigate('/package', {
                                id: pkg.id,
                                originCountry: selectedOriginCountry,
                                pax: customAdults,
                                date: customTravelDate
                              });
                            }}
                            className="w-full py-2.5 px-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <span>Customise &amp; Calculate</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {lightboxState && (
        <PhotoLightboxModal
          images={lightboxState.images}
          initialIndex={lightboxState.index}
          title={lightboxState.title}
          fallbackUrl={lightboxState.fallbackUrl}
          onClose={() => setLightboxState(null)}
        />
      )}

      {diningInquiryTarget && (
        <div
          className="fixed inset-0 z-[110] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDiningInquiryTarget(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-rose-600">
                  {diningInquiryTarget.kind === 'cruise'
                    ? 'Cruise & Yacht Charter Desk'
                    : 'Dining & High-Tea Inquiry Desk'}
                </div>
                <h3 className="text-lg font-extrabold text-[#0D1B3E] mt-0.5">
                  {diningInquiryTarget.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDiningInquiryTarget(null)}
                className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {diningInqDone ? (
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-2">
                <div className="font-extrabold text-sm">Inquiry Sent Successfully!</div>
                <p>
                  Our Kuala Lumpur hospitality desk will confirm table/charter slot availability and share direct booking rates via email &amp; WhatsApp.
                </p>
                <button
                  type="button"
                  onClick={() => setDiningInquiryTarget(null)}
                  className="px-4 py-2 rounded-full bg-emerald-700 text-white font-bold cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleDiningInquirySubmit} className="space-y-3">
                <input
                  required
                  value={diningInqName}
                  onChange={(e) => setDiningInqName(e.target.value)}
                  placeholder="Full Name"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                />
                <input
                  required
                  type="email"
                  value={diningInqEmail}
                  onChange={(e) => setDiningInqEmail(e.target.value)}
                  placeholder="Email Address"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    required
                    value={diningInqPhone}
                    onChange={(e) => setDiningInqPhone(e.target.value)}
                    placeholder="WhatsApp / Mobile"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                  />
                  <input
                    required
                    type="date"
                    value={diningInqDate}
                    onChange={(e) => setDiningInqDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                  />
                </div>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={diningInqPax}
                  onChange={(e) => setDiningInqPax(Math.max(1, Number(e.target.value) || 1))}
                  placeholder="Guests"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums outline-none focus:border-[#0066FF]"
                />
                <textarea
                  rows={2}
                  value={diningInqNotes}
                  onChange={(e) => setDiningInqNotes(e.target.value)}
                  placeholder="Preferred time slot, dietary notes, or celebration setup..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                />
                <button
                  type="submit"
                  disabled={diningInqSubmitting}
                  className="w-full py-3 rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-bold cursor-pointer disabled:opacity-60"
                >
                  {diningInqSubmitting ? 'Sending Inquiry...' : 'Submit Priority Inquiry'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

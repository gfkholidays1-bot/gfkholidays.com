import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  loadVideoBlob,
  getVideoSourceMode,
  getUploadedServerVideoUrl,
  isUploadedVideoUrl,
  isUniversalHttpVideoUrl,
  ensureUploadedVideoSyncedToServer,
  getWarmMemoryBlobUrl,
  getWarmHttpBlobUrl,
  getCachedPlayableVideoUrl,
  cacheHttpVideoInBackground,
  getHeroPosterCache,
  DEFAULT_SCENIC_HERO_VIDEO
} from '../lib/videoStorage';
import { HOME_SECTIONS, HOME_SECTION_EVENT, scrollToHomeSection } from '../lib/homeSections';
import { getMergedSupplierConfig, resolveEffectiveTicketPrice } from '../lib/supplierPricing';
import { getStartingCatalogPriceMyr, isCatalogItemLive } from '../lib/catalogOptions';
import {
  getOptimizedImageUrl,
  handleSmartPhotoError,
  parsePhotoPosition,
  repairKnownBrokenPhotoUrl,
  resolveCatalogPhoto
} from '../lib/photoStorage';
import {
  Package,
  Ticket,
  Hotel,
  TransportRoute,
  Agent,
  CustomerMediaItem,
  GlobalSettings,
  FlightInquiry,
  AvailableFlight,
  VisaPackage,
  VisaApplication
} from '../types';
import {
  DEFAULT_CUSTOMER_MEDIA,
  DEFAULT_SOCIAL_CHANNELS,
  DEFAULT_OTA_PARTNERS,
  DEFAULT_HOTEL_PARTNER_LOGOS,
  DEFAULT_FLIGHT_PARTNER_LOGOS,
  DEFAULT_AVAILABLE_FLIGHTS,
  DEFAULT_DESTINATION_SPOTLIGHTS,
  DEFAULT_GLOBAL_SETTINGS
} from '../data';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ExternalLink,
  Plane,
  Play,
  X,
  CheckCircle2,
  Sparkles,
  Building2,
  Ticket as TicketIcon,
  Car,
  Compass,
  Search,
  Mic
} from 'lucide-react';
import PartnerAllianceSection from './PartnerAllianceSection';
import PackageQuickViewModal from './PackageQuickViewModal';
import TrustAndPolicySection from './TrustAndPolicySection';
import EditorialTourCard from './EditorialTourCard';
import ServicePhotoFrame from './ServicePhotoFrame';
import HeadingLivingCharacter from './HeadingLivingCharacter';
import VisaHubSection from './VisaHubSection';
import AiTripConciergePanel, { AiSearchResultPayload } from './AiTripConciergePanel';
import VoiceCommandModal, {
  VoiceCommandCompletion,
  startSyncVoiceCapture
} from './VoiceCommandModal';
import { useWishlist } from './GygCatalogCard';
import { useCurrencyRate } from '../lib/currency';
import { resolveCatalogGallery } from '../lib/photoStorage';
import { getSiteCopy } from '../lib/siteConfig';
import { getMergedServiceModules, getServiceModuleState } from '../lib/serviceModules';
import { apiFetch } from '../lib/csrf';
import {
  buildClientTripArchitectResult,
  getClientTrendingKeywords
} from '../lib/tripArchitect';
import gfkAviationHeroImg from '../assets/images/gfk_malaysia_aviation_hero_1796301034150.jpg';

interface MalaysiaHomeProps {
  packages: Package[];
  tickets: Ticket[];
  hotels: Hotel[];
  transport: TransportRoute[];
  visas?: VisaPackage[];
  userEmail?: string;
  userRole?: 'guest' | 'customer' | 'agent' | 'admin';
  currentAgent: Agent | null;
  globalSettings: Partial<GlobalSettings>;
  imageMap: Record<string, string>;
  onNavigate: (path: string, params?: any) => void;
  onRequestLogin?: (role: 'customer' | 'agent') => void;
  onSubmitFlightInquiry?: (
    inquiry: Omit<FlightInquiry, 'id' | 'status' | 'createdAt' | 'targetEmail'>
  ) => Promise<FlightInquiry | null>;
  onSubmitVisaApplication?: (
    payload: Omit<VisaApplication, 'id' | 'status' | 'createdAt'>
  ) => Promise<VisaApplication | null>;
}

const ORIGIN_COUNTRIES = [
  'India',
  'Malaysia',
  'Singapore',
  'United Kingdom',
  'Australia',
  'United Arab Emirates',
  'United States',
  'Other'
];

const TRIP_LENGTHS = [
  { value: 'ALL', label: 'Any length' },
  { value: '1-3', label: '1 – 3 days' },
  { value: '4-5', label: '4 – 5 days' },
  { value: '6+', label: '6+ days' }
];

const TRAVELLER_OPTIONS = [1, 2, 3, 4, 5, 6, 8, 10];

export default function MalaysiaHome({
  packages,
  tickets,
  hotels,
  transport,
  visas = [],
  userEmail = '',
  userRole = 'guest',
  currentAgent,
  globalSettings,
  imageMap,
  onNavigate,
  onSubmitFlightInquiry,
  onSubmitVisaApplication
}: MalaysiaHomeProps) {
  const { formatPrice, geoInfo } = useCurrencyRate();
  const { has: isWishlisted, toggle: toggleWishlist } = useWishlist();

  const settings: GlobalSettings = useMemo(
    () => ({
      ...DEFAULT_GLOBAL_SETTINGS,
      ...globalSettings,
      customerMedia: Array.isArray(globalSettings?.customerMedia)
        ? globalSettings.customerMedia
        : DEFAULT_CUSTOMER_MEDIA,
      socialChannels: Array.isArray(globalSettings?.socialChannels)
        ? globalSettings.socialChannels
        : DEFAULT_SOCIAL_CHANNELS,
      otaPartners: Array.isArray(globalSettings?.otaPartners)
        ? globalSettings.otaPartners
        : DEFAULT_OTA_PARTNERS,
      hotelPartnerLogos: Array.isArray(globalSettings?.hotelPartnerLogos)
        ? globalSettings.hotelPartnerLogos
        : DEFAULT_HOTEL_PARTNER_LOGOS,
      flightPartnerLogos: Array.isArray(globalSettings?.flightPartnerLogos)
        ? globalSettings.flightPartnerLogos
        : DEFAULT_FLIGHT_PARTNER_LOGOS,
      availableFlights:
        Array.isArray(globalSettings?.availableFlights) && globalSettings.availableFlights.length > 0
          ? globalSettings.availableFlights
          : DEFAULT_AVAILABLE_FLIGHTS,
      destinationSpotlights:
        Array.isArray(globalSettings?.destinationSpotlights) &&
        globalSettings.destinationSpotlights.length > 0
          ? globalSettings.destinationSpotlights
          : DEFAULT_DESTINATION_SPOTLIGHTS
    }),
    [globalSettings]
  );

  const siteCopy = useMemo(() => getSiteCopy(settings), [settings]);

  // Discover & Self-Learning AI Search Engine state
  type HeroServiceMode = 'all' | 'packages' | 'tickets' | 'hotels' | 'transfers' | 'flights';
  const [heroServiceMode, setHeroServiceMode] = useState<HeroServiceMode>('all');
  const [heroSearch, setHeroSearch] = useState('');
  const [heroOrigin, setHeroOrigin] = useState<string>(() => {
    const code = (geoInfo?.countryCode || 'IN').toUpperCase();
    if (code === 'MY') return 'Malaysia';
    if (code === 'SG') return 'Singapore';
    return 'India';
  });
  const [heroDuration, setHeroDuration] = useState<string>('ALL');
  const [heroPax, setHeroPax] = useState<number>(2);

  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiActiveQuery, setAiActiveQuery] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiSearchResultPayload | null>(null);
  const [trendingHints, setTrendingHints] = useState<string[]>([]);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const lastSearchTapRef = useRef<number>(0);

  const voiceSearchEnabled = settings.smartSearchConfig?.voiceSearchEnabled !== false;

  const openVoiceCommand = () => {
    if (!voiceSearchEnabled) return;
    startSyncVoiceCapture();
    setVoiceModalOpen(true);
  };

  const handleSearchTouchEnd = () => {
    if (!voiceSearchEnabled) return;
    const now = Date.now();
    if (now - lastSearchTapRef.current <= 360) {
      lastSearchTapRef.current = 0;
      startSyncVoiceCapture();
      setVoiceModalOpen(true);
    } else {
      lastSearchTapRef.current = now;
    }
  };

  useEffect(() => {
    let active = true;
    fetch('/api/ai/insights')
      .then((r) => (r.ok ? r.json() : null))
      .then(async (data) => {
        if (!active) return;
        if (data?.ok && Array.isArray(data.trendingKeywords) && data.trendingKeywords.length > 0) {
          setTrendingHints(data.trendingKeywords.slice(0, 4));
          return;
        }
        const fsTrending = await getClientTrendingKeywords(4);
        if (active && fsTrending.length > 0) {
          setTrendingHints(fsTrending);
        }
      })
      .catch(async () => {
        const fsTrending = await getClientTrendingKeywords(4).catch(() => []);
        if (active && fsTrending.length > 0) {
          setTrendingHints(fsTrending);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  // Carousel refs for crisp < > arrow scrolling
  const destCarouselRef = useRef<HTMLDivElement>(null);
  const toursCarouselRef = useRef<HTMLDivElement>(null);
  const ticketsCarouselRef = useRef<HTMLDivElement>(null);
  const hotelsCarouselRef = useRef<HTMLDivElement>(null);
  const transportCarouselRef = useRef<HTMLDivElement>(null);

  const scrollCarousel = (ref: React.RefObject<HTMLDivElement | null>, dir: 'left' | 'right') => {
    const el = ref.current;
    if (!el) return;
    const step = Math.max(280, Math.round(el.clientWidth * 0.78));
    el.scrollBy({ left: dir === 'left' ? -step : step, behavior: 'smooth' });
  };

  // Lightbox & quick view & flight inquiry modal state
  const [activeLightboxMedia, setActiveLightboxMedia] = useState<CustomerMediaItem | null>(null);
  const [quickViewPackage, setQuickViewPackage] = useState<Package | null>(null);
  const [inquiryFlight, setInquiryFlight] = useState<AvailableFlight | null>(null);
  const [flightGuestName, setFlightGuestName] = useState('');
  const [flightGuestEmail, setFlightGuestEmail] = useState('');
  const [flightGuestPhone, setFlightGuestPhone] = useState('');
  const [flightPaxCount, setFlightPaxCount] = useState(2);
  const [flightNotes, setFlightNotes] = useState('');
  const [flightSubmitting, setFlightSubmitting] = useState(false);
  const [flightSubmittedMsg, setFlightSubmittedMsg] = useState<string | null>(null);

  // Hero video state
  const heroVideoRef = useRef<HTMLVideoElement>(null);
  const isExpressHost = (): boolean =>
    typeof window !== 'undefined' &&
    (window.location.hostname.includes('run.app') || window.location.hostname === 'localhost');

  const resolvePreferredVideoUrl = (): string => {
    const hasExplicitSource = Boolean(settings.heroVideoSource);
    const isUploadMode =
      settings.heroVideoSource === 'upload' ||
      isUploadedVideoUrl(settings.heroVideoUrl) ||
      (!hasExplicitSource && getVideoSourceMode() === 'upload');

    if (isUploadMode) {
      const warmBlob = getWarmMemoryBlobUrl('hero_background_video', settings.heroVideoFileName);
      if (warmBlob) return warmBlob;
      if (isUniversalHttpVideoUrl(settings.heroVideoUrl)) {
        return getWarmHttpBlobUrl(settings.heroVideoUrl) || settings.heroVideoUrl!;
      }
      if (settings.heroVideoUrl && isExpressHost() && settings.heroVideoUrl.startsWith('/api/cms-video/')) {
        return settings.heroVideoUrl;
      }
      const serverUpload = getUploadedServerVideoUrl();
      if (serverUpload && (isUniversalHttpVideoUrl(serverUpload) || (isExpressHost() && serverUpload.startsWith('/api/cms-video/')))) {
        return getWarmHttpBlobUrl(serverUpload) || serverUpload;
      }
      return '';
    }

    const rawUrl = settings.heroVideoUrl || settings.featuredVideoEmbedUrl;
    if (rawUrl && !rawUrl.includes('viddler.com') && !rawUrl.startsWith('firestore-video://')) {
      return getWarmHttpBlobUrl(rawUrl) || rawUrl;
    }
    return getWarmHttpBlobUrl(DEFAULT_SCENIC_HERO_VIDEO) || DEFAULT_SCENIC_HERO_VIDEO;
  };

  const [activeHeroVideoUrl, setActiveHeroVideoUrl] = useState<string>(() => {
    const hasCustomUpload =
      settings.heroVideoSource === 'upload' || isUploadedVideoUrl(settings.heroVideoUrl);
    if (hasCustomUpload) return resolvePreferredVideoUrl();
    return '';
  });
  const [heroVideoReady, setHeroVideoReady] = useState<boolean>(false);
  const heroPosterUrl = repairKnownBrokenPhotoUrl(settings.heroFallbackImage) || gfkAviationHeroImg;

  useEffect(() => {
    setHeroVideoReady(false);
  }, [activeHeroVideoUrl]);

  useEffect(() => {
    const el = heroVideoRef.current;
    if (!el || !activeHeroVideoUrl) return;
    el.loop = true;
    el.muted = true;
    el.play().catch(() => {
      el.muted = true;
      el.play().catch(() => {});
    });
  }, [activeHeroVideoUrl]);

  useEffect(() => {
    let isMounted = true;
    const incomingUrl = settings.heroVideoUrl || settings.featuredVideoEmbedUrl;
    const isUploadMode =
      settings.heroVideoSource === 'upload' || isUploadedVideoUrl(incomingUrl);

    if (isUploadMode) {
      ensureUploadedVideoSyncedToServer('hero_background_video', settings.heroVideoFileName);
      if (isUniversalHttpVideoUrl(incomingUrl)) {
        const warm = getWarmHttpBlobUrl(incomingUrl);
        setActiveHeroVideoUrl(warm || incomingUrl!);
        if (!warm) {
          cacheHttpVideoInBackground(incomingUrl!);
        }
        return () => {
          isMounted = false;
        };
      }
      loadVideoBlob('hero_background_video', settings.heroVideoFileName, incomingUrl).then((blobUrl) => {
        if (!isMounted) return;
        if (blobUrl) setActiveHeroVideoUrl(blobUrl);
        else setActiveHeroVideoUrl(DEFAULT_SCENIC_HERO_VIDEO);
      });
    } else if (incomingUrl && !incomingUrl.includes('viddler.com')) {
      getCachedPlayableVideoUrl(incomingUrl).then((playable) => {
        if (isMounted && playable) setActiveHeroVideoUrl(playable);
      });
    }

    return () => {
      isMounted = false;
    };
  }, [settings.heroVideoUrl, settings.featuredVideoEmbedUrl, settings.heroVideoSource, settings.heroVideoFileName]);

  // Listen to Home section anchor scrolls
  useEffect(() => {
    const onSectionScroll = (e: any) => {
      if (e?.detail?.sectionId) {
        scrollToHomeSection(e.detail.sectionId);
      }
    };
    window.addEventListener(HOME_SECTION_EVENT, onSectionScroll);
    return () => window.removeEventListener(HOME_SECTION_EVENT, onSectionScroll);
  }, []);

  const resolveImage = (imgKey: string | undefined, fallbackKey = 'kl'): string =>
    resolveCatalogPhoto(imgKey, imageMap, fallbackKey);

  // Sort newly published/updated services first so Admin additions appear immediately
  const sortLiveFirst = <T extends { _updatedAt?: number; trending?: boolean }>(items: T[]) =>
    [...items].sort((a, b) => {
      const ta = Number(a._updatedAt || 0);
      const tb = Number(b._updatedAt || 0);
      if (ta !== tb) return tb - ta;
      return (b.trending ? 1 : 0) - (a.trending ? 1 : 0);
    });

  const livePackages = useMemo(
    () => sortLiveFirst(packages.filter(isCatalogItemLive)),
    [packages]
  );

  const supplierCfg = useMemo(() => getMergedSupplierConfig(settings), [settings]);

  const liveTickets = useMemo(
    () => sortLiveFirst(tickets.filter(isCatalogItemLive)),
    [tickets]
  );

  const liveHotels = useMemo(
    () => sortLiveFirst(hotels.filter(isCatalogItemLive)),
    [hotels]
  );

  const liveTransport = useMemo(
    () => sortLiveFirst(transport.filter(isCatalogItemLive)),
    [transport]
  );

  const activeSpotlights = useMemo(
    () => (settings.destinationSpotlights || DEFAULT_DESTINATION_SPOTLIGHTS).filter((d) => d.enabled !== false),
    [settings.destinationSpotlights]
  );

  const activeFlights = useMemo(
    () => (settings.availableFlights || []).filter((f) => f.enabled !== false),
    [settings.availableFlights]
  );

  const activePosters = useMemo(
    () => (settings.packagePosters || []).filter((p) => p.enabled !== false),
    [settings.packagePosters]
  );

  const customerMediaList = settings.customerMedia || DEFAULT_CUSTOMER_MEDIA;
  const activeSocials = (settings.socialChannels || DEFAULT_SOCIAL_CHANNELS).filter(
    (s) => s.enabled !== false
  );

  const runAiTripSearch = async (
    overrideQuery?: string,
    overrideMode?: HeroServiceMode,
    overridePax?: number,
    overrideDuration?: string
  ) => {
    const q = (overrideQuery ?? heroSearch).trim();
    const mode = overrideMode ?? heroServiceMode;
    const effectivePax = overridePax ?? heroPax;
    const effectiveDuration = overrideDuration ?? heroDuration;

    const defaultTabQueries: Record<HeroServiceMode, string> = {
      all: 'Top Malaysia holiday package with hotel, tickets & transfer',
      packages: 'Best Malaysia holiday tour packages',
      tickets: 'Top Malaysia attraction tickets',
      hotels: 'Best contracted Malaysia hotels',
      transfers: 'Malaysia private airport & city transfers',
      flights: 'Malaysia flight allocations & group fares'
    };
    const effectiveQuery = q || defaultTabQueries[mode];

    setAiPanelOpen(true);
    setAiActiveQuery(effectiveQuery);
    setAiLoading(true);
    setAiError(null);

    setTimeout(() => {
      document
        .getElementById('gfk-ai-results-workspace')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);

    try {
      const compactSnapshot = {
        packages: livePackages.slice(0, 40).map((p) => ({
          id: p.id,
          title: p.title,
          destination: p.destination,
          category: p.category,
          base_price: getPackageDisplayPrice(p),
          duration_days: p.duration_days,
          durationLabel: p.durationLabel,
          image: p.image,
          subtitle: p.subtitle,
          description: p.description,
          trending: p.trending
        })),
        tickets: liveTickets.slice(0, 50).map((t) => ({
          id: t.id,
          name: t.name,
          location: t.location,
          category: t.category,
          price: getTicketDisplayPrice(t),
          durationLabel: t.durationLabel,
          image: t.image,
          subtitle: t.subtitle,
          info: t.info,
          description: t.description,
          trending: t.trending
        })),
        hotels: liveHotels.slice(0, 40).map((h) => ({
          id: h.id,
          name: h.name,
          location: h.location,
          cat: h.cat,
          price: getStartingCatalogPriceMyr(h, 'hotels'),
          image: h.image,
          subtitle: h.subtitle,
          description: h.description,
          trending: h.trending
        })),
        transport: liveTransport.slice(0, 30).map((tr) => ({
          id: tr.id,
          name: tr.name,
          location: tr.location,
          car: getStartingCatalogPriceMyr(tr, 'transport'),
          durationLabel: tr.durationLabel,
          image: tr.image,
          subtitle: tr.subtitle,
          description: tr.description,
          trending: tr.trending
        }))
      };

      const res = await apiFetch('/api/ai/search-and-build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: effectiveQuery,
          categoryFocus: mode,
          travelers: effectivePax,
          originCountry: heroOrigin,
          duration: effectiveDuration,
          catalogSnapshot: compactSnapshot,
          availableFlights: activeFlights,
          smartSearchConfig: settings.smartSearchConfig
        })
      });
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? await res.json().catch(() => null)
        : null;

      if (res.ok && data?.ok && Array.isArray(data?.customPackage?.components) && data.customPackage.components.length > 0) {
        setAiResult({
          ...(data as AiSearchResultPayload),
          resultOrder: 'architect_first'
        });
      } else {
        const clientResult = await buildClientTripArchitectResult({
          query: effectiveQuery,
          categoryFocus: mode,
          travelers: effectivePax,
          originCountry: heroOrigin,
          preferredDuration: effectiveDuration,
          packages: livePackages,
          tickets: liveTickets,
          hotels: liveHotels,
          transport: liveTransport,
          flights: activeFlights,
          globalSettings: settings,
          userRole,
          agentCommission: currentAgent?.commission ? Number(currentAgent.commission) : 0
        });
        setAiResult(clientResult);
      }
    } catch {
      try {
        const clientResult = await buildClientTripArchitectResult({
          query: effectiveQuery,
          categoryFocus: mode,
          travelers: effectivePax,
          originCountry: heroOrigin,
          preferredDuration: effectiveDuration,
          packages: livePackages,
          tickets: liveTickets,
          hotels: liveHotels,
          transport: liveTransport,
          flights: activeFlights,
          globalSettings: settings,
          userRole,
          agentCommission: currentAgent?.commission ? Number(currentAgent.commission) : 0
        });
        setAiResult(clientResult);
      } catch (fallbackErr: any) {
        setAiError(fallbackErr?.message || 'Unable to build trip right now.');
        setAiResult(null);
      }
    } finally {
      setAiLoading(false);
    }
  };

  const handleDiscoverSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runAiTripSearch();
  };

  const handleVoiceCommandComplete = (payload: VoiceCommandCompletion) => {
    setVoiceModalOpen(false);
    setHeroSearch(payload.transcript);
    const resolvedMode = payload.detectedMode || heroServiceMode;
    setHeroServiceMode(resolvedMode);
    if (payload.detectedPax) setHeroPax(payload.detectedPax);
    if (payload.detectedDuration) setHeroDuration(payload.detectedDuration);
    runAiTripSearch(
      payload.transcript,
      resolvedMode,
      payload.detectedPax ?? heroPax,
      payload.detectedDuration ?? heroDuration
    );
  };

  const handleSubmitFlightRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inquiryFlight || !onSubmitFlightInquiry) return;
    setFlightSubmitting(true);
    setFlightSubmittedMsg(null);
    try {
      await onSubmitFlightInquiry({
        airline: inquiryFlight.airline,
        flightCode: inquiryFlight.flightNumber,
        origin: `${inquiryFlight.originCity} (${inquiryFlight.originCode})`,
        destination: `${inquiryFlight.destinationCity} (${inquiryFlight.destinationCode})`,
        departureDate: inquiryFlight.departureDate,
        pax: flightPaxCount,
        inquiryType: 'fare_quote',
        customerName: flightGuestName.trim(),
        customerEmail: flightGuestEmail.trim(),
        customerPhone: flightGuestPhone.trim(),
        notes: flightNotes.trim()
      });
      setFlightSubmittedMsg('Inquiry received! Our Malaysia flight desk will reply shortly.');
      setFlightGuestName('');
      setFlightGuestEmail('');
      setFlightGuestPhone('');
      setFlightNotes('');
    } catch {
      setFlightSubmittedMsg('Could not submit right now. Please try WhatsApp support.');
    } finally {
      setFlightSubmitting(false);
    }
  };

  const getPackageDisplayPrice = (pkg: Package): number => {
    const base = getStartingCatalogPriceMyr(pkg, 'packages');
    if (currentAgent && currentAgent.commission) {
      return Math.round(base * (1 - Number(currentAgent.commission) / 100));
    }
    return base;
  };

  const getTicketDisplayPrice = (t: Ticket): number => {
    const eff = resolveEffectiveTicketPrice(
      t,
      userRole,
      currentAgent ? Number(currentAgent.commission) || 0 : 0,
      supplierCfg
    );
    return eff > 0 ? eff : getStartingCatalogPriceMyr(t, 'tickets');
  };

  const heroTitlePrimary =
    settings.heroTitleLine1 || 'Fly to Malaysia & book direct';
  const heroTitleSecondary =
    settings.heroTitleLine2 || 'with GFK Holidays';
  const heroSubtitleText =
    settings.heroSubtitle ||
    'Search any activity, hotel, transfer or dream trip—our smart planner matches live local rates and builds custom packages instantly.';

  const pkgMod = useMemo(() => getServiceModuleState(settings, 'packages'), [settings]);
  const ticketMod = useMemo(() => getServiceModuleState(settings, 'tickets'), [settings]);
  const hotelMod = useMemo(() => getServiceModuleState(settings, 'hotels'), [settings]);
  const transferMod = useMemo(() => getServiceModuleState(settings, 'transport'), [settings]);
  const flightMod = useMemo(() => getServiceModuleState(settings, 'flights'), [settings]);
  const diningMod = useMemo(() => getServiceModuleState(settings, 'dining'), [settings]);
  const visaMod = useMemo(() => getServiceModuleState(settings, 'visa'), [settings]);
  const customModules = useMemo(
    () => getMergedServiceModules(settings).filter((m) => m.isCustom && m.visible),
    [settings]
  );

  const heroServiceTabs: Array<{
    id: HeroServiceMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'all' as const, label: 'AI Trip Finder', icon: Sparkles },
    ...(pkgMod.visible ? [{ id: 'packages' as const, label: 'Packages', icon: Compass }] : []),
    ...(ticketMod.visible ? [{ id: 'tickets' as const, label: 'Tickets', icon: TicketIcon }] : []),
    ...(hotelMod.visible ? [{ id: 'hotels' as const, label: 'Hotels', icon: Building2 }] : []),
    ...(transferMod.visible ? [{ id: 'transfers' as const, label: 'Transfers', icon: Car }] : []),
    ...(flightMod.visible ? [{ id: 'flights' as const, label: 'Flights', icon: Plane }] : [])
  ];

  const heroTabMeta: Record<HeroServiceMode, { placeholder: string; ctaLabel: string }> = {
    all: {
      placeholder: 'e.g. 4 days KL & Langkawi with 4★ hotel & Sunway Lagoon',
      ctaLabel: 'Search & Build Trip'
    },
    packages: {
      placeholder: 'e.g. 4D3N Langkawi island package or KL & Genting family tour',
      ctaLabel: 'Search Packages'
    },
    tickets: {
      placeholder: 'e.g. Sunway Lagoon, Petronas Towers, Langkawi SkyCab',
      ctaLabel: 'Find Tickets'
    },
    hotels: {
      placeholder: 'e.g. KLCC 5★ hotel, Langkawi beach resort, Penang stay',
      ctaLabel: 'Find Hotels'
    },
    transfers: {
      placeholder: 'e.g. KLIA to KLCC private MPV, Genting day transfer',
      ctaLabel: 'Find Transfers'
    },
    flights: {
      placeholder: 'e.g. KUL to Langkawi, Penang, Kota Kinabalu group fares',
      ctaLabel: 'Search Flights'
    }
  };

  const adminQuickPrompts =
    Array.isArray(settings.smartSearchConfig?.quickPrompts) &&
    settings.smartSearchConfig!.quickPrompts!.filter(Boolean).length > 0
      ? settings.smartSearchConfig!.quickPrompts!.filter(Boolean)
      : [
          '4 days Kuala Lumpur & Genting family trip with hotel & tickets',
          'Langkawi 3 days couple escape with island hopping',
          'Sunway Lagoon tickets & private transfer',
          ...(trendingHints.length > 0 ? [`${trendingHints[0]} Malaysia package`] : [])
        ];
  const quickAiPrompts = adminQuickPrompts.slice(0, 4);

  return (
    <div className="bg-white min-h-dvh text-[#0D1B3E] pb-24 md:pb-16">
      {/* =====================================================================
          1. GFK HOLIDAYS SIGNATURE AVIATION HERO + SMART TRIP BUILDER
      ===================================================================== */}
      <section className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8 pt-1.5 sm:pt-5">
        <div className="relative rounded-[22px] sm:rounded-[34px] overflow-hidden bg-[#0A2540] shadow-[0_14px_40px_rgba(13,27,62,0.14)]">
          {/* Signature Malaysia Aviation Cover */}
          <div className="absolute inset-0">
            <img
              src={heroPosterUrl}
              alt="GFK Holidays aircraft flying over Kuala Lumpur skyline and Langkawi islands"
              referrerPolicy="no-referrer"
              onError={(e) => handleSmartPhotoError(e.currentTarget, heroPosterUrl, gfkAviationHeroImg)}
              className={`w-full h-full object-cover object-center transition-opacity duration-700 ${
                heroVideoReady && activeHeroVideoUrl ? 'opacity-0' : 'opacity-100'
              }`}
            />
            {activeHeroVideoUrl && (
              <video
                ref={heroVideoRef}
                src={activeHeroVideoUrl}
                poster={heroPosterUrl}
                autoPlay
                muted
                loop
                playsInline
                onCanPlay={() => setHeroVideoReady(true)}
                onError={() => setHeroVideoReady(false)}
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${
                  heroVideoReady ? 'opacity-100' : 'opacity-0'
                }`}
              />
            )}
            {/* Smooth High-Contrast Aviation Scrim */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(180deg, rgba(7,26,56,0.74) 0%, rgba(10,37,82,0.52) 48%, rgba(8,28,58,0.68) 100%)'
              }}
            />
          </div>

          {/* Foreground Hero Content — Calibrated for iPhone 11+/Pro Max & Android above-the-fold clarity */}
          <div className="relative z-10 px-3 sm:px-8 lg:px-14 pt-4 sm:pt-11 lg:pt-13 pb-4 sm:pb-9 lg:pb-11 min-h-[calc(100dvh-165px)] sm:min-h-[520px] flex flex-col items-center justify-center">
            <h1 className="text-center text-white font-extrabold tracking-tight leading-[1.12] text-[22px] sm:text-[40px] lg:text-[50px] max-w-3xl [text-wrap:balance] drop-shadow-xs">
              <span className="block">{heroTitlePrimary}</span>
              <span className="block text-blue-100">{heroTitleSecondary}</span>
            </h1>

            <p className="mt-1.5 sm:mt-3.5 text-center text-white/95 font-medium text-[13px] sm:text-[16px] lg:text-[17px] leading-snug sm:leading-relaxed max-w-2xl line-clamp-2 sm:line-clamp-3">
              {heroSubtitleText}
            </p>

            {/* GFK Core Service Switcher Tabs */}
            <div className="mt-3 sm:mt-6 w-full max-w-5xl flex items-center justify-start sm:justify-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {heroServiceTabs.map((tab) => {
                const Icon = tab.icon;
                const active = heroServiceMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setHeroServiceMode(tab.id)}
                    className={`inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-[40px] px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-full text-[12px] sm:text-[13px] font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-[#0D1B3E] shadow-md'
                        : 'bg-[#0D1B3E]/55 text-white/90 hover:bg-[#0D1B3E]/75 border border-white/20 backdrop-blur-md'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#0066FF]' : 'text-blue-200'}`} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Unified White Search & Custom Package Engine Card */}
            <form
              id="gfk-discover-search"
              onSubmit={handleDiscoverSubmit}
              className="mt-2.5 sm:mt-3 w-full max-w-[520px] lg:max-w-5xl bg-white rounded-[20px] sm:rounded-[28px] p-2.5 sm:p-4 lg:p-3 shadow-[0_14px_40px_rgba(0,102,255,0.22)] ring-2 ring-[#0066FF]/35"
            >
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 lg:gap-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
                {/* Field 1: Search / Activity / Hotel / Package + Double-Tap Voice Command */}
                <div
                  className="lg:col-span-5 px-2 py-1.5 sm:px-2.5 sm:py-2 min-w-0"
                  onDoubleClick={openVoiceCommand}
                  onTouchEnd={handleSearchTouchEnd}
                >
                  <div className="flex items-center justify-between gap-2 mb-0.5 sm:mb-1">
                    <label className="block text-[10.5px] sm:text-[11.5px] font-semibold text-slate-500 truncate">
                      Search activity, hotel, package or trip
                    </label>
                    {voiceSearchEnabled && (
                      <span className="text-[10px] font-bold text-[#0066FF] whitespace-nowrap shrink-0">
                        Double-tap to speak
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <Search className="w-4 h-4 text-[#0066FF] shrink-0" />
                    <input
                      type="text"
                      value={heroSearch}
                      onChange={(e) => setHeroSearch(e.target.value)}
                      placeholder={heroTabMeta[heroServiceMode].placeholder}
                      title={voiceSearchEnabled ? 'Double-tap to open Voice Command' : undefined}
                      className="w-full min-w-0 min-h-[42px] bg-transparent text-base sm:text-[15px] font-semibold text-[#0D1B3E] placeholder:text-slate-400 outline-none"
                    />
                    {voiceSearchEnabled && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openVoiceCommand();
                        }}
                        aria-label="Open voice command search"
                        title="Double-tap search bar or click to speak"
                        className="w-11 h-11 rounded-full bg-blue-50 hover:bg-[#0066FF] text-[#0066FF] hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                      >
                        <Mic className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Fields 2 & 3: Trip length + Travellers side-by-side on mobile to fit above the fold */}
                <div className="lg:col-span-4 grid grid-cols-2 divide-x divide-slate-100">
                  <div className="px-2 py-1.5 sm:px-2.5 sm:py-2 relative min-w-0">
                    <label className="block text-[10.5px] sm:text-[11.5px] font-semibold text-slate-500 mb-0.5 sm:mb-1 truncate">
                      {siteCopy.discoverLengthLabel || 'Trip length'}
                    </label>
                    <div className="relative flex items-center">
                      <select
                        value={heroDuration}
                        onChange={(e) => setHeroDuration(e.target.value)}
                        className="w-full min-h-[38px] appearance-none bg-transparent pr-5 text-base sm:text-[15px] font-semibold text-[#0D1B3E] outline-none cursor-pointer truncate"
                      >
                        {TRIP_LENGTHS.map((len) => (
                          <option key={len.value} value={len.value}>
                            {len.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 pointer-events-none absolute right-0" />
                    </div>
                  </div>

                  <div className="px-2 py-1.5 sm:px-2.5 sm:py-2 relative min-w-0">
                    <label className="block text-[10.5px] sm:text-[11.5px] font-semibold text-slate-500 mb-0.5 sm:mb-1 truncate">
                      {siteCopy.discoverTravellersLabel || 'Travellers'}
                    </label>
                    <div className="relative flex items-center">
                      <select
                        value={heroPax}
                        onChange={(e) => setHeroPax(Number(e.target.value))}
                        className="w-full min-h-[38px] appearance-none bg-transparent pr-5 text-base sm:text-[15px] font-semibold text-[#0D1B3E] outline-none cursor-pointer tabular-nums truncate"
                      >
                        {TRAVELLER_OPTIONS.map((n) => (
                          <option key={n} value={n}>
                            {n} {n === 1 ? 'traveller' : 'travellers'}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 pointer-events-none absolute right-0" />
                    </div>
                  </div>
                </div>

                {/* Submit: Cobalt Search & Build CTA */}
                <div className="lg:col-span-3 pt-2 lg:pt-0 lg:pl-2 flex items-center">
                  <button
                    type="submit"
                    disabled={aiLoading}
                    className="w-full h-[44px] sm:h-[50px] lg:h-[54px] px-4 rounded-full bg-[#0066FF] hover:bg-[#0052CC] disabled:opacity-70 text-white font-bold text-[13.5px] sm:text-[15px] flex items-center justify-center gap-2 shadow-[0_8px_22px_rgba(0,102,255,0.35)] transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span>{aiLoading ? 'Building...' : heroTabMeta[heroServiceMode].ctaLabel}</span>
                  </button>
                </div>
              </div>
            </form>

            {/* Quick Smart Prompt Suggestions — Horizontal compact strip on mobile, wrapped on desktop */}
            <div className="mt-2.5 sm:mt-4 w-full max-w-5xl flex items-center justify-start sm:justify-center gap-1.5 sm:gap-2 overflow-x-auto sm:flex-wrap no-scrollbar">
              {quickAiPrompts.map((promptText) => (
                <button
                  key={promptText}
                  type="button"
                  onClick={() => {
                    setHeroSearch(promptText);
                    runAiTripSearch(promptText, 'all');
                  }}
                  className="px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 backdrop-blur-md text-white text-[11px] sm:text-[11.5px] font-semibold transition-colors cursor-pointer shrink-0 max-w-[240px] sm:max-w-full truncate"
                >
                  {promptText}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          1B. SELF-LEARNING AI SEARCH RESULTS & CUSTOM PACKAGE BUILDER WORKSPACE
      ===================================================================== */}
      {aiPanelOpen && (
        <AiTripConciergePanel
          query={aiActiveQuery}
          categoryFocus={heroServiceMode}
          loading={aiLoading}
          error={aiError}
          result={aiResult}
          imageMap={imageMap}
          globalSettings={settings}
          packages={livePackages}
          tickets={liveTickets}
          hotels={liveHotels}
          transport={liveTransport}
          isWishlisted={isWishlisted}
          onToggleWishlist={toggleWishlist}
          onClose={() => setAiPanelOpen(false)}
          onRetry={() => runAiTripSearch(aiActiveQuery, heroServiceMode)}
          onNavigate={onNavigate}
        />
      )}

      {/* Voice Command Modal (Triggered by Double-Tap on Search Bar or Mic Icon) */}
      <VoiceCommandModal
        isOpen={voiceModalOpen}
        currentMode={heroServiceMode}
        onClose={() => setVoiceModalOpen(false)}
        onComplete={handleVoiceCommandComplete}
      />

      {/* =====================================================================
          2. POPULAR HOLIDAY DESTINATIONS (Matches Reference Screenshot 2)
      ===================================================================== */}
      {activeSpotlights.length > 0 && (
        <section
          id="home-destinations"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16"
        >
          <div className="flex items-center justify-between gap-3 mb-6">
            <HeadingLivingCharacter
              sectionId="destinations"
              title="Popular holiday destinations"
              settings={settings}
              className="flex-1 min-w-0"
              titleClassName="text-[22px] sm:text-[30px] font-extrabold text-[#0D1B3E] tracking-tight leading-snug"
            />
            <div className="flex items-center gap-2 shrink-0 pt-0.5 sm:pt-0">
              <button
                type="button"
                onClick={() => scrollCarousel(destCarouselRef, 'left')}
                aria-label="Scroll destinations left"
                className="w-10 h-10 rounded-full border border-slate-200 bg-white hover:border-[#0066FF] hover:text-[#0066FF] text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollCarousel(destCarouselRef, 'right')}
                aria-label="Scroll destinations right"
                className="w-10 h-10 rounded-full border border-slate-200 bg-white hover:border-[#0066FF] hover:text-[#0066FF] text-[#0D1B3E] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            ref={destCarouselRef}
            className="flex gap-4 sm:gap-5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2"
          >
            {activeSpotlights.map((dest) => {
              const parsedDest = parsePhotoPosition(dest.imageUrl);
              const hdDestSrc = getOptimizedImageUrl(resolveImage(parsedDest.src, 'langkawi'), 1080, 88);
              return (
              <div
                key={dest.id}
                onClick={() =>
                  onNavigate('/search', { destination: dest.filterDestination || dest.name })
                }
                className="group relative snap-start shrink-0 w-[64vw] sm:w-[270px] lg:w-[290px] aspect-[3/4] rounded-[24px] overflow-hidden bg-slate-900 cursor-pointer shadow-sm"
              >
                <ServicePhotoFrame
                  src={hdDestSrc}
                  positionSrc={dest.imageUrl}
                  alt={dest.name}
                  fallbackSrc={imageMap.langkawi || imageMap.kl}
                  tone="dark"
                  className="w-full h-full"
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(13,27,62,0.04) 35%, rgba(13,27,62,0.82) 100%)'
                  }}
                />
                <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 flex flex-col gap-2">
                  <div>
                    <h3 className="text-[22px] sm:text-[24px] font-extrabold text-white tracking-tight leading-tight">
                      {dest.name}
                    </h3>
                    <p className="text-[13.5px] text-white/90 font-medium mt-1 line-clamp-1">
                      {dest.subtitle}
                    </p>
                    {dest.startingPriceRm && dest.startingPriceRm > 0 && (
                      <div className="text-[12.5px] font-bold text-blue-200 mt-1 tabular-nums">
                        From {formatPrice(dest.startingPriceRm)}
                      </div>
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between px-4 py-2.5 rounded-2xl bg-black/35 group-hover:bg-[#0066FF] backdrop-blur-md border border-white/15 text-white text-[13.5px] font-semibold transition-colors">
                    <span>View trip</span>
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        </section>
      )}

      {/* =====================================================================
          3. TOURS ACROSS MALAYSIA (Matches Reference Screenshot 3)
      ===================================================================== */}
      {pkgMod.visible && livePackages.length > 0 && (
        <section
          id={HOME_SECTIONS.packages}
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16"
        >
          <div className="flex items-center justify-between gap-3 mb-6">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <HeadingLivingCharacter
                sectionId="packages"
                title="Tours across Malaysia"
                settings={settings}
                className="min-w-0"
                titleClassName="text-[22px] sm:text-[30px] font-extrabold text-[#0D1B3E] tracking-tight leading-snug"
              />
              <button
                type="button"
                onClick={() => onNavigate('/search', { category: 'Packages' })}
                className="hidden sm:inline-flex items-center gap-1 text-sm font-bold text-[#0066FF] hover:underline cursor-pointer shrink-0"
              >
                <span>See all</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => scrollCarousel(toursCarouselRef, 'left')}
                aria-label="Scroll tours left"
                className="w-10 h-10 rounded-full border border-slate-200 bg-white hover:border-[#0066FF] hover:text-[#0066FF] text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollCarousel(toursCarouselRef, 'right')}
                aria-label="Scroll tours right"
                className="w-10 h-10 rounded-full border border-slate-200 bg-white hover:border-[#0066FF] hover:text-[#0066FF] text-[#0D1B3E] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            ref={toursCarouselRef}
            className="flex gap-5 sm:gap-6 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2"
          >
            {livePackages.slice(0, 12).map((pkg) => {
              const days = Number(pkg.duration_days || 3);
              const durationText =
                pkg.durationLabel || `${days} ${days === 1 ? 'day' : 'days'}`;
              const gallery = resolveCatalogGallery(pkg.image, pkg.mediaUrls, imageMap, 'langkawi');
              return (
                <div
                  key={pkg.id}
                  className="snap-start shrink-0 w-[84vw] sm:w-[340px] lg:w-[370px]"
                >
                  <EditorialTourCard
                    id={pkg.id}
                    title={pkg.title}
                    imageUrl={resolveImage(pkg.image, 'langkawi')}
                    gallery={gallery}
                    fallbackImage={imageMap.kl}
                    durationBadge={durationText}
                    categoryLocation={`${pkg.category || 'Tour'} · ${pkg.destination || 'Malaysia'}`}
                    summaryLine={
                      pkg.subtitle ||
                      pkg.description ||
                      `Direct local tour across ${pkg.destination || 'Malaysia'}`
                    }
                    startingPriceMyr={getPackageDisplayPrice(pkg)}
                    originalPriceMyr={pkg.original_price}
                    priceUnit="per person"
                    bestTime={
                      pkg.bestTime ||
                      (days >= 3
                        ? 'Year-round departures with private transfers'
                        : 'Morning pickup for cooler weather')
                    }
                    itinerary={pkg.itinerary}
                    showPlanDays={days > 1 || (pkg.itinerary && pkg.itinerary.length > 1)}
                    dayCount={days}
                    isSaved={isWishlisted(pkg.id)}
                    onToggleSave={toggleWishlist}
                    onClick={() => onNavigate('/package', { id: pkg.id })}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* =====================================================================
          4. ATTRACTION TICKETS (Matches Reference Screenshot 3 Lower Section)
      ===================================================================== */}
      {ticketMod.visible && liveTickets.length > 0 && (
        <section
          id={HOME_SECTIONS.tickets}
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16"
        >
          <div className="flex items-center justify-between gap-3 mb-6">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <HeadingLivingCharacter
                sectionId="tickets"
                title="Attraction tickets"
                settings={settings}
                className="min-w-0"
                titleClassName="text-[22px] sm:text-[30px] font-extrabold text-[#0D1B3E] tracking-tight leading-snug"
              />
              <button
                type="button"
                onClick={() => onNavigate('/tickets')}
                className="hidden sm:inline-flex items-center gap-1 text-sm font-bold text-[#0066FF] hover:underline cursor-pointer shrink-0"
              >
                <span>See all</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => scrollCarousel(ticketsCarouselRef, 'left')}
                aria-label="Scroll tickets left"
                className="w-10 h-10 rounded-full border border-slate-200 bg-white hover:border-[#0066FF] hover:text-[#0066FF] text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollCarousel(ticketsCarouselRef, 'right')}
                aria-label="Scroll tickets right"
                className="w-10 h-10 rounded-full border border-slate-200 bg-white hover:border-[#0066FF] hover:text-[#0066FF] text-[#0D1B3E] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            ref={ticketsCarouselRef}
            className="flex gap-5 sm:gap-6 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2"
          >
            {liveTickets.slice(0, 12).map((tk) => {
              const gallery = resolveCatalogGallery(tk.image, tk.mediaUrls, imageMap, 'petronas');
              const durationText =
                tk.durationLabel ||
                (tk.validityDays && tk.validityDays > 0
                  ? `${tk.validityDays}-day pass`
                  : tk.instantVoucher !== false
                  ? 'Instant QR'
                  : 'Day pass');
              return (
                <div
                  key={tk.id}
                  className="snap-start shrink-0 w-[84vw] sm:w-[340px] lg:w-[370px]"
                >
                  <EditorialTourCard
                    id={tk.id}
                    title={tk.name}
                    imageUrl={resolveImage(tk.image, 'petronas')}
                    gallery={gallery}
                    fallbackImage={imageMap.petronas || imageMap.kl}
                    durationBadge={durationText}
                    categoryLocation={`${tk.category || 'Entry ticket'} · ${tk.location || 'Malaysia'}`}
                    summaryLine={
                      tk.subtitle || tk.info || tk.description || 'Direct e-ticket entry pass'
                    }
                    startingPriceMyr={getTicketDisplayPrice(tk)}
                    originalPriceMyr={tk.originalPrice}
                    priceUnit="per adult"
                    bestTime={
                      tk.bestTime ||
                      (tk.timings ? `Open ${tk.timings}` : 'Mornings have shorter queues')
                    }
                    isSaved={isWishlisted(tk.id)}
                    onToggleSave={toggleWishlist}
                    onClick={() => onNavigate('/package', { id: tk.id })}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* =====================================================================
          5. CONTRACTED HOTELS & RESORTS
      ===================================================================== */}
      {hotelMod.visible && liveHotels.length > 0 && (
        <section
          id={HOME_SECTIONS.hotels}
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16"
        >
          <div className="flex items-center justify-between gap-3 mb-6">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <HeadingLivingCharacter
                sectionId="hotels"
                title="Contracted hotels & resorts"
                settings={settings}
                className="min-w-0"
                titleClassName="text-[22px] sm:text-[30px] font-extrabold text-[#0D1B3E] tracking-tight leading-snug"
              />
              <button
                type="button"
                onClick={() => onNavigate('/hotels')}
                className="hidden sm:inline-flex items-center gap-1 text-sm font-bold text-[#0066FF] hover:underline cursor-pointer shrink-0"
              >
                <span>See all</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => scrollCarousel(hotelsCarouselRef, 'left')}
                aria-label="Scroll hotels left"
                className="w-10 h-10 rounded-full border border-slate-200 bg-white hover:border-[#0066FF] hover:text-[#0066FF] text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollCarousel(hotelsCarouselRef, 'right')}
                aria-label="Scroll hotels right"
                className="w-10 h-10 rounded-full border border-slate-200 bg-white hover:border-[#0066FF] hover:text-[#0066FF] text-[#0D1B3E] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            ref={hotelsCarouselRef}
            className="flex gap-5 sm:gap-6 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2"
          >
            {liveHotels.slice(0, 10).map((ht) => {
              const gallery = resolveCatalogGallery(ht.image, ht.mediaUrls, imageMap, 'hotel');
              return (
                <div
                  key={ht.id}
                  className="snap-start shrink-0 w-[84vw] sm:w-[340px] lg:w-[370px]"
                >
                  <EditorialTourCard
                    id={ht.id}
                    title={ht.name}
                    imageUrl={resolveImage(ht.image, 'hotel')}
                    gallery={gallery}
                    fallbackImage={imageMap.hotel || imageMap.kl}
                    durationBadge={ht.cat || 'Direct Contract'}
                    categoryLocation={`Hotel stay · ${ht.location || 'Malaysia'}`}
                    summaryLine={
                      ht.subtitle ||
                      ht.description ||
                      'Direct GFK room allotment with breakfast options'
                    }
                    startingPriceMyr={getStartingCatalogPriceMyr(ht, 'hotels')}
                    originalPriceMyr={ht.originalPrice}
                    priceUnit="per night"
                    bestTime={ht.bestTime || 'Book 7+ days ahead for best room categories'}
                    isSaved={isWishlisted(ht.id)}
                    onToggleSave={toggleWishlist}
                    onClick={() => onNavigate('/package', { id: ht.id })}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* =====================================================================
          6. PRIVATE CHAUFFEUR TRANSFERS
      ===================================================================== */}
      {transferMod.visible && liveTransport.length > 0 && (
        <section
          id={HOME_SECTIONS.transport}
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16"
        >
          <div className="flex items-center justify-between gap-3 mb-6">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <HeadingLivingCharacter
                sectionId="transport"
                title="Airport & private transfers"
                settings={settings}
                className="min-w-0"
                titleClassName="text-[22px] sm:text-[30px] font-extrabold text-[#0D1B3E] tracking-tight leading-snug"
              />
              <button
                type="button"
                onClick={() => onNavigate('/transport')}
                className="hidden sm:inline-flex items-center gap-1 text-sm font-bold text-[#0066FF] hover:underline cursor-pointer shrink-0"
              >
                <span>See all</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => scrollCarousel(transportCarouselRef, 'left')}
                aria-label="Scroll transfers left"
                className="w-10 h-10 rounded-full border border-slate-200 bg-white hover:border-[#0066FF] hover:text-[#0066FF] text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollCarousel(transportCarouselRef, 'right')}
                aria-label="Scroll transfers right"
                className="w-10 h-10 rounded-full border border-slate-200 bg-white hover:border-[#0066FF] hover:text-[#0066FF] text-[#0D1B3E] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            ref={transportCarouselRef}
            className="flex gap-5 sm:gap-6 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2"
          >
            {liveTransport.slice(0, 10).map((tr) => {
              const gallery = resolveCatalogGallery(tr.image, tr.mediaUrls, imageMap, 'transfer');
              return (
                <div
                  key={tr.id}
                  className="snap-start shrink-0 w-[84vw] sm:w-[340px] lg:w-[370px]"
                >
                  <EditorialTourCard
                    id={tr.id}
                    title={tr.name}
                    imageUrl={resolveImage(tr.image, 'transfer')}
                    gallery={gallery}
                    fallbackImage={imageMap.transfer || imageMap.kl}
                    durationBadge={tr.durationLabel || 'Private Vehicle'}
                    categoryLocation={`Chauffeur · ${tr.location || 'Malaysia'}`}
                    summaryLine={
                      tr.subtitle ||
                      tr.description ||
                      'Air-conditioned Sedan, MPV & Van options with flight tracking'
                    }
                    startingPriceMyr={getStartingCatalogPriceMyr(tr, 'transport')}
                    priceUnit="per vehicle"
                    bestTime={tr.bestTime || 'Meet & greet at arrival gate included'}
                    isSaved={isWishlisted(tr.id)}
                    onToggleSave={toggleWishlist}
                    onClick={() => onNavigate('/package', { id: tr.id })}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* =====================================================================
          7. ONGOING FEATURED POSTERS (CMS-Driven)
      ===================================================================== */}
      {activePosters.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16">
          <div className="flex items-center justify-between gap-4 mb-6">
            <HeadingLivingCharacter
              sectionId="seasonal"
              title="Featured seasonal deals"
              settings={settings}
              titleClassName="text-[24px] sm:text-[30px] font-extrabold text-[#0D1B3E] tracking-tight leading-snug"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {activePosters.map((poster) => (
              <div
                key={poster.id}
                onClick={() =>
                  poster.linkedPackageId
                    ? onNavigate('/package', { id: poster.linkedPackageId })
                    : onNavigate('/search', { query: poster.destination || poster.title })
                }
                className="group relative rounded-[24px] overflow-hidden bg-slate-900 aspect-[16/10] cursor-pointer shadow-sm"
              >
                <ServicePhotoFrame
                  src={resolveImage(poster.imageUrl, 'langkawi')}
                  alt={poster.title}
                  fallbackSrc={imageMap.langkawi || imageMap.kl}
                  tone="dark"
                  className="w-full h-full"
                />
                <div
                  className="absolute inset-0 z-[2] pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(13,27,62,0.12) 0%, rgba(13,27,62,0.86) 100%)'
                  }}
                />
                <div className="absolute inset-x-0 bottom-0 z-[3] p-5 text-white">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-blue-300 truncate">
                    {poster.destination} · {poster.validUntil}
                  </div>
                  <h3 className="text-lg font-extrabold leading-snug mt-1 line-clamp-2 break-words">
                    {poster.title}
                  </h3>
                  <div className="flex items-center justify-between gap-2 mt-3">
                    <span className="text-sm font-extrabold text-white tabular-nums truncate">
                      {poster.priceLabel}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-blue-200 group-hover:text-white shrink-0 whitespace-nowrap">
                      Explore <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* =====================================================================
          8. UPCOMING AVAILABLE FLIGHTS & LIVE STATUS
      ===================================================================== */}
      {flightMod.visible && activeFlights.length > 0 && (
        <section
          id={HOME_SECTIONS.flights}
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16"
        >
          <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-[28px] p-5 sm:p-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
              <div className="min-w-0">
                <HeadingLivingCharacter
                  sectionId="flights"
                  title="Available flights & group fares"
                  settings={settings}
                  titleClassName="text-[24px] sm:text-[28px] font-extrabold text-[#0D1B3E] tracking-tight leading-snug"
                />
                <p className="text-sm text-slate-600 mt-1">
                  Fixed GFK flight allocations across India, Kuala Lumpur, Langkawi, and Borneo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/flights')}
                className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0066FF] hover:underline cursor-pointer self-start sm:self-auto shrink-0"
              >
                <span>All flights</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {activeFlights.slice(0, 6).map((fl) => (
                <div
                  key={fl.id}
                  className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-[#0066FF]/50 transition-colors min-w-0 overflow-hidden"
                >
                  <div className="space-y-3 min-w-0">
                    <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                      <span className="font-bold text-[#0D1B3E] flex items-center gap-1.5 min-w-0 truncate">
                        <Plane className="w-3.5 h-3.5 text-[#0066FF] shrink-0" />
                        <span className="truncate">
                          {fl.airline} · {fl.flightNumber}
                        </span>
                      </span>
                      <span className="font-bold text-[#0066FF] tabular-nums whitespace-nowrap shrink-0">
                        {fl.seatsAvailable} seats left
                      </span>
                    </div>

                    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5 pt-1">
                      <div className="min-w-0">
                        <div className="text-lg sm:text-xl font-extrabold text-[#0D1B3E] tabular-nums leading-tight">
                          {fl.originCode}
                        </div>
                        <div className="text-[11.5px] text-slate-500 truncate">
                          {fl.originCity}
                        </div>
                      </div>

                      <div className="flex flex-col items-center px-1.5 shrink-0">
                        <span className="text-[11px] font-bold text-[#0D1B3E] bg-slate-100 px-2 py-0.5 rounded-full tabular-nums whitespace-nowrap">
                          {fl.departureTime} → {fl.arrivalTime}
                        </span>
                        <div className="w-full h-px bg-slate-200 my-1.5" />
                        <span className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                          {fl.departureDate}
                        </span>
                      </div>

                      <div className="min-w-0 text-right">
                        <div className="text-lg sm:text-xl font-extrabold text-[#0D1B3E] tabular-nums leading-tight">
                          {fl.destinationCode}
                        </div>
                        <div className="text-[11.5px] text-slate-500 truncate">
                          {fl.destinationCity}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-500 leading-none">From</div>
                      <div className="text-base font-extrabold text-[#0D1B3E] tabular-nums mt-0.5 whitespace-nowrap">
                        {formatPrice(Number(fl.farePerPax) || 0)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setInquiryFlight(fl);
                        setFlightSubmittedMsg(null);
                      }}
                      className="px-4 py-2 rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Request seat
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          8B. DINING & CRUISING SHOWCASE (Respects Visible + Bookable Switches)
      ===================================================================== */}
      {diningMod.visible && (
        <section
          id={HOME_SECTIONS.dining}
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
            <div className="space-y-1 min-w-0">
              <HeadingLivingCharacter
                sectionId="dining"
                title={diningMod.config.label || 'Dining & Cruising'}
                settings={settings}
                titleClassName="text-[24px] sm:text-[30px] font-extrabold text-[#0D1B3E] tracking-tight leading-snug"
              />
              <p className="text-sm text-slate-600 max-w-2xl">
                {diningMod.bookable
                  ? diningMod.config.subtitle ||
                    'Revolving tower sky dining, heritage Peranakan feasts, and Langkawi sunset yacht charters.'
                  : diningMod.config.comingSoonNote ||
                    'Online reservations opening soon — submit a priority table or yacht charter inquiry.'}
              </p>
            </div>
            {!diningMod.bookable && (
              <span className="px-3 py-1.5 rounded-full bg-amber-100 text-amber-900 text-xs font-extrabold self-start sm:self-auto shrink-0">
                Inquiry Desk Mode
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div
              onClick={() => onNavigate('/restaurants')}
              className="group relative rounded-[24px] border border-slate-200 bg-white hover:border-rose-400 hover:shadow-lg transition-all p-6 flex flex-col justify-between gap-4 cursor-pointer"
            >
              <div className="space-y-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-rose-600">
                  Culinary &amp; Sky Dining
                </span>
                <h3 className="text-xl font-extrabold text-[#0D1B3E] group-hover:text-rose-700 transition-colors">
                  Signature Restaurants &amp; High-Tea Trails
                </h3>
                <p className="text-xs sm:text-sm text-slate-600">
                  Atmosphere 360 KL Tower, Kampung Baru cultural dinners, and private chef tasting tables.
                </p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <span className="text-xs font-bold text-slate-500">
                  {diningMod.bookable ? 'Instant Table Vouchers' : 'Priority Table Inquiries Open'}
                </span>
                <span className="px-4 py-2 rounded-full bg-rose-600 group-hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5">
                  <span>{diningMod.bookable ? 'Explore Dining' : 'Send Table Inquiry'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>

            <div
              onClick={() => onNavigate('/cruises')}
              className="group relative rounded-[24px] border border-slate-200 bg-white hover:border-cyan-500 hover:shadow-lg transition-all p-6 flex flex-col justify-between gap-4 cursor-pointer"
            >
              <div className="space-y-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-cyan-700">
                  Sunset Sails &amp; Yacht Charters
                </span>
                <h3 className="text-xl font-extrabold text-[#0D1B3E] group-hover:text-cyan-800 transition-colors">
                  Langkawi Cruises &amp; Private Island Charters
                </h3>
                <p className="text-xs sm:text-sm text-slate-600">
                  Andaman sunset dinner cruises, saltwater jacuzzi catamarans, and Melaka river twilight boats.
                </p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <span className="text-xs font-bold text-slate-500">
                  {diningMod.bookable ? 'Shared & Private Yachts' : 'Charter Quote Desk Open'}
                </span>
                <span className="px-4 py-2 rounded-full bg-cyan-700 group-hover:bg-cyan-800 text-white text-xs font-bold inline-flex items-center gap-1.5">
                  <span>{diningMod.bookable ? 'Explore Cruises' : 'Request Charter Quote'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          8C. VISA SERVICES & ARRIVAL CARDS HUB
      ===================================================================== */}
      {visaMod.visible && (
        <VisaHubSection
          visas={visas}
          settings={settings}
          variant="section"
          userEmail={userEmail}
          onNavigate={onNavigate}
          onSubmitApplication={
            onSubmitVisaApplication || (async () => null)
          }
        />
      )}

      {/* =====================================================================
          8D. ADMIN-CREATED CUSTOM FUTURE SERVICE MODULES
      ===================================================================== */}
      {customModules.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16">
          <div className="mb-5">
            <h2 className="text-[24px] sm:text-[28px] font-extrabold text-[#0D1B3E] tracking-tight">
              More Travel Desks &amp; Specialty Services
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {customModules.map((mod) => (
              <div
                key={mod.key}
                onClick={() => onNavigate(mod.route || '/search')}
                className="rounded-2xl border border-slate-200 bg-white hover:border-[#0066FF] p-5 flex flex-col justify-between gap-4 cursor-pointer transition-all"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-extrabold text-[#0D1B3E]">{mod.label}</h3>
                    {!mod.bookable && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                        Inquiry Desk
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">
                    {mod.bookable
                      ? mod.subtitle || 'Curated travel service managed by GFK Holidays.'
                      : mod.comingSoonNote || mod.subtitle || 'Submit an inquiry for custom rates.'}
                  </p>
                </div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0066FF]">
                  <span>{mod.bookable ? 'Explore Service' : 'Open Desk'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* =====================================================================
          9. PARTNER ALLIANCE & VERIFIED OTA CREDENTIALS
      ===================================================================== */}
      <div className="pt-8">
        <PartnerAllianceSection
          settings={settings}
          onNavigate={onNavigate}
        />
      </div>

      {/* =====================================================================
          10. VERIFIED TRAVELER MOMENTS (CMS-Driven)
      ===================================================================== */}
      {customerMediaList.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16">
          <div className="flex items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="text-[24px] sm:text-[30px] font-extrabold text-[#0D1B3E] tracking-tight">
                Real travelers across Malaysia
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                Photos and moments shared by guests who booked direct with GFK Holidays.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
            {customerMediaList.slice(0, 8).map((item) => (
              <div
                key={item.id}
                onClick={() => setActiveLightboxMedia(item)}
                className="group relative rounded-[22px] overflow-hidden bg-slate-100 aspect-[4/3] cursor-pointer border border-slate-100"
              >
                <ServicePhotoFrame
                  src={item.type === 'video' ? item.posterUrl || item.url : item.url}
                  alt={item.experienceTitle}
                  fallbackSrc={imageMap.langkawi || imageMap.kl}
                  tone="dark"
                  className="w-full h-full"
                />
                {item.type === 'video' && (
                  <div className="absolute inset-0 z-[2] flex items-center justify-center bg-black/20">
                    <span className="w-11 h-11 rounded-full bg-white/95 text-[#0066FF] flex items-center justify-center shadow-lg">
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    </span>
                  </div>
                )}
                <div
                  className="absolute inset-x-0 bottom-0 z-[3] p-4 text-white"
                  style={{
                    background:
                      'linear-gradient(180deg, rgba(13,27,62,0) 0%, rgba(13,27,62,0.88) 100%)'
                  }}
                >
                  <div className="text-[11px] font-semibold text-blue-200 truncate">
                    {item.location}
                  </div>
                  <div className="text-sm font-bold leading-snug line-clamp-1">
                    {item.experienceTitle}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* =====================================================================
          11. TRUST & BOOKING POLICY SECTION
      ===================================================================== */}
      <div className="pt-10">
        <TrustAndPolicySection onNavigate={onNavigate} />
      </div>

      {/* =====================================================================
          12. SOCIAL CHANNELS (CMS-Driven)
      ===================================================================== */}
      {activeSocials.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
            <h2 className="text-[22px] sm:text-[26px] font-extrabold text-[#0D1B3E] tracking-tight">
              Follow GFK Holidays
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {activeSocials.map((soc) => (
              <a
                key={soc.id}
                href={soc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group p-5 rounded-2xl bg-[#F8FAFC] hover:bg-blue-50/60 border border-slate-200/80 hover:border-[#0066FF]/40 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-[#0D1B3E]">{soc.platform}</span>
                    <ExternalLink className="w-4 h-4 text-slate-400 group-hover:text-[#0066FF] transition-colors shrink-0" />
                  </div>
                  <div className="text-xs font-bold text-[#0066FF] mt-1 truncate">
                    {soc.handle}
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed mt-2 line-clamp-2">
                    {soc.highlightText}
                  </p>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-200/70 flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0D1B3E] tabular-nums">{soc.followers}</span>
                  <span className="font-bold text-[#0066FF]">Connect →</span>
                </div>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* =====================================================================
          FLIGHT INQUIRY MODAL
      ===================================================================== */}
      {inquiryFlight && (
        <div
          className="fixed inset-0 z-[100] bg-[#0D1B3E]/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInquiryFlight(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-[#0D1B3E]">
                  Request Flight Seat
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {inquiryFlight.airline} {inquiryFlight.flightNumber} · {inquiryFlight.originCode} →{' '}
                  {inquiryFlight.destinationCode} ({inquiryFlight.departureDate})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInquiryFlight(null)}
                className="p-2 rounded-full hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {flightSubmittedMsg ? (
              <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-sm text-[#0D1B3E] flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#0066FF] shrink-0 mt-0.5" />
                <span>{flightSubmittedMsg}</span>
              </div>
            ) : (
              <form onSubmit={handleSubmitFlightRequest} className="space-y-3">
                <input
                  required
                  value={flightGuestName}
                  onChange={(e) => setFlightGuestName(e.target.value)}
                  placeholder="Full Name"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                />
                <input
                  required
                  type="email"
                  value={flightGuestEmail}
                  onChange={(e) => setFlightGuestEmail(e.target.value)}
                  placeholder="Email Address"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    required
                    value={flightGuestPhone}
                    onChange={(e) => setFlightGuestPhone(e.target.value)}
                    placeholder="WhatsApp / Phone"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                  />
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={flightPaxCount}
                    onChange={(e) => setFlightPaxCount(Math.max(1, Number(e.target.value) || 1))}
                    placeholder="Travellers"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums outline-none focus:border-[#0066FF]"
                  />
                </div>
                <textarea
                  rows={2}
                  value={flightNotes}
                  onChange={(e) => setFlightNotes(e.target.value)}
                  placeholder="Optional notes (return date, baggage, hotel transfer)..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                />
                <button
                  type="submit"
                  disabled={flightSubmitting}
                  className="w-full py-3 rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-bold transition-colors cursor-pointer disabled:opacity-60"
                >
                  {flightSubmitting ? 'Submitting...' : 'Send Seat Inquiry'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          CUSTOMER PHOTO / VIDEO LIGHTBOX
      ===================================================================== */}
      {activeLightboxMedia && (
        <div
          className="fixed inset-0 z-[100] bg-[#0D1B3E]/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setActiveLightboxMedia(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-3xl w-full overflow-hidden shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setActiveLightboxMedia(null)}
              className="absolute top-4 right-4 z-10 bg-black/60 hover:bg-black/80 text-white p-2 rounded-full transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="relative h-80 sm:h-[420px] bg-black">
              {activeLightboxMedia.type === 'video' ? (
                <video
                  src={activeLightboxMedia.url}
                  poster={activeLightboxMedia.posterUrl}
                  controls
                  autoPlay
                  className="w-full h-full object-contain"
                />
              ) : (
                <img
                  src={resolveCatalogPhoto(activeLightboxMedia.url, imageMap, 'langkawi')}
                  alt={activeLightboxMedia.experienceTitle}
                  referrerPolicy="no-referrer"
                  onError={(e) =>
                    handleSmartPhotoError(
                      e.currentTarget,
                      activeLightboxMedia.url,
                      imageMap.langkawi || imageMap.kl
                    )
                  }
                  className="w-full h-full object-cover"
                />
              )}
            </div>

            <div className="p-6 sm:p-7">
              <div className="text-xs font-bold text-[#0066FF] mb-1">
                {activeLightboxMedia.location}
              </div>
              <h3 className="text-xl font-extrabold text-[#0D1B3E] mb-2">
                {activeLightboxMedia.experienceTitle}
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed mb-5">
                &ldquo;{activeLightboxMedia.caption}&rdquo;
              </p>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-100">
                <div className="text-xs text-slate-500">
                  Shared by <strong className="text-[#0D1B3E]">{activeLightboxMedia.customerName}</strong> ·{' '}
                  {activeLightboxMedia.date}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveLightboxMedia(null);
                    onNavigate('/search');
                  }}
                  className="bg-[#0066FF] hover:bg-[#0052CC] text-white px-5 py-2.5 rounded-full text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>Explore Malaysia Experiences</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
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
        displayPrice={quickViewPackage ? getPackageDisplayPrice(quickViewPackage) : 0}
        originalPrice={quickViewPackage?.original_price}
        formatPrice={formatPrice}
        onClose={() => setQuickViewPackage(null)}
        onSelectBook={(p) => onNavigate('/package', { id: p.id })}
        onViewFullDetails={(p) => onNavigate('/package', { id: p.id })}
      />
    </div>
  );
}

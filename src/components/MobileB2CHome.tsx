import React, { useState, useEffect, useRef } from 'react';
import {
  loadVideoBlob,
  getVideoSourceMode,
  getUploadedServerVideoUrl,
  isDirectVideoSource,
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
import { evaluateCatalogSearch } from '../lib/smartSearchEngine';
import { getStartingCatalogPriceMyr, isCatalogItemLive } from '../lib/catalogOptions';
import {
  Search,
  MapPin,
  Star,
  ArrowRight,
  Shield,
  Building2,
  Ticket,
  Car,
  ChevronRight,
  Clock,
  CheckCircle2,
  Tag,
  Percent,
  Palmtree,
  Waves,
  Award,
  Copy,
  Check,
  UtensilsCrossed,
  Compass,
  Calendar,
  Users,
  FileText,
  X,
  Info,
  QrCode,
  Plane,
  Flame,
  ExternalLink,
  Globe,
  Eye,
  Camera,
  Maximize2
} from 'lucide-react';
import {
  Package,
  Ticket as TicketType,
  Hotel,
  TransportRoute,
  Agent,
  GlobalSettings,
  PackagePoster,
  FlightInquiry
} from '../types';
import {
  DEFAULT_PACKAGE_POSTERS
} from '../data';
import PartnerAllianceSection from './PartnerAllianceSection';
import PackageQuickViewModal from './PackageQuickViewModal';
import CardPhotoCarousel from './CardPhotoCarousel';
import PhotoLightboxModal from './PhotoLightboxModal';
import { useCurrencyRate } from '../lib/currency';
import {
  getOptimizedImageUrl,
  handleSmartPhotoError,
  parsePhotoPosition,
  repairKnownBrokenPhotoUrl,
  resolveCatalogGallery,
  resolveCatalogPhoto
} from '../lib/photoStorage';

interface MobileB2CHomeProps {
  packages: Package[];
  tickets: TicketType[];
  hotels: Hotel[];
  transport: TransportRoute[];
  userRole: string;
  currentAgent: Agent | null;
  globalSettings: Partial<GlobalSettings>;
  imageMap: Record<string, string>;
  onNavigate: (path: string, params?: any) => void;
  onRequestLogin?: (role: 'customer' | 'agent') => void;
  onSubmitFlightInquiry?: (
    inquiry: Omit<FlightInquiry, 'id' | 'status' | 'createdAt' | 'targetEmail'>
  ) => Promise<FlightInquiry | null>;
}

export default function MobileB2CHome({
  packages,
  tickets,
  hotels,
  transport: _transport,
  userRole: _userRole,
  currentAgent: _currentAgent,
  globalSettings,
  imageMap,
  onNavigate,
  onRequestLogin: _onRequestLogin,
  onSubmitFlightInquiry: _onSubmitFlightInquiry
}: MobileB2CHomeProps) {
  const { formatPrice, geoInfo } = useCurrencyRate();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeBannerIdx, setActiveBannerIdx] = useState(0);
  const [selectedLocation, setSelectedLocation] = useState('ALL');
  const [selectedQuickCategory, setSelectedQuickCategory] = useState('ALL');
  const [activeTab, setActiveTab] = useState<'all' | 'tickets' | 'hotels' | 'packages'>('all');
  const defaultOriginCountry =
    geoInfo?.countryCode === 'MY' ? 'Malaysia' : geoInfo?.countryCode === 'SG' ? 'Singapore' : 'India';
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const mobileVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const handleSectionFocus = (e: Event) => {
      const detail = (e as CustomEvent<{ sectionId?: string }>).detail;
      const id = detail?.sectionId;
      if (id === HOME_SECTIONS.tickets || id === HOME_SECTIONS.hotels || id === HOME_SECTIONS.packages) {
        setActiveTab(id);
      }
    };
    window.addEventListener(HOME_SECTION_EVENT, handleSectionFocus);
    return () => window.removeEventListener(HOME_SECTION_EVENT, handleSectionFocus);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return;
    const sectionIds: Array<'tickets' | 'hotels' | 'packages'> = [
      HOME_SECTIONS.tickets,
      HOME_SECTIONS.hotels,
      HOME_SECTIONS.packages
    ];

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible.length > 0) {
          const id = visible[0].target.id as 'tickets' | 'hotels' | 'packages';
          if (sectionIds.includes(id)) {
            setActiveTab(id);
          }
        }
      },
      { rootMargin: '-22% 0px -58% 0px', threshold: [0.1, 0.3] }
    );

    sectionIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  // Quick Action Modals state (1-2 click instant checkout or details inspection)
  const [activeTicketModal, setActiveTicketModal] = useState<TicketType | null>(null);
  const [activeHotelModal, setActiveHotelModal] = useState<Hotel | null>(null);
  const [activePackageModal, setActivePackageModal] = useState<Package | null>(null);
  const [quickViewPackage, setQuickViewPackage] = useState<Package | null>(null);
  const [modalPhotoIdx, setModalPhotoIdx] = useState(0);
  const [lightboxState, setLightboxState] = useState<{
    images: string[];
    index: number;
    title: string;
    fallbackUrl?: string;
  } | null>(null);

  useEffect(() => {
    setModalPhotoIdx(0);
  }, [activeTicketModal?.id, activeHotelModal?.id, activePackageModal?.id]);

  // Ticket modal selections
  const [ticketSelectedCategoryIdx, setTicketSelectedCategoryIdx] = useState(0);
  const [ticketDate, setTicketDate] = useState(() => {
    const today = new Date();
    return today.toISOString().split('T')[0];
  });
  const [ticketSlot, setTicketSlot] = useState('10:00 AM');
  const [ticketPax, setTicketPax] = useState(2);
  const [ticketTab, setTicketTab] = useState<'options' | 'terms'>('options');

  // Hotel modal selections
  const [hotelSelectedRoomIdx, setHotelSelectedRoomIdx] = useState(0);
  const [hotelCheckIn, setHotelCheckIn] = useState(() => {
    const today = new Date();
    return today.toISOString().split('T')[0];
  });
  const [hotelNights, setHotelNights] = useState(2);
  const [hotelGuests, setHotelGuests] = useState(2);
  const [hotelTab, setHotelTab] = useState<'rooms' | 'terms'>('rooms');

  // Package modal selections
  const [packageDate, setPackageDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().split('T')[0];
  });
  const [packagePax, setPackagePax] = useState(2);
  const [packageTab, setPackageTab] = useState<'itinerary' | 'terms'>('itinerary');

  const isExpressHost = (): boolean =>
    typeof window !== 'undefined' &&
    (window.location.hostname.includes('run.app') || window.location.hostname === 'localhost');

  const resolvePreferredMobileVideo = (): string => {
    const hasExplicitSource = Boolean(globalSettings.heroVideoSource);
    const isUploadMode =
      globalSettings.heroVideoSource === 'upload' ||
      isUploadedVideoUrl(globalSettings.heroVideoUrl) ||
      (!hasExplicitSource && getVideoSourceMode() === 'upload');

    if (isUploadMode) {
      const warmBlob = getWarmMemoryBlobUrl('hero_background_video', globalSettings.heroVideoFileName);
      if (warmBlob) return warmBlob;

      if (isUniversalHttpVideoUrl(globalSettings.heroVideoUrl)) {
        return getWarmHttpBlobUrl(globalSettings.heroVideoUrl) || globalSettings.heroVideoUrl!;
      }
      if (
        globalSettings.heroVideoUrl &&
        isExpressHost() &&
        globalSettings.heroVideoUrl.startsWith('/api/cms-video/')
      ) {
        return globalSettings.heroVideoUrl;
      }
      const serverUpload = getUploadedServerVideoUrl();
      if (
        serverUpload &&
        (isUniversalHttpVideoUrl(serverUpload) ||
          (isExpressHost() && serverUpload.startsWith('/api/cms-video/')))
      ) {
        return getWarmHttpBlobUrl(serverUpload) || serverUpload;
      }
      return '';
    }

    const rawUrl = globalSettings.heroVideoUrl || globalSettings.featuredVideoEmbedUrl;
    if (rawUrl && !rawUrl.includes('viddler.com') && !rawUrl.startsWith('firestore-video://')) {
      return getWarmHttpBlobUrl(rawUrl) || rawUrl;
    }
    return getWarmHttpBlobUrl(DEFAULT_SCENIC_HERO_VIDEO) || DEFAULT_SCENIC_HERO_VIDEO;
  };

  const [activeFeaturedVideo, setActiveFeaturedVideo] = useState<string>(resolvePreferredMobileVideo);
  const [mobileVideoReady, setMobileVideoReady] = useState<boolean>(false);
  const mobilePosterUrl =
    repairKnownBrokenPhotoUrl(globalSettings.heroFallbackImage) ||
    getHeroPosterCache() ||
    resolveCatalogPhoto('kl', imageMap, 'kl');

  useEffect(() => {
    setMobileVideoReady(false);
  }, [activeFeaturedVideo]);

  useEffect(() => {
    const handleVideoUpdated = (event: any) => {
      const { videoUrl, serverUrl, fileName } = event.detail || {};
      const preferredPlayable =
        (videoUrl && !String(videoUrl).startsWith('firestore-video://') ? videoUrl : null) ||
        (isUniversalHttpVideoUrl(serverUrl) ? getWarmHttpBlobUrl(serverUrl) || serverUrl : null) ||
        (serverUrl && isExpressHost() && String(serverUrl).startsWith('/api/cms-video/')
          ? serverUrl
          : null);

      if (preferredPlayable) {
        setActiveFeaturedVideo((prev) => (prev !== preferredPlayable ? preferredPlayable : prev));
        return;
      }

      if (serverUrl && String(serverUrl).startsWith('firestore-video://')) {
        loadVideoBlob(
          'hero_background_video',
          fileName || globalSettings.heroVideoFileName,
          serverUrl
        ).then((blobUrl) => {
          if (blobUrl) {
            setActiveFeaturedVideo((prev) => (prev !== blobUrl ? blobUrl : prev));
          }
        });
      }
    };

    window.addEventListener('gfk-video-updated', handleVideoUpdated);
    return () => {
      window.removeEventListener('gfk-video-updated', handleVideoUpdated);
    };
  }, [globalSettings.heroVideoFileName]);

  useEffect(() => {
    const el = mobileVideoRef.current;
    if (!el || !activeFeaturedVideo) return;
    el.loop = true;
    const playPromise = el.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        el.muted = true;
        el.play().catch(() => {});
      });
    }
  }, [activeFeaturedVideo]);

  useEffect(() => {
    let isMounted = true;
    const incomingUrl = globalSettings.heroVideoUrl || globalSettings.featuredVideoEmbedUrl;
    const isUploadMode =
      globalSettings.heroVideoSource === 'upload' || isUploadedVideoUrl(incomingUrl);

    if (isUploadMode) {
      ensureUploadedVideoSyncedToServer('hero_background_video', globalSettings.heroVideoFileName);

      if (isUniversalHttpVideoUrl(incomingUrl)) {
        setActiveFeaturedVideo((prev) => {
          if (prev && prev.startsWith('blob:') && getWarmHttpBlobUrl(incomingUrl) === prev) return prev;
          return prev !== incomingUrl! ? incomingUrl! : prev;
        });
        getCachedPlayableVideoUrl(incomingUrl!).then((resolved) => {
          if (!isMounted) return;
          if (resolved && resolved.startsWith('blob:')) {
            setActiveFeaturedVideo((prev) => (prev !== resolved ? resolved : prev));
          } else {
            cacheHttpVideoInBackground(incomingUrl).catch(() => {});
          }
        });
        return () => {
          isMounted = false;
        };
      }

      loadVideoBlob(
        'hero_background_video',
        globalSettings.heroVideoFileName,
        incomingUrl
      ).then((resolvedUrl) => {
        if (!isMounted || !resolvedUrl) return;
        if (!resolvedUrl.startsWith('firestore-video://')) {
          setActiveFeaturedVideo((prev) => (prev !== resolvedUrl ? resolvedUrl : prev));
        }
      });

      return () => {
        isMounted = false;
      };
    }

    const targetUrl =
      incomingUrl && !incomingUrl.includes('viddler.com') && !incomingUrl.startsWith('firestore-video://')
        ? incomingUrl
        : DEFAULT_SCENIC_HERO_VIDEO;

    setActiveFeaturedVideo((prev) => {
      const warm = getWarmHttpBlobUrl(targetUrl);
      const next = warm || targetUrl;
      return prev !== next ? next : prev;
    });
    getCachedPlayableVideoUrl(targetUrl).then((resolved) => {
      if (!isMounted) return;
      if (resolved && resolved.startsWith('blob:')) {
        setActiveFeaturedVideo((prev) => (prev !== resolved ? resolved : prev));
      } else {
        cacheHttpVideoInBackground(targetUrl).catch(() => {});
      }
    });

    return () => {
      isMounted = false;
    };
  }, [
    globalSettings.heroVideoUrl,
    globalSettings.featuredVideoEmbedUrl,
    globalSettings.heroVideoSource,
    globalSettings.heroVideoFileName,
    (globalSettings as any)._updatedAt
  ]);

  const resolveImage = (keyOrUrl?: string, fallbackKey = 'kl') =>
    resolveCatalogPhoto(keyOrUrl, imageMap, fallbackKey);

  const handleCopyCode = (code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2500);
  };

  const banners = [
    {
      id: 'b1',
      title: 'BIG MALAYSIA TRAVEL FESTIVAL',
      subtitle: 'Flat 15% OFF on Packages, Stays & Island Escapes',
      badge: 'LIMITED TIME DEAL',
      promoCode: 'MYTRULYASIA',
      bgGradient: 'from-amber-600 via-orange-600 to-rose-600',
      actionPath: '/search',
      actionLabel: 'Explore Offers',
      bankPartners: ['Maybank', 'CIMB Bank', 'Touch \'n Go', 'GrabPay']
    },
    {
      id: 'b2',
      title: 'DIRECT 5-STAR HOTEL CONTRACTS',
      subtitle: 'Save up to 40% vs Public OTAs on KL, Langkawi & Penang',
      badge: 'CONTRACT RATES',
      promoCode: 'DIRECTHOTEL',
      bgGradient: 'from-emerald-700 via-teal-800 to-cyan-900',
      actionPath: '/hotels',
      actionLabel: 'Browse Hotels',
      bankPartners: ['Shangri-La', 'Grand Hyatt', 'Four Seasons', 'Lexis']
    },
    {
      id: 'b3',
      title: 'INSTANT ATTRACTION E-TICKETS',
      subtitle: 'Skip-The-Line Gate QR Passes with Instant Delivery',
      badge: 'OFFICIAL PASSES',
      promoCode: 'INSTANTQR',
      bgGradient: 'from-blue-600 via-indigo-700 to-purple-800',
      actionPath: '/tickets',
      actionLabel: 'Get E-Tickets',
      bankPartners: ['Petronas KLCC', 'Sunway Lagoon', 'Genting SkyWorlds']
    }
  ];

  const quickLocations = [
    { id: 'ALL', label: 'All Malaysia' },
    { id: 'Kuala Lumpur', label: 'Kuala Lumpur' },
    { id: 'Langkawi', label: 'Langkawi' },
    { id: 'Penang', label: 'Penang' },
    { id: 'Genting', label: 'Genting' },
    { id: 'Sabah', label: 'Sabah & Borneo' },
    { id: 'Cameron', label: 'Cameron' }
  ];

  const quickCategoryOptions: Array<{
    id: string;
    label: string;
    targetId: string;
    keywords: string[];
  }> = [
    { id: 'ALL', label: 'All Experiences', targetId: HOME_SECTIONS.packages, keywords: [] },
    {
      id: 'luxury',
      label: 'Luxury Escapes',
      targetId: HOME_SECTIONS.packages,
      keywords: ['luxury', '5-star', '5 star', 'resort', 'villa', 'yacht', 'ritz', 'four seasons', 'mandarin', 'shangri', 'private']
    },
    {
      id: 'family',
      label: 'Family Fun',
      targetId: HOME_SECTIONS.packages,
      keywords: ['family', 'theme park', 'lagoon', 'skyworlds', 'aquaria', 'zoo', 'genting', 'sunway', 'cameron']
    },
    {
      id: 'adventure',
      label: 'Adventure',
      targetId: HOME_SECTIONS.packages,
      keywords: ['adventure', 'kinabalu', 'island', 'semporna', 'mabul', 'skybridge', 'sabah', 'langkawi', 'caves', 'cable']
    },
    {
      id: 'transfers',
      label: 'Private Transfers',
      targetId: HOME_SECTIONS.packages,
      keywords: ['transfer', 'chauffeur', 'klia', 'private', 'van', 'mpv']
    },
    {
      id: 'attractions',
      label: 'Attraction Tickets',
      targetId: HOME_SECTIONS.tickets,
      keywords: ['ticket', 'pass', 'tower', 'sky', 'park', 'cable']
    },
    {
      id: 'hotels',
      label: 'Hotels & Resorts',
      targetId: HOME_SECTIONS.hotels,
      keywords: ['hotel', 'resort', '5-star', '4-star', 'suite']
    },
    {
      id: 'dining',
      label: 'Dining',
      targetId: HOME_SECTIONS.packages,
      keywords: ['dining', 'food', 'dinner', 'michelin', 'restaurant', 'cruise', 'penang']
    }
  ];

  const handleSelectQuickCategory = (catId: string) => {
    setSelectedQuickCategory(catId);
    const chosen = quickCategoryOptions.find((c) => c.id === catId);
    const targetSection = chosen?.targetId || HOME_SECTIONS.packages;
    if (catId === 'hotels') setActiveTab('hotels');
    else if (catId === 'attractions') setActiveTab('tickets');
    else setActiveTab('packages');
    requestAnimationFrame(() => {
      scrollToHomeSection(targetSection, false);
    });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      query: searchQuery,
      originCountry: defaultOriginCountry,
      fromExplore: true
    };
    if (searchQuery.trim()) {
      const smartEval = evaluateCatalogSearch(
        searchQuery,
        { packages, tickets, hotels, transport: _transport },
        'packages'
      );
      onNavigate(smartEval.bestRoute, payload);
    } else {
      onNavigate('/search', payload);
    }
  };

  const matchesLocation = (text?: string) => {
    if (selectedLocation === 'ALL') return true;
    if (!text) return false;
    return text.toLowerCase().includes(selectedLocation.toLowerCase());
  };

  const matchesQuickCategory = (haystack: string) => {
    if (selectedQuickCategory === 'ALL' || selectedQuickCategory === 'attractions' || selectedQuickCategory === 'hotels') {
      return true;
    }
    const activeCat = quickCategoryOptions.find((c) => c.id === selectedQuickCategory);
    if (!activeCat || activeCat.keywords.length === 0) return true;
    const lower = haystack.toLowerCase();
    return activeCat.keywords.some((kw) => lower.includes(kw));
  };

  const sortNewlyPublishedFirst = <T extends { id?: string; _updatedAt?: any; createdAt?: any; trending?: boolean }>(
    list: T[]
  ): T[] =>
    [...list].sort((a, b) => {
      const aId = Number(String(a?.id || '').replace(/\D+/g, '')) || 0;
      const bId = Number(String(b?.id || '').replace(/\D+/g, '')) || 0;
      const aNew = aId > 1_600_000_000_000 || Boolean(a?._updatedAt || a?.createdAt) ? 1 : 0;
      const bNew = bId > 1_600_000_000_000 || Boolean(b?._updatedAt || b?.createdAt) ? 1 : 0;
      if (bNew !== aNew) return bNew - aNew;
      if (bNew === 1 && aNew === 1 && bId !== aId) return bId - aId;
      return Number(Boolean(b?.trending)) - Number(Boolean(a?.trending));
    });

  const locPackages = packages.filter(
    (p) => isCatalogItemLive(p) && (matchesLocation(p.destination) || matchesLocation(p.title))
  );
  const catPackages = locPackages.filter((p) =>
    matchesQuickCategory(`${p.title} ${p.description} ${p.category} ${(p.tags || []).join(' ')} ${p.destination}`)
  );
  const filteredPackages = sortNewlyPublishedFirst(catPackages.length > 0 ? catPackages : locPackages);

  const locTickets = tickets.filter(
    (t) => isCatalogItemLive(t) && (matchesLocation(t.location) || matchesLocation(t.name))
  );
  const catTickets = locTickets.filter((t) =>
    matchesQuickCategory(`${t.name} ${t.category || ''} ${t.location || ''} ${t.info || ''}`)
  );
  const filteredTickets = sortNewlyPublishedFirst(catTickets.length > 0 ? catTickets : locTickets);

  const locHotels = hotels.filter(
    (h) => isCatalogItemLive(h) && (matchesLocation(h.location) || matchesLocation(h.name))
  );
  const catHotels = locHotels.filter((h) =>
    matchesQuickCategory(`${h.name} ${h.cat} ${h.location || ''} ${h.instructions || ''}`)
  );
  const filteredHotels = sortNewlyPublishedFirst(catHotels.length > 0 ? catHotels : locHotels);

  // Fast 1-Click Ticket Booking Dispatcher
  const handleInstantBookTicket = () => {
    if (!activeTicketModal) return;
    const cats = activeTicketModal.ticketCategories || [];
    const chosenCat = cats[ticketSelectedCategoryIdx] || {
      name: 'Standard Admission Pass',
      price: activeTicketModal.price
    };
    const unitPrice = chosenCat.price || activeTicketModal.price;
    const total = unitPrice * ticketPax;

    onNavigate('/checkout', {
      product: activeTicketModal,
      pax: ticketPax,
      date: ticketDate,
      timeSlot: ticketSlot,
      optionName: chosenCat.name,
      displayPrice: unitPrice,
      total,
      commission: 0
    });
    setActiveTicketModal(null);
  };

  // Fast 1-Click Hotel Booking Dispatcher
  const handleInstantBookHotel = () => {
    if (!activeHotelModal) return;
    const rooms = activeHotelModal.roomCategories || [];
    const chosenRoom = rooms[hotelSelectedRoomIdx] || {
      name: 'Standard Room',
      price: activeHotelModal.price,
      pax: 2
    };
    const ratePerNight = chosenRoom.price || activeHotelModal.price;
    const total = ratePerNight * hotelNights;

    onNavigate('/checkout', {
      product: activeHotelModal,
      pax: hotelGuests,
      date: hotelCheckIn,
      timeSlot: `${hotelNights} Night(s) Stay`,
      optionName: `${chosenRoom.name} (${hotelNights} Nights)`,
      displayPrice: ratePerNight,
      total,
      commission: 0
    });
    setActiveHotelModal(null);
  };

  // Fast 1-Click Package Booking Dispatcher
  const handleInstantBookPackage = () => {
    if (!activePackageModal) return;
    const unitPrice = activePackageModal.base_price;
    const total = unitPrice * packagePax;

    onNavigate('/checkout', {
      product: activePackageModal,
      pax: packagePax,
      date: packageDate,
      timeSlot: 'Morning Departure',
      optionName: `${activePackageModal.duration_days}D/${activePackageModal.duration_days - 1}N Tour Package`,
      displayPrice: unitPrice,
      total,
      commission: 0
    });
    setActivePackageModal(null);
  };

  const packagePostersList: PackagePoster[] =
    Array.isArray(globalSettings.packagePosters) && globalSettings.packagePosters.length > 0
      ? globalSettings.packagePosters
      : DEFAULT_PACKAGE_POSTERS;

  return (
    <div className="flex flex-col w-full max-w-full overflow-x-clip bg-zinc-50 pb-20 text-zinc-900 font-sans">
      {/* 1. TOP ANNOUNCEMENT RIBBON - Displayed only if voucherDisplayMode is 'both' */}
      {globalSettings.voucherDisplayMode === 'both' && (
        <div className="bg-gradient-to-r from-emerald-800 via-emerald-700 to-teal-800 text-white px-3 py-1 flex items-center justify-between text-xs font-semibold shadow-xs z-20">
          <div className="flex items-center gap-1.5 truncate">
            <Percent className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="truncate text-[11px]">
              🇲🇾 <strong>100% Malaysia Only</strong> · Promo Code <strong className="text-amber-300 font-mono tracking-wider">MYTRULYASIA</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleCopyCode('MYTRULYASIA')}
            className="text-[10px] font-bold bg-white/20 hover:bg-white/30 text-white px-2 py-0.5 rounded-md shrink-0 ml-1.5 cursor-pointer flex items-center gap-1"
          >
            {copiedCode === 'MYTRULYASIA' ? (
              <>
                <Check className="w-3 h-3 text-amber-300" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* =====================================================================
          2. FULL-BLEED BACKGROUND VIDEO HERO WITH EXPLORE TRAVEL SERVICES OVERLAY
          (iPhone svh-fitted so full video + 8 service cards fit cleanly on screen)
      ===================================================================== */}
      <section
        id="mobile-hero-section"
        data-aistudio-editable="true"
        className="relative w-full min-h-[calc(100svh-134px-env(safe-area-inset-bottom,0px))] flex flex-col justify-between overflow-hidden bg-zinc-950 text-white"
      >
        {/* Full-Bleed Looping Video Backdrop + 0ms Poster Frame */}
        <div
          className="absolute inset-0 overflow-hidden bg-zinc-950 pointer-events-none select-none"
          style={{ userSelect: 'none' }}
        >
          {mobilePosterUrl && (
            <img
              src={mobilePosterUrl}
              alt=""
              aria-hidden="true"
              loading="eager"
              decoding="sync"
              fetchPriority="high"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover scale-105 pointer-events-none select-none"
            />
          )}
          {(() => {
            const src = activeFeaturedVideo;
            if (!src) return null;
            const isDirectVideo = isDirectVideoSource(src);
            if (isDirectVideo) {
              return (
                <video
                  ref={mobileVideoRef}
                  key={src}
                  src={src}
                  poster={mobilePosterUrl}
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="metadata"
                  controls={false}
                  disablePictureInPicture
                  disableRemotePlayback
                  tabIndex={-1}
                  aria-hidden="true"
                  onContextMenu={(e) => e.preventDefault()}
                  onKeyDown={(e) => e.preventDefault()}
                  onLoadedData={() => setMobileVideoReady(true)}
                  onCanPlay={() => {
                    setMobileVideoReady(true);
                    if (src.startsWith('http://') || src.startsWith('https://')) {
                      cacheHttpVideoInBackground(src);
                    }
                  }}
                  onEnded={(e) => {
                    const v = e.currentTarget;
                    v.currentTime = 0;
                    v.play().catch(() => {});
                  }}
                  onPause={(e) => {
                    const v = e.currentTarget;
                    if (!document.hidden && !v.ended) {
                      v.play().catch(() => {});
                    }
                  }}
                  onError={() => {
                    loadVideoBlob(
                      'hero_background_video',
                      globalSettings.heroVideoFileName,
                      globalSettings.heroVideoUrl
                    ).then((blobUrl) => {
                      if (blobUrl && blobUrl !== src && !blobUrl.startsWith('firestore-video://')) {
                        setActiveFeaturedVideo(blobUrl);
                      } else if (src !== DEFAULT_SCENIC_HERO_VIDEO) {
                        setActiveFeaturedVideo(DEFAULT_SCENIC_HERO_VIDEO);
                      }
                    });
                  }}
                  className={`absolute inset-0 w-full h-full object-cover scale-105 brightness-105 pointer-events-none select-none transition-opacity duration-300 ${
                    mobileVideoReady ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              );
            }
            return (
              <iframe
                key={src}
                src={src}
                className="w-full h-full object-cover scale-105 pointer-events-none border-0"
                allow="autoplay; fullscreen"
                allowFullScreen
                title="Featured Malaysia Experience Video"
              />
            );
          })()}

          {/* Subtle Admin Backdrop Tint & Light Contrast Scrim (preserves video brightness on mobile) */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundColor: globalSettings.heroBgColor || '#091e1a',
              opacity: Math.max(0.08, Math.min(0.3, ((globalSettings.heroOverlayOpacity ?? 60) / 100) * 0.38))
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/35 via-zinc-950/10 to-zinc-950/45 pointer-events-none" />
        </div>

        {/* Foreground Content Over Background Video (Universal iPhone/Android balanced fit) */}
        <div className="relative z-20 flex-1 flex flex-col justify-between px-3.5 pt-3.5 pb-4 gap-3.5">
          <div className="space-y-2.5">
            <div>
              <p className="text-[10px] font-bold text-emerald-300 tracking-wide uppercase drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
                {globalSettings.heroBadgeText || 'Licensed Malaysia Destination Operator'}
              </p>
              <h1 className="text-white text-[18px] sm:text-xl font-extrabold tracking-tight leading-[1.15] mt-0.5 drop-shadow-[0_2px_8px_rgba(0,0,0,0.75)]">
                <span className="font-extrabold text-amber-300 block">
                  {globalSettings.heroTitleLine1 || 'Experience Truly Asia:'}
                </span>
                {globalSettings.heroTitleLine2 || "Malaysia's Finest Tours, Activities & Stays."}
              </h1>
            </div>

            {/* Search Input (Excludes Flight Fares — packages, hotels & attractions only) */}
            <div id="mobile-search-section" data-aistudio-editable="true" className="space-y-1.5">
              <form
                onSubmit={handleSearchSubmit}
                className="bg-white rounded-xl p-1 shadow-lg border border-white/30 flex items-center gap-1.5"
              >
                <div className="flex-1 flex items-center gap-2 px-2 py-0.5">
                  <Search className="w-4 h-4 text-emerald-700 shrink-0" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tours, hotels, attraction tickets..."
                    className="w-full text-xs font-semibold text-zinc-900 bg-transparent focus:outline-none placeholder-zinc-400"
                  />
                </div>
                <button
                  type="submit"
                  className="bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 transition-colors cursor-pointer"
                >
                  Explore
                </button>
              </form>

              <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain pb-0.5 no-scrollbar">
                <button
                  type="button"
                  onClick={() =>
                    onNavigate('/search', {
                      query: '',
                      duration: '4-5',
                      originCountry: 'India',
                      pax: 2,
                      presetLabel: '5-Day Malaysia Holiday from India'
                    })
                  }
                  className="px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold shrink-0 transition-colors cursor-pointer whitespace-nowrap bg-amber-400 text-zinc-950 border border-amber-300 shadow-sm"
                >
                  5D Malaysia from India
                </button>
                {quickLocations.map((loc) => (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => setSelectedLocation(loc.id)}
                    className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold shrink-0 transition-colors cursor-pointer whitespace-nowrap border ${
                      selectedLocation === loc.id
                        ? 'bg-emerald-600 text-white border-emerald-400 shadow-sm'
                        : 'bg-zinc-950/45 text-white border-white/25 hover:bg-zinc-900/60 backdrop-blur-md'
                    }`}
                  >
                    {loc.label}
                  </button>
                ))}
              </div>

              {/* Compact Quick Category Strip Beneath Search (Filters & Scrolls Smoothly) */}
              <div className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain pb-0.5 no-scrollbar">
                {quickCategoryOptions.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleSelectQuickCategory(cat.id)}
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 transition-colors cursor-pointer whitespace-nowrap border ${
                      selectedQuickCategory === cat.id
                        ? 'bg-amber-400 text-zinc-950 border-amber-300 shadow-xs'
                        : 'bg-zinc-950/50 text-amber-100 border-white/20 hover:bg-zinc-900/70 backdrop-blur-md'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* EXPLORE TRAVEL SERVICES IN FRONT OF BACKGROUND VIDEO (UNIVERSAL RECTANGULAR TILES) */}
          <div id="mobile-services-grid" data-aistudio-editable="true" className="pt-1">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] mb-2">
              Explore Travel Services
            </h2>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onNavigate('/search', { category: 'Packages' })}
                className="bg-zinc-950/45 hover:bg-zinc-900/65 active:scale-[0.98] backdrop-blur-md border border-white/25 hover:border-amber-400/75 rounded-xl px-2 py-2 text-left transition-all duration-150 cursor-pointer flex items-center gap-2 min-h-[56px] min-w-0 overflow-hidden shadow-sm"
              >
                <div className="w-8 h-8 rounded-lg bg-amber-500 text-zinc-950 flex items-center justify-center shrink-0 shadow-xs">
                  <Palmtree className="w-4 h-4 stroke-[2.2]" />
                </div>
                <h3 className="text-[12px] sm:text-[13px] font-bold text-white leading-tight tracking-tight min-w-0 flex-1 line-clamp-2 break-words">
                  Holiday Packages
                </h3>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/hotels')}
                className="bg-zinc-950/45 hover:bg-zinc-900/65 active:scale-[0.98] backdrop-blur-md border border-white/25 hover:border-emerald-400/75 rounded-xl px-2 py-2 text-left transition-all duration-150 cursor-pointer flex items-center gap-2 min-h-[56px] min-w-0 overflow-hidden shadow-sm"
              >
                <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Building2 className="w-4 h-4 stroke-[2.2]" />
                </div>
                <h3 className="text-[12px] sm:text-[13px] font-bold text-white leading-tight tracking-tight min-w-0 flex-1 line-clamp-2 break-words">
                  Hotels &amp; Resorts
                </h3>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/tickets')}
                className="bg-zinc-950/45 hover:bg-zinc-900/65 active:scale-[0.98] backdrop-blur-md border border-white/25 hover:border-purple-400/75 rounded-xl px-2 py-2 text-left transition-all duration-150 cursor-pointer flex items-center gap-2 min-h-[56px] min-w-0 overflow-hidden shadow-sm"
              >
                <div className="w-8 h-8 rounded-lg bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Ticket className="w-4 h-4 stroke-[2.2]" />
                </div>
                <h3 className="text-[12px] sm:text-[13px] font-bold text-white leading-tight tracking-tight min-w-0 flex-1 line-clamp-2 break-words">
                  Attraction Tickets
                </h3>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/flights')}
                className="bg-zinc-950/45 hover:bg-zinc-900/65 active:scale-[0.98] backdrop-blur-md border border-white/25 hover:border-sky-400/75 rounded-xl px-2 py-2 text-left transition-all duration-150 cursor-pointer flex items-center gap-2 min-h-[56px] min-w-0 overflow-hidden shadow-sm"
              >
                <div className="w-8 h-8 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Plane className="w-4 h-4 stroke-[2.2]" />
                </div>
                <h3 className="text-[12px] sm:text-[13px] font-bold text-white leading-tight tracking-tight min-w-0 flex-1 line-clamp-2 break-words">
                  Flights
                </h3>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/transport')}
                className="bg-zinc-950/45 hover:bg-zinc-900/65 active:scale-[0.98] backdrop-blur-md border border-white/25 hover:border-blue-400/75 rounded-xl px-2 py-2 text-left transition-all duration-150 cursor-pointer flex items-center gap-2 min-h-[56px] min-w-0 overflow-hidden shadow-sm"
              >
                <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Car className="w-4 h-4 stroke-[2.2]" />
                </div>
                <h3 className="text-[12px] sm:text-[13px] font-bold text-white leading-tight tracking-tight min-w-0 flex-1 line-clamp-2 break-words">
                  Private Transfers
                </h3>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/restaurants')}
                className="bg-zinc-950/45 hover:bg-zinc-900/65 active:scale-[0.98] backdrop-blur-md border border-white/25 hover:border-rose-400/75 rounded-xl px-2 py-2 text-left transition-all duration-150 cursor-pointer flex items-center gap-2 min-h-[56px] min-w-0 overflow-hidden shadow-sm"
              >
                <div className="w-8 h-8 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <UtensilsCrossed className="w-4 h-4 stroke-[2.2]" />
                </div>
                <h3 className="text-[12px] sm:text-[13px] font-bold text-white leading-tight tracking-tight min-w-0 flex-1 line-clamp-2 break-words">
                  Dining &amp; Cruises
                </h3>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/cruises')}
                className="bg-zinc-950/45 hover:bg-zinc-900/65 active:scale-[0.98] backdrop-blur-md border border-white/25 hover:border-teal-400/75 rounded-xl px-2 py-2 text-left transition-all duration-150 cursor-pointer flex items-center gap-2 min-h-[56px] min-w-0 overflow-hidden shadow-sm"
              >
                <div className="w-8 h-8 rounded-lg bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Waves className="w-4 h-4 stroke-[2.2]" />
                </div>
                <h3 className="text-[12px] sm:text-[13px] font-bold text-white leading-tight tracking-tight min-w-0 flex-1 line-clamp-2 break-words">
                  Cruises &amp; Yachts
                </h3>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/marketplaces')}
                className="bg-emerald-950/60 hover:bg-emerald-900/75 active:scale-[0.98] backdrop-blur-md border border-emerald-400/45 hover:border-amber-400/80 rounded-xl px-2 py-2 text-left transition-all duration-150 cursor-pointer flex items-center gap-2 min-h-[56px] min-w-0 overflow-hidden shadow-sm"
              >
                <div className="w-8 h-8 rounded-lg bg-emerald-500 text-zinc-950 flex items-center justify-center shrink-0 shadow-xs">
                  <Globe className="w-4 h-4 stroke-[2.2]" />
                </div>
                <h3 className="text-[12px] sm:text-[13px] font-bold text-white leading-tight tracking-tight min-w-0 flex-1 line-clamp-2 break-words">
                  Marketplaces
                </h3>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          4. QUICK CATEGORY JUMP BAR (AUTO-SCROLLS TO SELECTED SECTION)
      ===================================================================== */}
      <div className="bg-zinc-50 border-b border-zinc-200 px-3.5 py-2.5">
        <div className="grid grid-cols-4 gap-1 bg-zinc-200/75 p-1 rounded-xl">
          {[
            { id: 'all', label: 'All', targetId: HOME_SECTIONS.tickets },
            { id: 'tickets', label: 'Tickets', targetId: HOME_SECTIONS.tickets },
            { id: 'hotels', label: 'Hotels', targetId: HOME_SECTIONS.hotels },
            { id: 'packages', label: 'Packages', targetId: HOME_SECTIONS.packages }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveTab(t.id as any);
                requestAnimationFrame(() => {
                  scrollToHomeSection(t.targetId, false);
                });
              }}
              className={`py-2 px-1 rounded-lg text-[10.5px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === t.id ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 5. GENEROUS SCROLL BREATHING BAND & OPTIONAL PROMO BANNER */}
      <section className="px-3.5 py-6 bg-zinc-50 border-b border-zinc-200 space-y-4">
        <div className="bg-white border border-zinc-200/90 rounded-2xl px-3.5 py-3 text-[10.5px] font-bold text-zinc-700 flex flex-wrap items-center justify-center sm:justify-between gap-x-2.5 gap-y-1 shadow-2xs">
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <Clock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>30s Gate QR</span>
          </span>
          <span className="text-zinc-300 hidden sm:inline">·</span>
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>Direct Allotments</span>
          </span>
          <span className="text-zinc-300 hidden sm:inline">·</span>
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <Shield className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>Licensed DMC</span>
          </span>
        </div>

        {globalSettings.voucherDisplayMode === 'both' && (
          <div className="relative rounded-2xl overflow-hidden shadow-sm">
            {banners.map((b, idx) => {
              if (idx !== activeBannerIdx) return null;
              return (
                <div
                  key={b.id}
                  className={`bg-gradient-to-br ${b.bgGradient} p-4 text-white relative transition-all duration-300`}
                >
                  <div className="flex items-center justify-between mb-1 text-[10px] font-bold text-white/90">
                    <span>{b.badge}</span>
                    <span className="tabular-nums">
                      {idx + 1} / {banners.length}
                    </span>
                  </div>

                  <h3 className="text-sm font-black tracking-tight leading-tight text-white mb-0.5">
                    {b.title}
                  </h3>
                  <p className="text-[11px] text-white/95 font-medium leading-snug mb-2">
                    {b.subtitle}
                  </p>

                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/20">
                    <div className="flex items-center gap-1 text-[10px] font-bold text-amber-200">
                      <Tag className="w-3 h-3" />
                      <span>
                        Code:{' '}
                        <button
                          type="button"
                          onClick={() => handleCopyCode(b.promoCode)}
                          className="font-mono underline text-white cursor-pointer"
                        >
                          {b.promoCode}
                        </button>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate(b.actionPath)}
                      className="bg-white text-zinc-950 font-extrabold text-[11px] px-3 py-1.5 rounded-lg shadow-xs flex items-center gap-1 cursor-pointer"
                    >
                      <span>{b.actionLabel}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* =====================================================================
          SECTION A: INSTANT ATTRACTION E-TICKETS (FIRST - CORE PRODUCT)
      ===================================================================== */}
      <section id={HOME_SECTIONS.tickets} data-aistudio-editable="true" className="scroll-mt-16 px-3.5 pt-8 pb-8 bg-white border-b border-zinc-200">
        <div className="mb-5 pb-3.5 border-b border-zinc-200 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-purple-700">
              Attraction Tickets
            </p>
            <h2 className="text-lg font-black text-zinc-950 tracking-tight leading-tight mt-0.5">
              Instant Attraction E-Tickets
            </h2>
            <p className="text-[11px] font-medium text-zinc-500 mt-0.5 truncate">
              Instant gate QR entry across Malaysia
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/tickets')}
            className="text-xs font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-0.5 cursor-pointer shrink-0 py-1"
          >
            <span>All Passes</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {filteredTickets.slice(0, 6).map((ticket) => (
            <div
              key={ticket.id}
              className="bg-white border border-zinc-200 hover:border-purple-500 rounded-2xl overflow-hidden flex flex-col justify-between transition-colors shadow-2xs"
            >
              <div
                className="cursor-pointer"
                onClick={() => onNavigate('/package', { id: ticket.id })}
              >
                <CardPhotoCarousel
                  primaryImage={ticket.image}
                  mediaUrls={ticket.mediaUrls}
                  imageMap={imageMap}
                  fallbackKey="petronas"
                  alt={ticket.name}
                  className="h-28 bg-zinc-100"
                  accentColorClass="text-purple-300"
                  counterPositionClass="top-1.5 right-1.5"
                >
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent pointer-events-none" />
                  {ticket.trending && (
                    <span className="absolute top-1.5 left-1.5 bg-amber-400 text-zinc-950 text-[9px] font-extrabold px-1.5 py-0.5 rounded inline-flex items-center gap-0.5">
                      <Flame className="w-2.5 h-2.5 shrink-0" />
                      Trending
                    </span>
                  )}
                  <span className="absolute bottom-1.5 left-2 right-2 text-white text-[10px] font-semibold truncate pointer-events-none">
                    {ticket.location || 'Malaysia'}
                  </span>
                </CardPhotoCarousel>
              </div>

              <div className="p-2.5 flex-1 flex flex-col justify-between">
                <div>
                  <span className="text-[9px] font-bold uppercase tracking-wider text-purple-700 block mb-0.5">
                    Gate E-Ticket
                  </span>
                  <h4
                    onClick={() => onNavigate('/package', { id: ticket.id })}
                    className="text-xs font-bold text-zinc-900 line-clamp-2 leading-snug hover:text-emerald-700 cursor-pointer"
                  >
                    {ticket.name}
                  </h4>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5 mt-2 pt-2 border-t border-zinc-100">
                  <div className="tabular-nums min-w-0">
                    <span className="text-[9px] text-zinc-400 block leading-none">From</span>
                    <span className="text-xs font-extrabold text-zinc-950 truncate block">
                      {formatPrice(getStartingCatalogPriceMyr(ticket, 'tickets'))}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('/package', { id: ticket.id })}
                    className="bg-zinc-900 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer shrink-0"
                  >
                    Select
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* =====================================================================
          SECTION B: DIRECT CONTRACTED HOTELS & RESORTS (SECOND)
      ===================================================================== */}
      <section id={HOME_SECTIONS.hotels} data-aistudio-editable="true" className="scroll-mt-16 px-3.5 pt-8 pb-8 bg-zinc-50 border-b border-zinc-200">
        <div className="mb-5 pb-3.5 border-b border-zinc-200 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-700">
              Hotels &amp; Resorts
            </p>
            <h2 className="text-lg font-black text-zinc-950 tracking-tight leading-tight mt-0.5">
              Top Malaysia Hotels &amp; Resorts
            </h2>
            <p className="text-[11px] font-medium text-zinc-500 mt-0.5 truncate">
              Direct hotel rates across Malaysia
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/hotels')}
            className="text-xs font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-0.5 cursor-pointer shrink-0 py-1"
          >
            <span>View All</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          {filteredHotels.slice(0, 4).map((hotel) => (
            <div
              key={hotel.id}
              className="bg-white border border-zinc-200 hover:border-emerald-500 rounded-2xl p-2.5 flex items-center gap-3 transition-colors shadow-2xs"
            >
              <div
                className="w-24 h-24 rounded-xl overflow-hidden bg-zinc-100 shrink-0 cursor-pointer relative"
                onClick={() => onNavigate('/package', { id: hotel.id })}
              >
                <CardPhotoCarousel
                  primaryImage={hotel.image}
                  mediaUrls={hotel.mediaUrls}
                  imageMap={imageMap}
                  fallbackKey="hotel"
                  alt={hotel.name}
                  className="w-full h-full"
                  accentColorClass="text-emerald-300"
                  counterPositionClass="bottom-1 right-1"
                >
                  {hotel.trending && (
                    <span className="absolute top-1 left-1 bg-amber-400 text-zinc-950 text-[8.5px] font-extrabold px-1.5 py-0.5 rounded inline-flex items-center gap-0.5">
                      <Flame className="w-2.5 h-2.5 shrink-0" />
                      Hot
                    </span>
                  )}
                </CardPhotoCarousel>
              </div>

              <div className="flex-1 min-w-0">
                <div className="text-[9.5px] uppercase tracking-wider text-emerald-700 font-bold truncate">
                  Hotel Contract · {hotel.cat || 'Direct'} · {hotel.location || 'Malaysia'}
                </div>
                <h4
                  onClick={() => onNavigate('/package', { id: hotel.id })}
                  className="text-xs font-bold text-zinc-900 truncate hover:text-emerald-700 cursor-pointer mt-0.5"
                >
                  {hotel.name}
                </h4>
                <div className="text-[10px] text-zinc-500 truncate mt-0.5">
                  {hotel.roomCategories?.length ? `${hotel.roomCategories.length} Room Types · Check Availability First` : 'Availability Checked First · RM 0 Upfront'}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5 mt-2 pt-1.5 border-t border-zinc-100">
                  <span className="text-xs font-extrabold text-zinc-950 tabular-nums min-w-0 truncate">
                    {formatPrice(getStartingCatalogPriceMyr(hotel, 'hotels'))}
                    <span className="text-[10px] font-normal text-zinc-500"> /night</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('/package', { id: hotel.id })}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1 rounded-lg text-[10px] font-bold cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    Check Stay
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* =====================================================================
          SECTION C: HOLIDAYS & TOUR PACKAGES (THIRD)
      ===================================================================== */}
      <section id={HOME_SECTIONS.packages} data-aistudio-editable="true" className="scroll-mt-16 pt-8 pb-8 bg-white border-b border-zinc-200">
        <div className="px-3.5 mb-5 pb-3.5 border-b border-zinc-200 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-amber-700">
              Holiday Packages
            </p>
            <h2 className="text-lg font-black text-zinc-950 tracking-tight leading-tight mt-0.5">
              Malaysia Holiday Packages
            </h2>
            <p className="text-[11px] font-medium text-zinc-500 mt-0.5 truncate">
              Guided itineraries &amp; transfers included
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/search', { category: 'Packages' })}
            className="text-xs font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-0.5 cursor-pointer shrink-0 py-1"
          >
            <span>View All</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {selectedQuickCategory !== 'ALL' && (
          <div className="mx-3.5 mb-3 px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between text-xs font-bold text-amber-950">
            <span>
              Filtered: {quickCategoryOptions.find((c) => c.id === selectedQuickCategory)?.label}
            </span>
            <button
              type="button"
              onClick={() => setSelectedQuickCategory('ALL')}
              className="text-amber-800 underline cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        {selectedQuickCategory === 'transfers' && _transport.length > 0 && (
          <div className="mx-3.5 mb-4 p-3 bg-blue-50/70 border border-blue-200 rounded-2xl space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-zinc-950 flex items-center gap-1.5">
                <Car className="w-3.5 h-3.5 text-blue-700" />
                Private Chauffeur Transfers
              </span>
              <button
                type="button"
                onClick={() => onNavigate('/transport')}
                className="text-[11px] font-bold text-blue-700 cursor-pointer"
              >
                View All
              </button>
            </div>
            <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-0.5">
              {_transport.slice(0, 4).map((tr) => (
                <div
                  key={tr.id}
                  onClick={() => onNavigate('/package', { id: tr.id })}
                  className="w-[210px] shrink-0 bg-white border border-zinc-200 rounded-xl p-2.5 cursor-pointer"
                >
                  <div className="text-[11px] font-bold text-zinc-900 line-clamp-2">{tr.name}</div>
                  <div className="text-xs font-extrabold text-blue-700 mt-1.5 tabular-nums">
                    {formatPrice(Number(tr.car) || 0)} <span className="text-[10px] font-normal text-zinc-500">/ car</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex gap-3 overflow-x-auto overscroll-x-contain snap-x snap-mandatory px-3.5 pb-1 no-scrollbar">
          {filteredPackages.map((pkg) => (
            <div
              key={pkg.id}
              className="w-[264px] shrink-0 snap-start bg-zinc-50/70 hover:bg-white border border-zinc-200 hover:border-emerald-600 rounded-2xl overflow-hidden flex flex-col justify-between transition-colors shadow-2xs"
            >
              <div
                className="cursor-pointer"
                onClick={() => onNavigate('/package', { id: pkg.id })}
              >
                <CardPhotoCarousel
                  primaryImage={pkg.image}
                  mediaUrls={pkg.mediaUrls}
                  imageMap={imageMap}
                  fallbackKey="langkawi"
                  alt={pkg.title}
                  className="h-32 bg-zinc-100"
                  accentColorClass="text-emerald-300"
                  counterPositionClass="bottom-7 right-2"
                >
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent pointer-events-none" />
                  {pkg.trending && (
                    <div className="absolute top-2 left-2 bg-amber-400 text-zinc-950 text-[9.5px] font-extrabold px-2 py-0.5 rounded-md inline-flex items-center gap-0.5">
                      <Flame className="w-2.5 h-2.5 shrink-0" />
                      Trending
                    </div>
                  )}
                  <div className="absolute top-2 right-2 bg-zinc-950/85 text-white text-[10px] font-bold px-2 py-0.5 rounded-md tabular-nums">
                    {pkg.duration_days}D/{pkg.duration_days - 1}N
                  </div>
                  <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[10px] text-white font-semibold pointer-events-none">
                    <span className="flex items-center gap-1 truncate">
                      <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span className="truncate">{pkg.destination}</span>
                    </span>
                    <span className="flex items-center gap-0.5 text-amber-300 shrink-0 ml-1 tabular-nums">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      {pkg.rating || 4.9}
                    </span>
                  </div>
                </CardPhotoCarousel>
              </div>

              <div className="p-3 bg-white flex-1 flex flex-col justify-between">
                <div>
                  <span className="text-[9.5px] font-bold uppercase tracking-wider text-amber-700 block mb-0.5">
                    Tour Package · {pkg.duration_days} Days
                  </span>
                  <h4
                    onClick={() => onNavigate('/package', { id: pkg.id })}
                    className="text-xs font-bold text-zinc-900 leading-snug line-clamp-2 hover:text-emerald-700 cursor-pointer"
                  >
                    {pkg.title}
                  </h4>
                </div>

                <div className="pt-2.5 mt-2.5 border-t border-zinc-100 flex flex-col gap-2">
                  <div className="tabular-nums min-w-0 flex items-baseline justify-between gap-2">
                    <div className="text-sm font-extrabold text-zinc-950 leading-tight truncate">
                      {formatPrice(getStartingCatalogPriceMyr(pkg, 'packages'))}
                      <span className="text-[10px] font-normal text-zinc-500"> /pax</span>
                    </div>
                    <span className="text-[10px] text-zinc-400 line-through leading-none shrink-0">
                      {formatPrice(Number(pkg.original_price) || Math.round(getStartingCatalogPriceMyr(pkg, 'packages') * 1.25))}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setQuickViewPackage(pkg)}
                      className="border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-800 px-2 py-1.5 rounded-lg text-[10.5px] font-bold cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap"
                    >
                      <Eye className="w-3 h-3 text-emerald-700 shrink-0" />
                      <span>Quick View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/package', { id: pkg.id })}
                      className="bg-emerald-700 hover:bg-emerald-800 text-white px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer text-center whitespace-nowrap"
                    >
                      Select
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* =====================================================================
          SECTION D: ONGOING PACKAGE CAMPAIGNS & POSTERS
      ===================================================================== */}
      {packagePostersList.length > 0 && (
        <section id={HOME_SECTIONS.posters} className="scroll-mt-16 pt-7 pb-6 bg-zinc-50 border-b border-zinc-200">
          <div className="px-3.5 mb-4 pb-3 border-b border-zinc-200 flex items-end justify-between gap-2">
            <div>
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-rose-700 mb-0.5">
                Featured Deals
              </p>
              <h2 className="text-lg font-black text-zinc-950 tracking-tight leading-tight">
                Ongoing Package Posters
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/search', { category: 'Packages' })}
              className="text-xs font-bold text-emerald-700 flex items-center gap-0.5 cursor-pointer py-1 shrink-0"
            >
              <span>All Tours</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex gap-3 overflow-x-auto overscroll-x-contain snap-x snap-mandatory px-3.5 pb-1 no-scrollbar">
            {packagePostersList.map((poster) => {
              const linkedPkg = packages.find((p) => p.id === poster.linkedPackageId);
              return (
                <div
                  key={poster.id}
                  onClick={() => {
                    if (linkedPkg) {
                      setActivePackageModal(linkedPkg);
                    } else {
                      onNavigate('/search', { query: poster.destination });
                    }
                  }}
                  className="w-[260px] h-44 shrink-0 snap-start rounded-2xl overflow-hidden relative bg-zinc-900 border border-zinc-200 shadow-xs cursor-pointer group"
                >
                  <img
                    src={resolveImage(poster.imageUrl, 'langkawi')}
                    alt={poster.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    referrerPolicy="no-referrer"
                    onError={(e) =>
                      handleSmartPhotoError(e.currentTarget, poster.imageUrl, imageMap.langkawi || imageMap.kl)
                    }
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/95 via-zinc-950/35 to-black/25 p-3.5 flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2">
                      <span className="bg-amber-400 text-zinc-950 text-[9.5px] font-black px-2 py-0.5 rounded-md tracking-wide uppercase">
                        {poster.badge}
                      </span>
                      {poster.tag && (
                        <span className="bg-black/65 text-white text-[10px] font-bold px-2 py-0.5 rounded-md">
                          {poster.tag}
                        </span>
                      )}
                    </div>
                    <div>
                      <h3 className="text-sm font-extrabold text-white leading-snug line-clamp-1">
                        {poster.title}
                      </h3>
                      <p className="text-[10.5px] text-zinc-200 line-clamp-1 mt-0.5">
                        {poster.subtitle}
                      </p>
                      <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-white/15 text-[11px]">
                        <span className="font-bold text-amber-300 tabular-nums">{poster.priceLabel}</span>
                        <span className="text-white/90 font-semibold flex items-center gap-0.5">
                          <span>View Poster</span>
                          <ArrowRight className="w-3 h-3" />
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* =====================================================================
          SECTION E: OFFICIAL PARTNERS, OTAs & AIRLINE NETWORK LOGOS
      ===================================================================== */}
      <PartnerAllianceSection
        settings={globalSettings}
        onNavigate={onNavigate}
        variant="mobile"
        logoContainer={{ size: 'sm', bordered: false }}
      />

      {/* =====================================================================
          SECTION F: REAL TRAVELERS & MALAYSIA GALLERY (BELOW PARTNER LOGOS)
      ===================================================================== */}
      <section id={HOME_SECTIONS.gallery} className="scroll-mt-16 px-3.5 pt-7 pb-6 bg-white border-b border-zinc-200 space-y-6">
        <div>
          <div className="mb-3.5 pb-3 border-b border-zinc-200 flex items-end justify-between gap-2">
            <div>
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-700 mb-0.5">
                Traveler Moments
              </p>
              <h2 className="text-lg font-black text-zinc-950 tracking-tight leading-tight">
                Real Travelers &amp; Malaysia Gallery
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/search')}
              className="text-xs font-bold text-emerald-700 flex items-center gap-0.5 cursor-pointer py-1 shrink-0"
            >
              <span>Explore</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5 rounded-2xl overflow-hidden">
            {packages.slice(0, 6).map((pkg, idx) => (
              <button
                key={pkg.id}
                type="button"
                onClick={() => onNavigate('/package', { id: pkg.id })}
                className={`relative overflow-hidden bg-zinc-100 group cursor-pointer ${
                  idx === 0 ? 'col-span-2 row-span-2 h-44' : 'col-span-1 h-[85px]'
                }`}
              >
                <img
                  src={resolveImage(pkg.image, 'langkawi')}
                  alt={pkg.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  referrerPolicy="no-referrer"
                  onError={(e) =>
                    handleSmartPhotoError(e.currentTarget, pkg.image, imageMap.langkawi || imageMap.kl)
                  }
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent p-2 flex flex-col justify-end text-left">
                  <span className="text-[9.5px] font-bold text-amber-300 leading-none truncate">
                    {pkg.destination}
                  </span>
                  <span className={`font-extrabold text-white leading-tight line-clamp-1 ${idx === 0 ? 'text-xs mt-0.5' : 'text-[10px] mt-0.5'}`}>
                    {pkg.title}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 8. TRAVELER TRUST GUARANTEE */}
      <section className="px-3 pt-3 bg-white">
        <div className="bg-emerald-50/70 text-zinc-900 border border-emerald-200 rounded-2xl p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
            <Compass className="w-3.5 h-3.5" />
            <span>Why Book Direct with GFK Holidays</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[9.5px]">
            <div className="flex items-start gap-1">
              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0 mt-0.5" />
              <span className="text-zinc-700 font-medium">100% Malaysia Specialist</span>
            </div>
            <div className="flex items-start gap-1">
              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0 mt-0.5" />
              <span className="text-zinc-700 font-medium">Instant Gate QR Delivery</span>
            </div>
            <div className="flex items-start gap-1">
              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0 mt-0.5" />
              <span className="text-zinc-700 font-medium">Contracted Allotments</span>
            </div>
            <div className="flex items-start gap-1">
              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0 mt-0.5" />
              <span className="text-zinc-700 font-medium">24/7 Malaysian Concierge</span>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          INTERACTIVE BOTTOM SHEET 1: ATTRACTION TICKETS QUICK BOOKING & T&CS
          Gives the customer in 1-2 clicks:
          - Ticket categories (Malaysian MyKad, Intl, Child, Express)
          - Date & Slot picker
          - Terms & Conditions (T&C), cancellation, child policy, validity
          - 1-Click Instant Book Bar
      ===================================================================== */}
      {activeTicketModal && (
        <div className="fixed inset-0 z-[80] flex flex-col justify-end bg-black/80 backdrop-blur-xs animate-fade-in">
          <div
            className="w-full bg-zinc-900 border-t border-zinc-700 rounded-t-3xl max-h-[88vh] flex flex-col overflow-hidden text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-3.5 border-b border-zinc-800 flex items-start justify-between">
              <div className="flex-1 pr-3">
                <span className="inline-block bg-purple-500/20 text-purple-300 border border-purple-500/30 text-[9px] font-black px-2 py-0.5 rounded-full mb-1">
                  Instant QR E-Ticket
                </span>
                <h3 className="text-sm font-extrabold text-white leading-snug">
                  {activeTicketModal.name}
                </h3>
                <div className="flex items-center gap-2 text-[10px] text-zinc-400 mt-0.5">
                  <span className="flex items-center gap-0.5">
                    <MapPin className="w-3 h-3 text-emerald-400" />
                    {activeTicketModal.location}
                  </span>
                  <span>•</span>
                  <span className="text-amber-400 font-bold">★ {activeTicketModal.rating || 4.9}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTicketModal(null)}
                className="p-1.5 rounded-full bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Subtabs (Options & Booking vs Terms & Conditions) */}
            <div className="flex border-b border-zinc-800 px-3 bg-zinc-950/60">
              <button
                type="button"
                onClick={() => setTicketTab('options')}
                className={`py-2 px-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
                  ticketTab === 'options'
                    ? 'border-emerald-500 text-emerald-400'
                    : 'border-transparent text-zinc-400'
                }`}
              >
                1. Select Options &amp; Date
              </button>
              <button
                type="button"
                onClick={() => setTicketTab('terms')}
                className={`py-2 px-3 text-xs font-bold border-b-2 transition-all cursor-pointer flex items-center gap-1 ${
                  ticketTab === 'terms'
                    ? 'border-emerald-500 text-emerald-400'
                    : 'border-transparent text-zinc-400'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Terms &amp; Conditions (T&amp;C)</span>
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-3.5 overflow-y-auto space-y-3.5 flex-1 text-xs">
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
                      className="relative aspect-[16/10] max-h-[240px] w-full rounded-2xl overflow-hidden bg-zinc-950 border border-zinc-800 cursor-zoom-in"
                    >
                      <img
                        src={getOptimizedImageUrl(tkGallery[safeIdx], 900, 78)}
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
                      <span className="absolute bottom-2 right-2 px-2 py-1 rounded-md bg-zinc-950/75 text-white text-[10px] font-bold inline-flex items-center gap-1 tabular-nums">
                        <Maximize2 className="w-3 h-3 text-purple-300" />
                        {tkGallery.length > 1 ? `${safeIdx + 1} / ${tkGallery.length} · Full` : 'Full Photo'}
                      </span>
                    </div>
                    {tkGallery.length > 1 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                        {tkGallery.map((url, idx) => {
                          const p = parsePhotoPosition(url);
                          return (
                            <button
                              key={`${p.src}-${idx}`}
                              type="button"
                              onClick={() => setModalPhotoIdx(idx)}
                              className={`w-14 h-10 rounded-lg overflow-hidden shrink-0 border-2 cursor-pointer ${
                                safeIdx === idx ? 'border-emerald-500 opacity-100' : 'border-zinc-700 opacity-65 hover:opacity-100'
                              }`}
                            >
                              <img
                                src={getOptimizedImageUrl(url, 220, 70)}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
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
              {ticketTab === 'options' ? (
                <>
                  {/* Option 1: Choose Variant (Adult, Child, MyKad, Express) */}
                  <div>
                    <label className="block text-[11px] font-extrabold text-zinc-300 uppercase tracking-wider mb-1.5">
                      1. Select Ticket Variant / Category
                    </label>
                    <div className="space-y-1.5">
                      {(activeTicketModal.ticketCategories && activeTicketModal.ticketCategories.length > 0
                        ? activeTicketModal.ticketCategories
                        : [
                            { name: 'Standard Gate QR Pass', price: activeTicketModal.price, description: 'Direct turnstile barcode admission' }
                          ]
                      ).map((cat, idx) => (
                        <div
                          key={idx}
                          onClick={() => setTicketSelectedCategoryIdx(idx)}
                          className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                            ticketSelectedCategoryIdx === idx
                              ? 'bg-emerald-950/50 border-emerald-500 ring-1 ring-emerald-500'
                              : 'bg-zinc-800/70 border-zinc-700/80 hover:border-zinc-500'
                          }`}
                        >
                          <div className="flex-1 pr-2">
                            <div className="font-bold text-white text-xs">{cat.name}</div>
                            {cat.description && (
                              <div className="text-[10px] text-zinc-400 mt-0.5">{cat.description}</div>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-sm font-black text-emerald-400">
                              RM {cat.price}
                            </div>
                            <div className="text-[9px] text-zinc-400 font-medium">per ticket</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Option 2: Date Selector */}
                  <div>
                    <label className="block text-[11px] font-extrabold text-zinc-300 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-emerald-400" />
                      2. Visit Date
                    </label>
                    <div className="grid grid-cols-3 gap-1.5 mb-1.5">
                      {(() => {
                        const today = new Date();
                        const tomorrow = new Date();
                        tomorrow.setDate(tomorrow.getDate() + 1);
                        const dayAfter = new Date();
                        dayAfter.setDate(dayAfter.getDate() + 2);

                        const dates = [
                          { label: 'Today', val: today.toISOString().split('T')[0] },
                          { label: 'Tomorrow', val: tomorrow.toISOString().split('T')[0] },
                          { label: 'Day After', val: dayAfter.toISOString().split('T')[0] }
                        ];

                        return dates.map((d) => (
                          <button
                            key={d.val}
                            type="button"
                            onClick={() => setTicketDate(d.val)}
                            className={`py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                              ticketDate === d.val
                                ? 'bg-emerald-600 border-emerald-500 text-white'
                                : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                            }`}
                          >
                            {d.label}
                          </button>
                        ));
                      })()}
                    </div>
                    <input
                      type="date"
                      value={ticketDate}
                      onChange={(e) => setTicketDate(e.target.value)}
                      className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2 text-xs font-bold text-white outline-none focus:border-emerald-500"
                    />
                  </div>

                  {/* Option 3: Time Slot */}
                  <div>
                    <label className="block text-[11px] font-extrabold text-zinc-300 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-emerald-400" />
                      3. Entry Time Slot
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {['09:30 AM', '11:30 AM', '02:00 PM', '04:30 PM'].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setTicketSlot(s)}
                          className={`py-1.5 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                            ticketSlot === s
                              ? 'bg-purple-600 border-purple-500 text-white'
                              : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                          }`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Option 4: Pax Quantity */}
                  <div className="flex items-center justify-between p-2.5 bg-zinc-800/80 rounded-xl border border-zinc-700">
                    <div>
                      <span className="font-bold text-white text-xs block">Number of Tickets</span>
                      <span className="text-[10px] text-zinc-400">Ages 3+ (Turnstile admission)</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setTicketPax(Math.max(1, ticketPax - 1))}
                        className="w-8 h-8 rounded-lg bg-zinc-700 hover:bg-zinc-600 font-black text-white text-base flex items-center justify-center cursor-pointer"
                      >
                        -
                      </button>
                      <span className="font-black text-white text-sm w-5 text-center">{ticketPax}</span>
                      <button
                        type="button"
                        onClick={() => setTicketPax(ticketPax + 1)}
                        className="w-8 h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-black text-white text-base flex items-center justify-center cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* External Marketplace Options: Strictly Trending Attraction Tickets */}
                  {Boolean(activeTicketModal.marketplaceEnabled || activeTicketModal.trending) && (
                    <div className="p-2.5 bg-zinc-950/90 border border-zinc-800 rounded-xl space-y-1.5">
                      <span className="text-[10px] font-semibold text-zinc-400 block">
                        Trending on Marketplace (Attraction Tickets):
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        <a
                          href={
                            activeTicketModal.getyourguideUrl ||
                            `https://www.getyourguide.com/s/?q=${encodeURIComponent(`${activeTicketModal.name} Malaysia`)}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1.5 rounded-lg bg-orange-600 text-[10px] font-bold text-white inline-flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <span>GetYourGuide</span>
                          <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                        </a>
                        <a
                          href={
                            activeTicketModal.viatorUrl ||
                            `https://www.viator.com/searchResults/all?text=${encodeURIComponent(`${activeTicketModal.name} Malaysia`)}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-[#34E0A1] inline-flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <span>Viator</span>
                          <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                        </a>
                        <a
                          href={
                            activeTicketModal.tripadvisorUrl ||
                            `https://www.tripadvisor.com/Search?q=${encodeURIComponent(`${activeTicketModal.name} Malaysia`)}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-[#34E0A1] inline-flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <span>TripAdvisor</span>
                          <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                        </a>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                /* Terms & Conditions Tab */
                <div className="space-y-3">
                  <div className="p-3 bg-zinc-800/80 border border-zinc-700 rounded-xl space-y-1.5">
                    <div className="font-black text-white text-xs flex items-center gap-1.5 text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Official Terms &amp; Conditions (T&amp;C)</span>
                    </div>
                    <p className="text-[11px] text-zinc-300 leading-relaxed">
                      {activeTicketModal.termsAndConditions ||
                        'Instant QR Pass valid for 90 days from issuance. Direct gate turnstile entry. Non-refundable once scanned or redeemed at attraction gates.'}
                    </p>
                  </div>

                  {activeTicketModal.childPolicy && (
                    <div className="p-3 bg-zinc-800/80 border border-zinc-700 rounded-xl space-y-1">
                      <div className="font-bold text-white text-[11px] text-amber-300">
                        👶 Child &amp; Senior Policy
                      </div>
                      <p className="text-[11px] text-zinc-300 leading-relaxed">
                        {activeTicketModal.childPolicy}
                      </p>
                    </div>
                  )}

                  {activeTicketModal.instructions && (
                    <div className="p-3 bg-zinc-800/80 border border-zinc-700 rounded-xl space-y-1">
                      <div className="font-bold text-white text-[11px] text-cyan-300">
                        📍 Gate Redemption Instructions
                      </div>
                      <p className="text-[11px] text-zinc-300 leading-relaxed">
                        {activeTicketModal.instructions}
                      </p>
                    </div>
                  )}

                  <div className="p-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-[10px] text-zinc-400">
                    <strong>Timings:</strong> {activeTicketModal.timings || activeTicketModal.addInfo || 'Daily 09:00 AM - 08:00 PM'}
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Action Footer - 1-Click Instant Booking */}
            <div className="p-3.5 border-t border-zinc-800 bg-zinc-950 flex items-center justify-between gap-3 sticky bottom-0 z-30 shrink-0 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
              <div>
                <span className="text-[9px] text-zinc-400 block font-semibold">Total Price ({ticketPax} Passes)</span>
                <div className="text-base font-black text-white">
                  {formatPrice((Number(activeTicketModal.ticketCategories?.[ticketSelectedCategoryIdx]?.price ?? activeTicketModal.price) || 0) * ticketPax)}
                </div>
              </div>
              <button
                type="button"
                onClick={handleInstantBookTicket}
                className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs py-3 px-4 rounded-xl shadow-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Instant Book E-Ticket</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          INTERACTIVE BOTTOM SHEET 2: HOTELS & STAYS QUICK BOOKING & T&CS
          Gives the customer in 1-2 clicks:
          - Room Categories (Standard, Deluxe, Executive Suite)
          - Check-in & Check-out date selection
          - Terms & Stay Policies (T&C), check-in/out hours, cancellation
          - 1-Click Instant Room Reserve Bar
      ===================================================================== */}
      {activeHotelModal && (
        <div className="fixed inset-0 z-[80] flex flex-col justify-end bg-black/80 backdrop-blur-xs animate-fade-in">
          <div
            className="w-full bg-zinc-900 border-t border-zinc-700 rounded-t-3xl max-h-[88vh] flex flex-col overflow-hidden text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-3.5 border-b border-zinc-800 flex items-start justify-between">
              <div className="flex-1 pr-3">
                <span className="inline-block bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[9px] font-black px-2 py-0.5 rounded-full mb-1">
                  {activeHotelModal.cat || 'Direct Contracted Hotel'}
                </span>
                <h3 className="text-sm font-extrabold text-white leading-snug">
                  {activeHotelModal.name}
                </h3>
                <div className="flex items-center gap-2 text-[10px] text-zinc-400 mt-0.5">
                  <span className="flex items-center gap-0.5">
                    <MapPin className="w-3 h-3 text-emerald-400" />
                    {activeHotelModal.location}
                  </span>
                  <span>•</span>
                  <span className="text-amber-400 font-bold">★ {activeHotelModal.rating || 4.8}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveHotelModal(null)}
                className="p-1.5 rounded-full bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Subtabs */}
            <div className="flex border-b border-zinc-800 px-3 bg-zinc-950/60">
              <button
                type="button"
                onClick={() => setHotelTab('rooms')}
                className={`py-2 px-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
                  hotelTab === 'rooms'
                    ? 'border-emerald-500 text-emerald-400'
                    : 'border-transparent text-zinc-400'
                }`}
              >
                1. Room Categories &amp; Dates
              </button>
              <button
                type="button"
                onClick={() => setHotelTab('terms')}
                className={`py-2 px-3 text-xs font-bold border-b-2 transition-all cursor-pointer flex items-center gap-1 ${
                  hotelTab === 'terms'
                    ? 'border-emerald-500 text-emerald-400'
                    : 'border-transparent text-zinc-400'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Stay Policies &amp; T&amp;C</span>
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-3.5 overflow-y-auto space-y-3.5 flex-1 text-xs">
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
                      className="relative aspect-[16/10] max-h-[240px] w-full rounded-2xl overflow-hidden bg-zinc-950 border border-zinc-800 cursor-zoom-in"
                    >
                      <img
                        src={getOptimizedImageUrl(htGallery[safeIdx], 900, 78)}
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
                      <span className="absolute bottom-2 right-2 px-2 py-1 rounded-md bg-zinc-950/75 text-white text-[10px] font-bold inline-flex items-center gap-1 tabular-nums">
                        <Maximize2 className="w-3 h-3 text-emerald-300" />
                        {htGallery.length > 1 ? `${safeIdx + 1} / ${htGallery.length} · Full` : 'Full Photo'}
                      </span>
                    </div>
                    {htGallery.length > 1 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                        {htGallery.map((url, idx) => {
                          const p = parsePhotoPosition(url);
                          return (
                            <button
                              key={`${p.src}-${idx}`}
                              type="button"
                              onClick={() => setModalPhotoIdx(idx)}
                              className={`w-14 h-10 rounded-lg overflow-hidden shrink-0 border-2 cursor-pointer ${
                                safeIdx === idx ? 'border-emerald-500 opacity-100' : 'border-zinc-700 opacity-65 hover:opacity-100'
                              }`}
                            >
                              <img
                                src={getOptimizedImageUrl(url, 220, 70)}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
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
              {hotelTab === 'rooms' ? (
                <>
                  {/* Room Categories */}
                  <div>
                    <label className="block text-[11px] font-extrabold text-zinc-300 uppercase tracking-wider mb-1.5">
                      1. Select Room Category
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
                          onClick={() => setHotelSelectedRoomIdx(idx)}
                          className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                            hotelSelectedRoomIdx === idx
                              ? 'bg-emerald-950/50 border-emerald-500 ring-1 ring-emerald-500'
                              : 'bg-zinc-800/70 border-zinc-700/80 hover:border-zinc-500'
                          }`}
                        >
                          <div className="flex-1 pr-2">
                            <div className="font-bold text-white text-xs">{room.name}</div>
                            <div className="text-[10px] text-zinc-400 mt-0.5 flex items-center gap-2">
                              <span>Max {room.pax || 2} Guests</span>
                              <span>•</span>
                              <span className="text-emerald-400">Guaranteed Allotment</span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-sm font-black text-emerald-400">
                              RM {room.price}
                            </div>
                            <div className="text-[9px] text-zinc-400 font-medium">per night</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Dates & Duration */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-extrabold text-zinc-300 uppercase tracking-wider mb-1 flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-emerald-400" />
                        Check-in Date
                      </label>
                      <input
                        type="date"
                        value={hotelCheckIn}
                        onChange={(e) => setHotelCheckIn(e.target.value)}
                        className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-2.5 py-2 text-xs font-bold text-white outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-extrabold text-zinc-300 uppercase tracking-wider mb-1 flex items-center gap-1">
                        <Clock className="w-3 h-3 text-emerald-400" />
                        Stay Duration
                      </label>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setHotelNights(n)}
                            className={`flex-1 py-2 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                              hotelNights === n
                                ? 'bg-emerald-600 border-emerald-500 text-white'
                                : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                            }`}
                          >
                            {n}N
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Guests Counter */}
                  <div className="flex items-center justify-between p-2.5 bg-zinc-800/80 rounded-xl border border-zinc-700">
                    <div>
                      <span className="font-bold text-white text-xs block">Number of Guests</span>
                      <span className="text-[10px] text-zinc-400">Adults and children</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setHotelGuests(Math.max(1, hotelGuests - 1))}
                        className="w-8 h-8 rounded-lg bg-zinc-700 hover:bg-zinc-600 font-black text-white text-base flex items-center justify-center cursor-pointer"
                      >
                        -
                      </button>
                      <span className="font-black text-white text-sm w-5 text-center">{hotelGuests}</span>
                      <button
                        type="button"
                        onClick={() => setHotelGuests(hotelGuests + 1)}
                        className="w-8 h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-black text-white text-base flex items-center justify-center cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* Amenities Highlights */}
                  <div className="p-2.5 bg-zinc-950 border border-zinc-800 rounded-xl">
                    <span className="text-[10px] font-extrabold text-zinc-400 uppercase tracking-wider block mb-1">
                      Included Hotel Amenities
                    </span>
                    <div className="grid grid-cols-2 gap-1 text-[10px] text-zinc-300">
                      <div className="flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>High-Speed WiFi</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Outdoor Swimming Pool</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Fitness Gymnasium</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>24/7 Front Concierge</span>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                /* Hotel Policies & T&C */
                <div className="space-y-3">
                  <div className="p-3 bg-zinc-800/80 border border-zinc-700 rounded-xl space-y-1.5">
                    <div className="font-black text-white text-xs flex items-center gap-1.5 text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Contract Terms &amp; Conditions (T&amp;C)</span>
                    </div>
                    <p className="text-[11px] text-zinc-300 leading-relaxed">
                      {activeHotelModal.termsAndConditions ||
                        'Room availability verified BEFORE payment (RM 0 upfront inquiry). Strict No-Cancellation Policy once paid. Malaysian Tourism Tax of RM10 per room per night applies to non-Malaysian passport holders payable at check-in.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[10px]">
                    <div className="p-2.5 bg-zinc-800/80 border border-zinc-700 rounded-xl">
                      <span className="font-bold text-zinc-400 block">Check-in Hours</span>
                      <span className="font-extrabold text-white text-xs mt-0.5 block">From 3:00 PM</span>
                    </div>
                    <div className="p-2.5 bg-zinc-800/80 border border-zinc-700 rounded-xl">
                      <span className="font-bold text-zinc-400 block">Check-out Hours</span>
                      <span className="font-extrabold text-white text-xs mt-0.5 block">Until 12:00 PM</span>
                    </div>
                  </div>

                  {activeHotelModal.childPolicy && (
                    <div className="p-3 bg-zinc-800/80 border border-zinc-700 rounded-xl space-y-1">
                      <div className="font-bold text-white text-[11px] text-amber-300">
                        👶 Child &amp; Extra Bed Policy
                      </div>
                      <p className="text-[11px] text-zinc-300 leading-relaxed">
                        {activeHotelModal.childPolicy}
                      </p>
                    </div>
                  )}

                  {activeHotelModal.instructions && (
                    <div className="p-3 bg-zinc-800/80 border border-zinc-700 rounded-xl space-y-1">
                      <div className="font-bold text-white text-[11px] text-cyan-300">
                        🏨 Important Stay Notes
                      </div>
                      <p className="text-[11px] text-zinc-300 leading-relaxed">
                        {activeHotelModal.instructions}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sticky Action Footer - Check Room Availability First */}
            <div className="p-3.5 border-t border-zinc-800 bg-zinc-950 flex flex-wrap items-center justify-between gap-3 sticky bottom-0 z-30 shrink-0 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
              <div className="min-w-0">
                <span className="text-[9px] text-zinc-400 block font-semibold">Estimated Total ({hotelNights} Nights)</span>
                <div className="text-base font-black text-white tabular-nums">
                  {formatPrice((Number(activeHotelModal.roomCategories?.[hotelSelectedRoomIdx]?.price ?? activeHotelModal.price) || 0) * hotelNights)}
                </div>
                <span className="text-[9px] text-emerald-400 font-semibold block">
                  Pay online after hotel confirms
                </span>
              </div>
              <button
                type="button"
                onClick={handleInstantBookHotel}
                className="flex-1 min-w-[175px] bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs py-3 px-4 rounded-xl shadow-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Check Room Availability</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          INTERACTIVE BOTTOM SHEET 3: HOLIDAYS & PACKAGES QUICK MODAL
          Gives the customer in 1-2 clicks:
          - Day-by-Day Itinerary Summary (Day 1, 2, 3...)
          - Inclusions & Highlights
          - Departure Dates & Travelers
          - Terms & Conditions (T&C), cancellation, child policy
          - 1-Click Instant Package Booking Bar
      ===================================================================== */}
      {activePackageModal && (
        <div className="fixed inset-0 z-[80] flex flex-col justify-end bg-black/80 backdrop-blur-xs animate-fade-in">
          <div
            className="w-full bg-zinc-900 border-t border-zinc-700 rounded-t-3xl max-h-[88vh] flex flex-col overflow-hidden text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-3.5 border-b border-zinc-800 flex items-start justify-between">
              <div className="flex-1 pr-3">
                <span className="inline-block bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[9px] font-black px-2 py-0.5 rounded-full mb-1">
                  {activePackageModal.duration_days}D/{activePackageModal.duration_days - 1}N Guided Tour
                </span>
                <h3 className="text-sm font-extrabold text-white leading-snug">
                  {activePackageModal.title}
                </h3>
                <div className="flex items-center gap-2 text-[10px] text-zinc-400 mt-0.5">
                  <span className="flex items-center gap-0.5">
                    <MapPin className="w-3 h-3 text-emerald-400" />
                    {activePackageModal.destination}
                  </span>
                  <span>•</span>
                  <span className="text-amber-400 font-bold">★ {activePackageModal.rating || 4.9}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActivePackageModal(null)}
                className="p-1.5 rounded-full bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Subtabs */}
            <div className="flex border-b border-zinc-800 px-3 bg-zinc-950/60">
              <button
                type="button"
                onClick={() => setPackageTab('itinerary')}
                className={`py-2 px-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
                  packageTab === 'itinerary'
                    ? 'border-emerald-500 text-emerald-400'
                    : 'border-transparent text-zinc-400'
                }`}
              >
                1. Itinerary &amp; Dates
              </button>
              <button
                type="button"
                onClick={() => setPackageTab('terms')}
                className={`py-2 px-3 text-xs font-bold border-b-2 transition-all cursor-pointer flex items-center gap-1 ${
                  packageTab === 'terms'
                    ? 'border-emerald-500 text-emerald-400'
                    : 'border-transparent text-zinc-400'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Inclusions &amp; T&amp;C</span>
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-3.5 overflow-y-auto space-y-3.5 flex-1 text-xs">
              {(() => {
                const pkgGallery = resolveCatalogGallery(activePackageModal.image, activePackageModal.mediaUrls, imageMap, 'langkawi');
                const safeIdx = Math.min(modalPhotoIdx, Math.max(0, pkgGallery.length - 1));
                const activeParsed = parsePhotoPosition(pkgGallery[safeIdx]);
                return (
                  <div className="space-y-2">
                    <div
                      onClick={() =>
                        setLightboxState({
                          images: pkgGallery,
                          index: safeIdx,
                          title: activePackageModal.title,
                          fallbackUrl: imageMap.langkawi
                        })
                      }
                      className="relative aspect-[16/10] max-h-[240px] w-full rounded-2xl overflow-hidden bg-zinc-950 border border-zinc-800 cursor-zoom-in"
                    >
                      <img
                        src={getOptimizedImageUrl(pkgGallery[safeIdx], 900, 78)}
                        alt={activePackageModal.title}
                        decoding="async"
                        referrerPolicy="no-referrer"
                        style={{ objectPosition: activeParsed.objectPosition }}
                        onError={(e) =>
                          handleSmartPhotoError(
                            e.currentTarget,
                            pkgGallery[safeIdx],
                            pkgGallery.find((_, i) => i !== safeIdx) || imageMap.langkawi || imageMap.kl
                          )
                        }
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-2 right-2 px-2 py-1 rounded-md bg-zinc-950/75 text-white text-[10px] font-bold inline-flex items-center gap-1 tabular-nums">
                        <Maximize2 className="w-3 h-3 text-amber-300" />
                        {pkgGallery.length > 1 ? `${safeIdx + 1} / ${pkgGallery.length} · Full` : 'Full Photo'}
                      </span>
                    </div>
                    {pkgGallery.length > 1 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                        {pkgGallery.map((url, idx) => {
                          const p = parsePhotoPosition(url);
                          return (
                            <button
                              key={`${p.src}-${idx}`}
                              type="button"
                              onClick={() => setModalPhotoIdx(idx)}
                              className={`w-14 h-10 rounded-lg overflow-hidden shrink-0 border-2 cursor-pointer ${
                                safeIdx === idx ? 'border-emerald-500 opacity-100' : 'border-zinc-700 opacity-65 hover:opacity-100'
                              }`}
                            >
                              <img
                                src={getOptimizedImageUrl(url, 220, 70)}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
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
              {packageTab === 'itinerary' ? (
                <>
                  {/* Date & Travelers selector */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-extrabold text-zinc-300 uppercase tracking-wider mb-1 flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-emerald-400" />
                        Departure Date
                      </label>
                      <input
                        type="date"
                        value={packageDate}
                        onChange={(e) => setPackageDate(e.target.value)}
                        className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-2.5 py-2 text-xs font-bold text-white outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-extrabold text-zinc-300 uppercase tracking-wider mb-1 flex items-center gap-1">
                        <Users className="w-3 h-3 text-emerald-400" />
                        Travelers Count
                      </label>
                      <div className="flex items-center justify-between bg-zinc-800 border border-zinc-700 rounded-xl px-2 py-1">
                        <button
                          type="button"
                          onClick={() => setPackagePax(Math.max(1, packagePax - 1))}
                          className="w-6 h-6 rounded bg-zinc-700 font-black text-white"
                        >
                          -
                        </button>
                        <span className="font-black text-white text-xs">{packagePax} Pax</span>
                        <button
                          type="button"
                          onClick={() => setPackagePax(packagePax + 1)}
                          className="w-6 h-6 rounded bg-emerald-600 font-black text-white"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Day-by-Day Itinerary breakdown */}
                  <div>
                    <label className="block text-[11px] font-extrabold text-zinc-300 uppercase tracking-wider mb-2">
                      Day-by-Day Itinerary Breakdown
                    </label>
                    <div className="space-y-2">
                      {(activePackageModal.itinerary && activePackageModal.itinerary.length > 0
                        ? activePackageModal.itinerary
                        : [
                            { day: 1, title: 'Arrival & Welcome Dinner', activities: 'Airport pickup and check-in to accommodation with evening welcome dining.' },
                            { day: 2, title: 'Guided Sightseeing & Highlights', activities: 'Full day exploring key attractions, cultural landmarks, and local dining trails.' },
                            { day: 3, title: 'Leisure & Departure Transfer', activities: 'Morning free leisure for shopping, followed by comfortable airport transfer.' }
                          ]
                      ).map((item, idx) => (
                        <div key={idx} className="p-2.5 bg-zinc-800/80 border border-zinc-700 rounded-xl space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-amber-500 text-zinc-950 font-black text-[10px] flex items-center justify-center shrink-0">
                              {item.day || idx + 1}
                            </span>
                            <h5 className="font-extrabold text-white text-xs">{item.title}</h5>
                          </div>
                          <p className="text-[10.5px] text-zinc-300 pl-7 leading-relaxed">
                            {item.activities}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                /* Inclusions & Terms & Conditions */
                <div className="space-y-3">
                  <div className="p-3 bg-zinc-800/80 border border-zinc-700 rounded-xl space-y-1.5">
                    <div className="font-black text-white text-xs flex items-center gap-1.5 text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Package Terms &amp; Conditions (T&amp;C)</span>
                    </div>
                    <p className="text-[11px] text-zinc-300 leading-relaxed">
                      {activePackageModal.termsAndConditions ||
                        'Includes twin-sharing accommodation, all stated excursions, and private airport transfers. Strict No-Cancellation Policy once paid (30% package deposit or 100% full payment accepted).'}
                    </p>
                  </div>

                  <div className="p-3 bg-zinc-800/80 border border-zinc-700 rounded-xl space-y-1.5">
                    <div className="font-bold text-white text-xs text-amber-300">
                      ✨ Key Inclusions &amp; Services
                    </div>
                    <p className="text-[11px] text-zinc-300 leading-relaxed">
                      {activePackageModal.importantInfo ||
                        activePackageModal.instructions ||
                        'Includes airport roundtrip transfers, daily breakfast buffet, licensed English-speaking guide, and entry passes.'}
                    </p>
                  </div>

                  {activePackageModal.childPolicy && (
                    <div className="p-3 bg-zinc-800/80 border border-zinc-700 rounded-xl space-y-1">
                      <div className="font-bold text-white text-[11px] text-cyan-300">
                        👶 Child &amp; Family Discount Policy
                      </div>
                      <p className="text-[11px] text-zinc-300 leading-relaxed">
                        {activePackageModal.childPolicy}
                      </p>
                    </div>
                  )}

                </div>
              )}
            </div>

            {/* Sticky Action Footer - 1-Click Instant Package Booking */}
            <div className="p-3.5 border-t border-zinc-800 bg-zinc-950 flex items-center justify-between gap-3 sticky bottom-0 z-30 shrink-0 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
              <div>
                <span className="text-[9px] text-zinc-400 block font-semibold">Total ({packagePax} Travelers)</span>
                <div className="text-base font-black text-white">
                  {formatPrice((Number(activePackageModal.base_price) || 0) * packagePax)}
                </div>
              </div>
              <button
                type="button"
                onClick={handleInstantBookPackage}
                className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs py-3 px-4 rounded-xl shadow-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Book This Package Now</span>
                <ArrowRight className="w-4 h-4" />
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
        displayPrice={quickViewPackage ? Number(quickViewPackage.base_price) || 0 : 0}
        originalPrice={quickViewPackage?.original_price}
        formatPrice={formatPrice}
        onClose={() => setQuickViewPackage(null)}
        onSelectBook={(p) => setActivePackageModal(p)}
        onViewFullDetails={(p) => onNavigate('/package', { id: p.id })}
      />

      {lightboxState && (
        <PhotoLightboxModal
          images={lightboxState.images}
          initialIndex={lightboxState.index}
          title={lightboxState.title}
          fallbackUrl={lightboxState.fallbackUrl}
          onClose={() => setLightboxState(null)}
        />
      )}
    </div>
  );
}

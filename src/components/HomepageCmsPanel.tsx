import React, { useState, useEffect, useRef } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import {
  getAdminFirebaseFirestore,
  getFirebaseFirestore,
  getActiveFirebaseConfig,
  isUsingCustomFirebaseConfig,
  saveCustomFirebaseConfig,
  clearCustomFirebaseConfig,
  testFirebaseConnection,
  isFirebaseWriteQuotaExceeded,
  getFirebaseConsoleDatabaseUrl,
  getFirebaseConsoleStorageUrl,
  getFirebaseConsoleStorageRulesUrl,
  FirebaseConnectionCheckResult
} from '../lib/firebase';
import {
  CustomerMediaItem,
  SocialMediaChannel,
  OtaPartner,
  PartnerLogoItem,
  AvailableFlight,
  PackagePoster,
  DestinationSpotlight,
  GlobalSettings
} from '../types';
import {
  DEFAULT_CUSTOMER_MEDIA,
  DEFAULT_SOCIAL_CHANNELS,
  DEFAULT_OTA_PARTNERS,
  DEFAULT_HOTEL_PARTNER_LOGOS,
  DEFAULT_FLIGHT_PARTNER_LOGOS,
  DEFAULT_AVAILABLE_FLIGHTS,
  DEFAULT_PACKAGE_POSTERS,
  DEFAULT_DESTINATION_SPOTLIGHTS,
  DEFAULT_SEO_KEYWORDS,
  DEFAULT_GLOBAL_SETTINGS
} from '../data';
import {
  Check,
  Plus,
  Trash2,
  Upload,
  RotateCcw,
  Video,
  Camera,
  Share2,
  Award,
  Globe,
  Info,
  Plane,
  Image as ImageIcon,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Sliders,
  Tag,
  MapPin,
  ArrowUp,
  ArrowDown,
  Crop,
  GripVertical,
  Sparkles,
  Mic
} from 'lucide-react';
import LogoQuickUploader from './LogoQuickUploader';
import VideoUploaderWithProgress from './VideoUploaderWithProgress';
import PhotoCropPositionModal from './PhotoCropPositionModal';
import {
  getVideoSourceMode,
  getUploadedServerVideoUrl,
  isUploadedVideoUrl,
  isUniversalHttpVideoUrl,
  ensureUploadedVideoSyncedToServer,
  DEFAULT_SCENIC_HERO_VIDEO
} from '../lib/videoStorage';
import {
  uploadCmsPhoto,
  uploadCatalogPhoto,
  parsePhotoPosition,
  resolveCatalogPhoto
} from '../lib/photoStorage';
import { IMAGE_MAP } from '../data';

type CmsSubTabId =
  | 'logo_brand'
  | 'hero_video'
  | 'hero_copy'
  | 'smart_search'
  | 'destinations'
  | 'partner_marquee'
  | 'customer_media'
  | 'social_media'
  | 'seo'
  | 'flights_cms'
  | 'posters_cms'
  | 'marketplace_cms';

interface HomepageCmsPanelProps {
  settings: any[];
  onUpdateSettings?: (newSettings: any[]) => Promise<void> | void;
  setSettings?: (newSettings: any[]) => Promise<void> | void;
  showToast: (msg: string) => void;
  onSwitchTab?: (tabId: string) => void;
  sectionGroup?: 'logo_hero' | 'highlights_media' | 'seo' | 'ota_marketplaces';
}

export default function HomepageCmsPanel({
  settings,
  onUpdateSettings,
  setSettings,
  showToast,
  onSwitchTab,
  sectionGroup
}: HomepageCmsPanelProps) {
  const getSafeActiveLogo = (rawUrl?: string): string => {
    if (
      rawUrl &&
      rawUrl !== 'https://iili.io/ChVw1zF.png' &&
      rawUrl !== '/android-chrome-512x512.png'
    ) {
      return rawUrl;
    }
    return DEFAULT_GLOBAL_SETTINGS.logoUrl || '/gfk-custom-logo.webp';
  };

  const getSafeHeroVideo = (rawUrl?: string, sourceOverride?: 'upload' | 'url'): string => {
    const activeSource = sourceOverride || getVideoSourceMode();
    if (activeSource === 'upload') {
      if (
        rawUrl &&
        (isUploadedVideoUrl(rawUrl) || isUniversalHttpVideoUrl(rawUrl)) &&
        !rawUrl.startsWith('blob:')
      ) {
        return rawUrl;
      }
      const serverVid = getUploadedServerVideoUrl();
      if (serverVid && !serverVid.startsWith('blob:')) return serverVid;
      return DEFAULT_SCENIC_HERO_VIDEO;
    }
    if (rawUrl && !rawUrl.includes('viddler.com') && !rawUrl.startsWith('blob:')) {
      return rawUrl;
    }
    return DEFAULT_SCENIC_HERO_VIDEO;
  };

  const getSafeFeaturedVideo = (rawUrl?: string, sourceOverride?: 'upload' | 'url'): string => {
    return getSafeHeroVideo(rawUrl, sourceOverride);
  };

  const existingGlobal = settings?.find((s: any) => s.id === 'global') || {};

  const buildMergedSettings = (g: any): GlobalSettings => ({
    ...DEFAULT_GLOBAL_SETTINGS,
    ...g,
    id: 'global',
    logoUrl: getSafeActiveLogo(g?.logoUrl),
    showBrandText: g?.showBrandText !== undefined ? Boolean(g.showBrandText) : true,
    logoHeight: g?.logoHeight !== undefined ? Number(g.logoHeight) : 54,
    logoFit: g?.logoFit || 'edge-to-edge',
    logoAlign: g?.logoAlign || 'left',
    heroVideoUrl: getSafeHeroVideo(g?.heroVideoUrl, g?.heroVideoSource),
    featuredVideoEmbedUrl: getSafeFeaturedVideo(g?.featuredVideoEmbedUrl, g?.heroVideoSource),
    customerMedia: Array.isArray(g?.customerMedia)
      ? g.customerMedia
      : DEFAULT_CUSTOMER_MEDIA,
    socialChannels: Array.isArray(g?.socialChannels)
      ? g.socialChannels
      : DEFAULT_SOCIAL_CHANNELS,
    otaPartners: Array.isArray(g?.otaPartners)
      ? g.otaPartners
      : DEFAULT_OTA_PARTNERS,
    hotelPartnerLogos: Array.isArray(g?.hotelPartnerLogos)
      ? g.hotelPartnerLogos
      : DEFAULT_HOTEL_PARTNER_LOGOS,
    flightPartnerLogos: Array.isArray(g?.flightPartnerLogos)
      ? g.flightPartnerLogos
      : DEFAULT_FLIGHT_PARTNER_LOGOS,
    availableFlights: Array.isArray(g?.availableFlights)
      ? g.availableFlights
      : DEFAULT_AVAILABLE_FLIGHTS,
    packagePosters: Array.isArray(g?.packagePosters)
      ? g.packagePosters
      : DEFAULT_PACKAGE_POSTERS,
    destinationSpotlights:
      Array.isArray(g?.destinationSpotlights) && g.destinationSpotlights.length > 0
        ? g.destinationSpotlights
        : DEFAULT_DESTINATION_SPOTLIGHTS
  });

  const [formState, setFormState] = useState<GlobalSettings>(() =>
    buildMergedSettings(existingGlobal)
  );
  const formStateRef = useRef<GlobalSettings>(formState);
  useEffect(() => {
    formStateRef.current = formState;
  }, [formState]);

  const defaultTabForGroup = (group?: HomepageCmsPanelProps['sectionGroup']): CmsSubTabId => {
    if (group === 'highlights_media') return 'destinations';
    if (group === 'seo') return 'seo';
    if (group === 'ota_marketplaces') return 'marketplace_cms';
    return 'logo_brand';
  };

  const [activeSubTab, setActiveSubTab] = useState<CmsSubTabId>(() =>
    defaultTabForGroup(sectionGroup)
  );

  useEffect(() => {
    if (sectionGroup) {
      setActiveSubTab(defaultTabForGroup(sectionGroup));
    }
  }, [sectionGroup]);

  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'saved' | 'quota_warning' | 'error'>('saved');
  const [lastSavedTime, setLastSavedTime] = useState<string>('Synced with Firebase');
  const [syncErrorMsg, setSyncErrorMsg] = useState<string | null>(null);
  const [showFirebaseConfigDrawer, setShowFirebaseConfigDrawer] = useState<boolean>(false);
  const [customFirebaseInput, setCustomFirebaseInput] = useState<string>('');
  const [firebaseTestResult, setFirebaseTestResult] = useState<FirebaseConnectionCheckResult | null>(null);
  const [isTestingFirebase, setIsTestingFirebase] = useState<boolean>(false);
  const isLocalSavingRef = useRef(false);
  const debounceTimerRef = useRef<any>(null);

  useEffect(() => {
    let mounted = true;
    // Automatically ensure any video stored in this browser's IndexedDB is uploaded in 4MB chunks to the server & synced to Firestore
    ensureUploadedVideoSyncedToServer('hero_background_video', formStateRef.current.heroVideoFileName);

    // Automatically verify live Firebase read AND write status on mount so we never show a false green "Connected" badge
    testFirebaseConnection().then((res) => {
      if (!mounted) return;
      setFirebaseTestResult(res);
      if (res.quotaExceeded) {
        setSyncStatus('quota_warning');
        setSyncErrorMsg(res.message);
      } else if (res.writeOk) {
        setSyncStatus('saved');
        setSyncErrorMsg(null);
      } else if (!res.readOk) {
        setSyncStatus('error');
        setSyncErrorMsg(res.message);
      }
    });

    const handleFirebaseStatus = (e: any) => {
      const detail = e.detail;
      if (!detail) return;
      if (detail.status === 'quota_exceeded') {
        setSyncStatus('quota_warning');
        setSyncErrorMsg(detail.message || 'Firebase free-tier daily write quota reached (429)');
      } else if (detail.status === 'synced') {
        setSyncStatus('saved');
        setSyncErrorMsg(null);
      } else if (detail.status === 'connected' && !isFirebaseWriteQuotaExceeded()) {
        setSyncStatus('saved');
        setSyncErrorMsg(null);
      } else if (detail.status === 'error') {
        setSyncStatus('error');
        setSyncErrorMsg(detail.message || 'Connection error');
      }
    };
    window.addEventListener('gfk-firebase-status', handleFirebaseStatus);
    return () => {
      mounted = false;
      window.removeEventListener('gfk-firebase-status', handleFirebaseStatus);
    };
  }, []);

  // Sync when settings prop updates from Firestore initially or externally
  useEffect(() => {
    if (isLocalSavingRef.current) return;
    const g = settings?.find((s: any) => s.id === 'global');
    if (g) {
      const next = buildMergedSettings(g);
      if (JSON.stringify(next) !== JSON.stringify(formStateRef.current)) {
        setFormState(next);
        formStateRef.current = next;
      }
    }
  }, [settings]);

  // Core function that saves immediately to Firebase Firestore
  const saveToFirebase = async (
    customOverride?: Partial<GlobalSettings>,
    toastMessage?: string
  ) => {
    const isLogoUpdate = Boolean(
      customOverride?.logoUrl ||
      customOverride?.logoScale !== undefined ||
      customOverride?.logoPadding !== undefined ||
      customOverride?.logoRounded ||
      customOverride?.logoHeight !== undefined ||
      customOverride?.logoFit !== undefined
    );

    const safeLogo =
      customOverride?.logoUrl ||
      getSafeActiveLogo(formStateRef.current.logoUrl);

    const effectiveVideoSource =
      customOverride?.heroVideoSource ||
      formStateRef.current.heroVideoSource ||
      getVideoSourceMode();

    const effectiveFileName =
      customOverride?.heroVideoFileName !== undefined
        ? customOverride.heroVideoFileName
        : formStateRef.current.heroVideoFileName;

    const candidateHero =
      customOverride?.heroVideoUrl ||
      getSafeHeroVideo(formStateRef.current.heroVideoUrl, effectiveVideoSource);

    let safeHeroVideo = candidateHero || DEFAULT_SCENIC_HERO_VIDEO;
    if (effectiveVideoSource === 'upload') {
      if (
        candidateHero &&
        (isUniversalHttpVideoUrl(candidateHero) ||
          candidateHero.startsWith('firestore-video://') ||
          candidateHero.startsWith('/api/cms-video/') ||
          candidateHero.startsWith('/uploads/')) &&
        !candidateHero.startsWith('blob:')
      ) {
        safeHeroVideo = candidateHero;
      } else {
        let syncedServerVideoUrl = getUploadedServerVideoUrl();
        if (!syncedServerVideoUrl) {
          syncedServerVideoUrl = await ensureUploadedVideoSyncedToServer(
            'hero_background_video',
            effectiveFileName
          );
        }
        safeHeroVideo =
          syncedServerVideoUrl && !syncedServerVideoUrl.startsWith('blob:')
            ? syncedServerVideoUrl
            : DEFAULT_SCENIC_HERO_VIDEO;
      }
    } else if (safeHeroVideo.startsWith('blob:') || safeHeroVideo.includes('viddler.com')) {
      safeHeroVideo = DEFAULT_SCENIC_HERO_VIDEO;
    }

    const candidateFeatured =
      customOverride?.featuredVideoEmbedUrl ||
      getSafeFeaturedVideo(formStateRef.current.featuredVideoEmbedUrl, effectiveVideoSource);
    const safeFeaturedVideo =
      effectiveVideoSource === 'upload'
        ? safeHeroVideo
        : candidateFeatured.startsWith('blob:') || candidateFeatured.includes('viddler.com')
        ? safeHeroVideo
        : candidateFeatured;

    const updatedGlobal: GlobalSettings = {
      ...formStateRef.current,
      ...(customOverride || {}),
      logoUrl: safeLogo,
      heroVideoUrl: safeHeroVideo,
      featuredVideoEmbedUrl: safeFeaturedVideo,
      heroVideoSource: effectiveVideoSource,
      id: 'global'
    };

    setFormState(updatedGlobal);
    formStateRef.current = updatedGlobal;
    setSyncStatus('saving');
    setSyncErrorMsg(null);
    isLocalSavingRef.current = true;

    // ONLY touch logo in localStorage & emit event if this was an actual logo update
    if (isLogoUpdate && safeLogo) {
      try {
        localStorage.setItem('gfk_active_logo', safeLogo);
        if (updatedGlobal.logoScale !== undefined) localStorage.setItem('gfk_logo_scale', String(updatedGlobal.logoScale));
        if (updatedGlobal.logoPadding !== undefined) localStorage.setItem('gfk_logo_padding', String(updatedGlobal.logoPadding));
        if (updatedGlobal.logoRounded) localStorage.setItem('gfk_logo_rounded', updatedGlobal.logoRounded);
        if (updatedGlobal.logoHeight) localStorage.setItem('gfk_logo_height', String(updatedGlobal.logoHeight));

        window.dispatchEvent(new CustomEvent('gfk-logo-updated', { detail: updatedGlobal }));
      } catch (_e) {}
    }

    try {
      const cleanGlobal = JSON.parse(JSON.stringify(updatedGlobal));
      cleanGlobal._updatedAt = Date.now();
      const newSettings = [...(settings || [])];
      const idx = newSettings.findIndex((s: any) => s.id === 'global');
      if (idx >= 0) {
        newSettings[idx] = { ...newSettings[idx], ...cleanGlobal };
      } else {
        newSettings.push(cleanGlobal);
      }

      const updateFn = onUpdateSettings || setSettings;
      const savePromise = async () => {
        if (typeof updateFn === 'function') {
          await updateFn(newSettings);
        } else {
          const db = getAdminFirebaseFirestore();
          await setDoc(doc(db, 'settings', 'global'), cleanGlobal, { merge: true });
        }
      };

      await Promise.race([
        savePromise(),
        new Promise<void>((resolve) => setTimeout(resolve, 10000))
      ]);

      setLastSavedTime(new Date().toLocaleTimeString());
      if (isFirebaseWriteQuotaExceeded()) {
        setSyncStatus('quota_warning');
        if (toastMessage) {
          showToast(`${toastMessage} (Synced to Server; Firebase Cloud Write Quota 429 Reached)`);
        }
      } else {
        setSyncStatus('saved');
        if (toastMessage) {
          showToast(toastMessage);
        }
      }
    } catch (err: any) {
      console.debug('[HomepageCmsPanel] Non-fatal save warning:', err);
      setLastSavedTime(new Date().toLocaleTimeString());
      if (isFirebaseWriteQuotaExceeded()) {
        setSyncStatus('quota_warning');
      } else {
        setSyncStatus('error');
        setSyncErrorMsg(err?.message || 'Save failed');
      }
      if (toastMessage) {
        showToast(toastMessage);
      }
    } finally {
      setTimeout(() => {
        isLocalSavingRef.current = false;
      }, 1500);
    }
  };

  // Update local state and schedule a debounced auto-save to Firebase for text typing
  const updateFieldWithAutoSave = (patch: Partial<GlobalSettings>) => {
    const isLogoField = Boolean(
      patch.logoUrl ||
      patch.logoScale !== undefined ||
      patch.logoPadding !== undefined ||
      patch.logoRounded ||
      patch.logoHeight !== undefined
    );

    const next: GlobalSettings = {
      ...formStateRef.current,
      ...patch,
      id: 'global'
    };
    setFormState(next);
    formStateRef.current = next;
    setSyncStatus('saving');

    if (isLogoField && next.logoUrl) {
      try {
        localStorage.setItem('gfk_active_logo', next.logoUrl);
        if (next.logoScale !== undefined) localStorage.setItem('gfk_logo_scale', String(next.logoScale));
        if (next.logoPadding !== undefined) localStorage.setItem('gfk_logo_padding', String(next.logoPadding));
        if (next.logoRounded) localStorage.setItem('gfk_logo_rounded', next.logoRounded);
        if (next.logoHeight) localStorage.setItem('gfk_logo_height', String(next.logoHeight));

        window.dispatchEvent(new CustomEvent('gfk-logo-updated', { detail: next }));
      } catch (_e) {}
    }

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      saveToFirebase(next);
    }, 1800);
  };

  // New Customer Media Item form state
  const [newMedia, setNewMedia] = useState<Partial<CustomerMediaItem>>({
    type: 'photo',
    url: '',
    posterUrl: '',
    customerName: '',
    location: 'Kuala Lumpur, Malaysia',
    experienceTitle: '',
    caption: '',
    rating: 5,
    date: 'October 2026'
  });

  // New Social Channel state
  const [newSocial, setNewSocial] = useState<Partial<SocialMediaChannel>>({
    platform: 'Instagram',
    handle: '',
    url: '',
    followers: '',
    highlightText: '',
    enabled: true
  });

  // New Destination Spotlight state
  const [newSpotlight, setNewSpotlight] = useState<Partial<DestinationSpotlight>>({
    name: '',
    subtitle: '',
    imageUrl: '',
    filterDestination: '',
    startingPriceRm: 299,
    enabled: true
  });

  // Destination Spotlight crop/enhance modal & drag-and-drop reorder state
  const [editingSpotlightCrop, setEditingSpotlightCrop] = useState<{
    target: 'new' | number;
    photoValue: string;
    resolvedUrl: string;
    label: string;
  } | null>(null);
  const [draggedSpotlightIdx, setDraggedSpotlightIdx] = useState<number | null>(null);

  const moveDestinationSpotlight = (fromIdx: number, toIdx: number) => {
    const list = [...(formStateRef.current.destinationSpotlights || [])];
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= list.length || toIdx >= list.length || fromIdx === toIdx) {
      return;
    }
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    saveToFirebase(
      { destinationSpotlights: list },
      `Moved "${moved.name}" to position #${toIdx + 1}!`
    );
  };

  const handleHdDestinationUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    onResult: (url: string, cleanName: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const cleanFileName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
    e.target.value = '';
    try {
      showToast('Uploading HD destination photo...');
      const uploaded = await uploadCatalogPhoto(file, 'cms', 1600, false);
      if (uploaded?.url) {
        onResult(uploaded.url, cleanFileName);
        return;
      }
    } catch (err: any) {
      console.debug('[HomepageCmsPanel] HD destination upload fallback:', err);
    }
    handleFileUpload(e, onResult, 1600);
  };

  // New Partner Marquee Logo state
  const [newMarqueeLogo, setNewMarqueeLogo] = useState<Partial<PartnerLogoItem>>({
    name: '',
    logoUrl: '',
    subtitle: 'Verified Alliance Partner',
    badgeText: 'Verified',
    accentColor: '#10b981'
  });

  // New Available Flight state
  const [newFlight, setNewFlight] = useState<Partial<AvailableFlight>>({
    airline: 'AirAsia',
    flightNumber: '',
    originCode: 'KUL',
    originCity: 'Kuala Lumpur (KLIA2)',
    destinationCode: 'LGK',
    destinationCity: 'Langkawi',
    departureDate: '2026-12-10',
    departureTime: '09:30',
    arrivalTime: '10:35',
    tripTitle: '',
    status: 'ON TIME',
    seatsAvailable: 12,
    farePerPax: 199,
    cabinClass: 'Economy',
    baggage: '20kg Checked'
  });

  // New Ongoing Package Poster state
  const [newPoster, setNewPoster] = useState<Partial<PackagePoster>>({
    title: '',
    subtitle: '',
    badge: 'ONGOING CAMPAIGN',
    tag: 'Direct Package',
    imageUrl: '',
    destination: 'Langkawi, Malaysia',
    priceLabel: 'From RM 899',
    validUntil: 'Limited Allocation'
  });

  // Live Self-Learning Engine Insights (fetched when Smart Search tab is open)
  const [learningInsights, setLearningInsights] = useState<{
    totalSignals: number;
    catalogIndexedCount: number;
    trendingKeywords: string[];
    topPairings: string[];
  } | null>(null);
  const [loadingInsights, setLoadingInsights] = useState(false);

  const fetchLearningInsights = () => {
    setLoadingInsights(true);
    fetch('/api/ai/insights')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.ok) {
          setLearningInsights({
            totalSignals: Number(data.totalSignals) || 0,
            catalogIndexedCount: Number(data.catalogIndexedCount) || 0,
            trendingKeywords: Array.isArray(data.trendingKeywords) ? data.trendingKeywords : [],
            topPairings: Array.isArray(data.topPairings) ? data.topPairings : []
          });
        }
      })
      .catch(() => {})
      .finally(() => setLoadingInsights(false));
  };

  useEffect(() => {
    if (activeSubTab === 'smart_search') {
      fetchLearningInsights();
    }
  }, [activeSubTab]);

  // Keep matching partnerMarqueeLogos entry in sync when an OTA partner logo is updated
  const syncPartnerMarqueeWithOta = (
    otaName: string,
    logoUrl: string,
    existingMarquee: PartnerLogoItem[] = formStateRef.current.partnerMarqueeLogos || []
  ): PartnerLogoItem[] => {
    if (!otaName || !logoUrl) return existingMarquee;
    const normOta = otaName.trim().toLowerCase();
    const firstWord = normOta.split(' ')[0];
    let matched = false;
    const updated = existingMarquee.map((m) => {
      const mCat = m.category || 'ota';
      const normM = (m.name || '').trim().toLowerCase();
      if (
        mCat === 'ota' &&
        (normM === normOta || (firstWord.length >= 3 && (normM.includes(firstWord) || normOta.includes(normM))))
      ) {
        matched = true;
        return { ...m, logoUrl };
      }
      return m;
    });
    if (!matched) {
      updated.push({
        id: `pm-ota-${Date.now()}`,
        category: 'ota',
        name: otaName,
        logoUrl,
        subtitle: 'Verified Alliance Partner',
        badgeText: 'Official OTA Partner',
        verified: true
      });
    }
    return updated;
  };

  // Helper to upload image files to persistent server/Firebase Storage URLs (preventing 1MB settings bloat)
  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    onResult: (dataUrl: string, fileName: string) => void,
    maxDimension = 440
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const cleanFileName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
    // Reset input value so picking the same file again still triggers onChange
    e.target.value = '';

    if (file.type.startsWith('image/')) {
      try {
        showToast('Uploading & syncing photo...');
        const uploaded = await uploadCmsPhoto(file, 'ota', maxDimension);
        if (uploaded?.url) {
          onResult(uploaded.url, cleanFileName);
          return;
        }
      } catch (err) {
        console.debug('[HomepageCmsPanel] uploadCmsPhoto fallback triggered:', err);
      }
      if (file.type === 'image/svg+xml') {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const res = ev.target?.result as string;
          if (res) onResult(res, cleanFileName);
        };
        reader.readAsDataURL(file);
        return;
      }
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          if (width > height && width > maxDimension) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else if (height > maxDimension) {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            let dataUrl = canvas.toDataURL('image/webp', 0.9);
            if (!dataUrl.startsWith('data:image/webp')) {
              dataUrl = canvas.toDataURL('image/png');
            }
            onResult(dataUrl, cleanFileName);
          }
        };
        img.src = ev.target?.result as string;
      };
      reader.readAsDataURL(file);
    } else if (file.type.startsWith('video/')) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const res = ev.target?.result as string;
        if (res) {
          onResult(res, cleanFileName);
        }
      };
      reader.readAsDataURL(file);
    } else {
      showToast('Please upload a valid image or video file.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Real-Time Firebase Sync Status Bar */}
      <div className="bg-white p-6 rounded-3xl border border-zinc-200 shadow-sm space-y-4 sticky top-2 z-30">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-black text-zinc-950">
                Homepage, Brand Logo, Live Partner Reel &amp; SEO Manager
              </h2>
              {/* Live Firebase Connection Status Pill */}
              {syncStatus === 'saving' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-black uppercase tracking-wider">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-600" />
                  Saving to Firebase...
                </span>
              )}
              {syncStatus === 'saved' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-black uppercase tracking-wider">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  Firebase Connected ({getActiveFirebaseConfig().projectId}) • {lastSavedTime}
                </span>
              )}
              {syncStatus === 'quota_warning' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-black uppercase tracking-wider">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                  Saved Locally • Firebase Free-Tier Daily Write Limit Reached (429)
                </span>
              )}
              {syncStatus === 'error' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-red-50 border border-red-200 text-red-700 text-[11px] font-black uppercase tracking-wider">
                  <AlertCircle className="w-3.5 h-3.5 text-red-600" />
                  Firebase Error: {syncErrorMsg}
                </span>
              )}
            </div>
            <p className="text-xs font-semibold text-zinc-500 mt-1">
              Connected to Firebase Firestore (<code>{getActiveFirebaseConfig().projectId}</code> / <code>settings/global</code>) for both AI Studio &amp; GitHub browser deployments.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowFirebaseConfigDrawer((prev) => !prev)}
              className="bg-zinc-100 hover:bg-zinc-200 text-zinc-800 px-4 py-3 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer border border-zinc-200"
            >
              <Globe className="w-3.5 h-3.5 text-emerald-700" />
              <span>Firebase &amp; GitHub Connection</span>
            </button>
            <button
              type="button"
              onClick={() =>
                saveToFirebase(undefined, 'All Homepage & Live Partner Reel settings saved to Firebase!')
              }
              className="bg-emerald-700 hover:bg-emerald-800 text-white px-6 py-3 rounded-xl font-bold text-xs shadow-md flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Save &amp; Publish All Changes Now</span>
            </button>
          </div>
        </div>

        {/* Expandable Firebase & GitHub Deployment Connection Diagnostics Drawer */}
        {(showFirebaseConfigDrawer || syncStatus === 'quota_warning') && (
          <div className="bg-zinc-50 border border-zinc-200 rounded-2xl p-4 space-y-3 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-200 pb-3">
              <div>
                <h4 className="font-black text-zinc-900 flex items-center gap-2">
                  <Globe className="w-4 h-4 text-emerald-700" />
                  Firebase Firestore Cloud Diagnostics (GitHub &amp; Browser Deployment)
                </h4>
                <p className="text-zinc-600 mt-0.5">
                  Active Project: <code className="font-mono font-bold text-zinc-900">{getActiveFirebaseConfig().projectId}</code> • Database ID: <code className="font-mono font-bold text-zinc-900">{getActiveFirebaseConfig().firestoreDatabaseId}</code>
                  {isUsingCustomFirebaseConfig() && (
                    <span className="ml-2 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                      Custom Project Active
                    </span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isTestingFirebase}
                  onClick={async () => {
                    setIsTestingFirebase(true);
                    const res = await testFirebaseConnection();
                    setFirebaseTestResult(res);
                    setIsTestingFirebase(false);
                  }}
                  className="bg-zinc-900 hover:bg-zinc-800 text-white px-3.5 py-2 rounded-xl font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  {isTestingFirebase ? 'Testing Firebase...' : 'Test Live Firebase Read/Write'}
                </button>
                {showFirebaseConfigDrawer && (
                  <button
                    type="button"
                    onClick={() => setShowFirebaseConfigDrawer(false)}
                    className="text-zinc-500 hover:text-zinc-900 px-2 py-1 font-bold cursor-pointer"
                  >
                    Close
                  </button>
                )}
              </div>
            </div>

            {firebaseTestResult && (
              <div
                className={`p-3.5 rounded-xl border font-semibold space-y-2.5 ${
                  firebaseTestResult.writeOk && firebaseTestResult.queryOk
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="bg-white/80 border border-zinc-200 rounded-lg px-3 py-2 flex items-center justify-between">
                    <span className="text-[11px] font-bold text-zinc-600">Firestore Write</span>
                    <span className={`text-[11px] font-black ${firebaseTestResult.writeOk ? 'text-emerald-700' : 'text-red-700'}`}>
                      {firebaseTestResult.writeOk ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <div className="bg-white/80 border border-zinc-200 rounded-lg px-3 py-2 flex items-center justify-between">
                    <span className="text-[11px] font-bold text-zinc-600">Catalog Query</span>
                    <span className={`text-[11px] font-black ${firebaseTestResult.queryOk ? 'text-emerald-700' : 'text-red-700'}`}>
                      {firebaseTestResult.queryOk ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <div className="bg-white/80 border border-zinc-200 rounded-lg px-3 py-2 flex items-center justify-between">
                    <span className="text-[11px] font-bold text-zinc-600">Storage CDN</span>
                    <span
                      className={`text-[11px] font-black ${
                        firebaseTestResult.storageOk
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {firebaseTestResult.storageOk
                        ? 'ACTIVE'
                        : firebaseTestResult.storageRulesLocked
                        ? 'RULES LOCKED (403)'
                        : 'NOT ENABLED'}
                    </span>
                  </div>
                </div>
                <div className="text-xs leading-relaxed">{firebaseTestResult.message}</div>
                {firebaseTestResult.storageRulesLocked && (
                  <div className="bg-white/90 border border-amber-300 rounded-xl p-3 space-y-2 text-xs text-amber-950">
                    <p className="font-black">
                      Firebase Storage is enabled in Production Mode (<code>HTTP 403 Permission denied</code> on <code>cms-videos/</code>):
                    </p>
                    <p className="text-[11px] text-amber-900 leading-relaxed">
                      Production Mode sets <code>allow read, write: if false;</code> by default. Paste these scoped rules into <strong>Firebase Console &rarr; Storage &rarr; Rules</strong> and click <strong>Publish</strong> so admin video uploads stream via Firebase Storage CDN across all devices:
                    </p>
                    <pre className="bg-zinc-900 text-emerald-300 text-[10px] font-mono p-2.5 rounded-lg overflow-x-auto leading-relaxed">{`rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /cms-videos/{allPaths=**} {
      allow read: if true;
      allow write: if request.resource.size < 500 * 1024 * 1024
                   && request.resource.contentType.matches('video/.*');
    }
  }
}`}</pre>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <a
                        href={getFirebaseConsoleStorageRulesUrl()}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 bg-amber-800 hover:bg-amber-900 text-white px-3 py-1.5 rounded-lg font-bold text-xs"
                      >
                        <span>Open Firebase Storage &rarr; Rules</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          const rulesText = `rules_version = '2';\nservice firebase.storage {\n  match /b/{bucket}/o {\n    match /cms-videos/{allPaths=**} {\n      allow read: if true;\n      allow write: if request.resource.size < 500 * 1024 * 1024\n                   && request.resource.contentType.matches('video/.*');\n    }\n  }\n}`;
                          if (navigator.clipboard?.writeText) {
                            navigator.clipboard.writeText(rulesText);
                            showToast('Firebase Storage rules copied! Paste into Storage -> Rules and click Publish.');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 bg-zinc-900 hover:bg-zinc-800 text-white px-3 py-1.5 rounded-lg font-bold text-xs cursor-pointer"
                      >
                        <span>Copy Storage Rules</span>
                      </button>
                    </div>
                  </div>
                )}
                {!firebaseTestResult.storageOk && !firebaseTestResult.storageRulesLocked && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href={getFirebaseConsoleStorageUrl()}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 bg-amber-800 hover:bg-amber-900 text-white px-3 py-1.5 rounded-lg font-bold text-xs"
                    >
                      <span>Open Firebase Storage Console &amp; Click &quot;Get Started&quot;</span>
                    </a>
                  </div>
                )}
                {firebaseTestResult.readQuotaBypassActive && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href={getFirebaseConsoleDatabaseUrl()}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 bg-emerald-800 hover:bg-emerald-900 text-white px-3 py-1.5 rounded-lg font-bold text-xs"
                    >
                      <span>Open Firebase Database Upgrade Dialog</span>
                    </a>
                  </div>
                )}
              </div>
            )}

            {syncStatus === 'quota_warning' && (
              <div className="bg-amber-50/90 border border-amber-300 rounded-xl p-3.5 text-amber-950 space-y-2">
                <p className="font-black text-xs flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                  Firebase Free-Tier Quota Notice (HTTP 429):
                </p>
                <p className="text-amber-900 leading-relaxed">
                  Google Cloud&apos;s free-tier database on project <code>{getActiveFirebaseConfig().projectId}</code> (<code>{getActiveFirebaseConfig().firestoreDatabaseId}</code>) has reached a daily free-tier quota limit (<code>HTTP 429</code>). You can upgrade the database in Firebase Console or connect a fresh Firebase project below.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={getFirebaseConsoleDatabaseUrl()}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 bg-amber-800 hover:bg-amber-900 text-white px-3 py-1.5 rounded-lg font-bold text-xs"
                  >
                    <span>View / Upgrade Database in Firebase Console</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setShowFirebaseConfigDrawer(true)}
                    className="inline-flex items-center gap-1.5 bg-white hover:bg-amber-100 text-amber-950 border border-amber-400 px-3 py-1.5 rounded-lg font-bold text-xs cursor-pointer"
                  >
                    <span>Connect Fresh Firebase Project Config</span>
                  </button>
                </div>
              </div>
            )}

            {showFirebaseConfigDrawer && (
              <div className="space-y-2 pt-1">
                <label className="block font-bold text-zinc-700">
                  Optional: Connect Your Own Firebase Project Config (JSON or JS Snippet from Firebase Console)
                </label>
                <textarea
                  rows={3}
                  value={customFirebaseInput}
                  onChange={(e) => setCustomFirebaseInput(e.target.value)}
                  placeholder={'{"apiKey": "AIza...", "projectId": "your-project-id", "appId": "1:...", "firestoreDatabaseId": "(default)"}'}
                  className="w-full p-2.5 bg-white border border-zinc-200 rounded-xl font-mono text-xs text-zinc-900 outline-none focus:border-emerald-600"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        saveCustomFirebaseConfig(customFirebaseInput);
                        showToast('Custom Firebase config saved! Reloading to connect...');
                        setTimeout(() => window.location.reload(), 900);
                      } catch (err: any) {
                        showToast(err?.message || 'Invalid Firebase config JSON');
                      }
                    }}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 rounded-xl font-bold text-xs cursor-pointer"
                  >
                    Save &amp; Switch Firebase Project
                  </button>
                  {isUsingCustomFirebaseConfig() && (
                    <button
                      type="button"
                      onClick={() => {
                        clearCustomFirebaseConfig();
                        showToast('Reverted to default Firebase config! Reloading...');
                        setTimeout(() => window.location.reload(), 900);
                      }}
                      className="bg-zinc-200 hover:bg-zinc-300 text-zinc-800 px-4 py-2 rounded-xl font-bold text-xs cursor-pointer"
                    >
                      Reset to Default Project
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Scoped Sub-Navigation Tabs (Hidden when a single-section group is active) */}
      {(() => {
        const allTabs: { id: CmsSubTabId; label: string; icon: any; group: string }[] = [
          { id: 'logo_brand', label: 'Brand Logo & Header', icon: ImageIcon, group: 'logo_hero' },
          { id: 'hero_video', label: 'Hero Backdrop Video', icon: Video, group: 'logo_hero' },
          { id: 'hero_copy', label: 'Hero Headlines & Copy', icon: Sliders, group: 'logo_hero' },
          { id: 'smart_search', label: 'Smart Search & Messages', icon: Sparkles, group: 'logo_hero' },
          { id: 'destinations', label: 'Popular Destinations', icon: MapPin, group: 'highlights_media' },
          { id: 'partner_marquee', label: 'Partner Marquee', icon: Award, group: 'highlights_media' },
          { id: 'flights_cms', label: 'Available Flights', icon: Plane, group: 'highlights_media' },
          { id: 'posters_cms', label: 'Ongoing Posters', icon: Tag, group: 'highlights_media' },
          { id: 'customer_media', label: 'Guest Photos & Videos', icon: Camera, group: 'highlights_media' },
          { id: 'social_media', label: 'Social Channels', icon: Share2, group: 'highlights_media' },
          { id: 'seo', label: 'SEO & Keywords', icon: Globe, group: 'seo' },
          { id: 'marketplace_cms', label: 'OTA Marketplaces Hub', icon: Globe, group: 'ota_marketplaces' }
        ];
        const visibleTabs = sectionGroup
          ? allTabs.filter((t) => t.group === sectionGroup)
          : allTabs;
        if (visibleTabs.length <= 1) return null;
        return (
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl border border-slate-200">
            {visibleTabs.map((tab) => {
              const IconComp = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSubTab(tab.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                    activeSubTab === tab.id
                      ? 'bg-[#0D1B3E] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-950 hover:bg-white/70'
                  }`}
                >
                  <IconComp className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        );
      })()}

      {/* =====================================================================
          SUB-TAB 1: BRAND LOGO & AUTO-CROP EDGE-TO-EDGE
      ===================================================================== */}
      {activeSubTab === 'logo_brand' && (
        <div className="space-y-6">
          <LogoQuickUploader
            currentLogoUrl={getSafeActiveLogo(formState.logoUrl)}
            currentShowBrandText={formState.showBrandText}
            currentLogoHeight={formState.logoHeight}
            currentLogoFit={formState.logoFit}
            currentLogoAlign={formState.logoAlign}
            showToast={showToast}
            onLogoUpdated={(newLogoUrl, patch) => {
              const updated = {
                ...formStateRef.current,
                logoUrl: newLogoUrl,
                invoiceLogoUrl: newLogoUrl,
                ...(patch || {})
              };
              setFormState(updated);
              formStateRef.current = updated;
              saveToFirebase(updated, 'Logo saved & applied live to website!');
            }}
          />
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 2: UNIFIED HERO & FEATURED VIDEO (DESKTOP + MOBILE)
      ===================================================================== */}
      {activeSubTab === 'hero_video' && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl p-6 md:p-8 border border-zinc-200 shadow-sm space-y-6">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-4">
              <div>
                <h3 className="text-base font-black text-zinc-950 flex items-center gap-2">
                  <Video className="w-5 h-5 text-emerald-700" />
                  Unified Homepage Hero &amp; Featured Video (Desktop Background &amp; Mobile Player)
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  One single unified video setting controls both the Desktop Hero Background and the Mobile Featured Video player. When you upload a video file (.mp4, .webm, .mov), it automatically takes strict priority over any URL and plays in a continuous loop.
                </p>
              </div>
            </div>

            {/* Unified Video Uploader with Strict Upload vs URL Priority */}
            <VideoUploaderWithProgress
              label="Homepage Hero & Featured Video (Upload File or Direct URL)"
              storageKey="hero_background_video"
              currentVideoUrl={
                formState.heroVideoUrl ||
                'https://cdn.pixabay.com/video/2020/05/11/38891-421731607_large.mp4'
              }
              currentVideoSource={formState.heroVideoSource}
              currentVideoFileName={formState.heroVideoFileName}
              description="Upload your video file from your device (takes automatic priority over URLs) or switch to Enter URL to apply a web video stream."
              presets={[
                {
                  label: 'KL & Tropical Malaysia Aerial',
                  url: 'https://cdn.pixabay.com/video/2020/05/11/38891-421731607_large.mp4'
                },
                {
                  label: 'Langkawi & Semporna Turquoise Islands',
                  url: 'https://cdn.pixabay.com/video/2022/04/09/113366-697718069_large.mp4'
                },
                {
                  label: 'Borneo Rainforest & Waterfalls',
                  url: 'https://cdn.pixabay.com/video/2021/08/10/84574-586228759_large.mp4'
                }
              ]}
              showToast={showToast}
              onVideoApplied={(videoUrl, meta) => {
                const sourceMode = meta?.sourceMode || (isUploadedVideoUrl(videoUrl) ? 'upload' : 'url');
                const fileName = meta?.fileName || '';
                const persistentUrl = meta?.serverUrl !== undefined ? meta.serverUrl : videoUrl;

                if (!persistentUrl || persistentUrl.startsWith('blob:') || persistentUrl.startsWith('data:')) {
                  showToast(
                    meta?.errorReason ||
                      'Video active locally only. Enable Firebase Storage in Console for >75MB files to sync to Phones & Netlify.'
                  );
                  return;
                }

                const updated: GlobalSettings = {
                  ...formStateRef.current,
                  heroVideoUrl: persistentUrl,
                  featuredVideoEmbedUrl: persistentUrl,
                  heroVideoSource: sourceMode,
                  heroVideoFileName: fileName,
                  ...(meta?.posterDataUrl ? { heroFallbackImage: meta.posterDataUrl } : {})
                };
                setFormState(updated);
                formStateRef.current = updated;
                try {
                  localStorage.setItem('gfk_hero_video_url', persistentUrl);
                  localStorage.setItem('gfk_featured_video_url', persistentUrl);
                } catch (_e) {}

                saveToFirebase(
                  {
                    heroVideoUrl: persistentUrl,
                    featuredVideoEmbedUrl: persistentUrl,
                    heroVideoSource: sourceMode,
                    heroVideoFileName: fileName,
                    ...(meta?.posterDataUrl ? { heroFallbackImage: meta.posterDataUrl } : {})
                  },
                  sourceMode === 'upload'
                    ? `Uploaded video "${fileName || 'file'}" synced to Firebase across Phones, Netlify & AI Studio!`
                    : 'Unified Hero & Featured video URL synced to Firebase!'
                );
              }}
            />

            {/* Backdrop Tint & Darkness Opacity Controls */}
            <div className="bg-zinc-50 border border-zinc-200/90 rounded-2xl p-5 space-y-4">
              <h4 className="text-xs font-black text-zinc-950 uppercase tracking-wide flex items-center gap-2">
                <Sliders className="w-4 h-4 text-emerald-700" />
                Hero Visual Scrim &amp; Overlay Darkness
              </h4>
              <p className="text-xs text-zinc-500">
                Guarantee high-contrast readability for white headlines against bright tropical footage.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-1">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1.5">
                    Hero Overlay Tint Color
                  </label>
                  <div className="flex items-center gap-2.5">
                    <input
                      type="color"
                      value={formState.heroBgColor || '#091e1a'}
                      onChange={(e) =>
                        updateFieldWithAutoSave({ heroBgColor: e.target.value })
                      }
                      className="h-10 w-14 rounded-xl border border-zinc-300 cursor-pointer p-0.5"
                    />
                    <input
                      type="text"
                      value={formState.heroBgColor || '#091e1a'}
                      onChange={(e) =>
                        updateFieldWithAutoSave({ heroBgColor: e.target.value })
                      }
                      className="flex-1 p-2.5 bg-white border border-zinc-200 rounded-xl text-xs font-mono font-bold text-zinc-900"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-zinc-700">
                      Overlay Darkness Scrim
                    </label>
                    <span className="text-xs font-mono font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                      {formState.heroOverlayOpacity ?? 60}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={90}
                    step={5}
                    value={formState.heroOverlayOpacity ?? 60}
                    onChange={(e) =>
                      updateFieldWithAutoSave({ heroOverlayOpacity: Number(e.target.value) })
                    }
                    className="w-full accent-emerald-700 cursor-pointer mt-2"
                  />
                  <div className="flex justify-between text-[10px] text-zinc-400 font-medium mt-1">
                    <span>Lighter (20%)</span>
                    <span>Standard (60%)</span>
                    <span>Darker (90%)</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 4: HERO HEADLINES, BADGES & SEARCH BAR SETUP
      ===================================================================== */}
      {activeSubTab === 'hero_copy' && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl p-6 md:p-8 border border-zinc-200 shadow-sm space-y-6">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-4">
              <div>
                <h3 className="text-base font-black text-zinc-950 flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-emerald-700" />
                  Hero Headlines &amp; Search Bar Content
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Customize the brand value propositions, badges, and headlines shown in the hero section.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1.5">
                  Top Priority Badge Text
                </label>
                <input
                  type="text"
                  value={formState.heroBadgeText || ''}
                  onChange={(e) =>
                    updateFieldWithAutoSave({ heroBadgeText: e.target.value })
                  }
                  placeholder="e.g. Malaysia's #1 Direct Destination & Activity Specialist"
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900 outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1.5">
                    Hero Title Line 1 (Italic Serif Accent)
                  </label>
                  <input
                    type="text"
                    value={formState.heroTitleLine1 || ''}
                    onChange={(e) =>
                      updateFieldWithAutoSave({ heroTitleLine1: e.target.value })
                    }
                    placeholder="e.g. Experience Truly Asia:"
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-serif italic font-bold text-zinc-900 outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1.5">
                    Hero Title Line 2 (Bold Sans-Serif)
                  </label>
                  <input
                    type="text"
                    value={formState.heroTitleLine2 || ''}
                    onChange={(e) =>
                      updateFieldWithAutoSave({ heroTitleLine2: e.target.value })
                    }
                    placeholder="e.g. Malaysia's Finest Tours, Activities & Stays."
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900 outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1.5">
                  Hero Subtitle / Value Proposition Description
                </label>
                <textarea
                  rows={3}
                  value={formState.heroSubtitle || ''}
                  onChange={(e) =>
                    updateFieldWithAutoSave({ heroSubtitle: e.target.value })
                  }
                  placeholder="Book direct with Malaysia’s premier licensed DMC and official local supplier for GetYourGuide, Viator & Trip.com..."
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-medium text-zinc-900 outline-none focus:border-emerald-600 resize-none leading-relaxed"
                />
              </div>

              {/* Live Card Preview */}
              <div className="bg-zinc-950 text-white rounded-2xl p-5 border border-zinc-800 space-y-2 mt-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-400">
                  Live Preview in Hero
                </span>
                <p className="text-xs font-bold tracking-wide text-emerald-400">
                  {formState.heroBadgeText || "Malaysia's #1 Direct Destination & Activity Specialist"}
                </p>
                <h2 className="text-xl font-extrabold tracking-tight">
                  <span className="font-serif italic text-amber-300 block">
                    {formState.heroTitleLine1 || 'Experience Truly Asia:'}
                  </span>
                  {formState.heroTitleLine2 || "Malaysia's Finest Tours, Activities & Stays."}
                </h2>
                <p className="text-xs text-zinc-300 leading-relaxed font-normal">
                  {formState.heroSubtitle || 'Book direct with Malaysia’s premier licensed DMC...'}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 1D: SMART SEARCH ENGINE & CUSTOMIZABLE RESPONSE MESSAGES
      ===================================================================== */}
      {activeSubTab === 'smart_search' && (() => {
        const smartCfg = formState.smartSearchConfig || { mode: 'catalog_only' as const };
        const updateSmartCfg = (patch: Partial<NonNullable<GlobalSettings['smartSearchConfig']>>, saveNow = false) => {
          const next = {
            mode: smartCfg.mode || 'catalog_only',
            ...smartCfg,
            ...patch
          };
          if (saveNow) {
            saveToFirebase({ smartSearchConfig: next }, 'Smart Search & Response Messages saved!');
          } else {
            updateFieldWithAutoSave({ smartSearchConfig: next });
          }
        };
        return (
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-6 max-w-4xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-black text-slate-950 flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-[#0066FF]" />
                  Smart Search Engine &amp; Custom Response Messages
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Powers the hero Search &amp; Build Trip engine using your live website data with zero API failures. Customize the response tone and quick prompts below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => saveToFirebase(undefined, 'Smart Search settings saved to Firebase!')}
                className="bg-[#0066FF] hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Check className="w-3.5 h-3.5" /> Save Settings
              </button>
            </div>

            {/* Engine Mode Selector: Self-Learning Zero-API Default vs Optional External AI Backup */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => updateSmartCfg({ mode: 'catalog_only' }, true)}
                className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                  (smartCfg.mode || 'catalog_only') === 'catalog_only'
                    ? 'border-[#0066FF] bg-blue-50/70 ring-2 ring-blue-100'
                    : 'border-slate-200 bg-slate-50 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-[#0D1B3E]">
                    Self-Learning Website Engine (Zero APIs)
                  </div>
                  {(smartCfg.mode || 'catalog_only') === 'catalog_only' && (
                    <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-[#0066FF] text-white">
                      Active
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                  100% free &amp; zero external APIs. Learns automatically from your live catalog, typo/voice matches, and customer clicks &amp; bookings in Firestore to rank results and build custom trips.
                </p>
              </button>

              <button
                type="button"
                onClick={() => updateSmartCfg({ mode: 'auto' }, true)}
                className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                  smartCfg.mode === 'auto'
                    ? 'border-[#0066FF] bg-blue-50/70 ring-2 ring-blue-100'
                    : 'border-slate-200 bg-slate-50 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-[#0D1B3E]">
                    External AI API Backup (Optional)
                  </div>
                  {smartCfg.mode === 'auto' && (
                    <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-[#0066FF] text-white">
                      Enabled
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                  Keep OFF for zero API usage. Turn ON anytime as a backup to use Gemini AI when credits are active—automatically falls back to your local Self-Learning Engine with zero errors.
                </p>
              </button>
            </div>

            {/* Double-Tap Voice Command Control + Live Self-Learning Knowledge Monitor */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-extrabold text-[#0D1B3E] flex items-center gap-1.5">
                    <Mic className="w-4 h-4 text-[#0066FF]" />
                    <span>Double-Tap Voice Command</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Visitors can double-tap the search bar (or tap the mic icon) and speak any ticket, hotel, transfer, flight, or custom Malaysia package—100% free using built-in browser speech recognition.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateSmartCfg(
                      { voiceSearchEnabled: smartCfg.voiceSearchEnabled === false },
                      true
                    )
                  }
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                    smartCfg.voiceSearchEnabled !== false
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                  }`}
                >
                  {smartCfg.voiceSearchEnabled !== false
                    ? 'Voice Command: ON (Double-Tap + Mic)'
                    : 'Voice Command: OFF (Click to Enable)'}
                </button>
              </div>

              <div className="lg:col-span-7 p-4 rounded-2xl bg-blue-50/50 border border-blue-200/80 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-[#0D1B3E]">
                    Live Self-Learning Website Memory (Firestore Synced)
                  </div>
                  <button
                    type="button"
                    onClick={fetchLearningInsights}
                    disabled={loadingInsights}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0066FF] hover:underline cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingInsights ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="bg-white rounded-xl p-2.5 border border-blue-100">
                    <div className="text-[10.5px] font-bold text-slate-500 uppercase">Live Items Indexed</div>
                    <div className="text-lg font-extrabold text-[#0D1B3E] tabular-nums">
                      {learningInsights?.catalogIndexedCount ?? '—'}
                    </div>
                  </div>
                  <div className="bg-white rounded-xl p-2.5 border border-blue-100">
                    <div className="text-[10.5px] font-bold text-slate-500 uppercase">Customer Signals Learned</div>
                    <div className="text-lg font-extrabold text-[#0066FF] tabular-nums">
                      {learningInsights?.totalSignals ?? '—'}
                    </div>
                  </div>
                </div>
                {learningInsights && learningInsights.trendingKeywords.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[10.5px] font-bold text-slate-500">Top learned terms:</span>
                    {learningInsights.trendingKeywords.slice(0, 6).map((kw) => (
                      <span
                        key={kw}
                        className="px-2 py-0.5 rounded-full bg-white border border-blue-200 text-[10.5px] font-bold text-[#0D1B3E]"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Brand Badge Label */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Smart Assistant Header Title
                </label>
                <input
                  type="text"
                  value={smartCfg.brandBadgeLabel ?? 'GFK Smart Trip Architect'}
                  onChange={(e) => updateSmartCfg({ brandBadgeLabel: e.target.value })}
                  placeholder="GFK Smart Trip Architect"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                />
              </div>
              <div className="p-3 rounded-2xl bg-blue-50/60 border border-blue-100 text-[11px] text-slate-700">
                <strong className="text-[#0D1B3E] block mb-1">Dynamic Placeholders Available:</strong>
                Use <code className="bg-white px-1 rounded font-bold">{'{destination}'}</code>,{' '}
                <code className="bg-white px-1 rounded font-bold">{'{days}'}</code>,{' '}
                <code className="bg-white px-1 rounded font-bold">{'{travelers}'}</code>, and{' '}
                <code className="bg-white px-1 rounded font-bold">{'{count}'}</code> inside any response message below.
              </div>
            </div>

            {/* Customizable Response Messages */}
            <div className="space-y-3">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Customizable Response Messages (Shown When Visitors Search)
              </div>
              {[
                {
                  key: 'defaultSummaryTemplate' as const,
                  label: 'AI Trip Finder (All Services)',
                  placeholder:
                    'We matched {count} live GFK Holidays services for {destination} and assembled a customizable {days}-day plan for {travelers} travellers at direct local operator rates.'
                },
                {
                  key: 'packagesTemplate' as const,
                  label: 'Packages Tab Message',
                  placeholder:
                    'Showing {count} top GFK Holidays tour packages for {destination}, plus a customizable {days}-day bundle you can tailor and book direct.'
                },
                {
                  key: 'ticketsTemplate' as const,
                  label: 'Tickets Tab Message',
                  placeholder:
                    'Found {count} instant-voucher attraction tickets for {destination}, plus a smart pass & transfer bundle ready to customize below.'
                },
                {
                  key: 'hotelsTemplate' as const,
                  label: 'Hotels Tab Message',
                  placeholder:
                    'Matched {count} contracted GFK Holidays hotels in {destination} and paired your stay with airport pickup and local sightseeing.'
                },
                {
                  key: 'transfersTemplate' as const,
                  label: 'Transfers Tab Message',
                  placeholder:
                    'Found {count} private chauffeur transfer options for {destination} with instant vehicle pricing for {travelers} travellers.'
                },
                {
                  key: 'flightsTemplate' as const,
                  label: 'Flights Tab Message',
                  placeholder:
                    'Matched {count} live GFK Holidays flight allocations and ground services for {destination}, ready for group fare inquiry or direct booking.'
                },
                {
                  key: 'fallbackTemplate' as const,
                  label: 'Custom Architect Alternative Message (When searched item is not directly listed — never says "not available")',
                  placeholder:
                    'We crafted a tailored {days}-day {destination} itinerary for {travelers} travellers from our live GFK Holidays inventory, plus the closest ready-to-book matches below.'
                }
              ].map((field) => (
                <div key={field.key}>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {field.label}
                  </label>
                  <textarea
                    rows={2}
                    value={(smartCfg as any)[field.key] ?? ''}
                    onChange={(e) => updateSmartCfg({ [field.key]: e.target.value })}
                    placeholder={field.placeholder}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 resize-none"
                  />
                </div>
              ))}
            </div>

            {/* Quick Prompt Suggestions */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Hero Quick Search Suggestions (1 per line, up to 4 chips)
              </label>
              <textarea
                rows={4}
                value={(smartCfg.quickPrompts || []).join('\n')}
                onChange={(e) =>
                  updateSmartCfg({
                    quickPrompts: e.target.value
                      .split('\n')
                      .map((line) => line.trim())
                      .filter(Boolean)
                      .slice(0, 4)
                  })
                }
                placeholder={
                  '4 days Kuala Lumpur & Genting family trip with hotel & tickets\nLangkawi 3 days couple escape with island hopping\nSunway Lagoon tickets & private transfer'
                }
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
              />
            </div>

            {/* Result Priority & Tab Control Guide */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-600">
              <div className="font-extrabold text-[#0D1B3E]">
                How Smart Ordering &amp; Hero Tabs Work:
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11.5px]">
                <li><strong>Listed Item Found:</strong> Exact searched item appears FIRST → GFK Smart Trip Architect → Best Direct Matches</li>
                <li><strong>Not Directly Listed:</strong> Never says &ldquo;not available&rdquo; — GFK Smart Trip Architect appears FIRST → Closest Best Matches</li>
                <li><strong>Packages:</strong> Admin → Packages Catalog</li>
                <li><strong>Tickets:</strong> Admin → Attraction Tickets</li>
                <li><strong>Hotels:</strong> Admin → Contracted Hotels</li>
                <li><strong>Transfers &amp; Flights:</strong> Admin → Private Transfers / Available Flights</li>
              </ul>
            </div>
          </div>
        );
      })()}

      {/* =====================================================================
          SUB-TAB 2: CUSTOMER PHOTOS, VIDEOS & ANIMATION STYLE
      ===================================================================== */}
      {activeSubTab === 'customer_media' && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-100 pb-4">
              <div>
                <h3 className="text-base font-black text-zinc-950">
                  Customer Photos &amp; Videos Presentation Style
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Choose how traveller photos &amp; videos animate on the homepage (auto-saves to Firebase)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-zinc-500">Speed:</span>
                {(['slow', 'normal', 'fast'] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() =>
                      saveToFirebase(
                        { customerGallerySpeed: spd },
                        `Gallery speed set to ${spd} & saved to Firebase!`
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase cursor-pointer ${
                      (formState.customerGallerySpeed || 'normal') === spd
                        ? 'bg-emerald-700 text-white'
                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                    }`}
                  >
                    {spd}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  id: 'sliding-marquee',
                  title: 'Sliding Cinema Marquee',
                  desc: 'Continuous smooth horizontal sliding stream of customer photos & videos'
                },
                {
                  id: 'interactive-carousel',
                  title: 'Interactive Spotlight Carousel',
                  desc: 'Large cinema cards with manual & touch horizontal navigation'
                },
                {
                  id: 'bento-mosaic',
                  title: 'Modern Bento Mosaic Grid',
                  desc: 'Asymmetric editorial magazine wall with featured video hero'
                },
                {
                  id: 'story-reels',
                  title: 'Vertical Social Story Reels',
                  desc: '9:16 TikTok / Instagram Reels style vertical experience cards'
                }
              ].map((styleOption) => (
                <button
                  key={styleOption.id}
                  type="button"
                  onClick={() =>
                    saveToFirebase(
                      { customerGalleryStyle: styleOption.id as any },
                      `Customer gallery style updated to "${styleOption.title}"!`
                    )
                  }
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                    (formState.customerGalleryStyle || 'sliding-marquee') === styleOption.id
                      ? 'bg-zinc-950 text-white border-zinc-950 shadow-md'
                      : 'bg-zinc-50 hover:bg-white text-zinc-800 border-zinc-200'
                  }`}
                >
                  <div className="text-xs font-black mb-1">{styleOption.title}</div>
                  <div
                    className={`text-[11px] leading-relaxed ${
                      (formState.customerGalleryStyle || 'sliding-marquee') === styleOption.id
                        ? 'text-zinc-300'
                        : 'text-zinc-500'
                    }`}
                  >
                    {styleOption.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Add New Customer Photo / Video */}
          <div className="bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm space-y-4">
            <h3 className="text-base font-black text-zinc-950">
              Add New Customer Photo or Video to Homepage
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-bold text-zinc-600 mb-1">
                  Media Type
                </label>
                <select
                  value={newMedia.type || 'photo'}
                  onChange={(e) =>
                    setNewMedia({ ...newMedia, type: e.target.value as 'photo' | 'video' })
                  }
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                >
                  <option value="photo">Customer Photo</option>
                  <option value="video">Customer Video (.mp4)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-600 mb-1">
                  Customer Name &amp; Country
                </label>
                <input
                  type="text"
                  value={newMedia.customerName || ''}
                  onChange={(e) =>
                    setNewMedia({ ...newMedia, customerName: e.target.value })
                  }
                  placeholder="e.g. Sarah & Liam (UK)"
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-600 mb-1">
                  Malaysia Location
                </label>
                <input
                  type="text"
                  value={newMedia.location || ''}
                  onChange={(e) =>
                    setNewMedia({ ...newMedia, location: e.target.value })
                  }
                  placeholder="e.g. Langkawi SkyBridge"
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-600 mb-1">
                  Booked Activity / Package
                </label>
                <input
                  type="text"
                  value={newMedia.experienceTitle || ''}
                  onChange={(e) =>
                    setNewMedia({ ...newMedia, experienceTitle: e.target.value })
                  }
                  placeholder="e.g. 4D3N Langkawi Luxury Escape"
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
              <div className="sm:col-span-4">
                <label className="block text-xs font-bold text-zinc-600 mb-1">
                  Photo / Video URL (or Upload Photo on Right)
                </label>
                <input
                  type="text"
                  value={newMedia.url || ''}
                  onChange={(e) => setNewMedia({ ...newMedia, url: e.target.value })}
                  placeholder="https://images.unsplash.com/..."
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-bold text-zinc-600 mb-1">
                  Upload Photo File
                </label>
                <label className="flex items-center justify-center gap-1.5 w-full p-3 bg-zinc-100 hover:bg-emerald-50 border border-dashed border-zinc-300 rounded-xl text-xs font-bold text-zinc-700 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-emerald-700" />
                  <span>{newMedia.url?.startsWith('data:') ? 'Photo Ready ✓' : 'Upload Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) =>
                      handleFileUpload(
                        e,
                        (dataUrl) => setNewMedia((prev) => ({ ...prev, type: 'photo', url: dataUrl })),
                        640
                      )
                    }
                  />
                </label>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-bold text-zinc-600 mb-1">
                  Guest Photo / Video Caption
                </label>
                <input
                  type="text"
                  value={newMedia.caption || ''}
                  onChange={(e) => setNewMedia({ ...newMedia, caption: e.target.value })}
                  placeholder="Best trip in Malaysia! Seamless VIP pickup..."
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!newMedia.url || !newMedia.customerName) {
                      showToast('Please provide a photo/video URL (or upload) and customer name.');
                      return;
                    }
                    const item: CustomerMediaItem = {
                      id: `cm-${Date.now()}`,
                      type: (newMedia.type as 'photo' | 'video') || 'photo',
                      url: newMedia.url,
                      posterUrl: newMedia.posterUrl || undefined,
                      customerName: newMedia.customerName,
                      location: newMedia.location || 'Malaysia',
                      experienceTitle: newMedia.experienceTitle || 'Malaysia Holiday Package',
                      caption:
                        newMedia.caption ||
                        'Unforgettable Malaysia holiday experience booked directly with GFK Holidays.',
                      rating: Number(newMedia.rating) || 5,
                      date: newMedia.date || 'Verified Booking'
                    };
                    const updatedList = [item, ...(formStateRef.current.customerMedia || [])];
                    saveToFirebase(
                      { customerMedia: updatedList },
                      'Customer photo/video added & saved to Firebase!'
                    );
                    setNewMedia({
                      type: 'photo',
                      url: '',
                      posterUrl: '',
                      customerName: '',
                      location: 'Kuala Lumpur, Malaysia',
                      experienceTitle: '',
                      caption: '',
                      rating: 5,
                      date: 'Verified Booking'
                    });
                  }}
                  className="w-full bg-zinc-950 hover:bg-zinc-800 text-white p-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add &amp; Save
                </button>
              </div>
            </div>
          </div>

          {/* Existing Customer Media Items List */}
          <div className="bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm">
            <h3 className="text-base font-black text-zinc-950 mb-4">
              Active Customer Photos &amp; Videos ({(formState.customerMedia || []).length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(formState.customerMedia || []).map((item, idx) => (
                <div
                  key={item.id}
                  className="border border-zinc-200 rounded-2xl overflow-hidden bg-zinc-50 flex flex-col justify-between"
                >
                  <div>
                    <div className="relative h-40 bg-zinc-900">
                      {item.type === 'video' ? (
                        <video
                          src={item.url}
                          poster={item.posterUrl}
                          muted
                          loop
                          playsInline
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <img
                          src={item.url}
                          alt={item.customerName}
                          className="w-full h-full object-cover"
                        />
                      )}
                      <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-md bg-zinc-950/80 text-white text-[10px] font-black uppercase">
                        {item.type}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const updated = (formStateRef.current.customerMedia || []).filter(
                            (_, i) => i !== idx
                          );
                          saveToFirebase(
                            { customerMedia: updated },
                            'Customer media removed & saved to Firebase!'
                          );
                        }}
                        className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                        title="Remove item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="p-4 space-y-2">
                      <input
                        type="text"
                        value={item.customerName}
                        onChange={(e) => {
                          const list = [...(formStateRef.current.customerMedia || [])];
                          list[idx] = { ...list[idx], customerName: e.target.value };
                          updateFieldWithAutoSave({ customerMedia: list });
                        }}
                        className="w-full bg-white border border-zinc-200 rounded-lg px-2.5 py-1.5 text-xs font-black text-zinc-900"
                      />
                      <input
                        type="text"
                        value={item.location}
                        onChange={(e) => {
                          const list = [...(formStateRef.current.customerMedia || [])];
                          list[idx] = { ...list[idx], location: e.target.value };
                          updateFieldWithAutoSave({ customerMedia: list });
                        }}
                        className="w-full bg-white border border-zinc-200 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-emerald-700"
                      />
                      <textarea
                        rows={2}
                        value={item.caption}
                        onChange={(e) => {
                          const list = [...(formStateRef.current.customerMedia || [])];
                          list[idx] = { ...list[idx], caption: e.target.value };
                          updateFieldWithAutoSave({ customerMedia: list });
                        }}
                        className="w-full bg-white border border-zinc-200 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-600 resize-none"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 3: SOCIAL MEDIA PRESENCE MANAGER
      ===================================================================== */}
      {activeSubTab === 'social_media' && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm space-y-4">
            <h3 className="text-base font-black text-zinc-950">
              Add Social Media Channel to Homepage &amp; Footer
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
              <div>
                <label className="block text-xs font-bold text-zinc-600 mb-1">
                  Platform
                </label>
                <select
                  value={newSocial.platform || 'Instagram'}
                  onChange={(e) =>
                    setNewSocial({ ...newSocial, platform: e.target.value as any })
                  }
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                >
                  <option value="Instagram">Instagram</option>
                  <option value="TikTok">TikTok</option>
                  <option value="YouTube">YouTube</option>
                  <option value="Facebook">Facebook</option>
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="X">X / Twitter</option>
                  <option value="RED">Xiaohongshu / RED</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-600 mb-1">
                  Handle / Number
                </label>
                <input
                  type="text"
                  value={newSocial.handle || ''}
                  onChange={(e) =>
                    setNewSocial({ ...newSocial, handle: e.target.value })
                  }
                  placeholder="@gfkholidays.my"
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-600 mb-1">
                  Full Profile Link
                </label>
                <input
                  type="text"
                  value={newSocial.url || ''}
                  onChange={(e) =>
                    setNewSocial({ ...newSocial, url: e.target.value })
                  }
                  placeholder="https://instagram.com/..."
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-600 mb-1">
                  Follower / Metric Stat
                </label>
                <input
                  type="text"
                  value={newSocial.followers || ''}
                  onChange={(e) =>
                    setNewSocial({ ...newSocial, followers: e.target.value })
                  }
                  placeholder="128K Followers"
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!newSocial.handle || !newSocial.url) {
                    showToast('Please enter a handle and URL.');
                    return;
                  }
                  const item: SocialMediaChannel = {
                    id: `soc-${Date.now()}`,
                    platform: (newSocial.platform as any) || 'Instagram',
                    handle: newSocial.handle,
                    url: newSocial.url,
                    followers: newSocial.followers || 'Official Channel',
                    highlightText:
                      newSocial.highlightText ||
                      'Follow our latest Malaysia travel stories & package deals',
                    enabled: true
                  };
                  const updated = [...(formStateRef.current.socialChannels || []), item];
                  saveToFirebase(
                    { socialChannels: updated },
                    'Social channel added & saved to Firebase!'
                  );
                  setNewSocial({
                    platform: 'Instagram',
                    handle: '',
                    url: '',
                    followers: '',
                    highlightText: '',
                    enabled: true
                  });
                }}
                className="bg-zinc-950 hover:bg-zinc-800 text-white p-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add &amp; Save
              </button>
            </div>
          </div>

          <div className="bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm space-y-3">
            <h3 className="text-base font-black text-zinc-950 mb-2">
              Manage Active Social Media Channels
            </h3>
            {(formState.socialChannels || []).map((soc, idx) => (
              <div
                key={soc.id}
                className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center p-4 bg-zinc-50 rounded-2xl border border-zinc-200"
              >
                <div className="md:col-span-2 font-black text-xs text-zinc-900">
                  {soc.platform}
                </div>
                <input
                  type="text"
                  value={soc.handle}
                  onChange={(e) => {
                    const list = [...(formStateRef.current.socialChannels || [])];
                    list[idx] = { ...list[idx], handle: e.target.value };
                    updateFieldWithAutoSave({ socialChannels: list });
                  }}
                  className="md:col-span-2 bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs font-bold text-zinc-900"
                />
                <input
                  type="text"
                  value={soc.url}
                  onChange={(e) => {
                    const list = [...(formStateRef.current.socialChannels || [])];
                    list[idx] = { ...list[idx], url: e.target.value };
                    updateFieldWithAutoSave({ socialChannels: list });
                  }}
                  className="md:col-span-3 bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs font-medium text-zinc-700"
                />
                <input
                  type="text"
                  value={soc.followers}
                  onChange={(e) => {
                    const list = [...(formStateRef.current.socialChannels || [])];
                    list[idx] = { ...list[idx], followers: e.target.value };
                    updateFieldWithAutoSave({ socialChannels: list });
                  }}
                  className="md:col-span-2 bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs font-bold text-emerald-700"
                />
                <input
                  type="text"
                  value={soc.highlightText}
                  onChange={(e) => {
                    const list = [...(formStateRef.current.socialChannels || [])];
                    list[idx] = { ...list[idx], highlightText: e.target.value };
                    updateFieldWithAutoSave({ socialChannels: list });
                  }}
                  className="md:col-span-2 bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs text-zinc-600"
                />
                <div className="md:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const list = (formStateRef.current.socialChannels || []).filter(
                        (_, i) => i !== idx
                      );
                      saveToFirebase(
                        { socialChannels: list },
                        'Social channel deleted & saved to Firebase!'
                      );
                    }}
                    className="p-2 text-red-600 hover:bg-red-50 rounded-xl cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          POPULAR HOLIDAY DESTINATIONS SPOTLIGHT MANAGER (LIVE ON HOMEPAGE)
      ===================================================================== */}
      {activeSubTab === 'destinations' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-black text-slate-950 flex items-center gap-2">
                <MapPin className="w-5 h-5 text-[#0066FF]" />
                Popular Holiday Destinations Carousel ({(formState.destinationSpotlights || []).length} Cards)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Directly powers the &quot;Popular holiday destinations&quot; photo cards on the homepage. Clicking &quot;View trip&quot; filters the live catalog to that destination.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  saveToFirebase(
                    { destinationSpotlights: DEFAULT_DESTINATION_SPOTLIGHTS },
                    'Restored default Malaysia Popular Destinations!'
                  )
                }
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
              </button>
              <button
                type="button"
                onClick={() =>
                  saveToFirebase(undefined, 'Popular Destinations saved to Firebase!')
                }
                className="bg-[#0066FF] hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" /> Save Destinations
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end bg-blue-50/50 p-4 rounded-2xl border border-blue-200/80">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Destination Name
              </label>
              <input
                type="text"
                value={newSpotlight.name || ''}
                onChange={(e) => setNewSpotlight({ ...newSpotlight, name: e.target.value })}
                placeholder="e.g. Langkawi"
                className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Short Subtitle (1 line)
              </label>
              <input
                type="text"
                value={newSpotlight.subtitle || ''}
                onChange={(e) => setNewSpotlight({ ...newSpotlight, subtitle: e.target.value })}
                placeholder="Sky Bridge and island views"
                className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Starting Price (RM)
              </label>
              <input
                type="number"
                min={0}
                value={newSpotlight.startingPriceRm ?? ''}
                onChange={(e) =>
                  setNewSpotlight({
                    ...newSpotlight,
                    startingPriceRm: Number(e.target.value) || 0
                  })
                }
                placeholder="499"
                className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900 tabular-nums"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                HD Cover Photo (3:4 Portrait)
              </label>
              <div className="flex items-center gap-2">
                {newSpotlight.imageUrl && (() => {
                  const parsedNew = parsePhotoPosition(newSpotlight.imageUrl);
                  return (
                    <img
                      src={resolveCatalogPhoto(parsedNew.src, IMAGE_MAP, 'kl')}
                      alt="Preview"
                      style={{ objectPosition: parsedNew.objectPosition }}
                      className="w-9 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                  );
                })()}
                <label className="flex-1 flex items-center justify-center gap-1.5 p-2.5 bg-white border border-dashed border-blue-400 hover:border-blue-600 rounded-xl text-xs font-bold text-[#0066FF] cursor-pointer">
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {newSpotlight.imageUrl ? 'Replace HD' : 'Upload HD'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) =>
                      handleHdDestinationUpload(e, (url, cleanFileName) => {
                        setNewSpotlight((prev) => ({
                          ...prev,
                          name: prev.name || cleanFileName,
                          imageUrl: url
                        }));
                        showToast('HD photo ready! Click "Crop & HD" to adjust or "+ Add Card".');
                      })
                    }
                  />
                </label>
                {newSpotlight.imageUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditingSpotlightCrop({
                        target: 'new',
                        photoValue: newSpotlight.imageUrl || '',
                        resolvedUrl: resolveCatalogPhoto(newSpotlight.imageUrl, IMAGE_MAP, 'kl'),
                        label: `Crop & Enhance: ${newSpotlight.name || 'New Destination'}`
                      })
                    }
                    className="px-2.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    title="Crop to 3:4 & Enhance HD Quality"
                  >
                    <Crop className="w-3.5 h-3.5" />
                    <span>Crop</span>
                  </button>
                )}
              </div>
            </div>
            <div className="sm:col-span-2">
              <button
                type="button"
                onClick={() => {
                  if (!newSpotlight.name?.trim()) {
                    showToast('Please enter a Destination Name first.');
                    return;
                  }
                  const cleanName = newSpotlight.name.trim();
                  const item: DestinationSpotlight = {
                    id: `dest-${Date.now()}`,
                    name: cleanName,
                    subtitle: newSpotlight.subtitle?.trim() || 'Direct local tours & stays',
                    imageUrl: newSpotlight.imageUrl || 'kl',
                    filterDestination: newSpotlight.filterDestination?.trim() || cleanName,
                    startingPriceRm: Number(newSpotlight.startingPriceRm) || undefined,
                    enabled: true
                  };
                  const nextList = [
                    ...(formStateRef.current.destinationSpotlights || []),
                    item
                  ];
                  saveToFirebase(
                    { destinationSpotlights: nextList },
                    `Added "${cleanName}" to Popular Destinations!`
                  );
                  setNewSpotlight({
                    name: '',
                    subtitle: '',
                    imageUrl: '',
                    filterDestination: '',
                    startingPriceRm: 299,
                    enabled: true
                  });
                }}
                className="w-full bg-[#0D1B3E] hover:bg-slate-800 text-white p-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add Card
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
            <span>
              Tip: Drag rows or use the up/down arrows to arrange display order on the homepage. Click <strong>Crop &amp; HD</strong> to frame any photo to exact 3:4 card dimensions and sharpen quality.
            </span>
          </div>

          <div className="space-y-3">
            {(formState.destinationSpotlights || []).map((spot, idx, allSpots) => {
              const parsedSpot = parsePhotoPosition(spot.imageUrl);
              const resolvedSpotUrl = resolveCatalogPhoto(parsedSpot.src, IMAGE_MAP, 'langkawi');
              return (
                <div
                  key={spot.id}
                  draggable
                  onDragStart={() => setDraggedSpotlightIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (draggedSpotlightIdx !== null && draggedSpotlightIdx !== idx) {
                      moveDestinationSpotlight(draggedSpotlightIdx, idx);
                    }
                    setDraggedSpotlightIdx(null);
                  }}
                  onDragEnd={() => setDraggedSpotlightIdx(null)}
                  className={`grid grid-cols-1 lg:grid-cols-12 gap-3 items-center p-3.5 rounded-2xl border transition-colors ${
                    draggedSpotlightIdx === idx
                      ? 'bg-blue-50/70 border-[#0066FF] shadow-md'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  {/* Order Controls + 3:4 Preview + Upload / Crop & HD */}
                  <div className="lg:col-span-3 flex items-center gap-2.5">
                    <div className="flex flex-col items-center gap-1 shrink-0">
                      <span
                        title="Drag to reorder"
                        className="text-slate-400 cursor-grab active:cursor-grabbing"
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </span>
                      <span className="text-[10px] font-black text-[#0066FF] bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded tabular-nums">
                        #{idx + 1}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveDestinationSpotlight(idx, idx - 1)}
                          aria-label={`Move ${spot.name} up`}
                          title="Move Up"
                          className="p-1 rounded bg-white border border-slate-200 hover:border-[#0066FF] hover:text-[#0066FF] disabled:opacity-35 text-slate-600 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === allSpots.length - 1}
                          onClick={() => moveDestinationSpotlight(idx, idx + 1)}
                          aria-label={`Move ${spot.name} down`}
                          title="Move Down"
                          className="p-1 rounded bg-white border border-slate-200 hover:border-[#0066FF] hover:text-[#0066FF] disabled:opacity-35 text-slate-600 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <div className="w-14 aspect-[3/4] rounded-xl bg-slate-200 overflow-hidden shrink-0 border border-slate-300 shadow-xs">
                      <img
                        src={resolvedSpotUrl}
                        alt={spot.name}
                        style={{ objectPosition: parsedSpot.objectPosition }}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5 min-w-0">
                      <label className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-[11px] font-bold text-[#0066FF] cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap">
                        <Upload className="w-3 h-3 shrink-0" />
                        <span>HD Photo</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) =>
                            handleHdDestinationUpload(e, (url) => {
                              const list = [...(formStateRef.current.destinationSpotlights || [])];
                              list[idx] = { ...list[idx], imageUrl: url };
                              saveToFirebase(
                                { destinationSpotlights: list },
                                `Uploaded HD photo for "${spot.name}"!`
                              );
                            })
                          }
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingSpotlightCrop({
                            target: idx,
                            photoValue: spot.imageUrl || '',
                            resolvedUrl: resolvedSpotUrl,
                            label: `Crop & HD Enhance: ${spot.name}`
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                        title="Adjust 3:4 crop, focal area & HD enhancement"
                      >
                        <Sparkles className="w-3 h-3 text-blue-300 shrink-0" />
                        <span>Crop &amp; HD</span>
                      </button>
                    </div>
                  </div>

                  <input
                    type="text"
                    value={spot.name}
                    onChange={(e) => {
                      const list = [...(formStateRef.current.destinationSpotlights || [])];
                      list[idx] = { ...list[idx], name: e.target.value };
                      updateFieldWithAutoSave({ destinationSpotlights: list });
                    }}
                    placeholder="Destination Name"
                    className="lg:col-span-2 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900"
                  />
                  <input
                    type="text"
                    value={spot.subtitle}
                    onChange={(e) => {
                      const list = [...(formStateRef.current.destinationSpotlights || [])];
                      list[idx] = { ...list[idx], subtitle: e.target.value };
                      updateFieldWithAutoSave({ destinationSpotlights: list });
                    }}
                    placeholder="Short subtitle"
                    className="lg:col-span-2 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-700"
                  />
                  <input
                    type="text"
                    value={spot.filterDestination}
                    onChange={(e) => {
                      const list = [...(formStateRef.current.destinationSpotlights || [])];
                      list[idx] = { ...list[idx], filterDestination: e.target.value };
                      updateFieldWithAutoSave({ destinationSpotlights: list });
                    }}
                    placeholder="Filter keyword (e.g. Langkawi)"
                    className="lg:col-span-2 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-700"
                  />
                  <input
                    type="number"
                    min={0}
                    value={spot.startingPriceRm ?? ''}
                    onChange={(e) => {
                      const list = [...(formStateRef.current.destinationSpotlights || [])];
                      list[idx] = {
                        ...list[idx],
                        startingPriceRm: Number(e.target.value) || undefined
                      };
                      updateFieldWithAutoSave({ destinationSpotlights: list });
                    }}
                    placeholder="From RM"
                    className="lg:col-span-1 bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-900 tabular-nums"
                  />
                  <div className="lg:col-span-2 flex items-center justify-end gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={spot.enabled !== false}
                        onChange={(e) => {
                          const list = [...(formStateRef.current.destinationSpotlights || [])];
                          list[idx] = { ...list[idx], enabled: e.target.checked };
                          saveToFirebase(
                            { destinationSpotlights: list },
                            `${spot.name} ${e.target.checked ? 'shown' : 'hidden'} on homepage!`
                          );
                        }}
                        className="w-3.5 h-3.5 accent-[#0066FF]"
                      />
                      <span>Live</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const list = (formStateRef.current.destinationSpotlights || []).filter(
                          (_, i) => i !== idx
                        );
                        saveToFirebase(
                          { destinationSpotlights: list },
                          `Removed "${spot.name}" from Popular Destinations.`
                        );
                      }}
                      className="p-2 text-rose-600 hover:bg-rose-50 rounded-xl cursor-pointer"
                      title="Delete Destination"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {/* =====================================================================
          SUB-TAB 5: SEO & TRENDING MALAYSIA KEYWORDS MANAGER
      ===================================================================== */}
      {activeSubTab === 'seo' && (
        <div className="bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm space-y-5 max-w-4xl">
          <div className="flex items-center justify-between border-b border-zinc-100 pb-4">
            <div>
              <h3 className="text-base font-black text-zinc-950">
                Search Engine Optimization (SEO) — India, Malaysia &amp; SG / SEA
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Dynamically updates &lt;title&gt;, meta description, OpenGraph, hreflang &amp; regional keywords for India, Malaysia, Singapore &amp; Southeast Asia
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                saveToFirebase(
                  {
                    seoTitle:
                      'GFK Holidays | Malaysia Tours – India, MY, SG & SEA',
                    seoDescription:
                      'Book Malaysia tours, tickets, hotels & transfers direct with GFK Holidays. Instant INR, MYR & SGD rates for India, Malaysia, Singapore & SEA travelers.',
                    seoKeywords: DEFAULT_SEO_KEYWORDS
                  },
                  'Loaded India, Malaysia & SG/SEA SEO settings & saved!'
                )
              }
              className="text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-3.5 py-2 rounded-xl cursor-pointer"
            >
              Load India, MY &amp; SG/SEA SEO Preset
            </button>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-bold text-zinc-700">
                SEO Page Title (&lt;title&gt; &amp; og:title)
              </label>
              <span className="text-[11px] font-semibold text-zinc-400">
                {(formState.seoTitle || '').length}/60 chars recommended
              </span>
            </div>
            <input
              type="text"
              value={formState.seoTitle || ''}
              onChange={(e) =>
                updateFieldWithAutoSave({ seoTitle: e.target.value })
              }
              className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-bold text-zinc-700">
                SEO Meta Description (&lt;meta name="description"&gt; &amp; og:description)
              </label>
              <span className="text-[11px] font-semibold text-zinc-400">
                {(formState.seoDescription || '').length}/160 chars recommended
              </span>
            </div>
            <textarea
              rows={3}
              value={formState.seoDescription || ''}
              onChange={(e) =>
                updateFieldWithAutoSave({ seoDescription: e.target.value })
              }
              className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900 resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 mb-1.5">
              Regional Travel Keywords — India, Malaysia &amp; SG / SEA (Comma-Separated)
            </label>
            <textarea
              rows={4}
              value={formState.seoKeywords || ''}
              onChange={(e) =>
                updateFieldWithAutoSave({ seoKeywords: e.target.value })
              }
              className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-semibold text-zinc-800 resize-none"
            />
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 6: BOTTOM PARTNER TICKER ANIMATION (LEFT/RIGHT)
      ===================================================================== */}
      {activeSubTab === 'partner_marquee' && (
        <div className="bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm space-y-6 max-w-5xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-100 pb-4">
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded border border-emerald-200">
                BOTTOM WEBSITE PARTNER TICKER ANIMATION (LEFT / RIGHT)
              </span>
              <h3 className="text-base font-black text-zinc-950 mt-2">
                Partner Photos Marquee Animation Manager ({(formState.partnerMarqueeLogos || []).length} Logos)
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Presents uploaded partner photos and logos in a smooth left-to-right or right-to-left horizontal ticker at the bottom of the website.
              </p>
            </div>
            <button
              type="button"
              onClick={() => saveToFirebase(undefined, 'Partner Marquee Ticker settings saved to Firebase!')}
              className="bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" /> Save Marquee to Firebase
            </button>
          </div>

          {/* Marquee Settings Controls */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-zinc-50 p-4 rounded-2xl border border-zinc-200">
            <div className="flex items-center justify-between">
              <div>
                <label className="text-xs font-bold text-zinc-900 block">Enable Marquee Ticker</label>
                <span className="text-[11px] text-zinc-500">Show/hide bottom banner</span>
              </div>
              <input
                type="checkbox"
                checked={formState.partnerMarqueeEnabled !== false}
                onChange={(e) => updateFieldWithAutoSave({ partnerMarqueeEnabled: e.target.checked })}
                className="w-4 h-4 text-emerald-600 rounded border-zinc-300 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-900 mb-1">Animation Direction</label>
              <select
                value={formState.partnerMarqueeDirection || 'left'}
                onChange={(e) => updateFieldWithAutoSave({ partnerMarqueeDirection: e.target.value as any })}
                className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
              >
                <option value="left">Left to Right (Scroll Right)</option>
                <option value="right">Right to Left (Scroll Left)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-900 mb-1">Animation Speed</label>
              <select
                value={formState.partnerMarqueeSpeed || 'normal'}
                onChange={(e) => updateFieldWithAutoSave({ partnerMarqueeSpeed: e.target.value as any })}
                className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
              >
                <option value="slow">Slow (Relaxed pace)</option>
                <option value="normal">Normal (Standard)</option>
                <option value="fast">Fast (Dynamic)</option>
              </select>
            </div>
          </div>

          {/* Add New Marquee Logo */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end bg-emerald-50/40 p-4 rounded-2xl border border-emerald-200">
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-bold text-zinc-700 mb-1">Partner / Brand Name</label>
              <input
                type="text"
                value={newMarqueeLogo.name || ''}
                onChange={(e) => setNewMarqueeLogo({ ...newMarqueeLogo, name: e.target.value })}
                placeholder="e.g. Booking.com"
                className="w-full p-2.5 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-zinc-700 mb-1">Category</label>
              <select
                value={newMarqueeLogo.category || 'ota'}
                onChange={(e) => setNewMarqueeLogo({ ...newMarqueeLogo, category: e.target.value as any })}
                className="w-full p-2.5 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
              >
                <option value="ota">OTA / Platform</option>
                <option value="hotel">Hotel</option>
                <option value="flight">Airline</option>
                <option value="transport">Transport</option>
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-bold text-zinc-700 mb-1">Upload Transparent / White Logo (PNG, SVG, WebP)</label>
              <div className="flex items-center gap-2">
                {newMarqueeLogo.logoUrl && (
                  <div className="w-16 h-10 rounded-lg bg-white border border-zinc-200 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                    <img src={newMarqueeLogo.logoUrl} alt="Preview" className="max-h-full max-w-full object-contain mix-blend-multiply" />
                  </div>
                )}
                <label className="flex-1 flex items-center justify-center gap-1.5 p-2.5 bg-white border border-dashed border-emerald-400 hover:border-emerald-600 rounded-xl text-xs font-bold text-emerald-700 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span className="truncate">{newMarqueeLogo.logoUrl ? 'Change Logo' : 'Upload Logo'}</span>
                  <input
                    type="file"
                    accept="image/png,image/svg+xml,image/webp,image/*"
                    className="hidden"
                    onChange={(e) =>
                      handleFileUpload(e, (dataUrl, cleanName) => {
                        setNewMarqueeLogo(prev => ({
                          ...prev,
                          name: prev.name || cleanName,
                          logoUrl: dataUrl
                        }));
                        showToast('Transparent/white logo loaded! Click "+ Add to Ticker".');
                      })
                    }
                  />
                </label>
              </div>
            </div>
            <div className="sm:col-span-3">
              <button
                type="button"
                onClick={() => {
                  if (!newMarqueeLogo.name && !newMarqueeLogo.logoUrl) {
                    showToast('Please provide a partner name or logo photo.');
                    return;
                  }
                  const name = newMarqueeLogo.name || 'Verified Partner';
                  const fallback = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 56" width="220" height="56"><text x="110" y="36" text-anchor="middle" fill="#18181b" font-family="Plus Jakarta Sans, Arial, sans-serif" font-weight="800" font-size="22">${name.replace(/[<>&"']/g, '')}</text></svg>`)}`;
                  const item: PartnerLogoItem = {
                    id: `pm-${Date.now()}`,
                    category: (newMarqueeLogo.category as any) || 'ota',
                    name,
                    logoUrl: newMarqueeLogo.logoUrl || fallback,
                    subtitle: newMarqueeLogo.subtitle || 'Verified Alliance Partner',
                    badgeText: 'Verified',
                    verified: true
                  };
                  const updated = [...(formStateRef.current.partnerMarqueeLogos || []), item];
                  saveToFirebase({ partnerMarqueeLogos: updated }, `Added "${name}" to Partner Marquee & saved!`);
                  setNewMarqueeLogo({ name: '', category: 'ota', logoUrl: '', subtitle: 'Verified Alliance Partner', badgeText: 'Verified' });
                }}
                className="w-full bg-zinc-950 hover:bg-zinc-800 text-white p-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add to Ticker
              </button>
            </div>
          </div>

          {/* Marquee Logos List (White Background Preview — Only Logos Appear on Website) */}
          <div className="space-y-3">
            {(formState.partnerMarqueeLogos || []).map((logo, idx) => (
              <div key={logo.id} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center p-3.5 bg-zinc-50 rounded-2xl border border-zinc-200">
                <div className="md:col-span-3 flex items-center gap-2.5">
                  <div className="w-24 h-12 rounded-xl bg-white border border-zinc-200 flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                    <img src={logo.logoUrl} alt={logo.name} className="max-h-full max-w-full object-contain mix-blend-multiply" />
                  </div>
                  <label className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-zinc-300 text-[11px] font-bold text-zinc-800 cursor-pointer flex items-center gap-1 shrink-0">
                    <Upload className="w-3 h-3 text-emerald-700" />
                    <span>Logo</span>
                    <input
                      type="file"
                      accept="image/png,image/svg+xml,image/webp,image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleFileUpload(e, (dataUrl) => {
                          const list = [...(formStateRef.current.partnerMarqueeLogos || [])];
                          list[idx] = { ...list[idx], logoUrl: dataUrl };
                          saveToFirebase({ partnerMarqueeLogos: list }, `Updated logo for "${logo.name}"!`);
                        })
                      }
                    />
                  </label>
                </div>
                <select
                  value={logo.category || 'ota'}
                  onChange={(e) => {
                    const list = [...(formStateRef.current.partnerMarqueeLogos || [])];
                    list[idx] = { ...list[idx], category: e.target.value as any };
                    updateFieldWithAutoSave({ partnerMarqueeLogos: list });
                  }}
                  className="md:col-span-2 bg-white border border-zinc-200 rounded-xl px-2.5 py-2 text-xs font-bold text-zinc-800"
                >
                  <option value="ota">OTA</option>
                  <option value="hotel">Hotel</option>
                  <option value="flight">Airline</option>
                  <option value="transport">Transport</option>
                </select>
                <input
                  type="text"
                  value={logo.name}
                  onChange={(e) => {
                    const list = [...(formStateRef.current.partnerMarqueeLogos || [])];
                    list[idx] = { ...list[idx], name: e.target.value };
                    updateFieldWithAutoSave({ partnerMarqueeLogos: list });
                  }}
                  className="md:col-span-3 bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs font-bold text-zinc-900"
                  placeholder="Partner Name (tooltip/modal only)"
                />
                <input
                  type="text"
                  value={logo.subtitle}
                  onChange={(e) => {
                    const list = [...(formStateRef.current.partnerMarqueeLogos || [])];
                    list[idx] = { ...list[idx], subtitle: e.target.value };
                    updateFieldWithAutoSave({ partnerMarqueeLogos: list });
                  }}
                  className="md:col-span-3 bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs text-zinc-700"
                  placeholder="Subtitle (modal only)"
                />
                <div className="md:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const list = (formStateRef.current.partnerMarqueeLogos || []).filter((_, i) => i !== idx);
                      saveToFirebase({ partnerMarqueeLogos: list }, `Removed "${logo.name}" from Marquee!`);
                    }}
                    className="p-2 text-red-600 hover:bg-red-50 rounded-xl cursor-pointer"
                    title="Delete Partner Logo"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 8: AVAILABLE FLIGHTS & UPCOMING TRIP STATUS MANAGER
      ===================================================================== */}
      {activeSubTab === 'flights_cms' && (
        <div className="bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm space-y-6 max-w-6xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-100 pb-4">
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-sky-800 bg-sky-50 px-2.5 py-1 rounded border border-sky-200">
                FIXED OPERATOR INVENTORY · NO FARE SEARCH
              </span>
              <h3 className="text-base font-black text-zinc-950 mt-2">
                Upcoming Trips — Available Flights &amp; Live Status ({(formState.availableFlights || []).length} Flights)
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Post flights available directly with GFK Holidays and update live departure status (`ON TIME`, `LIMITED SEATS`, `BOARDING`, `DELAYED`, `DEPARTED`) for mobile &amp; desktop users.
              </p>
            </div>
            <button
              type="button"
              onClick={() => saveToFirebase(undefined, 'Available flights & status saved to Firebase!')}
              className="bg-sky-700 hover:bg-sky-800 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Check className="w-3.5 h-3.5" /> Save Flights to Firebase
            </button>
          </div>

          {/* Add New Available Flight */}
          <div className="bg-sky-50/40 border border-sky-200 rounded-2xl p-4 space-y-3">
            <h4 className="text-xs font-black text-zinc-900">Post New Available Flight Allotment</h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Airline</label>
                <input
                  type="text"
                  value={newFlight.airline || ''}
                  onChange={(e) => setNewFlight({ ...newFlight, airline: e.target.value })}
                  placeholder="Malaysia Airlines"
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Flight Code</label>
                <input
                  type="text"
                  value={newFlight.flightNumber || ''}
                  onChange={(e) => setNewFlight({ ...newFlight, flightNumber: e.target.value.toUpperCase() })}
                  placeholder="MH 1432"
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Origin Airport</label>
                <input
                  type="text"
                  value={newFlight.originCode || ''}
                  onChange={(e) => setNewFlight({ ...newFlight, originCode: e.target.value.toUpperCase() })}
                  placeholder="KUL"
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Destination Code</label>
                <input
                  type="text"
                  value={newFlight.destinationCode || ''}
                  onChange={(e) => setNewFlight({ ...newFlight, destinationCode: e.target.value.toUpperCase() })}
                  placeholder="LGK"
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Destination City</label>
                <input
                  type="text"
                  value={newFlight.destinationCity || ''}
                  onChange={(e) => setNewFlight({ ...newFlight, destinationCity: e.target.value })}
                  placeholder="Langkawi"
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Departure Date</label>
                <input
                  type="date"
                  value={newFlight.departureDate || ''}
                  onChange={(e) => setNewFlight({ ...newFlight, departureDate: e.target.value })}
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Dep Time</label>
                <input
                  type="text"
                  value={newFlight.departureTime || ''}
                  onChange={(e) => setNewFlight({ ...newFlight, departureTime: e.target.value })}
                  placeholder="09:30"
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Arr Time</label>
                <input
                  type="text"
                  value={newFlight.arrivalTime || ''}
                  onChange={(e) => setNewFlight({ ...newFlight, arrivalTime: e.target.value })}
                  placeholder="10:35"
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Status</label>
                <select
                  value={newFlight.status || 'ON TIME'}
                  onChange={(e) => setNewFlight({ ...newFlight, status: e.target.value as any })}
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                >
                  <option value="ON TIME">ON TIME</option>
                  <option value="SCHEDULED">SCHEDULED</option>
                  <option value="LIMITED SEATS">LIMITED SEATS</option>
                  <option value="BOARDING">BOARDING</option>
                  <option value="DELAYED">DELAYED</option>
                  <option value="DEPARTED">DEPARTED</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Seats Left</label>
                <input
                  type="number"
                  value={newFlight.seatsAvailable ?? 10}
                  onChange={(e) => setNewFlight({ ...newFlight, seatsAvailable: Number(e.target.value) })}
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Fixed Fare (RM)</label>
                <input
                  type="number"
                  value={newFlight.farePerPax ?? 199}
                  onChange={(e) => setNewFlight({ ...newFlight, farePerPax: Number(e.target.value) })}
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Baggage</label>
                <input
                  type="text"
                  value={newFlight.baggage || ''}
                  onChange={(e) => setNewFlight({ ...newFlight, baggage: e.target.value })}
                  placeholder="20kg Checked"
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-9">
                <label className="block text-[10px] font-bold text-zinc-600 mb-1">Linked Upcoming Trip / Tour Name</label>
                <input
                  type="text"
                  value={newFlight.tripTitle || ''}
                  onChange={(e) => setNewFlight({ ...newFlight, tripTitle: e.target.value })}
                  placeholder="e.g. Langkawi Luxury Overwater Escape Departure"
                  className="w-full p-2 bg-white border border-zinc-200 rounded-xl text-xs font-semibold text-zinc-900"
                />
              </div>
              <div className="sm:col-span-3">
                <button
                  type="button"
                  onClick={() => {
                    if (!newFlight.flightNumber || !newFlight.airline) {
                      showToast('Please enter Airline and Flight Code.');
                      return;
                    }
                    const item: AvailableFlight = {
                      id: `fl-${Date.now()}`,
                      airline: newFlight.airline || 'Malaysia Airlines',
                      flightNumber: newFlight.flightNumber || 'MH 100',
                      originCode: newFlight.originCode || 'KUL',
                      originCity: newFlight.originCity || 'Kuala Lumpur',
                      destinationCode: newFlight.destinationCode || 'LGK',
                      destinationCity: newFlight.destinationCity || 'Langkawi',
                      departureDate: newFlight.departureDate || '2026-12-10',
                      departureTime: newFlight.departureTime || '09:30',
                      arrivalTime: newFlight.arrivalTime || '10:35',
                      tripTitle: newFlight.tripTitle || '',
                      status: (newFlight.status as AvailableFlight['status']) || 'ON TIME',
                      seatsAvailable: Number(newFlight.seatsAvailable ?? 10),
                      farePerPax: Number(newFlight.farePerPax ?? 199),
                      cabinClass: newFlight.cabinClass || 'Economy',
                      baggage: newFlight.baggage || '20kg Checked'
                    };
                    const updated = [...(formStateRef.current.availableFlights || []), item];
                    saveToFirebase({ availableFlights: updated }, `Posted ${item.airline} ${item.flightNumber} & saved!`);
                    setNewFlight({ ...newFlight, flightNumber: '', tripTitle: '' });
                  }}
                  className="w-full bg-zinc-950 hover:bg-zinc-800 text-white p-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Post Flight
                </button>
              </div>
            </div>
          </div>

          {/* Existing Flights Quick Status & Seats Editor */}
          <div className="space-y-2.5">
            {(formState.availableFlights || []).map((fl, idx) => (
              <div
                key={fl.id}
                className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center p-3.5 bg-zinc-50 rounded-2xl border border-zinc-200"
              >
                <div className="md:col-span-3">
                  <div className="text-xs font-black text-zinc-950">
                    {fl.airline} · <span className="font-mono text-sky-700">{fl.flightNumber}</span>
                  </div>
                  <div className="text-[11px] font-semibold text-zinc-500">
                    {fl.originCode} → {fl.destinationCode} ({fl.departureDate})
                  </div>
                </div>

                <input
                  type="text"
                  value={fl.tripTitle || ''}
                  onChange={(e) => {
                    const list = [...(formStateRef.current.availableFlights || [])];
                    list[idx] = { ...list[idx], tripTitle: e.target.value };
                    updateFieldWithAutoSave({ availableFlights: list });
                  }}
                  placeholder="Linked Upcoming Trip"
                  className="md:col-span-3 bg-white border border-zinc-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-zinc-900"
                />

                <select
                  value={fl.status}
                  onChange={(e) => {
                    const list = [...(formStateRef.current.availableFlights || [])];
                    list[idx] = { ...list[idx], status: e.target.value as AvailableFlight['status'] };
                    saveToFirebase({ availableFlights: list }, `${fl.flightNumber} status updated to ${e.target.value}!`);
                  }}
                  className="md:col-span-2 bg-white border border-zinc-300 rounded-xl px-2.5 py-1.5 text-xs font-black text-zinc-900"
                >
                  <option value="ON TIME">ON TIME</option>
                  <option value="SCHEDULED">SCHEDULED</option>
                  <option value="LIMITED SEATS">LIMITED SEATS</option>
                  <option value="BOARDING">BOARDING</option>
                  <option value="DELAYED">DELAYED</option>
                  <option value="DEPARTED">DEPARTED</option>
                </select>

                <div className="md:col-span-2 flex items-center gap-1.5">
                  <input
                    type="number"
                    value={fl.seatsAvailable}
                    onChange={(e) => {
                      const list = [...(formStateRef.current.availableFlights || [])];
                      list[idx] = { ...list[idx], seatsAvailable: Number(e.target.value) };
                      updateFieldWithAutoSave({ availableFlights: list });
                    }}
                    className="w-16 bg-white border border-zinc-200 rounded-xl px-2 py-1.5 text-xs font-bold text-zinc-900"
                    title="Seats Left"
                  />
                  <span className="text-[10px] font-bold text-zinc-500">seats</span>
                </div>

                <div className="md:col-span-1 flex items-center gap-1">
                  <span className="text-[10px] font-bold text-zinc-500">RM</span>
                  <input
                    type="number"
                    value={fl.farePerPax}
                    onChange={(e) => {
                      const list = [...(formStateRef.current.availableFlights || [])];
                      list[idx] = { ...list[idx], farePerPax: Number(e.target.value) };
                      updateFieldWithAutoSave({ availableFlights: list });
                    }}
                    className="w-full bg-white border border-zinc-200 rounded-xl px-2 py-1.5 text-xs font-bold text-zinc-900"
                  />
                </div>

                <div className="md:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const list = (formStateRef.current.availableFlights || []).filter((_, i) => i !== idx);
                      saveToFirebase({ availableFlights: list }, `Removed flight ${fl.flightNumber}!`);
                    }}
                    className="p-2 text-red-600 hover:bg-red-50 rounded-xl cursor-pointer"
                    title="Delete Flight"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 9: ONGOING PACKAGE POSTERS MANAGER
      ===================================================================== */}
      {activeSubTab === 'posters_cms' && (
        <div className="bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm space-y-6 max-w-5xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-100 pb-4">
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-amber-800 bg-amber-50 px-2.5 py-1 rounded border border-amber-200">
                MOBILE SCROLL-DOWN CAMPAIGN POSTERS
              </span>
              <h3 className="text-base font-black text-zinc-950 mt-2">
                Ongoing Package Posters &amp; Active Campaigns ({(formState.packagePosters || []).length} Posters)
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Upload campaign poster graphics shown in the Ongoing Package Posters section when customers scroll down on mobile.
              </p>
            </div>
            <button
              type="button"
              onClick={() => saveToFirebase(undefined, 'Ongoing package posters saved to Firebase!')}
              className="bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Check className="w-3.5 h-3.5" /> Save Posters to Firebase
            </button>
          </div>

          {/* Add New Poster */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end bg-amber-50/40 p-4 rounded-2xl border border-amber-200">
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-bold text-zinc-700 mb-1">Poster Title</label>
              <input
                type="text"
                value={newPoster.title || ''}
                onChange={(e) => setNewPoster({ ...newPoster, title: e.target.value })}
                placeholder="Langkawi Year-End Sale"
                className="w-full p-2.5 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-bold text-zinc-700 mb-1">Subtitle / Offer</label>
              <input
                type="text"
                value={newPoster.subtitle || ''}
                onChange={(e) => setNewPoster({ ...newPoster, subtitle: e.target.value })}
                placeholder="Includes Sunset Yacht & SkyCab"
                className="w-full p-2.5 bg-white border border-zinc-200 rounded-xl text-xs text-zinc-800"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-zinc-700 mb-1">Price Label</label>
              <input
                type="text"
                value={newPoster.priceLabel || ''}
                onChange={(e) => setNewPoster({ ...newPoster, priceLabel: e.target.value })}
                placeholder="From RM 1,899"
                className="w-full p-2.5 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-zinc-700 mb-1">Poster Photo</label>
              <label className="w-full flex items-center justify-center gap-1.5 p-2.5 bg-white border border-dashed border-amber-400 hover:border-amber-600 rounded-xl text-xs font-bold text-amber-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span className="truncate">{newPoster.imageUrl ? 'Photo Ready' : 'Upload'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    handleFileUpload(e, (dataUrl, cleanName) => {
                      setNewPoster((prev) => ({
                        ...prev,
                        title: prev.title || cleanName,
                        imageUrl: dataUrl
                      }));
                      showToast('Poster image ready! Click "+ Add Poster".');
                    }, 900)
                  }
                />
              </label>
            </div>
            <div className="sm:col-span-2">
              <button
                type="button"
                onClick={() => {
                  if (!newPoster.title && !newPoster.imageUrl) {
                    showToast('Please enter a Poster Title or upload a poster photo.');
                    return;
                  }
                  const poster: PackagePoster = {
                    id: `pp-${Date.now()}`,
                    title: newPoster.title || 'Malaysia Featured Campaign',
                    subtitle: newPoster.subtitle || 'Direct local operator package offer',
                    badge: newPoster.badge || 'ONGOING CAMPAIGN',
                    tag: newPoster.tag || 'Direct Package',
                    imageUrl:
                      newPoster.imageUrl ||
                      'https://images.unsplash.com/photo-1544735716-392fe2489ffa?auto=format&fit=crop&w=900&q=80',
                    destination: newPoster.destination || 'Malaysia',
                    priceLabel: newPoster.priceLabel || 'From RM 899',
                    validUntil: newPoster.validUntil || 'Limited Allocation'
                  };
                  const updated = [...(formStateRef.current.packagePosters || []), poster];
                  saveToFirebase({ packagePosters: updated }, `Added poster "${poster.title}"!`);
                  setNewPoster({
                    title: '',
                    subtitle: '',
                    badge: 'ONGOING CAMPAIGN',
                    tag: 'Direct Package',
                    imageUrl: '',
                    destination: 'Langkawi, Malaysia',
                    priceLabel: 'From RM 899'
                  });
                }}
                className="w-full bg-zinc-950 hover:bg-zinc-800 text-white p-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add Poster
              </button>
            </div>
          </div>

          {/* Existing Posters */}
          <div className="space-y-3">
            {(formState.packagePosters || []).map((poster, idx) => (
              <div
                key={poster.id}
                className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center p-3.5 bg-zinc-50 rounded-2xl border border-zinc-200"
              >
                <div className="md:col-span-2 flex items-center gap-2">
                  <div className="w-16 h-12 rounded-xl bg-zinc-900 overflow-hidden shrink-0 border border-zinc-300">
                    <img src={poster.imageUrl} alt={poster.title} className="w-full h-full object-cover" />
                  </div>
                  <label className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[11px] font-bold text-amber-800 cursor-pointer">
                    <span>Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleFileUpload(e, (dataUrl) => {
                          const list = [...(formStateRef.current.packagePosters || [])];
                          list[idx] = { ...list[idx], imageUrl: dataUrl };
                          saveToFirebase({ packagePosters: list }, `Updated poster image for "${poster.title}"!`);
                        }, 900)
                      }
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={poster.title}
                  onChange={(e) => {
                    const list = [...(formStateRef.current.packagePosters || [])];
                    list[idx] = { ...list[idx], title: e.target.value };
                    updateFieldWithAutoSave({ packagePosters: list });
                  }}
                  className="md:col-span-3 bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs font-black text-zinc-900"
                  placeholder="Poster Title"
                />
                <input
                  type="text"
                  value={poster.subtitle}
                  onChange={(e) => {
                    const list = [...(formStateRef.current.packagePosters || [])];
                    list[idx] = { ...list[idx], subtitle: e.target.value };
                    updateFieldWithAutoSave({ packagePosters: list });
                  }}
                  className="md:col-span-4 bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs text-zinc-700"
                  placeholder="Offer Description"
                />
                <input
                  type="text"
                  value={poster.priceLabel}
                  onChange={(e) => {
                    const list = [...(formStateRef.current.packagePosters || [])];
                    list[idx] = { ...list[idx], priceLabel: e.target.value };
                    updateFieldWithAutoSave({ packagePosters: list });
                  }}
                  className="md:col-span-2 bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs font-bold text-emerald-700"
                  placeholder="Price Label"
                />
                <div className="md:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const list = (formStateRef.current.packagePosters || []).filter((_, i) => i !== idx);
                      saveToFirebase({ packagePosters: list }, `Removed poster "${poster.title}"!`);
                    }}
                    className="p-2 text-red-600 hover:bg-red-50 rounded-xl cursor-pointer"
                    title="Delete Poster"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 10: VIATOR, TRIPADVISOR & MARKETPLACE PORTALS CMS
      ===================================================================== */}
      {activeSubTab === 'marketplace_cms' && (
        <div className="bg-white border border-zinc-200 rounded-3xl p-6 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-100 pb-4">
            <div>
              <h3 className="text-lg font-black text-zinc-950">
                Viator, TripAdvisor &amp; Official Marketplace Portals
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Configure your Viator, TripAdvisor, GetYourGuide, and Klook booking URLs, conversion perks, and marketplace section headline.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const newPartner: OtaPartner = {
                    id: `ota-${Date.now()}`,
                    name: 'New Marketplace Portal',
                    roleBadge: 'Verified Official Partner',
                    description: 'Book our Malaysia tours with traveler protection and flexible cancellation.',
                    rating: '4.9 / 5.0',
                    reviewsCount: '1,200+ Bookings',
                    accentColor: '#00AA6C',
                    url: 'https://www.viator.com',
                    verified: true,
                    ctaLabel: 'Book via Portal',
                    perks: ['Reserve Now & Pay Later', 'Free 24h Cancellation']
                  };
                  const list = [newPartner, ...(formStateRef.current.otaPartners || [])];
                  saveToFirebase({ otaPartners: list }, 'Added Marketplace Portal!');
                }}
                className="bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Marketplace Portal
              </button>
              <button
                type="button"
                onClick={() =>
                  saveToFirebase(
                    {
                      otaPartners: DEFAULT_OTA_PARTNERS,
                      otaSectionTitle: 'Book via Viator & TripAdvisor or Reserve Direct',
                      otaSectionSubtitle:
                        'Prefer global traveler protection, Reserve Now & Pay Later, or free 24-hour cancellation? Book our licensed Malaysia tours seamlessly through Viator and TripAdvisor—or lock direct operator rates below.'
                    },
                    'Restored default Viator & TripAdvisor Marketplace portals!'
                  )
                }
                className="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-zinc-50 border border-zinc-200 rounded-2xl p-4">
            <div>
              <label className="text-[11px] font-bold text-zinc-600 block mb-1">
                Marketplace Section Headline
              </label>
              <input
                type="text"
                value={formState.otaSectionTitle || ''}
                onChange={(e) => updateFieldWithAutoSave({ otaSectionTitle: e.target.value })}
                className="w-full bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs font-bold text-zinc-900"
                placeholder="Book via Viator & TripAdvisor or Reserve Direct"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-zinc-600 block mb-1">
                Marketplace Section Subtitle
              </label>
              <input
                type="text"
                value={formState.otaSectionSubtitle || ''}
                onChange={(e) => updateFieldWithAutoSave({ otaSectionSubtitle: e.target.value })}
                className="w-full bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs text-zinc-800"
                placeholder="Reserve now & pay later, free 24h cancellation..."
              />
            </div>
          </div>

          <div className="space-y-4">
            {(formState.otaPartners || DEFAULT_OTA_PARTNERS).map((partner, idx) => (
              <div
                key={partner.id}
                className="bg-zinc-50 border border-zinc-200 rounded-2xl p-4 space-y-3"
              >
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                  <div className="md:col-span-2 flex items-center gap-2">
                    <div className="w-14 h-10 rounded-xl bg-white border border-zinc-200 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                      {partner.logoUrl ? (
                        <img
                          src={partner.logoUrl}
                          alt={partner.name}
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <span className="text-[10px] font-black text-zinc-700">
                          {partner.name.slice(0, 4)}
                        </span>
                      )}
                    </div>
                    <label className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-bold text-emerald-800 cursor-pointer flex items-center gap-1 shrink-0">
                      <Upload className="w-3 h-3" />
                      <span>Logo</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          handleFileUpload(e, (dataUrl) => {
                            const list = (formStateRef.current.otaPartners || DEFAULT_OTA_PARTNERS).map((p) =>
                              p.id === partner.id ? { ...p, logoUrl: dataUrl } : p
                            );
                            const syncedMarquee = syncPartnerMarqueeWithOta(partner.name, dataUrl);
                            saveToFirebase(
                              { otaPartners: list, partnerMarqueeLogos: syncedMarquee },
                              `Uploaded & saved new logo for "${partner.name}"!`
                            );
                          })
                        }
                      />
                    </label>
                  </div>
                  <div className="md:col-span-3">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase block mb-1">
                      Portal Name
                    </label>
                    <input
                      type="text"
                      value={partner.name}
                      onChange={(e) => {
                        const list = (formStateRef.current.otaPartners || DEFAULT_OTA_PARTNERS).map((p) =>
                          p.id === partner.id ? { ...p, name: e.target.value } : p
                        );
                        updateFieldWithAutoSave({ otaPartners: list });
                      }}
                      className="w-full bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs font-black text-zinc-900"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase block mb-1">
                      Role Badge
                    </label>
                    <input
                      type="text"
                      value={partner.roleBadge}
                      onChange={(e) => {
                        const list = (formStateRef.current.otaPartners || DEFAULT_OTA_PARTNERS).map((p) =>
                          p.id === partner.id ? { ...p, roleBadge: e.target.value } : p
                        );
                        updateFieldWithAutoSave({ otaPartners: list });
                      }}
                      className="w-full bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs font-semibold text-zinc-800"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase block mb-1">
                      Booking Portal URL
                    </label>
                    <input
                      type="text"
                      value={partner.url || ''}
                      onChange={(e) => {
                        const list = (formStateRef.current.otaPartners || DEFAULT_OTA_PARTNERS).map((p) =>
                          p.id === partner.id ? { ...p, url: e.target.value } : p
                        );
                        updateFieldWithAutoSave({ otaPartners: list });
                      }}
                      className="w-full bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs font-semibold text-emerald-700"
                      placeholder="https://www.viator.com/..."
                    />
                  </div>
                  <div className="md:col-span-2 flex items-end justify-end gap-2 pt-4">
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(partner.verified)}
                        onChange={(e) => {
                          const list = (formStateRef.current.otaPartners || DEFAULT_OTA_PARTNERS).map((p) =>
                            p.id === partner.id ? { ...p, verified: e.target.checked } : p
                          );
                          saveToFirebase({ otaPartners: list }, `Updated verified badge for ${partner.name}`);
                        }}
                        className="accent-emerald-600"
                      />
                      Verified
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const list = (formStateRef.current.otaPartners || DEFAULT_OTA_PARTNERS).filter(
                          (p) => p.id !== partner.id
                        );
                        saveToFirebase({ otaPartners: list }, `Removed ${partner.name}`);
                      }}
                      className="p-2 text-red-600 hover:bg-red-50 rounded-xl cursor-pointer"
                      title="Delete Portal"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-2">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase block mb-1">
                      CTA Button Label
                    </label>
                    <input
                      type="text"
                      value={partner.ctaLabel || ''}
                      onChange={(e) => {
                        const list = [...(formStateRef.current.otaPartners || DEFAULT_OTA_PARTNERS)];
                        list[idx] = { ...list[idx], ctaLabel: e.target.value };
                        updateFieldWithAutoSave({ otaPartners: list });
                      }}
                      placeholder={`Book on ${partner.name}`}
                      className="w-full bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs font-bold text-zinc-900"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase block mb-1">
                      Platform Rating
                    </label>
                    <input
                      type="text"
                      value={partner.rating}
                      onChange={(e) => {
                        const list = [...(formStateRef.current.otaPartners || DEFAULT_OTA_PARTNERS)];
                        list[idx] = { ...list[idx], rating: e.target.value };
                        updateFieldWithAutoSave({ otaPartners: list });
                      }}
                      className="w-full bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs font-bold text-amber-700"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase block mb-1">
                      Traveler Perks (Comma Separated)
                    </label>
                    <input
                      type="text"
                      value={(partner.perks || []).join(', ')}
                      onChange={(e) => {
                        const list = [...(formStateRef.current.otaPartners || DEFAULT_OTA_PARTNERS)];
                        list[idx] = {
                          ...list[idx],
                          perks: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean)
                        };
                        updateFieldWithAutoSave({ otaPartners: list });
                      }}
                      placeholder="Reserve Now & Pay Later, Free 24h Cancellation"
                      className="w-full bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs text-zinc-800"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <label className="text-[10px] font-bold text-zinc-500 uppercase block mb-1">
                      Description
                    </label>
                    <input
                      type="text"
                      value={partner.description}
                      onChange={(e) => {
                        const list = [...(formStateRef.current.otaPartners || DEFAULT_OTA_PARTNERS)];
                        list[idx] = { ...list[idx], description: e.target.value };
                        updateFieldWithAutoSave({ otaPartners: list });
                      }}
                      className="w-full bg-white border border-zinc-200 rounded-xl px-3 py-2 text-xs text-zinc-700"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {editingSpotlightCrop && (
        <PhotoCropPositionModal
          photoValue={editingSpotlightCrop.photoValue}
          resolvedUrl={editingSpotlightCrop.resolvedUrl}
          scope="cms"
          label={editingSpotlightCrop.label}
          defaultAspectId="3:4"
          initialMode="crop"
          onClose={() => setEditingSpotlightCrop(null)}
          onSave={(nextPhotoValue) => {
            if (editingSpotlightCrop.target === 'new') {
              setNewSpotlight((prev) => ({ ...prev, imageUrl: nextPhotoValue }));
              showToast('Destination photo cropped & enhanced!');
            } else {
              const targetIdx = editingSpotlightCrop.target;
              const list = [...(formStateRef.current.destinationSpotlights || [])];
              if (list[targetIdx]) {
                list[targetIdx] = { ...list[targetIdx], imageUrl: nextPhotoValue };
                saveToFirebase(
                  { destinationSpotlights: list },
                  `Saved cropped HD photo for "${list[targetIdx].name}"!`
                );
              }
            }
            setEditingSpotlightCrop(null);
          }}
        />
      )}
    </div>
  );
}

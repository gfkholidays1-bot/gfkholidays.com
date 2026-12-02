import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Car,
  Compass,
  Globe,
  Palmtree,
  Plane,
  Search,
  Sparkles,
  Ticket as TicketIcon,
  UtensilsCrossed,
  Waves
} from 'lucide-react';
import { GlobalSettings, Hotel, Package, Ticket, TransportRoute } from '../../types';
import {
  cacheHttpVideoInBackground,
  DEFAULT_SCENIC_HERO_VIDEO,
  getCachedPlayableVideoUrl,
  getHeroPosterCache,
  getUploadedServerVideoUrl,
  getVideoSourceMode,
  getWarmHttpBlobUrl,
  isDirectVideoSource,
  loadVideoBlob
} from '../../lib/videoStorage';
import { evaluateCatalogSearch } from '../../lib/smartSearchEngine';
import { HOME_SECTIONS, scrollToHomeSection } from '../../lib/homeSections';
import heroMalaysiaFallback from '../../assets/images/hero_malaysia_editorial_1795960881864.jpg';

interface HeroVideoSectionProps {
  settings: GlobalSettings;
  packages: Package[];
  tickets: Ticket[];
  hotels: Hotel[];
  transport: TransportRoute[];
  onNavigate: (path: string, params?: any) => void;
}

const SERVICE_SHORTCUTS = [
  { label: 'Holiday Packages', icon: Compass, path: '/search', params: { category: 'Packages' }, accent: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30' },
  { label: 'Attraction Tickets', icon: TicketIcon, path: '/tickets', accent: 'bg-amber-500/20 text-amber-300 border-amber-400/30' },
  { label: 'Contracted Hotels', icon: Building2, path: '/hotels', accent: 'bg-sky-500/20 text-sky-300 border-sky-400/30' },
  { label: 'Private Transfers', icon: Car, path: '/transport', accent: 'bg-indigo-500/20 text-indigo-300 border-indigo-400/30' },
  { label: 'Available Flights', icon: Plane, sectionId: HOME_SECTIONS.flights, accent: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/30' },
  { label: 'Dining & Trails', icon: UtensilsCrossed, path: '/restaurants', accent: 'bg-rose-500/20 text-rose-300 border-rose-400/30' },
  { label: 'Cruises & Islands', icon: Waves, path: '/cruises', accent: 'bg-teal-500/20 text-teal-300 border-teal-400/30' },
  { label: 'OTA Marketplaces', icon: Globe, path: '/marketplaces', accent: 'bg-violet-500/20 text-violet-300 border-violet-400/30' }
];

export default function HeroVideoSection({
  settings,
  packages,
  tickets,
  hotels,
  transport,
  onNavigate
}: HeroVideoSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [videoSrc, setVideoSrc] = useState<string>(() => {
    const configured = settings.heroVideoUrl || DEFAULT_SCENIC_HERO_VIDEO;
    const direct = isDirectVideoSource(configured) ? configured : DEFAULT_SCENIC_HERO_VIDEO;
    return getWarmHttpBlobUrl(direct) || direct;
  });
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const onChange = (ev: MediaQueryListEvent) => setPrefersReducedMotion(ev.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const posterImage = useMemo(() => {
    const cached = getHeroPosterCache();
    if (cached) return cached;
    if (
      settings.heroFallbackImage &&
      !settings.heroFallbackImage.includes('unsplash.com') &&
      !settings.heroFallbackImage.includes('.mp4')
    ) {
      return settings.heroFallbackImage;
    }
    return heroMalaysiaFallback;
  }, [settings.heroFallbackImage]);

  useEffect(() => {
    let active = true;
    setVideoReady(false);
    const resolvePlayableVideo = async () => {
      try {
        const mode = settings.heroVideoSource || getVideoSourceMode();
        if (mode === 'upload') {
          const uploadedUrl = getUploadedServerVideoUrl();
          if (uploadedUrl && active) {
            setVideoSrc(uploadedUrl);
            setVideoFailed(false);
            return;
          }
          const blobUrl = await loadVideoBlob();
          if (blobUrl && active) {
            setVideoSrc(blobUrl);
            setVideoFailed(false);
            return;
          }
        }
        const rawUrl = settings.heroVideoUrl || DEFAULT_SCENIC_HERO_VIDEO;
        if (rawUrl && isDirectVideoSource(rawUrl)) {
          const cached = await getCachedPlayableVideoUrl(rawUrl).catch(() => rawUrl);
          if (active) {
            setVideoSrc(cached || rawUrl);
            setVideoFailed(false);
          }
        }
      } catch {
        if (active) setVideoSrc(DEFAULT_SCENIC_HERO_VIDEO);
      }
    };
    resolvePlayableVideo();
    return () => {
      active = false;
    };
  }, [settings.heroVideoUrl, settings.heroVideoSource]);

  const searchEvaluation = useMemo(() => {
    if (!searchQuery.trim()) return null;
    return evaluateCatalogSearch(
      searchQuery,
      { packages, tickets, hotels, transport },
      'packages'
    );
  }, [searchQuery, packages, tickets, hotels, transport]);

  const quickSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{ id: string; title: string; type: string; meta: string }> = [];
    for (const p of packages) {
      if (
        (p.title || '').toLowerCase().includes(q) ||
        (p.destination || '').toLowerCase().includes(q)
      ) {
        results.push({
          id: p.id,
          title: p.title,
          type: 'Package',
          meta: p.destination || `${p.duration_days || 4} Days`
        });
      }
    }
    for (const t of tickets.filter((tk) => tk.supplierPublished !== false)) {
      if (
        (t.name || '').toLowerCase().includes(q) ||
        (t.location || '').toLowerCase().includes(q)
      ) {
        results.push({ id: t.id, title: t.name, type: 'Ticket', meta: t.location || 'Instant Pass' });
      }
    }
    for (const h of hotels) {
      if (
        (h.name || '').toLowerCase().includes(q) ||
        (h.location || '').toLowerCase().includes(q)
      ) {
        results.push({ id: h.id, title: h.name, type: 'Hotel', meta: h.location || h.cat || 'Resort' });
      }
    }
    for (const tr of transport) {
      if ((tr.name || '').toLowerCase().includes(q)) {
        results.push({ id: tr.id, title: tr.name, type: 'Transfer', meta: 'Private Fleet' });
      }
    }
    return results.slice(0, 6);
  }, [searchQuery, packages, tickets, hotels, transport]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      onNavigate('/search', { category: 'Packages' });
      return;
    }
    const targetRoute = searchEvaluation?.bestRoute || '/search';
    onNavigate(targetRoute, { query: q });
    setSearchFocused(false);
  };

  const overlayOpacity = Math.min(85, Math.max(25, Number(settings.heroOverlayOpacity ?? 60))) / 100;

  return (
    <section
      className="relative w-full overflow-hidden text-white"
      style={{ backgroundColor: settings.heroBgColor || '#091e1a' }}
    >
      {/* Instant Frame-0 Poster + Smooth Crossfading Background Video */}
      <div className="absolute inset-0">
        <img
          src={posterImage}
          alt="Malaysia skyline and tropical destinations"
          loading="eager"
          decoding="sync"
          fetchPriority="high"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        {!prefersReducedMotion && !videoFailed && videoSrc && (
          <video
            key={videoSrc}
            autoPlay
            loop
            muted
            playsInline
            preload="metadata"
            poster={posterImage}
            onCanPlay={() => {
              setVideoReady(true);
              if (videoSrc.startsWith('http://') || videoSrc.startsWith('https://')) {
                cacheHttpVideoInBackground(videoSrc);
              }
            }}
            onPlaying={() => setVideoReady(true)}
            onError={() => setVideoFailed(true)}
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${
              videoReady ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <source src={videoSrc} type="video/mp4" />
          </video>
        )}
        <div
          className="absolute inset-0"
          style={{
            background: `linear-gradient(180deg, rgba(9,30,26,${overlayOpacity * 0.85}) 0%, rgba(9,30,26,${Math.min(
              0.92,
              overlayOpacity + 0.12
            )}) 100%)`
          }}
        />
      </div>

      {/* Foreground Content */}
      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-14 sm:pt-16 sm:pb-20 lg:pt-20 lg:pb-24">
        <div className="max-w-4xl mx-auto text-center space-y-5">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-xs sm:text-sm font-bold text-emerald-200">
            <Sparkles className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
            <span>
              {settings.heroBadgeText || "Malaysia's #1 Direct Destination & Activity Specialist"}
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight leading-[1.08] text-white">
            <span className="block">
              {settings.heroTitleLine1 || 'Experience Truly Asia:'}
            </span>
            <span className="block text-emerald-300 mt-1">
              {settings.heroTitleLine2 || "Malaysia's Finest Tours, Activities & Stays."}
            </span>
          </h1>

          <p className="text-sm sm:text-base lg:text-lg text-zinc-200 max-w-3xl mx-auto leading-relaxed">
            {settings.heroSubtitle ||
              "Book direct with Malaysia's premier licensed DMC and official local supplier for GetYourGuide, Viator & Trip.com. Instant e-tickets, luxury island packages, private transfers & contracted 3-to-5 star hotels."}
          </p>

          {/* Smart Multi-Service Search Bar */}
          <div className="relative max-w-3xl mx-auto pt-3">
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 rounded-2xl bg-white shadow-2xl border border-white/20"
            >
              <div className="flex-1 flex items-center gap-3 px-3 py-2">
                <Search className="w-5 h-5 text-emerald-700 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Kuala Lumpur, Langkawi, Petronas Towers, Genting, KLIA transfer..."
                  className="w-full text-sm sm:text-base font-medium text-zinc-900 placeholder:text-zinc-400 focus:outline-none bg-transparent"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-extrabold transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>{settings.heroPrimaryCta || 'Explore Malaysia'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {/* Instant Search Suggestions Dropdown */}
            {searchFocused && quickSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 mt-2 bg-white text-zinc-900 rounded-2xl shadow-2xl border border-zinc-200 overflow-hidden z-30 text-left">
                <div className="px-4 py-2 bg-zinc-50 border-b border-zinc-100 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                  Instant Catalog Matches
                </div>
                <div className="divide-y divide-zinc-100">
                  {quickSuggestions.map((item) => (
                    <button
                      key={`${item.type}-${item.id}`}
                      type="button"
                      onMouseDown={() => onNavigate('/package', { id: item.id })}
                      className="w-full px-4 py-3 flex items-center justify-between hover:bg-emerald-50 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0 pr-3">
                        <div className="text-sm font-bold text-zinc-900 truncate">{item.title}</div>
                        <div className="text-xs text-zinc-500">{item.meta}</div>
                      </div>
                      <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 shrink-0">
                        {item.type}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Quick Destination Chips */}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-xs">
            <span className="text-zinc-300 font-semibold flex items-center gap-1">
              <Palmtree className="w-3.5 h-3.5 text-emerald-300" />
              Trending:
            </span>
            {['Kuala Lumpur', 'Langkawi', 'Penang', 'Genting Highlands', 'Sabah', 'Sunway Lagoon'].map(
              (dest) => (
                <button
                  key={dest}
                  type="button"
                  onClick={() => onNavigate('/search', { query: dest })}
                  className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-zinc-100 font-semibold transition-colors cursor-pointer"
                >
                  {dest}
                </button>
              )
            )}
          </div>
        </div>

        {/* Service Category Shortcut Tiles */}
        <div className="mt-10 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 sm:gap-3">
          {SERVICE_SHORTCUTS.map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.label}
                type="button"
                onClick={() => {
                  if (tile.sectionId) {
                    scrollToHomeSection(tile.sectionId, true);
                  } else if (tile.path) {
                    onNavigate(tile.path, tile.params);
                  }
                }}
                className="group flex flex-col items-center justify-center gap-2 p-3.5 rounded-2xl bg-white/10 hover:bg-white/18 backdrop-blur-md border border-white/15 transition-all cursor-pointer text-center"
              >
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-transform group-hover:scale-105 ${tile.accent}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <span className="text-xs font-bold text-white leading-tight">{tile.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

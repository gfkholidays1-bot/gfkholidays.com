import React, { useMemo } from 'react';
import {
  ArrowRight,
  Building2,
  Car,
  CheckCircle2,
  Clock,
  Compass,
  Eye,
  Flame,
  MapPin,
  Star,
  Ticket as TicketIcon
} from 'lucide-react';
import { GlobalSettings, Hotel, Package, Ticket, TransportRoute } from '../../types';
import { useCurrencyRate } from '../../lib/currency';
import { HOME_SECTIONS } from '../../lib/homeSections';
import { getMergedSupplierConfig, resolveEffectiveTicketPrice } from '../../lib/supplierPricing';
import { getStartingCatalogPriceMyr, isCatalogItemLive } from '../../lib/catalogOptions';
import CardPhotoCarousel from '../CardPhotoCarousel';

interface CatalogShowcaseSectionsProps {
  packages: Package[];
  tickets: Ticket[];
  hotels: Hotel[];
  transport: TransportRoute[];
  userRole: string;
  agentCommission: number;
  settings: GlobalSettings;
  imageMap: Record<string, string>;
  onNavigate: (path: string, params?: any) => void;
  onQuickViewPackage: (pkg: Package) => void;
}

export default function CatalogShowcaseSections({
  packages,
  tickets,
  hotels,
  transport,
  userRole,
  agentCommission,
  settings,
  imageMap,
  onNavigate,
  onQuickViewPackage
}: CatalogShowcaseSectionsProps) {
  const { formatPrice } = useCurrencyRate();
  const supplierConfig = useMemo(() => getMergedSupplierConfig(settings), [settings]);
  const normalizedRole: 'guest' | 'customer' | 'agent' | 'admin' =
    userRole === 'agent' || userRole === 'admin' || userRole === 'customer' ? userRole : 'guest';

  const getShowcasePriority = (item: any) => {
    const idNum = Number(String(item?.id || '').replace(/\D+/g, '')) || 0;
    const isAdminCreated = idNum > 1_600_000_000_000 || Boolean(item?._updatedAt || item?.createdAt);
    return (
      (isAdminCreated ? 4 : 0) +
      (item?.featured || item?.featuredContract ? 2 : 0) +
      (item?.trending ? 1 : 0) +
      (item?.supplierProvider === 'globaltix' ? 1 : 0)
    );
  };

  const featuredPackages = useMemo(() => {
    return (packages || [])
      .filter(isCatalogItemLive)
      .sort((a, b) => getShowcasePriority(b) - getShowcasePriority(a))
      .slice(0, 6);
  }, [packages]);

  const featuredTickets = useMemo(() => {
    return (tickets || [])
      .filter(isCatalogItemLive)
      .sort((a, b) => getShowcasePriority(b) - getShowcasePriority(a))
      .slice(0, 8);
  }, [tickets]);

  const featuredHotels = useMemo(() => {
    return (hotels || [])
      .filter(isCatalogItemLive)
      .sort((a, b) => getShowcasePriority(b) - getShowcasePriority(a))
      .slice(0, 6);
  }, [hotels]);

  const featuredTransport = useMemo(
    () =>
      (transport || [])
        .filter(isCatalogItemLive)
        .sort((a, b) => getShowcasePriority(b) - getShowcasePriority(a))
        .slice(0, 4),
    [transport]
  );

  return (
    <div className="bg-white">
      {/* 1. TRENDING MALAYSIA HOLIDAY PACKAGES */}
      <section id={HOME_SECTIONS.packages} className="py-14 sm:py-16 border-b border-zinc-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 mb-1.5">
                <Flame className="w-3.5 h-3.5 text-amber-500" />
                <span>Curated Malaysia Holidays</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-zinc-950 tracking-tight">
                Signature Malaysia Tour Packages
              </h2>
              <p className="text-sm text-zinc-600 mt-1">
                Complete itineraries with contracted hotels, private airport transfers, and guided sightseeing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/search', { category: 'Packages' })}
              className="inline-flex items-center gap-1.5 text-sm font-extrabold text-emerald-700 hover:text-emerald-800 whitespace-nowrap cursor-pointer"
            >
              <span>View All Packages ({packages.length})</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {featuredPackages.map((pkg, idx) => {
              const startBase = getStartingCatalogPriceMyr(pkg, 'packages');
              const effectivePrice =
                normalizedRole === 'agent'
                  ? Math.round(startBase * (1 - agentCommission / 100))
                  : startBase;
              const origPrice = pkg.original_price || Math.round(startBase * 1.2);
              const savingsPct =
                origPrice > effectivePrice
                  ? Math.round(((origPrice - effectivePrice) / origPrice) * 100)
                  : 0;

              return (
                <div
                  key={pkg.id}
                  onClick={() => onNavigate('/package', { id: pkg.id })}
                  className="group bg-white rounded-2xl border border-zinc-200 hover:border-emerald-300 shadow-xs hover:shadow-lg transition-all overflow-hidden flex flex-col cursor-pointer"
                >
                  <div className="relative aspect-[16/10] w-full">
                    <CardPhotoCarousel
                      primaryImage={pkg.image}
                      mediaUrls={pkg.mediaUrls}
                      imageMap={imageMap}
                      fallbackKey="kl"
                      alt={pkg.title}
                      priority={idx < 3}
                      className="w-full h-full"
                    >
                      <div className="absolute top-3 left-3 flex items-center gap-1.5">
                        {pkg.trending && (
                          <span className="px-2.5 py-1 rounded-lg bg-amber-500 text-zinc-950 text-[11px] font-black shadow-xs">
                            Trending
                          </span>
                        )}
                        {savingsPct >= 5 && (
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-extrabold shadow-xs">
                            Save {savingsPct}%
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onQuickViewPackage(pkg);
                        }}
                        className="absolute bottom-3 right-3 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-black/70 hover:bg-black text-white text-xs font-bold backdrop-blur-xs cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Quick View</span>
                      </button>
                    </CardPhotoCarousel>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 font-semibold mb-1.5">
                        <span className="inline-flex items-center gap-1 truncate">
                          <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span className="truncate">{pkg.destination || 'Malaysia'}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-zinc-400" />
                          {`${pkg.duration_days || 4} Days`}
                        </span>
                      </div>

                      <h3 className="text-lg font-extrabold text-zinc-950 group-hover:text-emerald-700 transition-colors line-clamp-2 leading-snug">
                        {pkg.title}
                      </h3>

                      {pkg.description && (
                        <p className="text-xs text-zinc-600 mt-2 line-clamp-2 leading-relaxed">
                          {pkg.description}
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-zinc-100 flex items-end justify-between gap-2">
                      <div>
                        <span className="text-[11px] text-zinc-400 line-through block tabular-nums">
                          {formatPrice(origPrice)}
                        </span>
                        <div className="flex items-baseline gap-1">
                          <span className="text-xl font-black text-zinc-950 tabular-nums">
                            {formatPrice(effectivePrice)}
                          </span>
                          <span className="text-xs text-zinc-500">/ adult</span>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-emerald-50 group-hover:bg-emerald-700 text-emerald-800 group-hover:text-white text-xs font-extrabold transition-colors">
                        <span>View Plan</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. SKIP-THE-LINE ATTRACTION TICKETS (WITH GLOBALTIX LIVE PRICING) */}
      <section id={HOME_SECTIONS.tickets} className="py-14 sm:py-16 bg-zinc-50/70 border-b border-zinc-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 mb-1.5">
                <TicketIcon className="w-3.5 h-3.5" />
                <span>Direct &amp; GlobalTix Instant E-Tickets</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-zinc-950 tracking-tight">
                Skip-The-Line Malaysia Attraction Tickets
              </h2>
              <p className="text-sm text-zinc-600 mt-1">
                Official e-tickets for Petronas Twin Towers, Genting SkyWorlds, Sunway Lagoon &amp; top parks.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/tickets')}
              className="inline-flex items-center gap-1.5 text-sm font-extrabold text-emerald-700 hover:text-emerald-800 whitespace-nowrap cursor-pointer"
            >
              <span>Explore All Tickets ({tickets.filter(isCatalogItemLive).length})</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {featuredTickets.map((ticket) => {
              const effectivePrice = resolveEffectiveTicketPrice(
                ticket,
                normalizedRole,
                agentCommission,
                supplierConfig
              );
              const isInstant = Boolean(ticket.instantVoucher || ticket.instantApiFulfillment);

              return (
                <div
                  key={ticket.id}
                  onClick={() => onNavigate('/package', { id: ticket.id })}
                  className="group bg-white rounded-2xl border border-zinc-200 hover:border-emerald-300 shadow-xs hover:shadow-md transition-all overflow-hidden flex flex-col cursor-pointer"
                >
                  <div className="relative aspect-[4/3] w-full">
                    <CardPhotoCarousel
                      primaryImage={ticket.image}
                      mediaUrls={ticket.mediaUrls}
                      imageMap={imageMap}
                      fallbackKey="kl"
                      alt={ticket.name}
                      targetWidth={640}
                      className="w-full h-full"
                    >
                      {isInstant && (
                        <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-700/95 text-white text-[10px] font-extrabold">
                          <CheckCircle2 className="w-3 h-3" />
                          Instant E-Ticket
                        </span>
                      )}
                    </CardPhotoCarousel>
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 font-semibold mb-1">
                        <span className="truncate">{ticket.location || 'Malaysia'}</span>
                        {ticket.rating && (
                          <span className="inline-flex items-center gap-0.5 text-amber-600 font-bold shrink-0 tabular-nums">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            {ticket.rating}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-extrabold text-zinc-950 group-hover:text-emerald-700 line-clamp-2 leading-snug">
                        {ticket.name}
                      </h3>
                      {ticket.info && (
                        <p className="text-[11px] text-zinc-500 mt-1 line-clamp-1">{ticket.info}</p>
                      )}
                    </div>

                    <div className="pt-2.5 border-t border-zinc-100 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] text-zinc-400 block">From</span>
                        <span className="text-base font-black text-zinc-950 tabular-nums">
                          {formatPrice(effectivePrice)}
                        </span>
                      </div>
                      <span className="text-xs font-extrabold text-emerald-700 group-hover:translate-x-0.5 transition-transform inline-flex items-center gap-0.5">
                        Book <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. DIRECT CONTRACTED HOTELS & RESORTS */}
      <section id={HOME_SECTIONS.hotels} className="py-14 sm:py-16 border-b border-zinc-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 mb-1.5">
                <Building2 className="w-3.5 h-3.5" />
                <span>Direct Hotel Allotments</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-zinc-950 tracking-tight">
                {settings.hotelContractsTitle || 'Direct Malaysia Hotel Contracts & Resort Allotments'}
              </h2>
              <p className="text-sm text-zinc-600 mt-1 max-w-2xl">
                {settings.hotelContractsSubtitle ||
                  'Pre-negotiated 3-to-5 star hotel rates across Kuala Lumpur, Langkawi, Genting Highlands & Penang.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/hotels')}
              className="inline-flex items-center gap-1.5 text-sm font-extrabold text-emerald-700 hover:text-emerald-800 whitespace-nowrap cursor-pointer"
            >
              <span>All Contracted Hotels ({hotels.length})</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {featuredHotels.map((hotel) => (
              <div
                key={hotel.id}
                onClick={() => onNavigate('/package', { id: hotel.id })}
                className="group bg-white rounded-2xl border border-zinc-200 hover:border-emerald-300 shadow-xs hover:shadow-md transition-all overflow-hidden flex flex-col cursor-pointer"
              >
                <div className="relative aspect-[16/10] w-full">
                  <CardPhotoCarousel
                    primaryImage={hotel.image}
                    mediaUrls={hotel.mediaUrls}
                    imageMap={imageMap}
                    fallbackKey="kl"
                    alt={hotel.name}
                    targetWidth={720}
                    className="w-full h-full"
                  >
                    <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-zinc-950/80 text-white text-[11px] font-bold">
                      {hotel.cat || 'Contracted Stay'}
                    </span>
                  </CardPhotoCarousel>
                </div>

                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs text-zinc-500 font-semibold mb-1">
                      <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span className="truncate">{hotel.location || 'Malaysia'}</span>
                    </div>
                    <h3 className="text-base font-extrabold text-zinc-950 group-hover:text-emerald-700 line-clamp-2">
                      {hotel.name}
                    </h3>
                  </div>

                  <div className="pt-3 border-t border-zinc-100 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] text-zinc-400 block">Contracted rate</span>
                      <span className="text-lg font-black text-zinc-950 tabular-nums">
                        {formatPrice(getStartingCatalogPriceMyr(hotel, 'hotels'))}{' '}
                        <span className="text-xs font-medium text-zinc-500">/ night</span>
                      </span>
                    </div>
                    <span className="text-xs font-extrabold text-emerald-700 inline-flex items-center gap-1">
                      Check Rooms <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. PRIVATE CHAUFFEUR & KLIA TRANSFERS */}
      {featuredTransport.length > 0 && (
        <section className="py-12 bg-zinc-50/70 border-b border-zinc-100">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 mb-1">
                  <Car className="w-3.5 h-3.5" />
                  <span>Private Fleet &amp; Airport Pickups</span>
                </div>
                <h2 className="text-2xl font-black text-zinc-950 tracking-tight">
                  KLIA &amp; Intercity Chauffeur Transfers
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/transport')}
                className="inline-flex items-center gap-1.5 text-sm font-extrabold text-emerald-700 hover:text-emerald-800 whitespace-nowrap cursor-pointer"
              >
                <span>All Transfer Routes ({transport.length})</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {featuredTransport.map((route) => (
                <button
                  key={route.id}
                  type="button"
                  onClick={() => onNavigate('/package', { id: route.id })}
                  className="text-left p-5 rounded-2xl bg-white border border-zinc-200 hover:border-emerald-300 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-4 cursor-pointer"
                >
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 mb-1.5">
                      <Compass className="w-3.5 h-3.5" />
                      <span>Private Chauffeur Transfer</span>
                    </div>
                    <h3 className="text-sm font-extrabold text-zinc-950 leading-snug line-clamp-2">
                      {route.name}
                    </h3>
                  </div>
                  <div className="pt-3 border-t border-zinc-100 flex items-center justify-between">
                    <span className="text-base font-black text-zinc-950 tabular-nums">
                      {formatPrice(getStartingCatalogPriceMyr(route, 'transport') || 120)}
                    </span>
                    <span className="text-xs font-bold text-emerald-700">Book Sedan / MPV</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Globe,
  MapPin,
  Search,
  ShieldCheck,
  Star,
  Ticket as TicketIcon,
  X
} from 'lucide-react';
import {
  Agent,
  GlobalSettings,
  Hotel,
  OtaPartner,
  OtaPlatformId,
  Package,
  Ticket,
  TransportRoute
} from '../types';
import { DEFAULT_OTA_PARTNERS } from '../data';
import { useCurrencyRate } from '../lib/currency';
import { getStartingCatalogPriceMyr, isCatalogItemLive } from '../lib/catalogOptions';
import {
  SUPPORTED_OTAS,
  getServiceListedOtas,
  getServiceOtaUrl,
  mapPartnerNameToOtaId
} from '../lib/ota';

interface MarketplaceBookingSectionProps {
  settings: GlobalSettings;
  packages?: Package[];
  tickets: Ticket[];
  hotels?: Hotel[];
  transport?: TransportRoute[];
  imageMap: Record<string, string>;
  currentAgent: Agent | null;
  onNavigate: (path: string, params?: any) => void;
  variant?: 'page' | 'desktop' | 'mobile';
}

interface MarketplaceUnifiedService {
  id: string;
  kindLabel: string;
  title: string;
  location: string;
  category: string;
  priceMyr: number;
  originalPriceMyr?: number;
  rating: number;
  image: string;
  listedOtas: OtaPlatformId[];
  rawItem: any;
}

export default function MarketplaceBookingSection({
  settings,
  packages = [],
  tickets,
  hotels = [],
  transport = [],
  imageMap,
  currentAgent,
  onNavigate
}: MarketplaceBookingSectionProps) {
  const { formatPrice } = useCurrencyRate();
  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState<'all' | OtaPlatformId>('all');

  const partners: OtaPartner[] = useMemo(() => {
    const raw =
      Array.isArray(settings.otaPartners) && settings.otaPartners.length > 0
        ? settings.otaPartners
        : DEFAULT_OTA_PARTNERS;
    const otaOnly = raw.filter((p) => mapPartnerNameToOtaId(p.name) !== null);
    return otaOnly.length > 0 ? otaOnly : raw;
  }, [settings.otaPartners]);

  const resolveImage = (key: string | undefined, fallbackKey = 'petronas'): string => {
    if (!key) return imageMap[fallbackKey] || imageMap.kl || '';
    if (key.startsWith('http') || key.startsWith('data:') || key.startsWith('/')) {
      return key;
    }
    return imageMap[key] || imageMap[fallbackKey] || imageMap.kl || '';
  };

  // Combine ALL live services across packages, tickets, hotels, and transport that have >= 1 selected OTA
  const otaListedServices: MarketplaceUnifiedService[] = useMemo(() => {
    const commPct = Number(currentAgent?.commission) || 0;
    const applyComm = (price: number) =>
      currentAgent ? Math.round(price * (1 - commPct / 100)) : price;

    const unified: MarketplaceUnifiedService[] = [];

    tickets.filter(isCatalogItemLive).forEach((tk) => {
      const otas = getServiceListedOtas(tk);
      if (otas.length === 0) return;
      unified.push({
        id: tk.id,
        kindLabel: 'Attraction Ticket',
        title: tk.name,
        location: tk.location || 'Malaysia',
        category: tk.category || 'Attraction Ticket',
        priceMyr: applyComm(getStartingCatalogPriceMyr(tk, 'tickets')),
        originalPriceMyr: tk.originalPrice,
        rating: tk.rating || 4.9,
        image: resolveImage(tk.image, 'petronas'),
        listedOtas: otas,
        rawItem: tk
      });
    });

    packages.filter(isCatalogItemLive).forEach((pkg) => {
      const otas = getServiceListedOtas(pkg);
      if (otas.length === 0) return;
      unified.push({
        id: pkg.id,
        kindLabel: 'Holiday Tour',
        title: pkg.title,
        location: pkg.destination || 'Malaysia',
        category: pkg.category || 'Tour Package',
        priceMyr: applyComm(getStartingCatalogPriceMyr(pkg, 'packages')),
        originalPriceMyr: pkg.original_price,
        rating: pkg.rating || 4.9,
        image: resolveImage(pkg.image, 'langkawi'),
        listedOtas: otas,
        rawItem: pkg
      });
    });

    hotels.filter(isCatalogItemLive).forEach((ht) => {
      const otas = getServiceListedOtas(ht);
      if (otas.length === 0) return;
      unified.push({
        id: ht.id,
        kindLabel: 'Hotel Stay',
        title: ht.name,
        location: ht.location || 'Malaysia',
        category: ht.cat || 'Hotel Contract',
        priceMyr: applyComm(getStartingCatalogPriceMyr(ht, 'hotels')),
        originalPriceMyr: ht.originalPrice,
        rating: ht.rating || 4.9,
        image: resolveImage(ht.image, 'hotel'),
        listedOtas: otas,
        rawItem: ht
      });
    });

    transport.filter(isCatalogItemLive).forEach((tr) => {
      const otas = getServiceListedOtas(tr);
      if (otas.length === 0) return;
      unified.push({
        id: tr.id,
        kindLabel: 'Private Transfer',
        title: tr.name,
        location: tr.location || 'Malaysia',
        category: 'Private Transfer',
        priceMyr: applyComm(getStartingCatalogPriceMyr(tr, 'transport')),
        rating: 4.9,
        image: resolveImage(tr.image, 'transfer'),
        listedOtas: otas,
        rawItem: tr
      });
    });

    return unified;
  }, [packages, tickets, hotels, transport, currentAgent, imageMap]);

  const countsByOta = useMemo(() => {
    const counts: Record<OtaPlatformId, number> = {
      getyourguide: 0,
      viator: 0,
      tripadvisor: 0,
      klook: 0,
      tripcom: 0
    };
    otaListedServices.forEach((svc) => {
      svc.listedOtas.forEach((id) => {
        counts[id] = (counts[id] || 0) + 1;
      });
    });
    return counts;
  }, [otaListedServices]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return otaListedServices.filter((item) => {
      if (platformFilter !== 'all' && !item.listedOtas.includes(platformFilter)) {
        return false;
      }
      if (!q) return true;
      return `${item.title} ${item.location} ${item.category} ${item.kindLabel}`
        .toLowerCase()
        .includes(q);
    });
  }, [otaListedServices, platformFilter, searchQuery]);

  return (
    <div className="w-full max-w-full overflow-x-clip bg-[#F8FAFC] min-h-screen pb-24 sm:pb-16 text-[#0D1B3E]">
      {/* Top Bar */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-600 hover:text-[#0066FF] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Back to Home</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/search')}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-[#0066FF] hover:bg-[#0052CC] px-4 py-2 rounded-full cursor-pointer transition-colors"
          >
            <span>Book Direct on GFK (Save up to 25%)</span>
          </button>
        </div>
      </div>

      {/* Main Editorial Header */}
      <section className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0066FF] mb-2">
              <Globe className="w-4 h-4 shrink-0" />
              <span>Verified OTA Supply Network · Per-Activity Listings</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold text-[#0D1B3E] tracking-tight leading-tight">
              {settings.otaSectionTitle ||
                'Where GFK Holidays Activities Are Verified Worldwide'}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 mt-2.5 leading-relaxed">
              {settings.otaSectionSubtitle ||
                'GFK Holidays is the licensed Malaysian operator supplying top global travel platforms. Each activity below shows the exact OTAs where it is individually listed — or book direct on GFK Holidays for lower local rates and instant e-tickets.'}
            </p>
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-10">
        {/* Official External Marketplace Platforms with Live Per-OTA Counts */}
        <section aria-labelledby="platforms-heading" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2
                id="platforms-heading"
                className="text-xl sm:text-2xl font-extrabold text-[#0D1B3E] tracking-tight"
              >
                Official OTA Partner Platforms
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Click any platform to filter only the activities individually listed on that OTA.
              </p>
            </div>
            <span className="text-xs font-semibold text-[#0066FF] inline-flex items-center gap-1.5 tabular-nums">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              {otaListedServices.length} OTA-verified services active
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {partners.map((partner) => {
              const otaId = mapPartnerNameToOtaId(partner.name);
              const assignedCount = otaId ? countsByOta[otaId] || 0 : 0;
              const isSelected = otaId !== null && platformFilter === otaId;

              return (
                <div
                  key={partner.id}
                  className={`bg-white border rounded-[22px] p-5 flex flex-col justify-between transition-all shadow-2xs ${
                    isSelected
                      ? 'border-[#0066FF] ring-2 ring-[#0066FF]/15'
                      : 'border-slate-200 hover:border-[#0066FF]/50'
                  }`}
                >
                  <div className="space-y-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {partner.logoUrl ? (
                          <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 p-1.5 flex items-center justify-center shrink-0 overflow-hidden">
                            <img
                              src={partner.logoUrl}
                              alt={partner.name}
                              referrerPolicy="no-referrer"
                              className="max-w-full max-h-full object-contain"
                            />
                          </div>
                        ) : (
                          <div
                            className="w-11 h-11 rounded-xl flex items-center justify-center font-extrabold text-sm text-white shrink-0"
                            style={{ backgroundColor: partner.accentColor || '#0066FF' }}
                          >
                            {partner.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h3 className="text-base font-extrabold text-[#0D1B3E] truncate">
                              {partner.name}
                            </h3>
                            {partner.verified && (
                              <CheckCircle2 className="w-4 h-4 text-[#0066FF] shrink-0" />
                            )}
                          </div>
                          <p className="text-xs font-medium text-slate-500 truncate">
                            {partner.roleBadge}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-xs font-bold text-[#0D1B3E]">
                          ★ {partner.rating}
                        </div>
                        {otaId && (
                          <div className="text-[11px] font-bold text-[#0066FF] mt-0.5">
                            {assignedCount} listed
                          </div>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">
                      {partner.description}
                    </p>
                  </div>

                  <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                    {otaId ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPlatformFilter(isSelected ? 'all' : otaId)
                        }
                        className={`px-3.5 py-2 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#0066FF] text-white'
                            : 'bg-slate-100 hover:bg-blue-50 text-[#0D1B3E] hover:text-[#0066FF]'
                        }`}
                      >
                        {isSelected ? 'Showing Listed' : `Filter (${assignedCount})`}
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-500">Verified partner</span>
                    )}
                    <a
                      href={partner.url || 'https://www.getyourguide.com'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0D1B3E] hover:bg-[#0066FF] text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Open {partner.name}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Per-Activity OTA Listings Grid */}
        <section aria-labelledby="activities-heading" className="space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div>
              <h2
                id="activities-heading"
                className="text-xl sm:text-2xl font-extrabold text-[#0D1B3E] tracking-tight"
              >
                Activities Listed on Selected OTAs
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Each activity displays only the exact OTAs enabled for it in GFK Admin.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
              <div className="relative flex items-center bg-white border border-slate-200 rounded-full px-3.5 py-2 flex-1 sm:w-72 focus-within:border-[#0066FF]">
                <Search className="w-4 h-4 text-slate-400 mr-2 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tour, ticket, or city..."
                  className="w-full text-xs sm:text-sm font-medium text-[#0D1B3E] bg-transparent outline-none placeholder-slate-400"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPlatformFilter('all')}
                  className={`px-3.5 py-2 rounded-full text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                    platformFilter === 'all'
                      ? 'bg-[#0D1B3E] text-white border-[#0D1B3E]'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-[#0066FF]'
                  }`}
                >
                  All ({otaListedServices.length})
                </button>
                {SUPPORTED_OTAS.map((ota) => (
                  <button
                    key={ota.id}
                    type="button"
                    onClick={() => setPlatformFilter(ota.id)}
                    className={`px-3 py-2 rounded-full text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      platformFilter === ota.id
                        ? 'bg-[#0066FF] text-white border-[#0066FF]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-[#0066FF]'
                    }`}
                  >
                    {ota.shortName} ({countsByOta[ota.id] || 0})
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredItems.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-[24px] p-10 text-center space-y-3">
              <TicketIcon className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-600">
                No activities matched this OTA filter yet.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setPlatformFilter('all');
                  }}
                  className="px-4 py-2.5 bg-[#0D1B3E] text-white text-xs font-bold rounded-full cursor-pointer"
                >
                  Show All OTA Listings
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/search')}
                  className="px-4 py-2.5 bg-[#0066FF] text-white text-xs font-bold rounded-full cursor-pointer"
                >
                  Browse Full Direct Catalog
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredItems.map((item) => {
                const activeOtaMeta = SUPPORTED_OTAS.filter((o) =>
                  item.listedOtas.includes(o.id)
                );
                return (
                  <div
                    key={item.id}
                    className="bg-white border border-slate-200 hover:border-[#0066FF]/50 rounded-[24px] overflow-hidden flex flex-col justify-between transition-all shadow-2xs"
                  >
                    <div>
                      <div
                        onClick={() => onNavigate('/package', { id: item.id })}
                        className="relative h-48 bg-slate-100 overflow-hidden group cursor-pointer"
                      >
                        <img
                          src={item.image}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            (e.target as HTMLImageElement).src = imageMap.kl;
                          }}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#0D1B3E]/80 via-transparent to-transparent" />
                        <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between text-xs text-white font-semibold">
                          <span className="flex items-center gap-1 min-w-0 truncate">
                            <MapPin className="w-3.5 h-3.5 text-blue-300 shrink-0" />
                            <span className="truncate">{item.location}</span>
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-amber-300 shrink-0 ml-2 tabular-nums">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                            {item.rating}
                          </span>
                        </div>
                      </div>

                      <div className="p-4 sm:p-5">
                        <div className="text-xs font-semibold text-[#0066FF]">
                          {item.kindLabel} · {item.category}
                        </div>
                        <h3
                          onClick={() => onNavigate('/package', { id: item.id })}
                          className="text-base font-extrabold text-[#0D1B3E] leading-snug line-clamp-2 mt-1 hover:text-[#0066FF] cursor-pointer"
                        >
                          {item.title}
                        </h3>

                        <div className="mt-2.5 flex items-baseline gap-2 tabular-nums">
                          <span className="text-base font-extrabold text-[#0D1B3E]">
                            From {formatPrice(item.priceMyr)}
                          </span>
                          {item.originalPriceMyr && item.originalPriceMyr > item.priceMyr && (
                            <span className="text-xs text-slate-400 line-through">
                              {formatPrice(item.originalPriceMyr)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Dynamic Per-Service OTA Links + Direct Booking CTA */}
                    <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-slate-100 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate('/package', { id: item.id })}
                        className="w-full py-2.5 px-4 rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-bold transition-colors cursor-pointer"
                      >
                        Book Direct on GFK Holidays
                      </button>

                      <div className="text-[11px] font-semibold text-slate-500">
                        Also verified on ({activeOtaMeta.length}):
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {activeOtaMeta.map((ota) => (
                          <a
                            key={ota.id}
                            href={getServiceOtaUrl(item.rawItem, ota.id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-slate-200 hover:border-[#0066FF] bg-slate-50 hover:bg-blue-50 text-[11px] font-bold text-[#0D1B3E] transition-colors"
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: ota.accentColor }}
                            />
                            <span>{ota.name}</span>
                            <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

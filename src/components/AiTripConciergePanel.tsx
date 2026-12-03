import React, { useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  Check,
  Plus,
  Minus,
  Building2,
  Ticket as TicketIcon,
  Car,
  Compass,
  ArrowRight,
  MessageCircle,
  X,
  Calendar,
  MapPin,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  Send,
  Plane
} from 'lucide-react';
import { GlobalSettings, Package, Ticket, Hotel, TransportRoute } from '../types';
import { useCurrencyRate } from '../lib/currency';
import { apiFetch } from '../lib/csrf';
import ServicePhotoFrame from './ServicePhotoFrame';
import EditorialTourCard from './EditorialTourCard';
import { resolveCatalogPhoto } from '../lib/photoStorage';
import { recordClientLearningSignal } from '../lib/tripArchitect';

export interface AiMatchedItem {
  id: string;
  collection: 'packages' | 'tickets' | 'hotels' | 'transport';
  title: string;
  destination: string;
  category: string;
  priceMyr: number;
  durationLabel?: string;
  durationDays?: number;
  image?: string;
  subtitle?: string;
  matchReason?: string;
}

export interface AiCustomComponent {
  id: string;
  collection: 'packages' | 'tickets' | 'hotels' | 'transport';
  role: string;
  title: string;
  destination: string;
  image?: string;
  unitPriceMyr: number;
  quantity: number;
  unitLabel: string;
  lineTotalMyr: number;
  reason: string;
  included: boolean;
}

export interface AiMatchedFlight {
  id: string;
  airline: string;
  flightNumber: string;
  originCode: string;
  originCity: string;
  destinationCode: string;
  destinationCity: string;
  departureDate: string;
  departureTime: string;
  arrivalTime: string;
  farePerPax: number;
  seatsAvailable: number;
  cabinClass?: string;
  baggage?: string;
}

export interface AiSearchResultPayload {
  ok: boolean;
  engineMode?: 'catalog' | 'self_learning';
  brandBadgeLabel?: string;
  hasStrongDirectMatch?: boolean;
  resultOrder?: 'direct_first' | 'architect_first';
  query: string;
  travelers: number;
  originCountry: string;
  assistantSummary: string;
  inferredDestination: string;
  inferredDays: number;
  primaryMatches?: AiMatchedItem[];
  exactMatches: AiMatchedItem[];
  matchedFlights?: AiMatchedFlight[];
  customPackage: {
    id: string;
    title: string;
    tagline: string;
    destination: string;
    durationDays: number;
    nights: number;
    travelers: number;
    roomsNeeded: number;
    components: AiCustomComponent[];
    totalMyr: number;
    perPersonMyr: number;
    itinerary: Array<{ day: number; title: string; summary: string }>;
  };
  youMayAlsoLike: AiMatchedItem[];
  learningStats?: {
    catalogItemsIndexed: number;
    signalsLearned: number;
  };
}

interface AiTripConciergePanelProps {
  query: string;
  categoryFocus: 'all' | 'packages' | 'tickets' | 'hotels' | 'transfers' | 'flights';
  loading: boolean;
  error: string | null;
  result: AiSearchResultPayload | null;
  imageMap: Record<string, string>;
  globalSettings: GlobalSettings;
  packages: Package[];
  tickets: Ticket[];
  hotels: Hotel[];
  transport: TransportRoute[];
  isWishlisted: (id: string) => boolean;
  onToggleWishlist: (id: string) => void;
  onClose: () => void;
  onRetry: () => void;
  onNavigate: (path: string, params?: any) => void;
}

export default function AiTripConciergePanel({
  query,
  categoryFocus,
  loading,
  error,
  result,
  imageMap,
  globalSettings,
  packages,
  tickets,
  hotels,
  transport,
  isWishlisted,
  onToggleWishlist,
  onClose,
  onRetry,
  onNavigate
}: AiTripConciergePanelProps) {
  const { formatPrice } = useCurrencyRate();
  const [travelers, setTravelers] = useState<number>(result?.travelers || 2);
  const [nights, setNights] = useState<number>(result?.customPackage?.nights ?? 2);
  const [excludedIds, setExcludedIds] = useState<Record<string, boolean>>({});
  const [travelDate, setTravelDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().split('T')[0];
  });
  const [showQuoteForm, setShowQuoteForm] = useState(false);
  const [quoteName, setQuoteName] = useState('');
  const [quoteEmail, setQuoteEmail] = useState('');
  const [quotePhone, setQuotePhone] = useState('');
  const [quoteNote, setQuoteNote] = useState('');
  const [quoteSubmitting, setQuoteSubmitting] = useState(false);
  const [quoteSuccess, setQuoteSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (result) {
      setTravelers(Math.max(1, result.travelers || 2));
      setNights(Math.max(0, result.customPackage?.nights ?? Math.max(0, (result.inferredDays || 3) - 1)));
      setExcludedIds({});
      setShowQuoteForm(false);
      setQuoteSuccess(null);
    }
  }, [result]);

  const resolveImage = (imgKey: string | undefined, fallbackKey = 'kl'): string =>
    resolveCatalogPhoto(imgKey, imageMap, fallbackKey);

  const roomsNeeded = Math.max(1, Math.ceil(travelers / 2));

  const computedComponents = useMemo(() => {
    if (!result?.customPackage?.components) return [];
    return result.customPackage.components.map((comp) => {
      const included = !excludedIds[comp.id];
      let quantity = travelers;
      let unitLabel = `${travelers} ${travelers === 1 ? 'traveller' : 'travellers'}`;
      let lineTotalMyr = comp.unitPriceMyr * travelers;

      if (comp.collection === 'hotels') {
        const stayNights = Math.max(1, nights || 1);
        quantity = stayNights * roomsNeeded;
        unitLabel = `${stayNights} ${stayNights === 1 ? 'night' : 'nights'} × ${roomsNeeded} ${roomsNeeded === 1 ? 'room' : 'rooms'}`;
        lineTotalMyr = comp.unitPriceMyr * stayNights * roomsNeeded;
      } else if (comp.collection === 'transport') {
        const vehicles = Math.max(1, Math.ceil(travelers / 6));
        quantity = vehicles;
        unitLabel = `${vehicles} private ${vehicles === 1 ? 'vehicle' : 'vehicles'}`;
        lineTotalMyr = comp.unitPriceMyr * vehicles;
      }

      return {
        ...comp,
        included,
        quantity,
        unitLabel,
        lineTotalMyr: Math.max(0, Math.round(lineTotalMyr))
      };
    });
  }, [result, excludedIds, travelers, nights, roomsNeeded]);

  const activeComponents = useMemo(
    () => computedComponents.filter((c) => c.included),
    [computedComponents]
  );

  const liveTotalMyr = useMemo(
    () => activeComponents.reduce((sum, c) => sum + c.lineTotalMyr, 0),
    [activeComponents]
  );

  const perPersonMyr = travelers > 0 ? Math.round(liveTotalMyr / travelers) : liveTotalMyr;

  const logSignal = (action: 'customize' | 'checkout' | 'quote', selectedIds: string[]) => {
    const signalPayload = {
      query: result?.query || query,
      categoryFocus,
      action,
      travelerCount: travelers,
      recommendedServiceIds: result?.customPackage?.components?.map((c) => c.id) || [],
      selectedServiceIds: selectedIds
    };
    apiFetch('/api/ai/signal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(signalPayload)
    })
      .then((res) => {
        if (!res.ok) {
          recordClientLearningSignal(signalPayload).catch(() => {});
        }
      })
      .catch(() => {
        recordClientLearningSignal(signalPayload).catch(() => {});
      });
  };

  const toggleComponent = (id: string) => {
    setExcludedIds((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      const selectedIds = computedComponents
        .filter((c) => !next[c.id])
        .map((c) => c.id);
      logSignal('customize', selectedIds);
      return next;
    });
  };

  const handleBookCustomPackage = () => {
    if (!result || activeComponents.length === 0) return;
    const selectedIds = activeComponents.map((c) => c.id);
    logSignal('checkout', selectedIds);

    const stayComp = activeComponents.find((c) => c.collection === 'hotels');
    const transferComp = activeComponents.find((c) => c.collection === 'transport');
    const activityComps = activeComponents.filter(
      (c) => c.collection !== 'hotels' && c.collection !== 'transport'
    );

    const syntheticProduct = {
      id: result.customPackage.id,
      title: result.customPackage.title,
      name: result.customPackage.title,
      destination: result.customPackage.destination,
      location: result.customPackage.destination,
      duration_days: Math.max(1, nights + 1),
      base_price: perPersonMyr,
      price: perPersonMyr,
      type: 'package',
      category: 'Custom AI Package',
      image:
        activeComponents[0]?.image ||
        imageMap.langkawi ||
        imageMap.kl ||
        '',
      description: `${result.customPackage.tagline}. Includes: ${activeComponents
        .map((c) => `${c.title} (${c.unitLabel})`)
        .join(' + ')}.`,
      itinerary: result.customPackage.itinerary.map((d) => ({
        day: d.day,
        title: d.title,
        activities: d.summary
      })),
      requiresAvailabilityCheck: false
    };

    const customisations = {
      originCountry: result.originCountry || 'India',
      nights: Math.max(1, nights),
      rooms: roomsNeeded,
      hotelTierLabel: stayComp
        ? `${stayComp.title} (${stayComp.unitLabel})`
        : 'Custom Itinerary (No Hotel Selected)',
      transportTierLabel: transferComp
        ? `${transferComp.title} (${transferComp.unitLabel})`
        : 'Self-arranged / Included Transfers',
      activities: activityComps.map((a) => ({
        id: a.id,
        name: a.title,
        unitPriceMyr: a.unitPriceMyr,
        totalPriceMyr: a.lineTotalMyr
      })),
      specialRequests: `Custom AI-Built Package (${result.query}) — Components: ${activeComponents
        .map((c) => `${c.title} [${c.unitLabel}: RM ${c.lineTotalMyr}]`)
        .join('; ')}`
    };

    onNavigate('/checkout', {
      product: syntheticProduct,
      pax: travelers,
      adults: travelers,
      children: 0,
      infants: 0,
      originCountry: result.originCountry || 'India',
      durationDays: Math.max(1, nights + 1),
      date: travelDate,
      optionName: `Custom Package (${activeComponents.length} live services)`,
      displayPrice: perPersonMyr,
      total: liveTotalMyr,
      commission: 0,
      customisations,
      pricingBreakdown: {
        baseSubtotalMyr: liveTotalMyr,
        hotelUpgradeMyr: stayComp?.lineTotalMyr || 0,
        transportUpgradeMyr: transferComp?.lineTotalMyr || 0,
        addonsTotalMyr: activityComps.reduce((s, a) => s + a.lineTotalMyr, 0),
        taxLabel: 'Included in Direct GFK Rate',
        taxAmountMyr: 0,
        grandTotalMyr: liveTotalMyr
      }
    });
  };

  const handleSubmitQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!result) return;
    setQuoteSubmitting(true);
    setQuoteSuccess(null);
    const selectedIds = activeComponents.map((c) => c.id);
    logSignal('quote', selectedIds);

    const summaryLines = activeComponents
      .map((c) => `• ${c.title} (${c.unitLabel}) — ${formatPrice(c.lineTotalMyr)}`)
      .join('\n');

    try {
      await apiFetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: quoteName.trim(),
          customerEmail: quoteEmail.trim(),
          customerPhone: quotePhone.trim(),
          category: 'Packages & Hotels',
          subject: `Custom AI Package Quote: ${result.customPackage.title}`,
          message: `Search Query: "${result.query}"\nTravel Date: ${travelDate}\nTravelers: ${travelers} (${nights} nights, ${roomsNeeded} room(s))\nEstimated Live Total: RM ${liveTotalMyr} (${formatPrice(liveTotalMyr)})\n\nIncluded Services:\n${summaryLines}\n\nCustomer Notes: ${quoteNote.trim() || 'None'}`
        })
      }).catch(() => {});
      setQuoteSuccess('Quote request sent to the GFK Holidays Malaysia desk! We will confirm shortly.');
      setQuoteName('');
      setQuoteEmail('');
      setQuotePhone('');
      setQuoteNote('');
    } finally {
      setQuoteSubmitting(false);
    }
  };

  const whatsappQuoteHref = useMemo(() => {
    if (!result) return '#';
    const phone = String(
      globalSettings.helpCenterConfig?.whatsappNumber || '60123456789'
    ).replace(/[^0-9]/g, '');
    const text = encodeURIComponent(
      `Hi GFK Holidays! I built a custom package on your website:\n\n` +
        `${result.customPackage.title}\n` +
        `Date: ${travelDate} | Travellers: ${travelers} | ${Math.max(1, nights + 1)}D/${nights}N\n` +
        activeComponents.map((c) => `- ${c.title} (${c.unitLabel})`).join('\n') +
        `\n\nEstimated Direct Rate: ${formatPrice(liveTotalMyr)}\nPlease help me finalize this booking!`
    );
    return `https://wa.me/${phone}?text=${text}`;
  }, [result, globalSettings.helpCenterConfig?.whatsappNumber, travelDate, travelers, nights, activeComponents, liveTotalMyr, formatPrice]);

  const getRoleIcon = (collection: string) => {
    if (collection === 'hotels') return <Building2 className="w-4 h-4 text-[#0066FF]" />;
    if (collection === 'transport') return <Car className="w-4 h-4 text-[#0066FF]" />;
    if (collection === 'tickets') return <TicketIcon className="w-4 h-4 text-[#0066FF]" />;
    return <Compass className="w-4 h-4 text-[#0066FF]" />;
  };

  const getRoleLabel = (collection: string) => {
    if (collection === 'hotels') return 'Hotel Stay';
    if (collection === 'transport') return 'Private Transfer';
    if (collection === 'tickets') return 'Attraction Ticket';
    return 'Guided Tour';
  };

  // Multi-word live GFK catalog search fallback when Gemini API is unavailable (honest catalog search, never pretends to be AI)
  const localKeywordMatches = useMemo(() => {
    if (!error || !query.trim()) return [];
    const stopWords = new Set([
      'the', 'and', 'for', 'with', 'from', 'that', 'this', 'trip', 'tour', 'want', 'need',
      'best', 'good', 'near', 'into', 'about', 'please', 'give', 'find', 'show', 'make',
      'build', 'package', 'packages', 'days', 'day', 'nights', 'night', 'person', 'people', 'to', 'in', 'of', 'a'
    ]);
    const rawTokens = query
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !stopWords.has(t));
    const tokens = rawTokens.length > 0 ? Array.from(new Set(rawTokens)) : [query.trim().toLowerCase()];

    const scored: Array<{ score: number; item: AiMatchedItem }> = [];
    const scoreText = (title: string, dest: string, extra: string, col: AiMatchedItem['collection']) => {
      const tLow = title.toLowerCase();
      const dLow = dest.toLowerCase();
      const eLow = extra.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (tLow.includes(tok)) score += 6;
        if (dLow.includes(tok)) score += 5;
        if (eLow.includes(tok)) score += 2;
      }
      if (categoryFocus !== 'all') {
        const focusMatch =
          (categoryFocus === 'packages' && col === 'packages') ||
          (categoryFocus === 'tickets' && col === 'tickets') ||
          (categoryFocus === 'hotels' && col === 'hotels') ||
          (categoryFocus === 'transfers' && col === 'transport');
        if (focusMatch && score > 0) score += 3;
      }
      return score;
    };

    for (const p of packages) {
      const s = scoreText(p.title || '', p.destination || '', `${p.category || ''} ${p.subtitle || ''} ${p.description || ''}`, 'packages');
      if (s > 0) {
        scored.push({
          score: s,
          item: {
            id: p.id,
            collection: 'packages',
            title: p.title,
            destination: p.destination || 'Malaysia',
            category: p.category || 'Package',
            priceMyr: Number(p.base_price) || 0,
            durationLabel: `${p.duration_days || 3} days`,
            image: p.image,
            subtitle: p.subtitle || p.description
          }
        });
      }
    }
    for (const t of tickets) {
      const s = scoreText(t.name || '', t.location || '', `${t.category || ''} ${t.subtitle || ''} ${t.description || ''} ${t.info || ''}`, 'tickets');
      if (s > 0) {
        scored.push({
          score: s,
          item: {
            id: t.id,
            collection: 'tickets',
            title: t.name,
            destination: t.location || 'Malaysia',
            category: t.category || 'Ticket',
            priceMyr: Number(t.price) || 0,
            durationLabel: 'Instant QR',
            image: t.image,
            subtitle: t.subtitle || t.info
          }
        });
      }
    }
    for (const h of hotels) {
      const s = scoreText(h.name || '', h.location || '', `${h.cat || ''} ${h.subtitle || ''} ${h.description || ''}`, 'hotels');
      if (s > 0) {
        scored.push({
          score: s,
          item: {
            id: h.id,
            collection: 'hotels',
            title: h.name,
            destination: h.location || 'Malaysia',
            category: h.cat || 'Hotel',
            priceMyr: Number(h.price) || 0,
            durationLabel: 'Per night',
            image: h.image,
            subtitle: h.subtitle || h.description
          }
        });
      }
    }
    for (const tr of transport) {
      const s = scoreText(tr.name || '', tr.location || '', `${tr.subtitle || ''} ${tr.description || ''}`, 'transport');
      if (s > 0) {
        scored.push({
          score: s,
          item: {
            id: tr.id,
            collection: 'transport',
            title: tr.name,
            destination: tr.location || 'Malaysia',
            category: 'Transfer',
            priceMyr: Number(tr.car || tr.mpv || 0),
            durationLabel: 'Private vehicle',
            image: tr.image,
            subtitle: tr.subtitle || tr.description
          }
        });
      }
    }

    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, 9)
      .map((entry) => entry.item);
  }, [error, query, categoryFocus, packages, tickets, hotels, transport]);

  const fallbackFixedPackages = useMemo(() => {
    if (!error) return [];
    const matchedIds = new Set(localKeywordMatches.map((m) => m.id));
    return packages.filter((p) => !matchedIds.has(p.id)).slice(0, 6);
  }, [error, packages, localKeywordMatches]);

  return (
    <section
      id="gfk-ai-results-workspace"
      className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-8 sm:pt-10"
    >
      <div className="rounded-[28px] border border-blue-200/80 bg-[#F8FAFC] shadow-[0_14px_40px_rgba(13,27,62,0.08)] overflow-hidden">
        {/* Top Bar */}
        <div className="px-4 sm:px-7 py-4 bg-white border-b border-slate-200/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-[#0066FF] text-white flex items-center justify-center shrink-0 shadow-xs">
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#0066FF]">
                {result?.brandBadgeLabel ||
                  globalSettings.smartSearchConfig?.brandBadgeLabel ||
                  'GFK Smart Trip Architect'}
              </div>
              <h2 className="text-sm sm:text-base font-extrabold text-[#0D1B3E] truncate">
                Results for &ldquo;{query}&rdquo;
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI results"
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Loading State */}
        {loading && (
          <div className="p-6 sm:p-10 space-y-5">
            <div className="flex items-center gap-3 text-[#0D1B3E]">
              <div className="w-5 h-5 rounded-full border-2 border-[#0066FF] border-t-transparent animate-spin shrink-0" />
              <p className="text-sm sm:text-base font-bold">
                Searching GFK Holidays live Malaysia inventory &amp; building your custom package...
              </p>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8 h-52 rounded-2xl bg-slate-200/70 animate-pulse" />
              <div className="lg:col-span-4 h-52 rounded-2xl bg-slate-200/70 animate-pulse" />
            </div>
          </div>
        )}

        {/* Clean Live Catalog Results (if network request fails transiently) */}
        {!loading && error && (
          <div className="p-5 sm:p-8 space-y-6">
            <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <Sparkles className="w-5 h-5 text-[#0066FF] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-[#0D1B3E]">
                    Showing direct live matches from GFK Holidays
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5 break-words">
                    Browse matching Malaysia services and ready-to-book packages below at direct local rates.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh builder</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/search', { query })}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-[#0D1B3E] text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <span>Browse full catalog</span>
                </button>
              </div>
            </div>

            {localKeywordMatches.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-extrabold text-[#0D1B3E]">
                    Matching live services from GFK Holidays ({localKeywordMatches.length})
                  </h3>
                  <span className="text-xs font-semibold text-slate-500">
                    Direct live catalog search
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {localKeywordMatches.map((m) => (
                    <div
                      key={`${m.collection}-${m.id}`}
                      onClick={() => onNavigate('/package', { id: m.id })}
                      className="bg-white rounded-2xl border border-slate-200 p-3 flex items-center gap-3 hover:border-[#0066FF] hover:shadow-sm cursor-pointer transition-all min-w-0 group"
                    >
                      <ServicePhotoFrame
                        src={resolveImage(m.image)}
                        positionSrc={m.image}
                        alt={m.title}
                        fallbackSrc={imageMap.kl}
                        hoverZoom={false}
                        className="w-20 h-16 rounded-xl shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-bold text-[#0066FF] uppercase truncate">
                          {m.category} · {m.destination}
                        </div>
                        <div className="text-sm font-extrabold text-[#0D1B3E] line-clamp-1 group-hover:text-[#0066FF]">
                          {m.title}
                        </div>
                        <div className="text-xs font-extrabold text-slate-700 mt-0.5 tabular-nums">
                          From {formatPrice(m.priceMyr)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {fallbackFixedPackages.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-slate-200/80">
                <h3 className="text-base font-extrabold text-[#0D1B3E]">
                  You may also like — Ready-to-book GFK packages
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {fallbackFixedPackages.map((pkg) => (
                    <div
                      key={pkg.id}
                      onClick={() => onNavigate('/package', { id: pkg.id })}
                      className="group bg-white rounded-2xl border border-slate-200 overflow-hidden hover:border-[#0066FF] hover:shadow-md cursor-pointer transition-all flex flex-col min-w-0"
                    >
                      <ServicePhotoFrame
                        src={resolveImage(pkg.image)}
                        positionSrc={pkg.image}
                        alt={pkg.title}
                        fallbackSrc={imageMap.langkawi || imageMap.kl}
                        className="aspect-[16/10] w-full"
                      />
                      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2 min-w-0">
                        <div>
                          <div className="text-[11px] font-bold uppercase tracking-wider text-[#0066FF] truncate">
                            {pkg.destination || 'Malaysia'} · {pkg.duration_days || 3} Days
                          </div>
                          <div className="text-sm font-extrabold text-[#0D1B3E] line-clamp-2 mt-0.5 group-hover:text-[#0066FF]">
                            {pkg.title}
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                          <span className="text-sm font-extrabold text-[#0D1B3E] tabular-nums">
                            From {formatPrice(Number(pkg.base_price) || 0)}
                          </span>
                          <span className="text-xs font-bold text-[#0066FF] inline-flex items-center gap-1">
                            View <ArrowRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Full Smart Results + Interactive Custom Package Builder */}
        {!loading && !error && result && (() => {
          const isDirectFirst = computedComponents.length === 0 && result.resultOrder === 'direct_first';
          const primaryMatches = Array.isArray(result.primaryMatches) ? result.primaryMatches : [];
          const hasDirectFlights = Array.isArray(result.matchedFlights) && result.matchedFlights.length > 0;
          const architectLabel =
            result.brandBadgeLabel ||
            globalSettings.smartSearchConfig?.brandBadgeLabel ||
            'GFK Smart Trip Architect';

          const handleOpenItem = (id: string) => {
            logSignal('customize', [id]);
            onNavigate('/package', { id });
          };

          // BLOCK A: EXACT DIRECT MATCHES FOR WHAT THE CUSTOMER SEARCHED (Shown FIRST when listed!)
          const primaryDirectBlock = primaryMatches.length > 0 ? (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div>
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#0066FF]">
                    Exact Match · Ready To Book Direct
                  </div>
                  <h3 className="text-lg sm:text-xl font-extrabold text-[#0D1B3E] tracking-tight">
                    What you searched for
                  </h3>
                </div>
                <span className="text-xs font-semibold text-slate-500">
                  Direct GFK Holidays live rate
                </span>
              </div>

              <div
                className={`grid grid-cols-1 ${
                  primaryMatches.length === 1
                    ? 'md:grid-cols-1'
                    : primaryMatches.length === 2
                    ? 'md:grid-cols-2'
                    : 'sm:grid-cols-2 lg:grid-cols-3'
                } gap-4`}
              >
                {primaryMatches.map((item) => (
                  <div
                    key={`primary-${item.collection}-${item.id}`}
                    onClick={() => handleOpenItem(item.id)}
                    className={`group bg-white rounded-[22px] border-2 border-[#0066FF]/35 hover:border-[#0066FF] hover:shadow-md transition-all overflow-hidden cursor-pointer min-w-0 ${
                      primaryMatches.length === 1
                        ? 'grid grid-cols-1 md:grid-cols-12'
                        : 'flex flex-col'
                    }`}
                  >
                    <ServicePhotoFrame
                      src={resolveImage(item.image)}
                      positionSrc={item.image}
                      alt={item.title}
                      fallbackSrc={imageMap.kl}
                      className={
                        primaryMatches.length === 1
                          ? 'aspect-[16/10] md:aspect-auto md:h-full md:col-span-5 w-full min-h-[190px]'
                          : 'aspect-[16/10] w-full'
                      }
                    />
                    <div
                      className={`p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3 min-w-0 ${
                        primaryMatches.length === 1 ? 'md:col-span-7' : ''
                      }`}
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0066FF] truncate">
                          {getRoleIcon(item.collection)}
                          <span className="truncate">
                            {getRoleLabel(item.collection)} · {item.destination}
                          </span>
                        </div>
                        <h4 className="text-base sm:text-lg font-extrabold text-[#0D1B3E] group-hover:text-[#0066FF] line-clamp-2 break-words leading-snug">
                          {item.title}
                        </h4>
                        {item.subtitle && (
                          <p className="text-xs sm:text-sm text-slate-600 line-clamp-2 break-words leading-relaxed">
                            {item.subtitle}
                          </p>
                        )}
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                        <div className="tabular-nums">
                          <span className="text-[11px] font-semibold text-slate-500 block">
                            Direct GFK Rate
                          </span>
                          <span className="text-base sm:text-lg font-extrabold text-[#0D1B3E]">
                            From {formatPrice(item.priceMyr)}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#0066FF] group-hover:bg-[#0052CC] text-white text-xs font-extrabold whitespace-nowrap shadow-xs transition-colors">
                          <span>View &amp; Book</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null;

          // BLOCK B: LIVE FLIGHT ALLOCATIONS (when Flights matched)
          const matchedFlightsBlock = hasDirectFlights ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base sm:text-lg font-extrabold text-[#0D1B3E] flex items-center gap-2">
                  <Plane className="w-4 h-4 text-[#0066FF]" />
                  <span>Available GFK Flight Allocations</span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById('home-flights');
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className="text-xs font-bold text-[#0066FF] hover:underline cursor-pointer whitespace-nowrap"
                >
                  View all flights →
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {result.matchedFlights!.map((fl) => (
                  <div
                    key={fl.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between gap-3 shadow-xs min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-extrabold text-[#0D1B3E] truncate">
                        {fl.airline} · {fl.flightNumber}
                      </span>
                      <span className="text-[11px] font-bold text-[#0066FF] whitespace-nowrap">
                        {fl.seatsAvailable} seats left
                      </span>
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                      <div className="min-w-0">
                        <div className="text-lg font-extrabold text-[#0D1B3E] tabular-nums">{fl.originCode}</div>
                        <div className="text-[11px] text-slate-500 truncate">{fl.originCity}</div>
                      </div>
                      <div className="text-center px-2">
                        <div className="text-[11px] font-bold text-slate-600 bg-slate-100 rounded-full px-2.5 py-0.5 whitespace-nowrap tabular-nums">
                          {fl.departureTime} → {fl.arrivalTime}
                        </div>
                        {fl.departureDate && (
                          <div className="text-[10.5px] text-slate-400 mt-0.5 whitespace-nowrap">{fl.departureDate}</div>
                        )}
                      </div>
                      <div className="text-right min-w-0">
                        <div className="text-lg font-extrabold text-[#0D1B3E] tabular-nums">{fl.destinationCode}</div>
                        <div className="text-[11px] text-slate-500 truncate">{fl.destinationCity}</div>
                      </div>
                    </div>
                    <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                      <div className="tabular-nums">
                        <span className="text-[11px] text-slate-500 block">Group fare from</span>
                        <span className="text-sm font-extrabold text-[#0D1B3E]">
                          {formatPrice(fl.farePerPax)} / pax
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const el = document.getElementById('home-flights');
                          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className="px-4 py-2 rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                      >
                        Request seat
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null;

          // BLOCK C: GFK SMART TRIP ARCHITECT (CUSTOM PACKAGE BUILDER)
          const architectBuilderBlock = computedComponents.length > 0 ? (
            <div className="bg-white rounded-[24px] border border-slate-200/90 shadow-xs overflow-hidden">
              <div className="p-5 sm:p-6 bg-gradient-to-r from-[#0D1B3E] to-[#12306B] text-white flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-200">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>{architectLabel} · Custom Built For You</span>
                  </div>
                  <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight leading-snug break-words">
                    {result.customPackage.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-blue-100/90 leading-relaxed">
                    {result.customPackage.tagline}
                  </p>
                </div>

                {/* Interactive Trip Controls (Travelers / Nights / Date) */}
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <div className="flex items-center gap-2 bg-white/12 border border-white/20 rounded-xl px-3 py-2 text-xs">
                    <span className="text-blue-200 font-semibold">Travellers</span>
                    <button
                      type="button"
                      onClick={() => setTravelers((v) => Math.max(1, v - 1))}
                      aria-label="Decrease travellers"
                      className="w-6 h-6 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="font-extrabold tabular-nums min-w-[18px] text-center">
                      {travelers}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTravelers((v) => Math.min(20, v + 1))}
                      aria-label="Increase travellers"
                      className="w-6 h-6 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 bg-white/12 border border-white/20 rounded-xl px-3 py-2 text-xs">
                    <span className="text-blue-200 font-semibold">Nights</span>
                    <button
                      type="button"
                      onClick={() => setNights((v) => Math.max(0, v - 1))}
                      aria-label="Decrease nights"
                      className="w-6 h-6 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="font-extrabold tabular-nums min-w-[18px] text-center">
                      {nights}
                    </span>
                    <button
                      type="button"
                      onClick={() => setNights((v) => Math.min(13, v + 1))}
                      aria-label="Increase nights"
                      className="w-6 h-6 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <label className="flex items-center gap-1.5 bg-white/12 border border-white/20 rounded-xl px-3 py-2 text-xs">
                    <Calendar className="w-3.5 h-3.5 text-blue-200 shrink-0" />
                    <input
                      type="date"
                      value={travelDate}
                      onChange={(e) => setTravelDate(e.target.value)}
                      className="bg-transparent text-white font-bold outline-none cursor-pointer [color-scheme:dark]"
                    />
                  </label>
                </div>
              </div>

              {/* Body: Left Itemized Components + Right Checkout Summary */}
              <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Itemized Live Services */}
                <div className="lg:col-span-8 space-y-5 min-w-0">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                        Included Live Services (Toggle to Customise)
                      </h4>
                      <span className="text-xs font-bold text-[#0066FF] tabular-nums">
                        {activeComponents.length} of {computedComponents.length} selected
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {computedComponents.map((comp) => (
                        <div
                          key={`${comp.collection}-${comp.id}`}
                          className={`rounded-2xl border p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center gap-3 transition-all ${
                            comp.included
                              ? 'bg-white border-blue-200 shadow-2xs'
                              : 'bg-slate-50 border-slate-200 opacity-60'
                          }`}
                        >
                          <div className="flex items-center gap-3 flex-1 min-w-0">
                            <button
                              type="button"
                              onClick={() => toggleComponent(comp.id)}
                              aria-label={comp.included ? `Remove ${comp.title}` : `Include ${comp.title}`}
                              className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border transition-colors cursor-pointer ${
                                comp.included
                                  ? 'bg-[#0066FF] border-[#0066FF] text-white'
                                  : 'bg-white border-slate-300 text-transparent'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>

                            <ServicePhotoFrame
                              src={resolveImage(comp.image)}
                              positionSrc={comp.image}
                              alt={comp.title}
                              fallbackSrc={imageMap.kl}
                              hoverZoom={false}
                              className="w-20 h-14 rounded-xl shrink-0 border border-slate-100"
                            />

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0066FF]">
                                {getRoleIcon(comp.collection)}
                                <span className="truncate">
                                  {getRoleLabel(comp.collection)} · {comp.destination}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleOpenItem(comp.id)}
                                className="text-left text-sm font-extrabold text-[#0D1B3E] hover:text-[#0066FF] line-clamp-1 break-words cursor-pointer"
                              >
                                {comp.title}
                              </button>
                              <p className="text-xs text-slate-500 line-clamp-1 break-words">
                                {comp.reason}
                              </p>
                            </div>
                          </div>

                          <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-1 pl-9 sm:pl-0 shrink-0 tabular-nums">
                            <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                              {comp.unitLabel}
                            </span>
                            <span className="text-sm sm:text-base font-extrabold text-[#0D1B3E] whitespace-nowrap">
                              {formatPrice(comp.lineTotalMyr)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Day-by-Day Itinerary */}
                  {result.customPackage.itinerary.length > 0 && (
                    <div className="space-y-2.5 pt-2">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                        Suggested Day-by-Day Plan
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {result.customPackage.itinerary.map((day) => (
                          <div
                            key={day.day}
                            className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 space-y-1 min-w-0"
                          >
                            <div className="text-xs font-extrabold text-[#0066FF] uppercase">
                              Day {day.day}
                            </div>
                            <div className="text-sm font-extrabold text-[#0D1B3E] leading-snug break-words">
                              {day.title}
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed break-words">
                              {day.summary}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right: Itemized Live Rate Total + Direct Checkout & Quote Actions */}
                <div className="lg:col-span-4">
                  <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200 p-5 space-y-4 sticky top-24">
                    <div>
                      <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                        Itemized Direct GFK Total
                      </div>
                      <div className="mt-1 flex items-baseline justify-between gap-2 tabular-nums">
                        <span className="text-2xl sm:text-3xl font-extrabold text-[#0D1B3E]">
                          {formatPrice(liveTotalMyr)}
                        </span>
                        <span className="text-xs font-bold text-[#0066FF] whitespace-nowrap">
                          {formatPrice(perPersonMyr)} / person
                        </span>
                      </div>
                      <p className="text-[11.5px] text-slate-500 mt-1">
                        For {travelers} {travelers === 1 ? 'traveller' : 'travellers'} ·{' '}
                        {Math.max(1, nights + 1)}D/{nights}N · Direct local operator pricing
                      </p>
                    </div>

                    <div className="border-t border-slate-200/80 pt-3 space-y-1.5 text-xs">
                      {activeComponents.map((c) => (
                        <div
                          key={`sum-${c.id}`}
                          className="flex items-center justify-between gap-2 text-slate-600"
                        >
                          <span className="truncate">{c.title}</span>
                          <span className="font-bold text-[#0D1B3E] tabular-nums shrink-0">
                            {formatPrice(c.lineTotalMyr)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2.5 pt-1">
                      <button
                        type="button"
                        disabled={activeComponents.length === 0}
                        onClick={handleBookCustomPackage}
                        className="w-full py-3.5 px-4 rounded-full bg-[#0066FF] hover:bg-[#0052CC] disabled:opacity-50 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-[0_8px_22px_rgba(0,102,255,0.3)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span>Book Custom Package</span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setShowQuoteForm((prev) => !prev);
                            setQuoteSuccess(null);
                          }}
                          className="py-2.5 px-3 rounded-full border border-slate-300 bg-white hover:border-[#0066FF] hover:text-[#0066FF] text-[#0D1B3E] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Send className="w-3.5 h-3.5 shrink-0" />
                          <span>Request Quote</span>
                        </button>

                        <a
                          href={whatsappQuoteHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => logSignal('quote', activeComponents.map((c) => c.id))}
                          className="py-2.5 px-3 rounded-full border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>WhatsApp</span>
                        </a>
                      </div>
                    </div>

                    {/* Inline Custom Quote Form */}
                    {showQuoteForm && (
                      <div className="pt-3 border-t border-slate-200 space-y-2.5">
                        {quoteSuccess ? (
                          <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-[#0D1B3E] flex items-start gap-2">
                            <CheckCircle2 className="w-4 h-4 text-[#0066FF] shrink-0 mt-0.5" />
                            <span>{quoteSuccess}</span>
                          </div>
                        ) : (
                          <form onSubmit={handleSubmitQuote} className="space-y-2">
                            <div className="text-xs font-extrabold text-[#0D1B3E]">
                              Send to GFK Malaysia Desk for tailored quote
                            </div>
                            <input
                              required
                              value={quoteName}
                              onChange={(e) => setQuoteName(e.target.value)}
                              placeholder="Your Name"
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs outline-none focus:border-[#0066FF]"
                            />
                            <input
                              required
                              type="email"
                              value={quoteEmail}
                              onChange={(e) => setQuoteEmail(e.target.value)}
                              placeholder="Email Address"
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs outline-none focus:border-[#0066FF]"
                            />
                            <input
                              required
                              value={quotePhone}
                              onChange={(e) => setQuotePhone(e.target.value)}
                              placeholder="WhatsApp / Phone"
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs outline-none focus:border-[#0066FF]"
                            />
                            <textarea
                              rows={2}
                              value={quoteNote}
                              onChange={(e) => setQuoteNote(e.target.value)}
                              placeholder="Any special requests (hotel star rating, meal preferences, flights)..."
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs outline-none focus:border-[#0066FF]"
                            />
                            <button
                              type="submit"
                              disabled={quoteSubmitting}
                              className="w-full py-2.5 rounded-full bg-[#0D1B3E] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                            >
                              {quoteSubmitting ? 'Sending Quote...' : 'Submit Custom Quote Request'}
                            </button>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : null;

          // BLOCK D: BEST DIRECT MATCHES IN OUR CATALOG (Always below Smart Trip Architect!)
          const bestDirectMatchesBlock = result.exactMatches.length > 0 ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg sm:text-xl font-extrabold text-[#0D1B3E] tracking-tight">
                    Best direct matches in our catalog
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500">
                    Click any listed activity, hotel, package, or transfer to view full options and live availability.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {result.exactMatches.map((item) => (
                  <div
                    key={`match-${item.collection}-${item.id}`}
                    onClick={() => handleOpenItem(item.id)}
                    className="group bg-white rounded-2xl border border-slate-200/90 hover:border-[#0066FF] hover:shadow-md transition-all overflow-hidden flex flex-col cursor-pointer min-w-0"
                  >
                    <ServicePhotoFrame
                      src={resolveImage(item.image)}
                      positionSrc={item.image}
                      alt={item.title}
                      fallbackSrc={imageMap.kl}
                      className="aspect-[16/10] w-full"
                    />
                    <div className="p-4 flex-1 flex flex-col justify-between gap-2.5 min-w-0">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0066FF] truncate">
                          <MapPin className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            {getRoleLabel(item.collection)} · {item.destination}
                          </span>
                        </div>
                        <h4 className="text-[15px] font-extrabold text-[#0D1B3E] group-hover:text-[#0066FF] line-clamp-2 break-words leading-snug">
                          {item.title}
                        </h4>
                        {item.matchReason && (
                          <p className="text-xs text-slate-500 line-clamp-2 break-words">
                            {item.matchReason}
                          </p>
                        )}
                      </div>

                      <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                        <div className="text-sm font-extrabold text-[#0D1B3E] tabular-nums whitespace-nowrap">
                          From {formatPrice(item.priceMyr)}
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0066FF] whitespace-nowrap">
                          <span>View &amp; book</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null;

          // BLOCK E: YOU MAY ALSO LIKE (READY-TO-BOOK FIXED GFK PACKAGES)
          const youMayAlsoLikeBlock = result.youMayAlsoLike.length > 0 ? (
            <div className="space-y-4 pt-2 border-t border-slate-200/80">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div>
                  <h3 className="text-lg sm:text-xl font-extrabold text-[#0D1B3E] tracking-tight">
                    You may also like — Ready-to-book GFK packages
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500">
                    Prefer a fixed pre-designed itinerary? Book any of our popular Malaysia packages directly.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/search', { category: 'Packages' })}
                  className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[#0066FF] hover:underline cursor-pointer self-start sm:self-auto whitespace-nowrap"
                >
                  <span>See all fixed packages</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {result.youMayAlsoLike.slice(0, 6).map((alt) => (
                  <div
                    key={`also-${alt.collection}-${alt.id}`}
                    className="bg-white rounded-[26px] p-3 border border-slate-200/80"
                  >
                    <EditorialTourCard
                      id={alt.id}
                      title={alt.title}
                      imageUrl={resolveImage(alt.image)}
                      fallbackImage={imageMap.langkawi || imageMap.kl}
                      durationBadge={alt.durationLabel || `${alt.durationDays || 1} day`}
                      categoryLocation={`${alt.category} · ${alt.destination}`}
                      summaryLine={alt.subtitle || `Direct GFK Holidays experience in ${alt.destination}`}
                      startingPriceMyr={alt.priceMyr}
                      priceUnit={alt.collection === 'hotels' ? 'per night' : 'per person'}
                      isSaved={isWishlisted(alt.id)}
                      onToggleSave={onToggleWishlist}
                      onClick={() => handleOpenItem(alt.id)}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : null;

          return (
            <div className="p-4 sm:p-7 space-y-8">
              {/* Advisor Summary */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5">
                <p className="text-sm sm:text-[15px] text-slate-700 leading-relaxed font-medium">
                  {result.assistantSummary}
                </p>
                {result.learningStats && (
                  <span className="shrink-0 text-[11px] font-bold text-[#0066FF] bg-blue-50 border border-blue-200/80 px-3 py-1.5 rounded-full whitespace-nowrap">
                    Synced with {result.learningStats.catalogItemsIndexed} live GFK services
                  </span>
                )}
              </div>

              {isDirectFirst ? (
                <>
                  {/* 1. EXACT SEARCHED ITEM FIRST (only when no custom components exist) */}
                  {categoryFocus === 'flights' ? matchedFlightsBlock : null}
                  {primaryDirectBlock}
                  {/* 2. BEST DIRECT MATCHES & ADDITIONAL FLIGHTS */}
                  {categoryFocus !== 'flights' ? matchedFlightsBlock : null}
                  {bestDirectMatchesBlock}
                  {/* 3. YOU MAY ALSO LIKE */}
                  {youMayAlsoLikeBlock}
                </>
              ) : (
                <>
                  {/* 1. GFK SMART TRIP ARCHITECT FIRST (always build customizable trip first) */}
                  {architectBuilderBlock}
                  {/* 2. MATCHING SERVICES & FLIGHTS */}
                  {primaryDirectBlock}
                  {matchedFlightsBlock}
                  {bestDirectMatchesBlock}
                  {/* 3. YOU MAY ALSO LIKE */}
                  {youMayAlsoLikeBlock}
                </>
              )}
            </div>
          );
        })()}
      </div>
    </section>
  );
}

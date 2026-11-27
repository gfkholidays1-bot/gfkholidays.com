import { Hotel, Package, Ticket, TransportRoute } from '../types';
import { isHotelProduct, isInstantVoucherProduct, requiresAvailabilityCheckFirst } from './pricing';

export type CatalogSearchView =
  | 'packages'
  | 'tickets'
  | 'hotels'
  | 'transport'
  | 'restaurants'
  | 'cruises'
  | 'flights';

export type SearchMatchCategory = 'packages' | 'tickets' | 'hotels' | 'transport';

export interface SmartAlternativeItem {
  id: string;
  category: SearchMatchCategory;
  title: string;
  subtitle: string;
  priceMyr: number;
  image?: string;
  instantVoucher: boolean;
  requiresAvailabilityCheck: boolean;
  score: number;
}

export interface PartnerSearchLink {
  name: 'GetYourGuide' | 'TripAdvisor' | 'Viator';
  shortName: 'GYG' | 'TripAdvisor' | 'Viator';
  url: string;
  description: string;
}

export interface CatalogSearchEvaluation {
  query: string;
  normalizedQuery: string;
  tokens: string[];
  hasQuery: boolean;
  isDirectlyAvailable: boolean;
  availabilityMode: 'instant' | 'check_first' | 'mixed' | 'unavailable';
  headline: string;
  detailMessage: string;
  bestCategory: SearchMatchCategory;
  bestRoute: '/search' | '/tickets' | '/hotels' | '/transport';
  counts: Record<SearchMatchCategory, number>;
  directMatches: SmartAlternativeItem[];
  alternatives: SmartAlternativeItem[];
  partnerLinks: PartnerSearchLink[];
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'at',
  'book',
  'booking',
  'buy',
  'check',
  'day',
  'days',
  'deal',
  'deals',
  'find',
  'for',
  'from',
  'holiday',
  'holidays',
  'in',
  'malaysia',
  'near',
  'night',
  'nights',
  'of',
  'on',
  'or',
  'package',
  'packages',
  'pass',
  'passes',
  'price',
  'stay',
  'stays',
  'the',
  'ticket',
  'tickets',
  'to',
  'tour',
  'tours',
  'trip',
  'trips',
  'visit',
  'with'
]);

// Synonym clusters so natural searches ("KL", "twin towers", "cable car", "cab") map cleanly to live inventory
const SYNONYM_MAP: Record<string, string[]> = {
  kl: ['kuala lumpur', 'klcc'],
  kuala: ['kuala lumpur', 'kl'],
  lumpur: ['kuala lumpur', 'kl'],
  klcc: ['petronas', 'twin towers', 'kuala lumpur'],
  petronas: ['twin towers', 'klcc', 'skybridge'],
  sunway: ['sunway lagoon', 'water park', 'petaling jaya'],
  lagoon: ['sunway lagoon', 'sunway'],
  genting: ['genting highlands', 'skyworlds', 'awana', 'skyway'],
  skyworlds: ['genting', 'theme park'],
  awana: ['genting', 'cable car', 'skyway'],
  langkawi: ['skycab', 'skybridge', 'kilim', 'mangrove', 'chenang', 'kedah'],
  skycab: ['langkawi', 'cable car', 'skybridge'],
  skybridge: ['langkawi', 'petronas'],
  penang: ['george town', 'penang hill', 'kek lok si', 'ferringhi'],
  sabah: ['kota kinabalu', 'kinabalu', 'kundasang', 'semporna', 'mabul', 'borneo'],
  kk: ['kota kinabalu', 'sabah'],
  semporna: ['mabul', 'sipadan', 'sabah', 'water bungalow'],
  cameron: ['cameron highlands', 'boh', 'tea', 'mossy forest'],
  melaka: ['malacca', 'jonker'],
  malacca: ['melaka', 'jonker'],
  klia: ['airport', 'transfer', 'sedan', 'mpv', 'kuala lumpur'],
  airport: ['klia', 'transfer', 'pickup', 'chauffeur'],
  transfer: ['car', 'mpv', 'van', 'airport', 'pickup'],
  cab: ['transfer', 'car', 'mpv', 'airport'],
  taxi: ['transfer', 'car', 'mpv', 'airport'],
  hotel: ['resort', 'villa', 'suite', 'room'],
  resort: ['hotel', 'villa', 'beachfront'],
  dinner: ['dining', 'buffet', 'restaurant', 'cruise'],
  buffet: ['dining', 'dinner', 'restaurant'],
  dining: ['dinner', 'buffet', 'restaurant', 'high tea'],
  aquaria: ['aquarium', 'klcc'],
  batu: ['batu caves', 'caves']
};

export function extractSearchTokens(rawQuery: string): string[] {
  const clean = String(rawQuery || '')
    .toLowerCase()
    .replace(/(\d+)\s*[- ]?\s*(days?|nights?|pax)/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ');
  const parts = clean
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return Array.from(new Set(parts));
}

function getTokenVariants(token: string): string[] {
  const variants = new Set<string>([token]);
  const syn = SYNONYM_MAP[token];
  if (syn) {
    syn.forEach((s) => variants.add(s));
  }
  return Array.from(variants);
}

/**
 * Computes how well an arbitrary inventory record matches the query.
 * Strict enough to prevent false positives (e.g. searching "KL Tower" won't claim
 * "Petronas Twin Towers" is an exact direct match unless "KL Tower" is actually present).
 */
export function scoreCatalogTextMatch(
  rawQuery: string,
  primaryTitle: string,
  secondaryLocation: string,
  fullText: string
): { isDirect: boolean; score: number } {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return { isDirect: false, score: 0 };

  const titleLower = String(primaryTitle || '').toLowerCase();
  const locLower = String(secondaryLocation || '').toLowerCase();
  const bodyLower = `${titleLower} ${locLower} ${String(fullText || '').toLowerCase()}`;
  const tokens = extractSearchTokens(q);

  // Exact full phrase present in title/location/text
  if (titleLower.includes(q)) {
    return { isDirect: true, score: 120 };
  }
  if (locLower.includes(q) && q.length >= 4) {
    return { isDirect: true, score: 95 };
  }
  if (q.length >= 4 && bodyLower.includes(q)) {
    return { isDirect: true, score: 85 };
  }

  if (tokens.length === 0) {
    return { isDirect: false, score: 0 };
  }

  // Evaluate direct token hit vs synonym-expanded hit
  let rawMatchedCount = 0;
  let expandedMatchedCount = 0;
  let titleRawMatchedCount = 0;

  for (const tok of tokens) {
    const rawInBody = bodyLower.includes(tok);
    const rawInTitle = titleLower.includes(tok);
    if (rawInBody) rawMatchedCount += 1;
    if (rawInTitle) titleRawMatchedCount += 1;

    const variants = getTokenVariants(tok);
    const anyVariantInBody = variants.some((v) => bodyLower.includes(v));
    if (anyVariantInBody) expandedMatchedCount += 1;
  }

  const ratioRaw = rawMatchedCount / tokens.length;
  const ratioExpanded = expandedMatchedCount / tokens.length;

  // All query tokens exist directly in the item (e.g., "Sunway Lagoon" -> "Sunway Lagoon Theme Park")
  if (rawMatchedCount === tokens.length) {
    const bonus = titleRawMatchedCount === tokens.length ? 30 : 12;
    return { isDirect: true, score: 75 + bonus };
  }

  // Single-word search that matched via known synonym/destination (e.g. "KL" -> "Kuala Lumpur")
  if (tokens.length === 1 && expandedMatchedCount === 1) {
    return { isDirect: true, score: 65 };
  }

  // Partial overlap -> not direct match, used for smart alternative suggestions
  const score = Math.round(ratioRaw * 45 + ratioExpanded * 20 + titleRawMatchedCount * 10);
  return { isDirect: false, score };
}

export function buildPartnerSearchLinks(rawQuery: string, matchedTickets?: Ticket[]): PartnerSearchLink[] {
  const cleanQuery = String(rawQuery || '').trim();
  const encodedFull = encodeURIComponent(
    cleanQuery.toLowerCase().includes('malaysia') ? cleanQuery : `${cleanQuery} Malaysia`
  );

  // Use admin-configured specific partner URLs if the catalog already has one for a close ticket
  const customGyg = matchedTickets?.find((t) => t.getyourguideUrl)?.getyourguideUrl;
  const customTa = matchedTickets?.find((t) => t.tripadvisorUrl)?.tripadvisorUrl;
  const customViator = matchedTickets?.find((t) => t.viatorUrl)?.viatorUrl;

  return [
    {
      name: 'GetYourGuide',
      shortName: 'GYG',
      url: customGyg || `https://www.getyourguide.com/s/?q=${encodedFull}`,
      description: `Search "${cleanQuery}" passes & tours on GetYourGuide`
    },
    {
      name: 'TripAdvisor',
      shortName: 'TripAdvisor',
      url: customTa || `https://www.tripadvisor.com/Search?q=${encodedFull}`,
      description: `Check reviews & live options for "${cleanQuery}" on TripAdvisor`
    },
    {
      name: 'Viator',
      shortName: 'Viator',
      url: customViator || `https://www.viator.com/searchResults/all?text=${encodedFull}`,
      description: `Compare live availability for "${cleanQuery}" on Viator`
    }
  ];
}

export function evaluateCatalogSearch(
  rawQuery: string,
  catalog: {
    packages: Package[];
    tickets: Ticket[];
    hotels: Hotel[];
    transport: TransportRoute[];
  },
  activeView: CatalogSearchView = 'packages'
): CatalogSearchEvaluation {
  const query = String(rawQuery || '').trim();
  const normalizedQuery = query.toLowerCase();
  const tokens = extractSearchTokens(query);

  if (!query) {
    return {
      query: '',
      normalizedQuery: '',
      tokens: [],
      hasQuery: false,
      isDirectlyAvailable: true,
      availabilityMode: 'mixed',
      headline: '',
      detailMessage: '',
      bestCategory: 'packages',
      bestRoute: '/search',
      counts: {
        packages: catalog.packages.length,
        tickets: catalog.tickets.length,
        hotels: catalog.hotels.length,
        transport: catalog.transport.length
      },
      directMatches: [],
      alternatives: [],
      partnerLinks: []
    };
  }

  const scoredAll: SmartAlternativeItem[] = [];
  const directByCat: Record<SearchMatchCategory, SmartAlternativeItem[]> = {
    packages: [],
    tickets: [],
    hotels: [],
    transport: []
  };

  // 1. Score Packages
  for (const p of catalog.packages) {
    const fullText = `${p.description || ''} ${p.category || ''} ${(p.tags || []).join(' ')} ${(p.itinerary || [])
      .map((d) => `${d.title} ${d.activities}`)
      .join(' ')}`;
    const { isDirect, score } = scoreCatalogTextMatch(query, p.title, p.destination, fullText);
    const entry: SmartAlternativeItem = {
      id: p.id,
      category: 'packages',
      title: p.title,
      subtitle: `${p.destination} · ${p.duration_days}D/${Math.max(1, p.duration_days - 1)}N`,
      priceMyr: Number(p.base_price) || 0,
      image: p.image,
      instantVoucher: isInstantVoucherProduct(p),
      requiresAvailabilityCheck: requiresAvailabilityCheckFirst(p),
      score
    };
    if (score > 0) scoredAll.push(entry);
    if (isDirect) directByCat.packages.push(entry);
  }

  // 2. Score Tickets
  for (const t of catalog.tickets) {
    const fullText = `${t.category || ''} ${t.info || ''} ${t.addInfo || ''} ${t.instructions || ''} ${(t.ticketCategories || [])
      .map((c) => c.name)
      .join(' ')}`;
    const { isDirect, score } = scoreCatalogTextMatch(query, t.name, t.location || 'Malaysia', fullText);
    const entry: SmartAlternativeItem = {
      id: t.id,
      category: 'tickets',
      title: t.name,
      subtitle: `${t.location || 'Malaysia'} · Attraction Ticket`,
      priceMyr: Number(t.price) || 0,
      image: t.image,
      instantVoucher: isInstantVoucherProduct(t),
      requiresAvailabilityCheck: requiresAvailabilityCheckFirst(t),
      score
    };
    if (score > 0) scoredAll.push(entry);
    if (isDirect) directByCat.tickets.push(entry);
  }

  // 3. Score Hotels
  for (const h of catalog.hotels) {
    const fullText = `${h.cat || ''} ${h.instructions || ''} ${(h.roomCategories || [])
      .map((r) => r.name)
      .join(' ')}`;
    const { isDirect, score } = scoreCatalogTextMatch(query, h.name, h.location || 'Malaysia', fullText);
    const entry: SmartAlternativeItem = {
      id: h.id,
      category: 'hotels',
      title: h.name,
      subtitle: `${h.location || 'Malaysia'} · ${h.cat} Hotel`,
      priceMyr: Number(h.price) || 0,
      image: h.image,
      instantVoucher: false,
      requiresAvailabilityCheck: isHotelProduct(h) || requiresAvailabilityCheckFirst(h),
      score
    };
    if (score > 0) scoredAll.push(entry);
    if (isDirect) directByCat.hotels.push(entry);
  }

  // 4. Score Transport
  for (const tr of catalog.transport) {
    const fullText = `${tr.instructions || ''} private transfer car mpv van airport`;
    const { isDirect, score } = scoreCatalogTextMatch(query, tr.name, 'Malaysia', fullText);
    const entry: SmartAlternativeItem = {
      id: tr.id,
      category: 'transport',
      title: tr.name,
      subtitle: 'Private Transfer & Chauffeur Fleet',
      priceMyr: Number(tr.car) || 0,
      image: tr.image,
      instantVoucher: isInstantVoucherProduct(tr),
      requiresAvailabilityCheck: requiresAvailabilityCheckFirst(tr),
      score
    };
    if (score > 0) scoredAll.push(entry);
    if (isDirect) directByCat.transport.push(entry);
  }

  const counts: Record<SearchMatchCategory, number> = {
    packages: directByCat.packages.length,
    tickets: directByCat.tickets.length,
    hotels: directByCat.hotels.length,
    transport: directByCat.transport.length
  };

  const allDirect = [
    ...directByCat.tickets,
    ...directByCat.packages,
    ...directByCat.hotels,
    ...directByCat.transport
  ].sort((a, b) => b.score - a.score);

  // Pick the highest-scoring category so hero search opens right into the best tab
  let bestCategory: SearchMatchCategory =
    activeView === 'tickets' || activeView === 'restaurants'
      ? 'tickets'
      : activeView === 'hotels'
      ? 'hotels'
      : activeView === 'transport'
      ? 'transport'
      : 'packages';

  if (allDirect.length > 0) {
    bestCategory = allDirect[0].category;
  } else {
    // Keyword intent fallback when item isn't in inventory yet
    if (
      /\b(ticket|pass|entry|tower|park|zoo|aquaria|skybridge|caves|cruise|dinner|buffet|sunway|legoland)\b/.test(
        normalizedQuery
      )
    ) {
      bestCategory = 'tickets';
    } else if (/\b(hotel|resort|villa|suite|room|berjaya|hyatt|hilton|marriott)\b/.test(normalizedQuery)) {
      bestCategory = 'hotels';
    } else if (/\b(transfer|klia|airport|taxi|cab|mpv|van|sedan|pickup)\b/.test(normalizedQuery)) {
      bestCategory = 'transport';
    }
  }

  const routeMap: Record<SearchMatchCategory, '/search' | '/tickets' | '/hotels' | '/transport'> = {
    packages: '/search',
    tickets: '/tickets',
    hotels: '/hotels',
    transport: '/transport'
  };

  const isDirectlyAvailable = allDirect.length > 0;
  const instantCount = allDirect.filter((m) => m.instantVoucher && !m.requiresAvailabilityCheck).length;
  const checkFirstCount = allDirect.filter((m) => m.requiresAvailabilityCheck).length;

  let availabilityMode: CatalogSearchEvaluation['availabilityMode'] = 'unavailable';
  if (isDirectlyAvailable) {
    if (instantCount > 0 && checkFirstCount > 0) availabilityMode = 'mixed';
    else if (instantCount > 0) availabilityMode = 'instant';
    else availabilityMode = 'check_first';
  }

  // Build closest alternatives from GFK catalog when not directly available (or cross-category top hits)
  let alternatives: SmartAlternativeItem[] = [];
  if (!isDirectlyAvailable) {
    const partial = scoredAll.sort((a, b) => b.score - a.score).slice(0, 3);
    if (partial.length > 0) {
      alternatives = partial;
    } else {
      // Fallback: trending / signature experiences matching inferred category
      const fallbackTickets: SmartAlternativeItem[] = catalog.tickets.slice(0, 2).map((t) => ({
        id: t.id,
        category: 'tickets',
        title: t.name,
        subtitle: `${t.location || 'Malaysia'} · Instant Ticket`,
        priceMyr: Number(t.price) || 0,
        image: t.image,
        instantVoucher: isInstantVoucherProduct(t),
        requiresAvailabilityCheck: requiresAvailabilityCheckFirst(t),
        score: 10
      }));
      const fallbackPkgs: SmartAlternativeItem[] = catalog.packages.slice(0, 2).map((p) => ({
        id: p.id,
        category: 'packages',
        title: p.title,
        subtitle: `${p.destination} · ${p.duration_days} Days`,
        priceMyr: Number(p.base_price) || 0,
        image: p.image,
        instantVoucher: false,
        requiresAvailabilityCheck: requiresAvailabilityCheckFirst(p),
        score: 9
      }));
      alternatives =
        bestCategory === 'tickets'
          ? [...fallbackTickets, ...fallbackPkgs].slice(0, 3)
          : [...fallbackPkgs, ...fallbackTickets].slice(0, 3);
    }
  }

  const headline = isDirectlyAvailable
    ? `Available on GFK Holidays: "${query}" (${allDirect.length} ${allDirect.length === 1 ? 'option' : 'options'} ready below)`
    : `"${query}" is not currently listed in our direct live inventory`;

  let detailMessage = '';
  if (isDirectlyAvailable) {
    if (availabilityMode === 'instant') {
      detailMessage =
        'Instant confirmation is available with immediate E-Voucher issue after payment.';
    } else if (availabilityMode === 'check_first') {
      detailMessage =
        'Submit your dates for quick availability confirmation first—no payment is charged until confirmed.';
    } else {
      detailMessage =
        'Includes instant-confirmation passes and options confirmed with our local supplier before payment.';
    }
  } else {
    detailMessage =
      'Try one of our similar live Malaysia options below, or check instant partner availability on GetYourGuide, TripAdvisor, or Viator.';
  }

  return {
    query,
    normalizedQuery,
    tokens,
    hasQuery: true,
    isDirectlyAvailable,
    availabilityMode,
    headline,
    detailMessage,
    bestCategory,
    bestRoute: routeMap[bestCategory],
    counts,
    directMatches: allDirect,
    alternatives,
    partnerLinks: buildPartnerSearchLinks(query, catalog.tickets)
  };
}

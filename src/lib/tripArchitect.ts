import { doc, setDoc } from 'firebase/firestore';
import { db, fetchCollectionViaRunQuery } from './firebase';
import { getStartingCatalogPriceMyr, isCatalogItemLive } from './catalogOptions';
import { getMergedSupplierConfig, resolveEffectiveTicketPrice } from './supplierPricing';
import type {
  AvailableFlight,
  GlobalSettings,
  Hotel,
  Package,
  Ticket,
  TransportRoute
} from '../types';
import type {
  AiCustomComponent,
  AiMatchedFlight,
  AiMatchedItem,
  AiSearchResultPayload
} from '../components/AiTripConciergePanel';

export type TripCategoryFocus =
  | 'all'
  | 'packages'
  | 'tickets'
  | 'hotels'
  | 'transfers'
  | 'flights';

export interface TripLearningSignal {
  id: string;
  query: string;
  normalizedKeywords: string[];
  categoryFocus: TripCategoryFocus;
  recommendedServiceIds: string[];
  selectedServiceIds: string[];
  action: 'search' | 'customize' | 'checkout' | 'quote';
  travelerCount: number;
  createdAt: string;
}

type CatalogCollectionKey = 'packages' | 'tickets' | 'hotels' | 'transport';

interface CompactCatalogItem {
  id: string;
  collection: CatalogCollectionKey;
  title: string;
  destination: string;
  category: string;
  priceMyr: number;
  durationDays?: number;
  durationLabel?: string;
  image?: string;
  subtitle?: string;
  description?: string;
  trending?: boolean;
}

const LOCAL_SIGNALS_STORAGE_KEY = 'gfk_ai_learning_signals_v1';
const VALID_CATEGORIES = new Set<TripCategoryFocus>([
  'all',
  'packages',
  'tickets',
  'hotels',
  'transfers',
  'flights'
]);
const VALID_ACTIONS = new Set<TripLearningSignal['action']>([
  'search',
  'customize',
  'checkout',
  'quote'
]);

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'trip', 'tour', 'want', 'need',
  'best', 'good', 'near', 'into', 'about', 'please', 'give', 'find', 'show', 'make',
  'build', 'package', 'packages', 'ticket', 'tickets', 'hotel', 'hotels', 'transfer',
  'transfers', 'flight', 'flights', 'days', 'day', 'nights', 'night', 'person', 'people',
  'traveller', 'travellers', 'traveler', 'travelers', 'malaysia', 'top', 'popular',
  'holiday', 'holidays', 'book', 'booking', 'to', 'in', 'of', 'me', 'my', 'can', 'you',
  'get', 'looking', 'search', 'i', 'a', 'an', 'on', 'at', 'or', 'some', 'any', 'one'
]);

const KNOWN_DESTINATIONS: Array<{ label: string; aliases: string[] }> = [
  { label: 'Langkawi', aliases: ['langkawi', 'langkavi', 'lgk', 'skycab', 'cenang', 'kilim'] },
  {
    label: 'Kuala Lumpur',
    aliases: [
      'kuala lumpur', 'kuala lampur', 'kl', 'klcc', 'petronas', 'klia',
      'batu caves', 'bukit bintang', 'kl tower', 'merdeka', 'madeka', 'mardeka', 'aquaria'
    ]
  },
  { label: 'Genting Highlands', aliases: ['genting', 'gentig', 'skyworlds', 'awana', 'highlands'] },
  { label: 'Penang', aliases: ['penang', 'pinang', 'george town', 'georgetown', 'penang hill', 'pen'] },
  { label: 'Sabah & Borneo', aliases: ['sabah', 'kota kinabalu', 'semporna', 'bki', 'sipadan', 'borneo', 'kinabalu', 'mabul'] },
  { label: 'Cameron Highlands', aliases: ['cameron', 'boh tea', 'mossy forest', 'tanah rata'] },
  { label: 'Sunway & Selangor', aliases: ['sunway', 'sunwey', 'lagoon', 'selangor', 'putrajaya', 'sky mirror'] },
  { label: 'Melaka', aliases: ['melaka', 'malacca', 'jonker'] },
  { label: 'Johor & Legoland', aliases: ['johor', 'legoland', 'desaru', 'jhb'] },
  { label: 'Sarawak & Kuching', aliases: ['sarawak', 'kuching', 'kch', 'miri'] },
  { label: 'Ipoh & Perak', aliases: ['ipoh', 'perak', 'lost world', 'tambun'] }
];

const SPOKEN_NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  couple: 2,
  family: 4
};

const DEFAULT_TEMPLATES = {
  brandBadgeLabel: 'GFK Smart Trip Architect',
  defaultSummaryTemplate:
    'We built a customizable {days}-day {destination} plan for {travelers} travellers from live GFK Holidays inventory, plus matching ready-to-book options below.',
  packagesTemplate:
    'We built a customizable {days}-day {destination} itinerary and matched {count} GFK Holidays tour packages below.',
  ticketsTemplate:
    'We assembled a customizable {destination} pass & transfer bundle alongside {count} instant-voucher attraction tickets.',
  hotelsTemplate:
    'We built a customizable {days}-day {destination} hotel & sightseeing package with {count} contracted GFK hotel options.',
  transfersTemplate:
    'We prepared a customizable {destination} private transfer & sightseeing plan for {travelers} travellers.',
  flightsTemplate:
    'We assembled a {destination} ground & transfer welcome package alongside {count} live GFK flight allocations.',
  fallbackTemplate:
    'We crafted a tailored {days}-day {destination} itinerary for {travelers} travellers from live GFK Holidays inventory below.'
};

let inMemorySignals: TripLearningSignal[] = [];
let firestoreSignalsLoaded = false;

export function extractTripKeywords(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return Array.from(new Set(tokens)).slice(0, 12);
}

function readLocalSignals(): TripLearningSignal[] {
  if (typeof window === 'undefined') return inMemorySignals;
  try {
    const raw = window.localStorage.getItem(LOCAL_SIGNALS_STORAGE_KEY);
    if (!raw) return inMemorySignals;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.slice(-250);
    }
  } catch {
    // Ignore storage read errors
  }
  return inMemorySignals;
}

function writeLocalSignals(list: TripLearningSignal[]) {
  const bounded = list.slice(-250);
  inMemorySignals = bounded;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_SIGNALS_STORAGE_KEY, JSON.stringify(bounded));
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizeLearningSignal(raw: any): TripLearningSignal | null {
  if (!raw || typeof raw !== 'object') return null;
  const idRaw = String(raw.id || '').trim();
  if (!idRaw || !/^[a-zA-Z0-9_-]{3,80}$/.test(idRaw)) return null;
  const query = String(raw.query || 'custom-trip-search').trim().slice(0, 240);
  if (!query) return null;

  const cleanStrList = (val: any, maxItems: number): string[] => {
    if (!Array.isArray(val)) return [];
    return val
      .map((entry) => String(entry || '').trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, maxItems);
  };

  const catRaw = String(raw.categoryFocus || 'all').toLowerCase() as TripCategoryFocus;
  const actRaw = String(raw.action || 'search').toLowerCase() as TripLearningSignal['action'];
  const travelerNum = Math.max(1, Math.min(50, Math.round(Number(raw.travelerCount) || 2)));
  const createdAt =
    typeof raw.createdAt === 'string' && raw.createdAt.length >= 4 && raw.createdAt.length <= 64
      ? raw.createdAt
      : new Date().toISOString();

  return {
    id: idRaw,
    query,
    normalizedKeywords: cleanStrList(raw.normalizedKeywords, 12),
    categoryFocus: VALID_CATEGORIES.has(catRaw) ? catRaw : 'all',
    recommendedServiceIds: cleanStrList(raw.recommendedServiceIds, 15),
    selectedServiceIds: cleanStrList(raw.selectedServiceIds, 15),
    action: VALID_ACTIONS.has(actRaw) ? actRaw : 'search',
    travelerCount: travelerNum,
    createdAt
  };
}

export async function fetchLearnedSignalsFromFirestore(): Promise<TripLearningSignal[]> {
  const local = readLocalSignals();
  if (firestoreSignalsLoaded && local.length > 0) {
    return local;
  }

  try {
    const docs = await fetchCollectionViaRunQuery('ai_search_signals', 200);
    if (Array.isArray(docs) && docs.length > 0) {
      const merged = new Map<string, TripLearningSignal>();
      for (const s of local) {
        merged.set(s.id, s);
      }
      for (const docItem of docs) {
        const clean = sanitizeLearningSignal(docItem);
        if (clean) merged.set(clean.id, clean);
      }
      const combined = Array.from(merged.values())
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
        .slice(-250);
      writeLocalSignals(combined);
      firestoreSignalsLoaded = true;
      return combined;
    }
  } catch {
    // Non-fatal Firestore read fallback
  }
  return local;
}

export async function recordClientLearningSignal(input: {
  query: string;
  categoryFocus?: TripCategoryFocus;
  action: TripLearningSignal['action'];
  travelerCount?: number;
  recommendedServiceIds?: string[];
  selectedServiceIds?: string[];
}): Promise<TripLearningSignal | null> {
  const randomSuffix = Math.random().toString(36).slice(2, 10);
  const queryClean = String(input.query || 'custom-package-interaction').trim().slice(0, 240);
  const candidate = sanitizeLearningSignal({
    id: `sig_${Date.now()}_${randomSuffix}`,
    query: queryClean || 'custom-package-interaction',
    normalizedKeywords: extractTripKeywords(queryClean),
    categoryFocus: input.categoryFocus || 'all',
    recommendedServiceIds: input.recommendedServiceIds || [],
    selectedServiceIds: input.selectedServiceIds || [],
    action: input.action,
    travelerCount: input.travelerCount || 2,
    createdAt: new Date().toISOString()
  });

  if (!candidate) return null;

  const existing = readLocalSignals();
  writeLocalSignals([...existing.filter((s) => s.id !== candidate.id), candidate]);

  try {
    await setDoc(doc(db, 'ai_search_signals', candidate.id), candidate);
  } catch {
    // Best-effort Firestore write; local cache already persisted
  }

  return candidate;
}

function buildLearningSummary(signals: TripLearningSignal[]) {
  const serviceScores = new Map<string, number>();
  const keywordCounts = new Map<string, number>();
  const keywordServiceScores = new Map<string, Map<string, number>>();
  const companionScores = new Map<string, Map<string, number>>();

  for (const sig of signals) {
    const weight =
      sig.action === 'checkout'
        ? 5
        : sig.action === 'quote'
        ? 4
        : sig.action === 'customize'
        ? 2.5
        : 1;

    const keywords = Array.isArray(sig.normalizedKeywords) ? sig.normalizedKeywords : [];
    const chosen =
      Array.isArray(sig.selectedServiceIds) && sig.selectedServiceIds.length > 0
        ? sig.selectedServiceIds
        : sig.recommendedServiceIds || [];

    for (const kw of keywords) {
      keywordCounts.set(kw, (keywordCounts.get(kw) || 0) + weight);
      if (sig.selectedServiceIds && sig.selectedServiceIds.length > 0) {
        let mapForKw = keywordServiceScores.get(kw);
        if (!mapForKw) {
          mapForKw = new Map<string, number>();
          keywordServiceScores.set(kw, mapForKw);
        }
        for (const sid of sig.selectedServiceIds) {
          mapForKw.set(sid, (mapForKw.get(sid) || 0) + weight);
        }
      }
    }

    for (const sid of chosen) {
      serviceScores.set(sid, (serviceScores.get(sid) || 0) + weight);
    }

    if (sig.selectedServiceIds && sig.selectedServiceIds.length >= 2) {
      for (let i = 0; i < sig.selectedServiceIds.length; i++) {
        const a = sig.selectedServiceIds[i];
        let compMap = companionScores.get(a);
        if (!compMap) {
          compMap = new Map<string, number>();
          companionScores.set(a, compMap);
        }
        for (let j = 0; j < sig.selectedServiceIds.length; j++) {
          if (i === j) continue;
          const b = sig.selectedServiceIds[j];
          compMap.set(b, (compMap.get(b) || 0) + weight);
        }
      }
    }
  }

  const topKeywords = Array.from(keywordCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([kw]) => kw);

  return {
    totalSignals: signals.length,
    serviceScores,
    keywordServiceScores,
    companionScores,
    topKeywords
  };
}

export async function getClientTrendingKeywords(limit = 4): Promise<string[]> {
  const signals = await fetchLearnedSignalsFromFirestore();
  return buildLearningSummary(signals).topKeywords.slice(0, limit);
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (Math.abs(a.length - b.length) > 3) return 4;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function phoneticSkeleton(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/v/g, 'w')
    .replace(/(.)\1+/g, '$1')
    .replace(/[aeiouh]/g, '');
}

function computeTokenFuzzyMatch(kw: string, textWords: string[]): number {
  if (!kw || textWords.length === 0) return 0;
  let best = 0;
  const kwSkel = kw.length >= 4 ? phoneticSkeleton(kw) : '';

  for (const w of textWords) {
    if (!w) continue;
    if (w === kw) return 1.0;
    if (w.startsWith(kw) && kw.length >= 3) {
      best = Math.max(best, 0.92);
      continue;
    }
    if (w.includes(kw) && kw.length >= 3) {
      best = Math.max(best, 0.85);
      continue;
    }
    if (kw.length >= 4 && w.length >= 4) {
      const dist = levenshteinDistance(kw, w);
      const maxLen = Math.max(kw.length, w.length);
      const maxAllowed = maxLen >= 6 ? 2 : 1;
      if (dist <= maxAllowed) {
        best = Math.max(best, 1 - dist / maxLen);
        continue;
      }
      if (kwSkel.length >= 3) {
        const wSkel = phoneticSkeleton(w);
        if (wSkel.length >= 3) {
          if (kwSkel === wSkel) {
            best = Math.max(best, 0.88);
          } else if (levenshteinDistance(kwSkel, wSkel) <= 1 && Math.abs(kw.length - w.length) <= 2) {
            best = Math.max(best, 0.78);
          }
        }
      }
    }
  }
  return best;
}

function inferDestination(query: string, topItem?: CompactCatalogItem): string {
  const qLower = query.toLowerCase();
  for (const dest of KNOWN_DESTINATIONS) {
    if (dest.aliases.some((alias) => qLower.includes(alias))) {
      return dest.label;
    }
  }
  if (topItem?.destination && topItem.destination.toLowerCase() !== 'malaysia') {
    return topItem.destination;
  }
  return 'Malaysia';
}

function inferTravelersFromQuery(query: string, fallbackTravelers: number): number {
  const qLow = query.toLowerCase();
  const numMatch = qLow.match(/(\d{1,2})\s*(?:people|persons|pax|travellers|travelers|adults|guests)/i);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    if (n >= 1 && n <= 30) return n;
  }
  for (const [word, val] of Object.entries(SPOKEN_NUMBER_WORDS)) {
    const re = new RegExp(`\\b${word}\\s+(?:people|persons|pax|travellers|travelers|adults|guests)\\b`, 'i');
    if (re.test(qLow)) return val;
  }
  if (/\bcouple\b|\bhoneymoon\b/i.test(qLow)) return Math.max(2, fallbackTravelers === 1 ? 2 : fallbackTravelers);
  return fallbackTravelers;
}

function inferDurationDays(
  query: string,
  preferredDuration: string,
  categoryFocus: string,
  topPkg?: CompactCatalogItem
): number {
  const qLower = query.toLowerCase();
  const explicitDays = qLower.match(/(\d{1,2})\s*(?:days?|d\b)/i);
  if (explicitDays) {
    const n = parseInt(explicitDays[1], 10);
    if (n >= 1 && n <= 14) return n;
  }
  for (const [word, val] of Object.entries(SPOKEN_NUMBER_WORDS)) {
    if (val <= 10 && new RegExp(`\\b${word}\\s+days?\\b`, 'i').test(qLower)) return val;
    if (val <= 10 && new RegExp(`\\b${word}\\s+nights?\\b`, 'i').test(qLower)) return val + 1;
  }
  const explicitNights = qLower.match(/(\d{1,2})\s*(?:nights?|n\b)/i);
  if (explicitNights) {
    const n = parseInt(explicitNights[1], 10) + 1;
    if (n >= 1 && n <= 14) return n;
  }
  if (qLower.includes('day trip') || qLower.includes('half day') || qLower.includes('1 day')) {
    return 1;
  }
  if (qLower.includes('weekend')) return 3;
  if (qLower.includes('week')) return 7;

  if (preferredDuration && preferredDuration !== 'ALL') {
    if (preferredDuration === '1-3') return 3;
    if (preferredDuration === '4-5') return 4;
    if (preferredDuration === '6+') return 6;
    const parsed = parseInt(preferredDuration, 10);
    if (parsed >= 1 && parsed <= 14) return parsed;
  }

  if (categoryFocus === 'tickets' || categoryFocus === 'transfers') return 1;
  if (topPkg?.durationDays && topPkg.durationDays >= 1) {
    return Math.min(14, topPkg.durationDays);
  }
  return 3;
}

function renderTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key) =>
    vars[key] !== undefined ? String(vars[key]) : ''
  );
}

function evaluateCatalogItem(
  item: CompactCatalogItem,
  keywords: string[],
  popularityMap: Map<string, number>,
  keywordServiceScores: Map<string, Map<string, number>>,
  categoryFocus: TripCategoryFocus,
  destinationHint?: string
) {
  const titleLow = item.title.toLowerCase();
  const destLow = item.destination.toLowerCase();
  const extraLow = `${item.category.toLowerCase()} ${(item.subtitle || '').toLowerCase()} ${(item.description || '').toLowerCase()}`;

  const titleWords = titleLow.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const destWords = destLow.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const extraWords = extraLow.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

  let directRelevance = 0;
  let titleDirectHit = 0;
  let learnedKeywordBoost = 0;

  for (const kw of keywords) {
    const titleSim = computeTokenFuzzyMatch(kw, titleWords);
    const destSim = computeTokenFuzzyMatch(kw, destWords);
    const extraSim = computeTokenFuzzyMatch(kw, extraWords);

    if (titleSim >= 0.72) {
      const pts = 11 * titleSim;
      directRelevance += pts;
      titleDirectHit += pts;
    }
    if (destSim >= 0.75) {
      directRelevance += 7.5 * destSim;
    }
    if (extraSim >= 0.8) {
      directRelevance += 3 * extraSim;
    }

    const kwMap = keywordServiceScores.get(kw);
    if (kwMap) {
      const affinity = kwMap.get(item.id) || 0;
      if (affinity > 0) {
        learnedKeywordBoost += Math.min(9, affinity * 1.4);
      }
    }
  }

  let totalScore = directRelevance + learnedKeywordBoost;

  if (destinationHint && destinationHint !== 'Malaysia') {
    const destTokens = destinationHint.toLowerCase().split(/[\s&]+/).filter((t) => t.length >= 2);
    if (destTokens.some((dt) => destLow.includes(dt) || titleLow.includes(dt))) {
      totalScore += 4.5;
    }
  }

  if (categoryFocus !== 'all') {
    const colMatches =
      (categoryFocus === 'packages' && item.collection === 'packages') ||
      (categoryFocus === 'tickets' && item.collection === 'tickets') ||
      (categoryFocus === 'hotels' && item.collection === 'hotels') ||
      (categoryFocus === 'transfers' && item.collection === 'transport');
    if (colMatches) totalScore += 6;
  }

  if (item.trending) totalScore += 1.5;
  const learnedGlobalBoost = popularityMap.get(item.id) || 0;
  totalScore += Math.min(7, learnedGlobalBoost * 0.55);

  return { directRelevance, titleDirectHit, totalScore };
}

function buildComponentLine(
  item: CompactCatalogItem,
  role: string,
  reason: string,
  travelers: number,
  nights: number,
  roomsNeeded: number
): AiCustomComponent {
  let unitLabel = `${travelers} ${travelers === 1 ? 'traveller' : 'travellers'}`;
  let quantity = travelers;
  let lineTotalMyr = item.priceMyr * travelers;

  if (item.collection === 'hotels') {
    const stayNights = Math.max(1, nights || 1);
    quantity = stayNights * roomsNeeded;
    unitLabel = `${stayNights} ${stayNights === 1 ? 'night' : 'nights'} × ${roomsNeeded} ${roomsNeeded === 1 ? 'room' : 'rooms'}`;
    lineTotalMyr = item.priceMyr * stayNights * roomsNeeded;
  } else if (item.collection === 'transport') {
    const vehicles = Math.max(1, Math.ceil(travelers / 6));
    quantity = vehicles;
    unitLabel = `${vehicles} private ${vehicles === 1 ? 'vehicle' : 'vehicles'}`;
    lineTotalMyr = item.priceMyr * vehicles;
  }

  return {
    id: item.id,
    collection: item.collection,
    role,
    title: item.title,
    destination: item.destination,
    image: item.image || '',
    unitPriceMyr: item.priceMyr,
    quantity,
    unitLabel,
    lineTotalMyr: Math.max(0, Math.round(lineTotalMyr)),
    reason: reason.slice(0, 160),
    included: true
  };
}

export interface ClientTripBuildParams {
  query: string;
  categoryFocus: TripCategoryFocus;
  travelers: number;
  originCountry: string;
  preferredDuration: string;
  packages: Package[];
  tickets: Ticket[];
  hotels: Hotel[];
  transport: TransportRoute[];
  flights: AvailableFlight[];
  globalSettings: Partial<GlobalSettings>;
  userRole?: 'guest' | 'customer' | 'agent' | 'admin';
  agentCommission?: number;
}

export async function buildClientTripArchitectResult(
  params: ClientTripBuildParams
): Promise<AiSearchResultPayload> {
  const signals = await fetchLearnedSignalsFromFirestore();
  const learning = buildLearningSummary(signals);
  const query = params.query.trim();
  const categoryFocus = params.categoryFocus;
  const keywords = extractTripKeywords(query);
  const travelers = inferTravelersFromQuery(query, Math.max(1, params.travelers || 2));
  const smartConfig: Partial<NonNullable<GlobalSettings['smartSearchConfig']>> =
    params.globalSettings?.smartSearchConfig || {};
  const supplierCfg = getMergedSupplierConfig(params.globalSettings);

  const byCollection: Record<CatalogCollectionKey, CompactCatalogItem[]> = {
    packages: [],
    tickets: [],
    hotels: [],
    transport: []
  };

  for (const p of params.packages) {
    if (!isCatalogItemLive(p)) continue;
    const base = getStartingCatalogPriceMyr(p, 'packages');
    const priceMyr =
      params.agentCommission && params.agentCommission > 0
        ? Math.round(base * (1 - params.agentCommission / 100))
        : base;
    byCollection.packages.push({
      id: p.id,
      collection: 'packages',
      title: String(p.title || p.id).trim().slice(0, 140),
      destination: String(p.destination || 'Malaysia').trim().slice(0, 80),
      category: String(p.category || 'Package').trim().slice(0, 60),
      priceMyr: Math.max(0, Math.round(priceMyr)),
      durationDays: Number(p.duration_days || 0) || undefined,
      durationLabel: p.durationLabel || (p.duration_days ? `${p.duration_days} days` : undefined),
      image: p.image,
      subtitle: p.subtitle,
      description: p.description,
      trending: Boolean(p.trending)
    });
  }

  for (const t of params.tickets) {
    if (!isCatalogItemLive(t)) continue;
    const eff = resolveEffectiveTicketPrice(
      t,
      params.userRole || 'guest',
      params.agentCommission || 0,
      supplierCfg
    );
    const priceMyr = eff > 0 ? eff : getStartingCatalogPriceMyr(t, 'tickets');
    byCollection.tickets.push({
      id: t.id,
      collection: 'tickets',
      title: String(t.name || t.id).trim().slice(0, 140),
      destination: String(t.location || 'Malaysia').trim().slice(0, 80),
      category: String(t.category || 'Ticket').trim().slice(0, 60),
      priceMyr: Math.max(0, Math.round(priceMyr)),
      durationLabel: t.durationLabel,
      image: t.image,
      subtitle: t.subtitle,
      description: t.description || t.info,
      trending: Boolean(t.trending)
    });
  }

  for (const h of params.hotels) {
    if (!isCatalogItemLive(h)) continue;
    const priceMyr = getStartingCatalogPriceMyr(h, 'hotels');
    byCollection.hotels.push({
      id: h.id,
      collection: 'hotels',
      title: String(h.name || h.id).trim().slice(0, 140),
      destination: String(h.location || 'Malaysia').trim().slice(0, 80),
      category: String(h.cat || 'Hotel').trim().slice(0, 60),
      priceMyr: Math.max(0, Math.round(priceMyr)),
      image: h.image,
      subtitle: h.subtitle,
      description: h.description,
      trending: Boolean(h.trending)
    });
  }

  for (const tr of params.transport) {
    if (!isCatalogItemLive(tr)) continue;
    const priceMyr = getStartingCatalogPriceMyr(tr, 'transport');
    byCollection.transport.push({
      id: tr.id,
      collection: 'transport',
      title: String(tr.name || tr.id).trim().slice(0, 140),
      destination: String(tr.location || 'Malaysia').trim().slice(0, 80),
      category: 'Transfer',
      priceMyr: Math.max(0, Math.round(priceMyr)),
      durationLabel: tr.durationLabel,
      image: tr.image,
      subtitle: tr.subtitle,
      description: tr.description,
      trending: Boolean(tr.trending)
    });
  }

  const allCatalog = [
    ...byCollection.packages,
    ...byCollection.tickets,
    ...byCollection.hotels,
    ...byCollection.transport
  ];

  const initialDest = inferDestination(query);
  const rankList = (list: CompactCatalogItem[]) =>
    [...list]
      .map((item) => {
        const ev = evaluateCatalogItem(
          item,
          keywords,
          learning.serviceScores,
          learning.keywordServiceScores,
          categoryFocus,
          initialDest
        );
        return {
          item,
          directRelevance: ev.directRelevance,
          titleDirectHit: ev.titleDirectHit,
          score: ev.totalScore
        };
      })
      .sort((a, b) => {
        if (Math.abs(b.directRelevance - a.directRelevance) >= 2) {
          return b.directRelevance - a.directRelevance;
        }
        return b.score - a.score;
      });

  const rankedAll = rankList(allCatalog);
  const rankedPackages = rankList(byCollection.packages);
  const rankedTickets = rankList(byCollection.tickets);
  const rankedHotels = rankList(byCollection.hotels);
  const rankedTransport = rankList(byCollection.transport);

  const focusPool =
    categoryFocus === 'packages'
      ? rankedPackages
      : categoryFocus === 'tickets'
      ? rankedTickets
      : categoryFocus === 'hotels'
      ? rankedHotels
      : categoryFocus === 'transfers'
      ? rankedTransport
      : rankedAll;

  const topFocusItem = focusPool[0]?.item || rankedAll[0]?.item;
  const destination = inferDestination(query, topFocusItem);
  const durationDays = inferDurationDays(
    query,
    params.preferredDuration,
    categoryFocus,
    rankedPackages[0]?.item
  );
  const nights = Math.max(0, durationDays - 1);
  const roomsNeeded = Math.max(1, Math.ceil(travelers / 2));

  const rankedFlights = params.flights
    .filter((f) => f && f.enabled !== false)
    .map((fl) => {
      const hay = `${fl.airline} ${fl.flightNumber} ${fl.originCode} ${fl.originCity} ${fl.destinationCode} ${fl.destinationCity}`.toLowerCase();
      const hayWords = hay.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
      let directFlightScore = 0;
      for (const kw of keywords) {
        const sim = computeTokenFuzzyMatch(kw, hayWords);
        if (sim >= 0.75) directFlightScore += 8 * sim;
      }
      let score = directFlightScore;
      if (destination !== 'Malaysia') {
        const destFirst = destination.toLowerCase().split(/[\s&]+/)[0];
        if (destFirst && hay.includes(destFirst)) score += 6;
      }
      return { fl, directFlightScore, score };
    })
    .sort((a, b) => b.score - a.score);

  const directFlightHits = rankedFlights
    .filter((e) => e.directFlightScore >= 6)
    .slice(0, 4)
    .map((e) => e.fl);
  const matchedFlights: AiMatchedFlight[] =
    directFlightHits.length > 0
      ? directFlightHits
      : categoryFocus === 'flights'
      ? rankedFlights.slice(0, 4).map((e) => e.fl)
      : [];

  const directHitsInFocus = focusPool.filter((entry) => entry.directRelevance >= 6);
  const hasStrongDirectMatch =
    categoryFocus === 'flights'
      ? directFlightHits.length > 0
      : directHitsInFocus.length > 0;

  const formatMatchedItem = (
    entry: { item: CompactCatalogItem; directRelevance: number },
    isPrimary = false
  ): AiMatchedItem => ({
    id: entry.item.id,
    collection: entry.item.collection,
    title: entry.item.title,
    destination: entry.item.destination,
    category: entry.item.category,
    priceMyr: entry.item.priceMyr,
    durationLabel:
      entry.item.durationLabel || (entry.item.durationDays ? `${entry.item.durationDays} days` : ''),
    image: entry.item.image || '',
    subtitle: entry.item.subtitle || entry.item.description || '',
    matchReason: isPrimary
      ? `Exact live listing match · ${entry.item.destination}`
      : entry.directRelevance >= 6
      ? `Matches your search for ${destination}`
      : categoryFocus !== 'all'
      ? `Recommended GFK ${categoryFocus} option`
      : 'Popular GFK Holidays choice'
  });

  const primaryMatches = directHitsInFocus.slice(0, 3).map((e) => formatMatchedItem(e, true));
  const primaryIds = new Set(primaryMatches.map((m) => m.id));

  const secondaryCandidates = [
    ...focusPool.filter((e) => !primaryIds.has(e.item.id)),
    ...rankedAll.filter((e) => !primaryIds.has(e.item.id))
  ];
  const seenExact = new Set<string>();
  const exactMatches: AiMatchedItem[] = [];
  for (const entry of secondaryCandidates) {
    if (exactMatches.length >= 6) break;
    if (seenExact.has(entry.item.id)) continue;
    seenExact.add(entry.item.id);
    exactMatches.push(formatMatchedItem(entry, false));
  }

  const anchorId = primaryMatches[0]?.id || topFocusItem?.id;
  const learnedCompanions = anchorId ? learning.companionScores.get(anchorId) : undefined;
  const pickBestCompanion = (
    list: Array<{ item: CompactCatalogItem; directRelevance: number; score: number }>,
    excludeIds: Set<string>
  ): CompactCatalogItem | undefined => {
    const candidates = list.filter((e) => !excludeIds.has(e.item.id));
    if (candidates.length === 0) return undefined;
    if (!learnedCompanions || learnedCompanions.size === 0) return candidates[0].item;
    return [...candidates].sort((a, b) => {
      const aPair = (learnedCompanions.get(a.item.id) || 0) * 1.5;
      const bPair = (learnedCompanions.get(b.item.id) || 0) * 1.5;
      return b.score + bPair - (a.score + aPair);
    })[0].item;
  };

  const components: AiCustomComponent[] = [];
  const usedIds = new Set<string>();
  const addComp = (item: CompactCatalogItem | undefined, role: string, reason: string) => {
    if (!item || usedIds.has(item.id)) return;
    usedIds.add(item.id);
    components.push(buildComponentLine(item, role, reason, travelers, nights, roomsNeeded));
  };

  const primaryAnchorItem =
    hasStrongDirectMatch && directHitsInFocus[0]?.item ? directHitsInFocus[0].item : undefined;

  if (categoryFocus === 'tickets') {
    const mainTicket = primaryAnchorItem || rankedTickets[0]?.item;
    addComp(mainTicket, 'Attraction Ticket', `Top matching instant e-ticket for ${destination}`);
    const secondTicket = pickBestCompanion(rankedTickets, usedIds);
    if (secondTicket) {
      addComp(secondTicket, 'Attraction Ticket', 'Popular add-on experience nearby');
    }
    addComp(
      pickBestCompanion(rankedTransport, usedIds),
      'Private Transfer',
      'Door-to-door private vehicle with driver'
    );
  } else if (categoryFocus === 'hotels') {
    const mainHotel = primaryAnchorItem || rankedHotels[0]?.item;
    addComp(mainHotel, 'Hotel Stay', `Contracted direct hotel rate in ${destination}`);
    addComp(
      pickBestCompanion(rankedTransport, usedIds),
      'Private Transfer',
      'Private airport / hotel pickup & drop-off'
    );
    addComp(
      pickBestCompanion(rankedTickets, usedIds),
      'Attraction Ticket',
      'Recommended sightseeing pass during your stay'
    );
  } else if (categoryFocus === 'transfers') {
    const mainTransfer = primaryAnchorItem || rankedTransport[0]?.item;
    addComp(mainTransfer, 'Private Transfer', `Private vehicle transfer for ${destination}`);
    const secondTransfer = pickBestCompanion(rankedTransport, usedIds);
    if (secondTransfer) {
      addComp(secondTransfer, 'Return / City Transfer', 'Optional city or return transfer leg');
    }
    addComp(
      pickBestCompanion(rankedTickets, usedIds),
      'Attraction Ticket',
      'Optional landmark entry to pair with your ride'
    );
  } else if (categoryFocus === 'flights') {
    if (durationDays >= 2) {
      addComp(
        pickBestCompanion(rankedHotels, usedIds),
        'Hotel Stay',
        `Contracted hotel stay upon arrival in ${destination}`
      );
    }
    addComp(
      pickBestCompanion(rankedTransport, usedIds),
      'Airport Transfer',
      'Private airport meet-and-greet pickup'
    );
    addComp(
      pickBestCompanion(rankedTickets, usedIds) || pickBestCompanion(rankedPackages, usedIds),
      'Signature Experience',
      `Must-do experience in ${destination}`
    );
  } else {
    if (primaryAnchorItem && primaryAnchorItem.collection !== 'packages') {
      addComp(
        primaryAnchorItem,
        primaryAnchorItem.collection === 'hotels'
          ? 'Hotel Stay'
          : primaryAnchorItem.collection === 'transport'
          ? 'Private Transfer'
          : 'Attraction Ticket',
        `Anchored to your search for ${primaryAnchorItem.title}`
      );
    }
    if (durationDays >= 2) {
      addComp(
        pickBestCompanion(rankedHotels, usedIds),
        'Hotel Stay',
        `Direct contracted hotel stay in ${destination}`
      );
    }
    addComp(
      pickBestCompanion(rankedTickets, usedIds),
      'Attraction Ticket',
      `Top rated ${destination} highlight`
    );
    if (durationDays >= 3) {
      addComp(
        pickBestCompanion(rankedTickets, usedIds),
        'Attraction Ticket',
        'Curated experience to round out your itinerary'
      );
    }
    if (components.filter((c) => c.collection === 'tickets').length === 0) {
      addComp(
        pickBestCompanion(rankedPackages, usedIds),
        'Guided Tour',
        `Signature GFK Holidays tour for ${destination}`
      );
    }
    addComp(
      pickBestCompanion(rankedTransport, usedIds),
      'Private Transfer',
      'Seamless private KLIA / hotel transfers'
    );
    if (components.length === 0 && topFocusItem) {
      addComp(topFocusItem, 'Experience', 'Matched from live GFK Holidays catalog');
    }
  }

  const customTotalMyr = components.reduce(
    (sum, item) => sum + (Number(item?.lineTotalMyr) || 0),
    0
  );

  const itinerary: Array<{ day: number; title: string; summary: string }> = [];
  const activityList = components.filter(
    (c) => c.collection === 'tickets' || c.collection === 'packages'
  );
  const hotelComp = components.find((c) => c.collection === 'hotels');
  const transferComp = components.find((c) => c.collection === 'transport');

  for (let d = 1; d <= Math.min(durationDays, 7); d++) {
    if (durationDays === 1) {
      itinerary.push({
        day: 1,
        title: `${destination} Express Day Experience`,
        summary: [
          transferComp ? `Private pickup via ${transferComp.title}.` : null,
          activityList.length > 0
            ? `Enjoy ${activityList.map((a) => a.title).join(' & ')} with instant GFK e-vouchers.`
            : `Explore ${destination} highlights at your own pace.`
        ]
          .filter(Boolean)
          .join(' ')
      });
    } else if (d === 1) {
      itinerary.push({
        day: 1,
        title: `Arrival in ${destination} & Check-In`,
        summary: [
          transferComp
            ? `Private meet-and-greet transfer (${transferComp.title}).`
            : `Arrive in ${destination}.`,
          hotelComp ? `Check in at ${hotelComp.title} and unwind.` : 'Settle in and enjoy local dining.'
        ].join(' ')
      });
    } else if (d === Math.min(durationDays, 7)) {
      itinerary.push({
        day: d,
        title: `Leisure Morning & Departure`,
        summary: `Breakfast and last-minute shopping in ${destination}, followed by seamless private transfer for departure.`
      });
    } else {
      const act = activityList[(d - 2) % Math.max(1, activityList.length)];
      itinerary.push({
        day: d,
        title: act ? act.title : `${destination} Signature Sightseeing`,
        summary: act
          ? `Full access to ${act.title} with GFK Holidays direct local support and flexible pacing.`
          : `Discover ${destination}'s iconic attractions, viewpoints, and local cuisine.`
      });
    }
  }

  const youMayAlsoLike: AiMatchedItem[] = [];
  const seenAlso = new Set<string>(primaryIds);
  for (const entry of [...rankedPackages.slice(0, 8), ...rankedTickets.slice(0, 4)]) {
    if (youMayAlsoLike.length >= 6) break;
    if (seenAlso.has(entry.item.id)) continue;
    seenAlso.add(entry.item.id);
    youMayAlsoLike.push({
      id: entry.item.id,
      collection: entry.item.collection,
      title: entry.item.title,
      destination: entry.item.destination,
      category: entry.item.category,
      priceMyr: entry.item.priceMyr,
      durationDays: entry.item.durationDays || 1,
      durationLabel:
        entry.item.durationLabel || (entry.item.durationDays ? `${entry.item.durationDays} days` : 'Flexible'),
      image: entry.item.image || '',
      subtitle: entry.item.subtitle || entry.item.description || ''
    });
  }

  const rawTemplate = !hasStrongDirectMatch
    ? smartConfig.fallbackTemplate || DEFAULT_TEMPLATES.fallbackTemplate
    : categoryFocus === 'packages'
    ? smartConfig.packagesTemplate || DEFAULT_TEMPLATES.packagesTemplate
    : categoryFocus === 'tickets'
    ? smartConfig.ticketsTemplate || DEFAULT_TEMPLATES.ticketsTemplate
    : categoryFocus === 'hotels'
    ? smartConfig.hotelsTemplate || DEFAULT_TEMPLATES.hotelsTemplate
    : categoryFocus === 'transfers'
    ? smartConfig.transfersTemplate || DEFAULT_TEMPLATES.transfersTemplate
    : categoryFocus === 'flights'
    ? smartConfig.flightsTemplate || DEFAULT_TEMPLATES.flightsTemplate
    : smartConfig.defaultSummaryTemplate || DEFAULT_TEMPLATES.defaultSummaryTemplate;

  const assistantSummary = renderTemplate(rawTemplate, {
    destination,
    days: durationDays,
    nights,
    travelers,
    count:
      categoryFocus === 'flights' && matchedFlights.length > 0
        ? matchedFlights.length
        : hasStrongDirectMatch
        ? primaryMatches.length
        : exactMatches.length,
    query
  });

  const packageTitle =
    categoryFocus === 'tickets'
      ? `${destination} Instant Pass & Transfer Combo`
      : categoryFocus === 'hotels'
      ? `${destination} ${durationDays}D/${nights}N Hotel & Transfer Stay`
      : categoryFocus === 'transfers'
      ? `${destination} Private Chauffeur & Sightseeing Plan`
      : categoryFocus === 'flights'
      ? `${destination} Flight + Ground Welcome Package`
      : `Custom ${durationDays}D/${nights}N ${destination} Holiday`;

  // Persist search learning signal directly to Firestore & browser memory (best-effort)
  const recommendedIds = [
    ...primaryMatches.map((m) => m.id),
    ...exactMatches.map((m) => m.id),
    ...components.map((c) => c.id)
  ];
  recordClientLearningSignal({
    query,
    categoryFocus,
    action: 'search',
    travelerCount: travelers,
    recommendedServiceIds: recommendedIds,
    selectedServiceIds: []
  }).catch(() => {});

  return {
    ok: true,
    engineMode: 'self_learning',
    brandBadgeLabel: smartConfig.brandBadgeLabel || DEFAULT_TEMPLATES.brandBadgeLabel,
    hasStrongDirectMatch,
    // Always prioritize customizable Trip Architect FIRST when custom components are built
    resultOrder: components.length > 0 ? 'architect_first' : 'direct_first',
    query,
    travelers,
    originCountry: params.originCountry || 'India',
    assistantSummary,
    inferredDestination: destination,
    inferredDays: durationDays,
    primaryMatches,
    exactMatches,
    matchedFlights,
    customPackage: {
      id: `gfk-custom-${Date.now()}`,
      title: packageTitle,
      tagline: 'Built live from GFK Holidays Malaysia direct inventory',
      destination,
      durationDays,
      nights,
      travelers,
      roomsNeeded,
      components,
      totalMyr: customTotalMyr,
      perPersonMyr: travelers > 0 ? Math.round(customTotalMyr / travelers) : customTotalMyr,
      itinerary
    },
    youMayAlsoLike,
    learningStats: {
      catalogItemsIndexed: allCatalog.length,
      signalsLearned: learning.totalSignals + 1
    }
  };
}

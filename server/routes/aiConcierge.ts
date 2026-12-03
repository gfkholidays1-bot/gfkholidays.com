import type { Express, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

interface AiConciergeDeps {
  getCollections: () => Record<string, { data: any[]; updatedAt: number }>;
  dataDir: string;
  saveFirestoreDoc: (
    col: string,
    id: string,
    payload: Record<string, any>
  ) => Promise<{ ok: boolean; error?: string }>;
  runFirestoreQuery: (col: string, limit?: number) => Promise<any[] | null>;
}

export interface AiLearningSignal {
  id: string;
  query: string;
  normalizedKeywords: string[];
  categoryFocus: 'all' | 'packages' | 'tickets' | 'hotels' | 'transfers' | 'flights';
  recommendedServiceIds: string[];
  selectedServiceIds: string[];
  action: 'search' | 'customize' | 'checkout' | 'quote';
  travelerCount: number;
  createdAt: string;
}

interface SmartSearchConfigPayload {
  mode?: 'catalog_only' | 'auto';
  voiceSearchEnabled?: boolean;
  brandBadgeLabel?: string;
  defaultSummaryTemplate?: string;
  packagesTemplate?: string;
  ticketsTemplate?: string;
  hotelsTemplate?: string;
  transfersTemplate?: string;
  flightsTemplate?: string;
  fallbackTemplate?: string;
  quickPrompts?: string[];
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
  raw: any;
}

interface CompactFlightItem {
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

const VALID_CATEGORIES = new Set(['all', 'packages', 'tickets', 'hotels', 'transfers', 'flights']);
const VALID_ACTIONS = new Set(['search', 'customize', 'checkout', 'quote']);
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
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, couple: 2, family: 4
};

const DEFAULT_TEMPLATES: Required<Omit<SmartSearchConfigPayload, 'mode' | 'quickPrompts' | 'voiceSearchEnabled'>> = {
  brandBadgeLabel: 'GFK Smart Trip Architect',
  defaultSummaryTemplate:
    'We matched {count} live GFK Holidays services for {destination} and assembled a customizable {days}-day plan for {travelers} travellers at direct local operator rates.',
  packagesTemplate:
    'Showing {count} top GFK Holidays tour packages for {destination}, plus a customizable {days}-day bundle you can tailor and book direct.',
  ticketsTemplate:
    'Found {count} instant-voucher attraction tickets for {destination}, plus a smart pass & transfer bundle ready to customize below.',
  hotelsTemplate:
    'Matched {count} contracted GFK Holidays hotels in {destination} and paired your stay with airport pickup and local sightseeing.',
  transfersTemplate:
    'Found {count} private chauffeur transfer options for {destination} with instant vehicle pricing for {travelers} travellers.',
  flightsTemplate:
    'Matched {count} live GFK Holidays flight allocations and ground services for {destination}, ready for group fare inquiry or direct ground booking.',
  fallbackTemplate:
    'We crafted a tailored {days}-day {destination} itinerary for {travelers} travellers from our live GFK Holidays inventory, plus the closest ready-to-book matches below.'
};

function extractKeywords(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return Array.from(new Set(tokens)).slice(0, 12);
}

/**
 * Lightweight Levenshtein distance for typo-tolerant & voice-recognition matching
 * (e.g. "madeka" -> "merdeka", "langkavi" -> "langkawi", "gentig" -> "genting")
 */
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

function isBroadCustomTripRequest(query: string): boolean {
  const q = query.toLowerCase();
  const mentionsBuild = /\b(build|create|plan|custom|itinerary|make me|with hotel|and tickets|and transfer|family trip|couple escape|honeymoon)\b/i.test(q);
  const mentionsDuration = /\b(\d{1,2}\s*(days?|nights?|d\d*n)|weekend|week)\b/i.test(q);
  return mentionsBuild || mentionsDuration;
}

function renderTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key) =>
    vars[key] !== undefined ? String(vars[key]) : ''
  );
}

function resolveStartingPriceMyr(item: any, collection: CatalogCollectionKey): number {
  if (!item || typeof item !== 'object') return 0;
  if (collection === 'packages') {
    const opts = Array.isArray(item.packageOptions) ? item.packageOptions : [];
    const optMin = opts
      .map((o: any) => Number(o?.price || o?.adultPrice || 0))
      .filter((n: number) => n > 0)
      .sort((a: number, b: number) => a - b)[0];
    return optMin || Number(item.base_price || item.price || 0);
  }
  if (collection === 'tickets') {
    const opts = Array.isArray(item.ticketCategories) ? item.ticketCategories : [];
    const optMin = opts
      .map((o: any) => Number(o?.adultPrice || o?.price || 0))
      .filter((n: number) => n > 0)
      .sort((a: number, b: number) => a - b)[0];
    return optMin || Number(item.price || item.adultPrice || 0);
  }
  if (collection === 'hotels') {
    const opts = Array.isArray(item.roomCategories) ? item.roomCategories : [];
    const optMin = opts
      .map((o: any) => Number(o?.pricePerNight || o?.price || 0))
      .filter((n: number) => n > 0)
      .sort((a: number, b: number) => a - b)[0];
    return optMin || Number(item.price || 0);
  }
  const opts = Array.isArray(item.transferOptions) ? item.transferOptions : [];
  const optMin = opts
    .map((o: any) => Number(o?.price || 0))
    .filter((n: number) => n > 0)
    .sort((a: number, b: number) => a - b)[0];
  return (
    optMin ||
    [Number(item.car || 0), Number(item.mpv || 0), Number(item.van7 || 0), Number(item.van13 || 0)]
      .filter((n) => n > 0)
      .sort((a, b) => a - b)[0] ||
    Number(item.price || 0)
  );
}

function isLiveItem(item: any, col: CatalogCollectionKey): boolean {
  if (!item || typeof item !== 'object' || !item.id) return false;
  if (item.publishStatus === 'draft') return false;
  if (col === 'tickets' && item.supplierPublished === false) return false;
  return true;
}

function normalizeCatalogPool(
  collections: Record<string, { data: any[]; updatedAt: number }>,
  clientSnapshot?: {
    packages?: any[];
    tickets?: any[];
    hotels?: any[];
    transport?: any[];
  }
): CompactCatalogItem[] {
  const pool = new Map<string, CompactCatalogItem>();

  const addItems = (col: CatalogCollectionKey, list: any[] | undefined) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!isLiveItem(item, col)) continue;
      const id = String(item.id).trim();
      if (!id) continue;
      const key = `${col}:${id}`;
      if (pool.has(key)) continue;
      const priceMyr = Math.max(0, Math.round(resolveStartingPriceMyr(item, col)));
      pool.set(key, {
        id,
        collection: col,
        title: String(item.title || item.name || id).trim().slice(0, 140),
        destination: String(item.destination || item.location || 'Malaysia').trim().slice(0, 80),
        category: String(item.category || item.cat || col).trim().slice(0, 60),
        priceMyr,
        durationDays: Number(item.duration_days || 0) || undefined,
        durationLabel: item.durationLabel ? String(item.durationLabel).slice(0, 50) : undefined,
        image: typeof item.image === 'string' ? item.image : undefined,
        subtitle: typeof item.subtitle === 'string' ? item.subtitle.slice(0, 140) : undefined,
        description:
          typeof item.description === 'string'
            ? item.description.replace(/\s+/g, ' ').trim().slice(0, 200)
            : typeof item.info === 'string'
            ? item.info.replace(/\s+/g, ' ').trim().slice(0, 200)
            : undefined,
        trending: Boolean(item.trending),
        raw: item
      });
    }
  };

  addItems('packages', collections.packages?.data);
  addItems('tickets', collections.tickets?.data);
  addItems('hotels', collections.hotels?.data);
  addItems('transport', collections.transport?.data);

  if (clientSnapshot) {
    addItems('packages', clientSnapshot.packages);
    addItems('tickets', clientSnapshot.tickets);
    addItems('hotels', clientSnapshot.hotels);
    addItems('transport', clientSnapshot.transport);
  }

  return Array.from(pool.values());
}

interface ItemMatchScore {
  directRelevance: number; // Pure query-to-item keyword/fuzzy relevance (0 if unrelated)
  titleDirectHit: number;  // Specifically matched item title
  totalScore: number;      // Direct relevance + tab focus + self-learned boosts
}

function evaluateCatalogItem(
  item: CompactCatalogItem,
  keywords: string[],
  popularityMap: Map<string, number>,
  keywordServiceScores: Map<string, Map<string, number>>,
  categoryFocus: string,
  destinationHint?: string
): ItemMatchScore {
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

    // Self-learned keyword -> service association from past GFK user clicks & bookings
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
) {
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

export function registerAiConciergeRoutes(app: Express, deps: AiConciergeDeps) {
  const signalsFile = path.join(deps.dataDir, 'ai-learning-signals.json');
  let cachedSignals: AiLearningSignal[] = [];

  const loadSignalsFromDisk = (): AiLearningSignal[] => {
    try {
      if (fs.existsSync(signalsFile)) {
        const parsed = JSON.parse(fs.readFileSync(signalsFile, 'utf-8'));
        if (Array.isArray(parsed)) return parsed.slice(-400);
      }
    } catch (_e) {}
    return [];
  };

  const persistSignalsToDisk = (signals: AiLearningSignal[]) => {
    try {
      if (!fs.existsSync(deps.dataDir)) {
        fs.mkdirSync(deps.dataDir, { recursive: true });
      }
      fs.writeFileSync(signalsFile, JSON.stringify(signals.slice(-400)), 'utf-8');
    } catch (_e) {}
  };

  cachedSignals = loadSignalsFromDisk();

  // Warm up self-learning memory from Firestore on boot
  deps
    .runFirestoreQuery('ai_search_signals', 250)
    .then((docs) => {
      if (Array.isArray(docs) && docs.length > 0) {
        const merged = new Map<string, AiLearningSignal>();
        for (const s of cachedSignals) merged.set(s.id, s);
        for (const d of docs) {
          if (d?.id && typeof d.query === 'string') {
            merged.set(String(d.id), {
              id: String(d.id),
              query: String(d.query).slice(0, 240),
              normalizedKeywords: Array.isArray(d.normalizedKeywords)
                ? d.normalizedKeywords.map(String).slice(0, 12)
                : [],
              categoryFocus: VALID_CATEGORIES.has(d.categoryFocus) ? d.categoryFocus : 'all',
              recommendedServiceIds: Array.isArray(d.recommendedServiceIds)
                ? d.recommendedServiceIds.map(String).slice(0, 15)
                : [],
              selectedServiceIds: Array.isArray(d.selectedServiceIds)
                ? d.selectedServiceIds.map(String).slice(0, 15)
                : [],
              action: VALID_ACTIONS.has(d.action) ? d.action : 'search',
              travelerCount: Math.max(1, Math.min(50, Number(d.travelerCount) || 2)),
              createdAt: String(d.createdAt || new Date().toISOString())
            });
          }
        }
        cachedSignals = Array.from(merged.values())
          .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
          .slice(-400);
        persistSignalsToDisk(cachedSignals);
      }
    })
    .catch(() => {});

  const recordLearningSignal = async (signal: AiLearningSignal) => {
    cachedSignals = [...cachedSignals.filter((s) => s.id !== signal.id), signal].slice(-400);
    persistSignalsToDisk(cachedSignals);
    await deps.saveFirestoreDoc('ai_search_signals', signal.id, signal).catch(() => {});
  };

  const buildLearningSummary = () => {
    const serviceScores = new Map<string, number>();
    const keywordCounts = new Map<string, number>();
    const pairCounts = new Map<string, number>();
    const keywordServiceScores = new Map<string, Map<string, number>>();
    const companionScores = new Map<string, Map<string, number>>();

    for (const sig of cachedSignals) {
      const weight =
        sig.action === 'checkout' ? 5 : sig.action === 'quote' ? 4 : sig.action === 'customize' ? 2.5 : 1;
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
        const pairKey = [...sig.selectedServiceIds].sort().slice(0, 3).join(' + ');
        pairCounts.set(pairKey, (pairCounts.get(pairKey) || 0) + weight);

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
      .slice(0, 10)
      .map(([kw, score]) => `${kw}(${Math.round(score)})`);

    const topServices = Array.from(serviceScores.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([id, score]) => `${id}:${Math.round(score)}`);

    const topPairings = Array.from(pairCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([pair, score]) => `${pair} (x${Math.round(score)})`);

    return {
      totalSignals: cachedSignals.length,
      serviceScores,
      keywordServiceScores,
      companionScores,
      topKeywords,
      topServices,
      topPairings
    };
  };

  // Public aggregate self-learning insights (zero PII)
  app.get('/api/ai/insights', (_req: Request, res: Response) => {
    const summary = buildLearningSummary();
    const collections = deps.getCollections();
    const catalogIndexedCount =
      (collections.packages?.data?.length || 0) +
      (collections.tickets?.data?.length || 0) +
      (collections.hotels?.data?.length || 0) +
      (collections.transport?.data?.length || 0);
    return res.json({
      ok: true,
      totalSignals: summary.totalSignals,
      catalogIndexedCount,
      trendingKeywords: summary.topKeywords.slice(0, 8).map((k) => k.split('(')[0]),
      topServiceIds: summary.topServices.slice(0, 6).map((s) => s.split(':')[0]),
      topPairings: summary.topPairings.slice(0, 5)
    });
  });

  // Record anonymized traveler interaction signal (customize / checkout / quote)
  app.post('/api/ai/signal', async (req: Request, res: Response) => {
    try {
      const rawQuery = String(req.body?.query || '').trim().slice(0, 240);
      const rawCategory = String(req.body?.categoryFocus || 'all').toLowerCase();
      const rawAction = String(req.body?.action || 'customize').toLowerCase();
      const selectedServiceIds = Array.isArray(req.body?.selectedServiceIds)
        ? req.body.selectedServiceIds
            .map((v: any) => String(v || '').trim().slice(0, 80))
            .filter(Boolean)
            .slice(0, 15)
        : [];
      const recommendedServiceIds = Array.isArray(req.body?.recommendedServiceIds)
        ? req.body.recommendedServiceIds
            .map((v: any) => String(v || '').trim().slice(0, 80))
            .filter(Boolean)
            .slice(0, 15)
        : [];
      const travelerCount = Math.max(1, Math.min(50, Math.round(Number(req.body?.travelerCount) || 2)));

      if (!rawQuery && selectedServiceIds.length === 0) {
        return res.status(400).json({ ok: false, error: 'Missing query or selectedServiceIds' });
      }

      const signal: AiLearningSignal = {
        id: `sig_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        query: rawQuery || 'custom-package-interaction',
        normalizedKeywords: extractKeywords(rawQuery),
        categoryFocus: (VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'all') as AiLearningSignal['categoryFocus'],
        recommendedServiceIds,
        selectedServiceIds,
        action: (VALID_ACTIONS.has(rawAction) ? rawAction : 'customize') as AiLearningSignal['action'],
        travelerCount,
        createdAt: new Date().toISOString()
      };

      await recordLearningSignal(signal);
      return res.json({ ok: true, id: signal.id, totalSignals: cachedSignals.length });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to record learning signal' });
    }
  });

  /**
   * 100% Free, Zero-External-API Self-Learning GFK Smart Trip Engine.
   * Learns continuously from GFK's live catalog & anonymized search/click/booking signals.
   * Enforces GFK result priority:
   *  - When the searched service IS listed in the active section -> Direct match(es) FIRST,
   *    then GFK Smart Trip Architect, then Best Direct Matches & You May Also Like.
   *  - When NOT directly listed (or broad custom trip query) -> NEVER say "not available";
   *    present GFK Smart Trip Architect FIRST, then Best Direct Matches & You May Also Like.
   */
  const buildDeterministicCatalogResult = (params: {
    query: string;
    categoryFocus: AiLearningSignal['categoryFocus'];
    travelers: number;
    originCountry: string;
    preferredDuration: string;
    keywords: string[];
    allCatalog: CompactCatalogItem[];
    byCollection: Record<CatalogCollectionKey, CompactCatalogItem[]>;
    flights: CompactFlightItem[];
    learning: ReturnType<typeof buildLearningSummary>;
    smartConfig: SmartSearchConfigPayload;
  }) => {
    const {
      query,
      categoryFocus,
      originCountry,
      preferredDuration,
      keywords,
      allCatalog,
      byCollection,
      flights,
      learning,
      smartConfig
    } = params;

    const travelers = inferTravelersFromQuery(query, params.travelers);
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
          // Prioritize true direct relevance first when query keywords exist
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
    const durationDays = inferDurationDays(query, preferredDuration, categoryFocus, rankedPackages[0]?.item);
    const nights = Math.max(0, durationDays - 1);
    const roomsNeeded = Math.max(1, Math.ceil(travelers / 2));

    // Match live flights when on Flights tab or query references flights/routes
    const rankedFlights = flights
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

    const directFlightHits = rankedFlights.filter((e) => e.directFlightScore >= 6).slice(0, 4).map((e) => e.fl);
    const matchedFlights =
      directFlightHits.length > 0
        ? directFlightHits
        : categoryFocus === 'flights'
        ? rankedFlights.slice(0, 4).map((e) => e.fl)
        : [];

    // Determine whether we have a TRUE direct listing match for what the customer searched
    const directHitsInFocus = focusPool.filter((entry) => entry.directRelevance >= 6);
    const broadBuildRequest = isBroadCustomTripRequest(query);

    let hasStrongDirectMatch = false;
    if (categoryFocus === 'flights') {
      hasStrongDirectMatch = directFlightHits.length > 0;
    } else if (categoryFocus !== 'all') {
      // Specific tab (Packages / Tickets / Hotels / Transfers):
      // If we have a real direct match in THIS section -> show it FIRST!
      // If NOT in this section -> Smart Trip Architect comes FIRST (never say "not available")!
      hasStrongDirectMatch = directHitsInFocus.length > 0;
    } else {
      // 'all' (AI Trip Finder / Voice):
      // If customer asked for a specific listed product (title match >= 7.5) and NOT a broad custom trip plan -> show exact product FIRST!
      hasStrongDirectMatch =
        !broadBuildRequest &&
        directHitsInFocus.length > 0 &&
        (directHitsInFocus[0].titleDirectHit >= 7.5 || directHitsInFocus[0].directRelevance >= 10);
    }

    const resultOrder: 'direct_first' | 'architect_first' = hasStrongDirectMatch
      ? 'direct_first'
      : 'architect_first';

    const formatMatchedItem = (
      entry: { item: CompactCatalogItem; directRelevance: number; score: number },
      isPrimary = false
    ) => ({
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

    const primaryMatches = hasStrongDirectMatch
      ? directHitsInFocus.slice(0, 3).map((e) => formatMatchedItem(e, true))
      : [];
    const primaryIds = new Set(primaryMatches.map((m) => m.id));

    // Secondary "Best direct matches" shown below Smart Trip Architect (exclude items already featured at top)
    const secondaryCandidates = [
      ...focusPool.filter((e) => !primaryIds.has(e.item.id)),
      ...rankedAll.filter((e) => !primaryIds.has(e.item.id))
    ];
    const seenExact = new Set<string>();
    const exactMatches: any[] = [];
    for (const entry of secondaryCandidates) {
      if (exactMatches.length >= 6) break;
      if (seenExact.has(entry.item.id)) continue;
      seenExact.add(entry.item.id);
      exactMatches.push(formatMatchedItem(entry, false));
    }

    // Companion-aware ranking boost for Smart Trip Architect using self-learned pairings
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

    // Assemble a real, cohesive custom package from live catalog items
    const components: any[] = [];
    const usedIds = new Set<string>();
    const addComp = (item: CompactCatalogItem | undefined, role: string, reason: string) => {
      if (!item || usedIds.has(item.id)) return;
      usedIds.add(item.id);
      components.push(buildComponentLine(item, role, reason, travelers, nights, roomsNeeded));
    };

    // Anchor with the customer's top direct match if available so the Architect builds around what they want!
    const primaryAnchorItem =
      hasStrongDirectMatch && directHitsInFocus[0]?.item ? directHitsInFocus[0].item : undefined;

    if (categoryFocus === 'tickets') {
      const mainTicket = primaryAnchorItem || rankedTickets[0]?.item;
      addComp(mainTicket, 'Attraction Ticket', `Top matching instant e-ticket for ${destination}`);
      const secondTicket = pickBestCompanion(rankedTickets, usedIds);
      if (secondTicket) {
        addComp(secondTicket, 'Attraction Ticket', 'Popular add-on experience nearby');
      }
      addComp(pickBestCompanion(rankedTransport, usedIds), 'Private Transfer', 'Door-to-door private vehicle with driver');
    } else if (categoryFocus === 'hotels') {
      const mainHotel = primaryAnchorItem || rankedHotels[0]?.item;
      addComp(mainHotel, 'Hotel Stay', `Contracted direct hotel rate in ${destination}`);
      addComp(pickBestCompanion(rankedTransport, usedIds), 'Private Transfer', 'Private airport / hotel pickup & drop-off');
      addComp(pickBestCompanion(rankedTickets, usedIds), 'Attraction Ticket', 'Recommended sightseeing pass during your stay');
    } else if (categoryFocus === 'transfers') {
      const mainTransfer = primaryAnchorItem || rankedTransport[0]?.item;
      addComp(mainTransfer, 'Private Transfer', `Private vehicle transfer for ${destination}`);
      const secondTransfer = pickBestCompanion(rankedTransport, usedIds);
      if (secondTransfer) {
        addComp(secondTransfer, 'Return / City Transfer', 'Optional city or return transfer leg');
      }
      addComp(pickBestCompanion(rankedTickets, usedIds), 'Attraction Ticket', 'Optional landmark entry to pair with your ride');
    } else if (categoryFocus === 'flights') {
      if (durationDays >= 2) {
        addComp(pickBestCompanion(rankedHotels, usedIds), 'Hotel Stay', `Contracted hotel stay upon arrival in ${destination}`);
      }
      addComp(pickBestCompanion(rankedTransport, usedIds), 'Airport Transfer', 'Private airport meet-and-greet pickup');
      addComp(
        pickBestCompanion(rankedTickets, usedIds) || pickBestCompanion(rankedPackages, usedIds),
        'Signature Experience',
        `Must-do experience in ${destination}`
      );
    } else {
      // 'all' or 'packages'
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
        addComp(pickBestCompanion(rankedHotels, usedIds), 'Hotel Stay', `Direct contracted hotel stay in ${destination}`);
      }
      addComp(pickBestCompanion(rankedTickets, usedIds), 'Attraction Ticket', `Top rated ${destination} highlight`);
      if (durationDays >= 3) {
        addComp(pickBestCompanion(rankedTickets, usedIds), 'Attraction Ticket', 'Curated experience to round out your itinerary');
      }
      if (components.filter((c) => c.collection === 'tickets').length === 0) {
        addComp(pickBestCompanion(rankedPackages, usedIds), 'Guided Tour', `Signature GFK Holidays tour for ${destination}`);
      }
      addComp(pickBestCompanion(rankedTransport, usedIds), 'Private Transfer', 'Seamless private KLIA / hotel transfers');
      if (components.length === 0 && topFocusItem) {
        addComp(topFocusItem, 'Experience', 'Matched from live GFK Holidays catalog');
      }
    }

    const customTotalMyr = components.reduce(
      (sum: number, item: any) => sum + (Number(item?.lineTotalMyr) || 0),
      0
    );

    // Build realistic day-by-day itinerary directly from selected components
    const itinerary: Array<{ day: number; title: string; summary: string }> = [];
    const activityList = components.filter((c) => c.collection === 'tickets' || c.collection === 'packages');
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
            transferComp ? `Private meet-and-greet transfer (${transferComp.title}).` : `Arrive in ${destination}.`,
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

    // "You May Also Like" ready-to-book fixed GFK packages
    const youMayAlsoLike: any[] = [];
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

    // Pick Admin-customizable summary template — NEVER say "not available"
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

    return {
      ok: true,
      engineMode: 'catalog' as const,
      brandBadgeLabel: smartConfig.brandBadgeLabel || DEFAULT_TEMPLATES.brandBadgeLabel,
      hasStrongDirectMatch,
      resultOrder,
      query,
      travelers,
      originCountry,
      assistantSummary,
      inferredDestination: destination,
      inferredDays: durationDays,
      primaryMatches,
      exactMatches,
      matchedFlights,
      customPackage: {
        id: `gfk-custom-${Date.now()}`,
        title: packageTitle,
        tagline: `Built live from GFK Holidays Malaysia direct inventory`,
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
  };

  // Core Self-Learning Smart Trip Search & Custom Package Builder
  app.post('/api/ai/search-and-build', async (req: Request, res: Response) => {
    try {
      const query = String(req.body?.query || '').trim().slice(0, 300);
      if (!query) {
        return res.status(400).json({ ok: false, error: 'Please enter a destination, activity, hotel, or trip request.' });
      }

      const categoryFocusRaw = String(req.body?.categoryFocus || 'all').toLowerCase();
      const categoryFocus = (VALID_CATEGORIES.has(categoryFocusRaw) ? categoryFocusRaw : 'all') as AiLearningSignal['categoryFocus'];
      const travelers = Math.max(1, Math.min(30, Math.round(Number(req.body?.travelers) || 2)));
      const originCountry = String(req.body?.originCountry || 'India').trim().slice(0, 60);
      const preferredDuration = String(req.body?.duration || 'ALL').trim().slice(0, 30);

      const collections = deps.getCollections();
      const settingsDoc = Array.isArray(collections.settings?.data) ? collections.settings.data[0] : null;
      const smartConfig: SmartSearchConfigPayload = {
        mode: 'catalog_only',
        ...(settingsDoc?.smartSearchConfig || {}),
        ...(req.body?.smartSearchConfig || {})
      };

      const allCatalog = normalizeCatalogPool(collections, req.body?.catalogSnapshot);
      const learning = buildLearningSummary();
      const keywords = extractKeywords(query);

      const byCollection: Record<CatalogCollectionKey, CompactCatalogItem[]> = {
        packages: [],
        tickets: [],
        hotels: [],
        transport: []
      };
      for (const item of allCatalog) {
        byCollection[item.collection].push(item);
      }

      const rawFlightsSource =
        Array.isArray(req.body?.availableFlights) && req.body.availableFlights.length > 0
          ? req.body.availableFlights
          : Array.isArray(settingsDoc?.availableFlights)
          ? settingsDoc.availableFlights
          : [];

      const activeFlights: CompactFlightItem[] = rawFlightsSource
        .filter((f: any) => f && f.enabled !== false)
        .slice(0, 12)
        .map((f: any) => ({
          id: String(f.id || `${f.airline}-${f.flightNumber}`),
          airline: String(f.airline || 'Malaysia Airlines'),
          flightNumber: String(f.flightNumber || ''),
          originCode: String(f.originCode || 'KUL'),
          originCity: String(f.originCity || 'Kuala Lumpur'),
          destinationCode: String(f.destinationCode || 'LGK'),
          destinationCity: String(f.destinationCity || 'Langkawi'),
          departureDate: String(f.departureDate || ''),
          departureTime: String(f.departureTime || ''),
          arrivalTime: String(f.arrivalTime || ''),
          farePerPax: Math.max(0, Number(f.farePerPax) || 0),
          seatsAvailable: Math.max(0, Number(f.seatsAvailable) || 0),
          cabinClass: f.cabinClass ? String(f.cabinClass) : 'Economy',
          baggage: f.baggage ? String(f.baggage) : undefined
        }));

      const logSearchAsync = (recommendedIds: string[]) => {
        const searchSignal: AiLearningSignal = {
          id: `sig_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
          query,
          normalizedKeywords: keywords,
          categoryFocus,
          recommendedServiceIds: recommendedIds.slice(0, 15),
          selectedServiceIds: [],
          action: 'search',
          travelerCount: travelers,
          createdAt: new Date().toISOString()
        };
        recordLearningSignal(searchSignal).catch(() => {});
      };

      // Always compute the deterministic self-learning live catalog baseline first (instant, zero API cost)
      const catalogBaseline = buildDeterministicCatalogResult({
        query,
        categoryFocus,
        travelers,
        originCountry,
        preferredDuration,
        keywords,
        allCatalog,
        byCollection,
        flights: activeFlights,
        learning,
        smartConfig
      });

      // Mode 1 (DEFAULT): 100% Zero-API Self-Learning Live Catalog Engine
      const apiKey = process.env.GEMINI_API_KEY;
      const shouldTryGemini = smartConfig.mode === 'auto' && Boolean(apiKey);

      if (!shouldTryGemini) {
        logSearchAsync([
          ...catalogBaseline.primaryMatches.map((m: any) => m.id),
          ...catalogBaseline.exactMatches.map((m: any) => m.id),
          ...catalogBaseline.customPackage.components.map((c: any) => c.id)
        ]);
        return res.json(catalogBaseline);
      }

      // Mode 2 (OPTIONAL ADMIN BACKUP): Try Gemini AI if Admin explicitly enabled backup mode,
      // seamlessly falling back to catalogBaseline if credits/quota are unavailable.
      try {
        const pickTop = (list: CompactCatalogItem[], limit: number) =>
          [...list]
            .sort(
              (a, b) =>
                evaluateCatalogItem(b, keywords, learning.serviceScores, learning.keywordServiceScores, categoryFocus).totalScore -
                evaluateCatalogItem(a, keywords, learning.serviceScores, learning.keywordServiceScores, categoryFocus).totalScore
            )
            .slice(0, limit);

        const curatedContext = [
          ...pickTop(byCollection.packages, 16),
          ...pickTop(byCollection.tickets, 18),
          ...pickTop(byCollection.hotels, 14),
          ...pickTop(byCollection.transport, 12)
        ];

        const catalogByKey = new Map<string, CompactCatalogItem>();
        const catalogById = new Map<string, CompactCatalogItem>();
        for (const item of allCatalog) {
          catalogByKey.set(`${item.collection}:${item.id}`, item);
          if (!catalogById.has(item.id)) catalogById.set(item.id, item);
        }

        const compactCatalogForPrompt = curatedContext.map((c) => ({
          id: c.id,
          collection: c.collection,
          title: c.title,
          destination: c.destination,
          category: c.category,
          priceMyr: c.priceMyr,
          durationDays: c.durationDays || null,
          subtitle: c.subtitle || c.description || ''
        }));

        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: { 'User-Agent': 'aistudio-build' }
          }
        });

        const systemInstruction = [
          'You are the live GFK Holidays Malaysia Trip Architect.',
          'GFK Holidays is a direct licensed Malaysian DMC offering Tour Packages, Attraction Tickets, Contracted Hotels, Private Transfers, and Flight Allocations.',
          'STRICT GROUNDING RULES:',
          '1. ONLY reference item IDs verbatim from LIVE_CATALOG JSON. NEVER invent fake items or prices.',
          '2. NEVER tell the customer something is "not available" or "we do not have it" — instead enthusiastically offer the closest tailored itinerary and live options.',
          '3. Respect categoryFocus (all/packages/tickets/hotels/transfers/flights) when selecting exactMatches and customPackage components.',
          '4. Keep assistantSummary warm, concise (2 sentences max), and specific to GFK Holidays direct local rates.'
        ].join('\n');

        const promptPayload = {
          travelerQuery: query,
          categoryFocus,
          travelers: catalogBaseline.travelers,
          originCountry,
          preferredDuration,
          learnedTrends: {
            signalsRecorded: learning.totalSignals,
            popularKeywords: learning.topKeywords,
            popularServiceIds: learning.topServices,
            popularPairings: learning.topPairings
          },
          availableFlights: activeFlights.slice(0, 6),
          liveCatalog: compactCatalogForPrompt
        };

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: JSON.stringify(promptPayload),
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                assistantSummary: { type: Type.STRING },
                inferredDestination: { type: Type.STRING },
                inferredDays: { type: Type.INTEGER },
                exactMatches: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      collection: { type: Type.STRING },
                      matchReason: { type: Type.STRING }
                    },
                    required: ['id', 'collection', 'matchReason']
                  }
                },
                customPackage: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    tagline: { type: Type.STRING },
                    destination: { type: Type.STRING },
                    durationDays: { type: Type.INTEGER },
                    nights: { type: Type.INTEGER },
                    components: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          collection: { type: Type.STRING },
                          role: { type: Type.STRING },
                          reason: { type: Type.STRING }
                        },
                        required: ['id', 'collection', 'role', 'reason']
                      }
                    },
                    itinerary: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          day: { type: Type.INTEGER },
                          title: { type: Type.STRING },
                          summary: { type: Type.STRING }
                        },
                        required: ['day', 'title', 'summary']
                      }
                    }
                  },
                  required: ['title', 'tagline', 'destination', 'durationDays', 'nights', 'components', 'itinerary']
                },
                youMayAlsoLike: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      collection: { type: Type.STRING }
                    },
                    required: ['id', 'collection']
                  }
                }
              },
              required: [
                'assistantSummary',
                'inferredDestination',
                'inferredDays',
                'exactMatches',
                'customPackage',
                'youMayAlsoLike'
              ]
            }
          }
        });

        const rawText = response.text;
        if (!rawText) throw new Error('Empty Gemini response');
        const aiJson = JSON.parse(rawText);

        const lookupItem = (id: string, collection?: string): CompactCatalogItem | undefined => {
          if (collection) {
            const exact = catalogByKey.get(`${collection}:${id}`);
            if (exact) return exact;
          }
          return catalogById.get(id);
        };

        const primaryIds = new Set(catalogBaseline.primaryMatches.map((m: any) => m.id));
        const seenMatchIds = new Set<string>(primaryIds);
        const exactMatches = (Array.isArray(aiJson.exactMatches) ? aiJson.exactMatches : [])
          .map((m: any) => {
            const found = lookupItem(String(m?.id || ''), String(m?.collection || ''));
            if (!found || seenMatchIds.has(found.id)) return null;
            seenMatchIds.add(found.id);
            return {
              id: found.id,
              collection: found.collection,
              title: found.title,
              destination: found.destination,
              category: found.category,
              priceMyr: found.priceMyr,
              durationLabel: found.durationLabel || (found.durationDays ? `${found.durationDays} days` : ''),
              image: found.image || '',
              subtitle: found.subtitle || found.description || '',
              matchReason: String(m?.matchReason || 'Matches your search').slice(0, 140)
            };
          })
          .filter(Boolean);

        const durationDays = Math.max(1, Math.min(14, Math.round(Number(aiJson.customPackage?.durationDays || aiJson.inferredDays) || 3)));
        const nights = Math.max(0, Math.min(13, Math.round(Number(aiJson.customPackage?.nights ?? Math.max(0, durationDays - 1)))));
        const effTravelers = catalogBaseline.travelers;
        const roomsNeeded = Math.max(1, Math.ceil(effTravelers / 2));

        const seenCompIds = new Set<string>();
        const resolvedComponents = (Array.isArray(aiJson.customPackage?.components) ? aiJson.customPackage.components : [])
          .map((c: any) => {
            const found = lookupItem(String(c?.id || ''), String(c?.collection || ''));
            if (!found || seenCompIds.has(found.id)) return null;
            seenCompIds.add(found.id);
            return buildComponentLine(
              found,
              String(c?.role || found.collection).slice(0, 30),
              String(c?.reason || 'Recommended for your itinerary'),
              effTravelers,
              nights,
              roomsNeeded
            );
          })
          .filter(Boolean);

        const finalComponents =
          resolvedComponents.length > 0 ? resolvedComponents : catalogBaseline.customPackage.components;
        const customTotalMyr = finalComponents.reduce(
          (sum: number, item: any) => sum + (Number(item?.lineTotalMyr) || 0),
          0
        );

        const seenAlsoIds = new Set<string>(primaryIds);
        const youMayAlsoLike: any[] = [];
        for (const a of Array.isArray(aiJson.youMayAlsoLike) ? aiJson.youMayAlsoLike : []) {
          const found = lookupItem(String(a?.id || ''), String(a?.collection || ''));
          if (!found || seenAlsoIds.has(found.id)) continue;
          seenAlsoIds.add(found.id);
          youMayAlsoLike.push({
            id: found.id,
            collection: found.collection,
            title: found.title,
            destination: found.destination,
            category: found.category,
            priceMyr: found.priceMyr,
            durationDays: found.durationDays || 1,
            durationLabel: found.durationLabel || (found.durationDays ? `${found.durationDays} days` : 'Flexible'),
            image: found.image || '',
            subtitle: found.subtitle || found.description || ''
          });
        }

        if (youMayAlsoLike.length < 3) {
          for (const extra of catalogBaseline.youMayAlsoLike) {
            if (youMayAlsoLike.length >= 6) break;
            if (seenAlsoIds.has(extra.id)) continue;
            seenAlsoIds.add(extra.id);
            youMayAlsoLike.push(extra);
          }
        }

        logSearchAsync([
          ...catalogBaseline.primaryMatches.map((m: any) => m.id),
          ...exactMatches.map((m: any) => m.id),
          ...finalComponents.map((c: any) => c.id)
        ]);

        return res.json({
          ok: true,
          engineMode: 'gemini',
          brandBadgeLabel: smartConfig.brandBadgeLabel || DEFAULT_TEMPLATES.brandBadgeLabel,
          hasStrongDirectMatch: catalogBaseline.hasStrongDirectMatch,
          resultOrder: catalogBaseline.resultOrder,
          query,
          travelers: effTravelers,
          originCountry,
          assistantSummary: String(aiJson.assistantSummary || catalogBaseline.assistantSummary).trim(),
          inferredDestination: String(aiJson.inferredDestination || catalogBaseline.inferredDestination).trim(),
          inferredDays: durationDays,
          primaryMatches: catalogBaseline.primaryMatches,
          exactMatches: exactMatches.length > 0 ? exactMatches : catalogBaseline.exactMatches,
          matchedFlights: catalogBaseline.matchedFlights,
          customPackage: {
            id: `ai-custom-${Date.now()}`,
            title: String(aiJson.customPackage?.title || catalogBaseline.customPackage.title).trim(),
            tagline: String(aiJson.customPackage?.tagline || 'Tailored from live GFK Holidays inventory').trim(),
            destination: String(aiJson.customPackage?.destination || aiJson.inferredDestination || catalogBaseline.inferredDestination).trim(),
            durationDays,
            nights,
            travelers: effTravelers,
            roomsNeeded,
            components: finalComponents,
            totalMyr: customTotalMyr,
            perPersonMyr: effTravelers > 0 ? Math.round(customTotalMyr / effTravelers) : customTotalMyr,
            itinerary:
              Array.isArray(aiJson.customPackage?.itinerary) && aiJson.customPackage.itinerary.length > 0
                ? aiJson.customPackage.itinerary.slice(0, 14).map((d: any, idx: number) => ({
                    day: Number(d?.day) || idx + 1,
                    title: String(d?.title || `Day ${idx + 1}`).slice(0, 140),
                    summary: String(d?.summary || '').slice(0, 400)
                  }))
                : catalogBaseline.customPackage.itinerary
          },
          youMayAlsoLike,
          learningStats: {
            catalogItemsIndexed: allCatalog.length,
            signalsLearned: learning.totalSignals + 1
          }
        });
      } catch (geminiErr: any) {
        console.info(
          '[Smart Trip Engine] Using built-in self-learning catalog engine (backup AI unavailable:',
          geminiErr?.status || geminiErr?.statusCode || 'upstream',
          ')'
        );
        logSearchAsync([
          ...catalogBaseline.primaryMatches.map((m: any) => m.id),
          ...catalogBaseline.exactMatches.map((m: any) => m.id),
          ...catalogBaseline.customPackage.components.map((c: any) => c.id)
        ]);
        return res.json(catalogBaseline);
      }
    } catch (err: any) {
      console.error('[Smart Trip Engine] Unexpected error:', err?.message || err);
      return res.status(500).json({
        ok: false,
        error: 'Unable to process trip search right now.'
      });
    }
  });
}

import { OtaPlatformId } from '../types';

export interface SupportedOtaMeta {
  id: OtaPlatformId;
  name: string;
  shortName: string;
  shortLabel: string;
  urlField: 'getyourguideUrl' | 'viatorUrl' | 'tripadvisorUrl' | 'klookUrl' | 'tripcomUrl';
  accentHex: string;
  accentColor: string;
  badgeBg: string;
  badgeText: string;
  badgeClass: string;
  dotClass: string;
  placeholderUrl: string;
  buildSearchUrl: (title: string) => string;
}

export const SUPPORTED_OTAS: SupportedOtaMeta[] = [
  {
    id: 'getyourguide',
    name: 'GetYourGuide',
    shortName: 'GetYourGuide',
    shortLabel: 'GetYourGuide',
    urlField: 'getyourguideUrl',
    accentHex: '#FF5533',
    accentColor: '#FF5533',
    badgeBg: 'bg-[#FF5533]',
    badgeText: 'text-white',
    badgeClass: 'bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100',
    dotClass: 'bg-[#FF5533]',
    placeholderUrl: 'https://www.getyourguide.com/kuala-lumpur-l171/...',
    buildSearchUrl: (title: string) =>
      `https://www.getyourguide.com/s/?q=${encodeURIComponent(`${title} Malaysia`)}`
  },
  {
    id: 'viator',
    name: 'Viator',
    shortName: 'Viator',
    shortLabel: 'Viator',
    urlField: 'viatorUrl',
    accentHex: '#008768',
    accentColor: '#008768',
    badgeBg: 'bg-[#043927]',
    badgeText: 'text-[#34E0A1]',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100',
    dotClass: 'bg-[#008768]',
    placeholderUrl: 'https://www.viator.com/tours/Kuala-Lumpur/...',
    buildSearchUrl: (title: string) =>
      `https://www.viator.com/searchResults/all?text=${encodeURIComponent(`${title} Malaysia`)}`
  },
  {
    id: 'tripadvisor',
    name: 'TripAdvisor',
    shortName: 'TripAdvisor',
    shortLabel: 'TripAdvisor',
    urlField: 'tripadvisorUrl',
    accentHex: '#00AA6C',
    accentColor: '#00AA6C',
    badgeBg: 'bg-[#0D1B3E]',
    badgeText: 'text-[#34E0A1]',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100',
    dotClass: 'bg-[#00AA6C]',
    placeholderUrl: 'https://www.tripadvisor.com/AttractionProductReview-...',
    buildSearchUrl: (title: string) =>
      `https://www.tripadvisor.com/Search?q=${encodeURIComponent(`${title} Malaysia`)}`
  },
  {
    id: 'klook',
    name: 'Klook',
    shortName: 'Klook',
    shortLabel: 'Klook',
    urlField: 'klookUrl',
    accentHex: '#FF5722',
    accentColor: '#FF5722',
    badgeBg: 'bg-[#FF5722]',
    badgeText: 'text-white',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100',
    dotClass: 'bg-[#FF5722]',
    placeholderUrl: 'https://www.klook.com/activity/...',
    buildSearchUrl: (title: string) =>
      `https://www.klook.com/search/result/?query=${encodeURIComponent(`${title} Malaysia`)}`
  },
  {
    id: 'tripcom',
    name: 'Trip.com',
    shortName: 'Trip.com',
    shortLabel: 'Trip.com',
    urlField: 'tripcomUrl',
    accentHex: '#0066FF',
    accentColor: '#0066FF',
    badgeBg: 'bg-[#0066FF]',
    badgeText: 'text-white',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100',
    dotClass: 'bg-[#0066FF]',
    placeholderUrl: 'https://www.trip.com/things-to-do/detail/...',
    buildSearchUrl: (title: string) =>
      `https://www.trip.com/things-to-do/search/?keyword=${encodeURIComponent(`${title} Malaysia`)}`
  }
];

export const ALL_OTA_IDS: OtaPlatformId[] = SUPPORTED_OTAS.map((o) => o.id);

const VALID_OTA_SET = new Set<string>(ALL_OTA_IDS);

export function normalizeListedOtas(raw: unknown): OtaPlatformId[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<OtaPlatformId>();
  const out: OtaPlatformId[] = [];
  for (const item of raw) {
    const id = String(item || '').trim().toLowerCase() as OtaPlatformId;
    if (VALID_OTA_SET.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/**
 * Resolves the exact OTAs a service is listed on.
 * - If `item.listedOtas` is an array (including empty `[]`), honor it strictly.
 * - Otherwise (legacy items without `listedOtas`), only enable OTAs with explicit URLs,
 *   or GetYourGuide+Viator+TripAdvisor when `marketplaceEnabled` was explicitly set.
 */
export function getServiceListedOtas(item: any): OtaPlatformId[] {
  if (!item || typeof item !== 'object') return [];
  if (Array.isArray(item.listedOtas)) {
    return normalizeListedOtas(item.listedOtas);
  }
  const explicit: OtaPlatformId[] = [];
  for (const meta of SUPPORTED_OTAS) {
    const val = item[meta.urlField];
    if (typeof val === 'string' && val.trim().length > 0) {
      explicit.push(meta.id);
    }
  }
  if (explicit.length > 0) return explicit;
  if (item.marketplaceEnabled === true) {
    return ['getyourguide', 'viator', 'tripadvisor'];
  }
  return [];
}

export function getServiceOtaUrl(item: any, otaId: OtaPlatformId): string {
  const meta = SUPPORTED_OTAS.find((o) => o.id === otaId);
  if (!meta) return 'https://gfkholidays.com';
  const direct = typeof item?.[meta.urlField] === 'string' ? item[meta.urlField].trim() : '';
  if (direct) return direct;
  const title = item?.title || item?.name || 'Malaysia Tour';
  return meta.buildSearchUrl(title);
}

export function mapPartnerNameToOtaId(partnerNameOrId: string): OtaPlatformId | null {
  const norm = String(partnerNameOrId || '').toLowerCase();
  if (norm.includes('getyourguide') || norm.includes('gyg')) return 'getyourguide';
  if (norm.includes('viator')) return 'viator';
  if (norm.includes('tripadvisor') || norm.includes('trip advisor')) return 'tripadvisor';
  if (norm.includes('klook')) return 'klook';
  if (norm.includes('trip.com') || norm.includes('tripcom') || norm === 'ota-2') return 'tripcom';
  return null;
}

export function isServiceListedOnOtaPartner(item: any, partnerNameOrId: string): boolean {
  const targetOtaId = mapPartnerNameToOtaId(partnerNameOrId);
  if (!targetOtaId) return false;
  return getServiceListedOtas(item).includes(targetOtaId);
}

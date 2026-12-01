import crypto from 'crypto';
import type {
  GlobalTixSyncRunLog,
  SupplierApiMode,
  SupplierFulfillmentStatus,
  SupplierQuestionAnswer,
  SupplierQuestionField,
  Ticket
} from '../types';

export interface GlobalTixEnvStatus {
  hasBaseUrl: boolean;
  hasAgentId: boolean;
  hasUsername: boolean;
  hasPassword: boolean;
  hasApiKey: boolean;
  hasWebhookSecret: boolean;
  liveReady: boolean;
  hasCachedJwt: boolean;
  jwtExpiresAt: string | null;
  baseUrlHost: string;
}

export interface GlobalTixCountry {
  code: string;
  name: string;
  currency: string;
  productCount: number;
  isDefault?: boolean;
}

export interface GlobalTixWalletLedgerEntry {
  id: string;
  timestamp: string;
  type: 'DEBIT_RESERVE' | 'CREDIT_RELEASE' | 'CREDIT_CANCEL_REFUND' | 'OPENING_BALANCE';
  amountMyr: number;
  balanceAfterMyr: number;
  bookingId?: string;
  referenceNumber?: string;
  note: string;
}

export interface GlobalTixWalletStatus {
  ok: boolean;
  mode: SupplierApiMode;
  currency: string;
  balanceMyr: number;
  updatedAt: string;
  recentTransactions: GlobalTixWalletLedgerEntry[];
  warning?: string;
}

export interface GlobalTixWebhookEventLog {
  id: string;
  receivedAt: string;
  eventType: string;
  mode: SupplierApiMode;
  bookingId?: string;
  referenceNumber?: string;
  status: 'APPLIED' | 'IGNORED' | 'REJECTED';
  summary: string;
  ticketPdfUrl?: string;
}

export interface GlobalTixAvailabilitySlot {
  timeSlot: string;
  available: boolean;
  spotsLeft: number;
  wholesaleNetMyr: number;
  dynamicRateLabel?: string;
}

export interface GlobalTixAvailabilityResult {
  ok: boolean;
  mode: SupplierApiMode;
  supplierProductId: string;
  supplierTicketTypeId: string;
  travelDate: string;
  available: boolean;
  currency: string;
  wholesaleNetMyr: number;
  dynamicPricingApplied: boolean;
  rateNote: string;
  slots: GlobalTixAvailabilitySlot[];
  checkedAt: string;
}

export interface GlobalTixBookingResult {
  ok: boolean;
  mode: SupplierApiMode;
  idempotentHit?: boolean;
  fulfillmentStatus?: SupplierFulfillmentStatus;
  supplierBookingRef?: string;
  supplierReferenceNumber?: string;
  supplierReservationId?: string;
  supplierVoucherCode?: string;
  supplierVoucherUrl?: string;
  supplierTicketPdfUrl?: string;
  supplierQrData?: string;
  supplierRedemptionInfo?: string;
  supplierCancellable?: boolean;
  wholesaleNetTotalMyr?: number;
  walletBalanceAfterMyr?: number;
  fulfilledAt?: string;
  cancelledAt?: string;
  cancellationReason?: string;
  webhookUpdatedAt?: string;
  error?: string;
}

export interface SandboxTicketReceiptRecord {
  bookingId: string;
  supplierProductId: string;
  supplierTicketTypeId: string;
  productName: string;
  location: string;
  travelDate: string;
  timeSlot: string;
  quantity: number;
  customerName: string;
  customerEmail?: string;
  supplierReferenceNumber: string;
  supplierBookingRef: string;
  supplierVoucherCode: string;
  supplierQrData: string;
  supplierRedemptionInfo: string;
  questionAnswers: SupplierQuestionAnswer[];
  fulfillmentStatus: SupplierFulfillmentStatus;
  isCancellable: boolean;
  issuedAt: string;
  cancelledAt?: string;
  cancellationReason?: string;
}

// ---------------------------------------------------------------------------
// Server-side GlobalTix API Connect v2 state (in-memory session caches)
// ---------------------------------------------------------------------------
interface CachedJwtToken {
  accessToken: string;
  expiresAtMs: number;
}

let cachedJwt: CachedJwtToken | null = null;
const issuedBookingsById = new Map<string, GlobalTixBookingResult>();
const sandboxReceiptRecords = new Map<string, SandboxTicketReceiptRecord>();
const recentWebhookLogs: GlobalTixWebhookEventLog[] = [];
const catalogSyncLogs: GlobalTixSyncRunLog[] = [];

function pushCatalogSyncLog(entry: Omit<GlobalTixSyncRunLog, 'id'>): GlobalTixSyncRunLog {
  const full: GlobalTixSyncRunLog = {
    id: `SYNC-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    ...entry
  };
  catalogSyncLogs.unshift(full);
  if (catalogSyncLogs.length > 50) {
    catalogSyncLogs.length = 50;
  }
  return full;
}

export function recordGlobalTixCatalogError(params: {
  mode: SupplierApiMode;
  countryCodes: string[];
  endpoint?: string;
  httpStatus?: number;
  durationMs?: number;
  errorMessage: string;
}): GlobalTixSyncRunLog {
  return pushCatalogSyncLog({
    timestamp: new Date().toISOString(),
    mode: params.mode,
    status: 'ERROR',
    endpoint: params.endpoint || '/product/list',
    countryCodes: params.countryCodes,
    importedCount: 0,
    updatedCount: 0,
    totalReturned: 0,
    durationMs: Math.max(0, Math.round(params.durationMs ?? 0)),
    httpStatus: params.httpStatus,
    errorMessage: String(params.errorMessage || 'Unknown catalog API error').slice(0, 320)
  });
}

export function recordGlobalTixSyncCounts(
  syncLogId: string,
  importedCount: number,
  updatedCount: number
): GlobalTixSyncRunLog | null {
  const entry = catalogSyncLogs.find((l) => l.id === syncLogId);
  if (!entry) return null;
  entry.importedCount = Math.max(0, Math.min(10000, Math.floor(Number(importedCount) || 0)));
  entry.updatedCount = Math.max(0, Math.min(10000, Math.floor(Number(updatedCount) || 0)));
  return entry;
}

export function getGlobalTixSyncStatus() {
  const lastSuccess = catalogSyncLogs.find((l) => l.status === 'SUCCESS') || null;
  const lastRun = catalogSyncLogs[0] || null;
  const recentErrors = catalogSyncLogs.filter((l) => l.status === 'ERROR').slice(0, 25);
  return {
    lastSuccessAt: lastSuccess?.timestamp || null,
    lastRunAt: lastRun?.timestamp || null,
    lastRunStatus: lastRun?.status || null,
    lastImportedCount: lastSuccess?.importedCount ?? 0,
    lastUpdatedCount: lastSuccess?.updatedCount ?? 0,
    lastTotalReturned: lastSuccess?.totalReturned ?? 0,
    lastCountries: lastSuccess?.countryCodes || ['MY'],
    lastDurationMs: lastSuccess?.durationMs ?? null,
    totalSyncRuns: catalogSyncLogs.length,
    successfulRuns: catalogSyncLogs.filter((l) => l.status === 'SUCCESS').length,
    errorRuns: catalogSyncLogs.filter((l) => l.status === 'ERROR').length,
    recentLogs: catalogSyncLogs.slice(0, 30),
    recentErrors
  };
}

let sandboxWalletBalanceMyr = 25000;
const sandboxWalletLedger: GlobalTixWalletLedgerEntry[] = [
  {
    id: 'WLT-INIT',
    timestamp: new Date().toISOString(),
    type: 'OPENING_BALANCE',
    amountMyr: 25000,
    balanceAfterMyr: 25000,
    note: 'Sandbox GT Wallet opening credit allocation'
  }
];

const ALLOWED_GLOBALTIX_HOST_SUFFIXES = ['globaltix.com'];

export function validateGlobalTixBaseUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    // Block localhost, IP literals, private ranges, and non-GlobalTix hosts
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host)
    ) {
      return null;
    }
    const allowed = ALLOWED_GLOBALTIX_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
    if (!allowed) return null;
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function sanitizeSafeTicketPdfUrl(rawUrl: unknown): string | undefined {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/api/suppliers/ticket-pdf/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function getGlobalTixEnvStatus(): GlobalTixEnvStatus {
  const rawBase = process.env.GLOBALTIX_API_BASE_URL || '';
  const validBase = validateGlobalTixBaseUrl(rawBase);
  const hasAgentId = Boolean((process.env.GLOBALTIX_AGENT_ID || '').trim());
  const hasUsername = Boolean((process.env.GLOBALTIX_USERNAME || '').trim());
  const hasPassword = Boolean((process.env.GLOBALTIX_PASSWORD || '').trim());
  const hasApiKey = Boolean((process.env.GLOBALTIX_API_KEY || '').trim());
  const hasWebhookSecret = Boolean((process.env.GLOBALTIX_WEBHOOK_SECRET || '').trim());
  const hasJwtCreds = hasUsername && hasPassword;
  const hasLegacyKeyCreds = hasAgentId && hasApiKey;
  let baseUrlHost = '';
  if (validBase) {
    try {
      baseUrlHost = new URL(validBase).hostname;
    } catch {
      baseUrlHost = '';
    }
  }
  const hasCachedJwt = Boolean(cachedJwt && cachedJwt.expiresAtMs > Date.now() + 60_000);
  return {
    hasBaseUrl: Boolean(validBase),
    hasAgentId,
    hasUsername,
    hasPassword,
    hasApiKey,
    hasWebhookSecret,
    liveReady: Boolean(validBase && (hasJwtCreds || hasLegacyKeyCreds)),
    hasCachedJwt,
    jwtExpiresAt: hasCachedJwt && cachedJwt ? new Date(cachedJwt.expiresAtMs).toISOString() : null,
    baseUrlHost
  };
}

// ---------------------------------------------------------------------------
// GlobalTix API Connect v2 24-Hour JWT Token Manager (POST /auth/login)
// ---------------------------------------------------------------------------
async function getGlobalTixAuthToken(baseUrl: string, forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedJwt && cachedJwt.expiresAtMs > Date.now() + 60 * 60 * 1000) {
    return cachedJwt.accessToken;
  }

  const username = (process.env.GLOBALTIX_USERNAME || '').trim();
  const password = (process.env.GLOBALTIX_PASSWORD || '').trim();
  const staticApiKey = (process.env.GLOBALTIX_API_KEY || '').trim();

  if (username && password) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ username, password }),
        signal: controller.signal
      });
      if (res.ok) {
        const data: any = await res.json().catch(() => ({}));
        const token = String(
          data?.data?.access_token || data?.access_token || data?.token || ''
        ).trim();
        if (token) {
          // GlobalTix tokens are valid for 24h; cache for 23h to refresh safely ahead of expiry
          cachedJwt = {
            accessToken: token,
            expiresAtMs: Date.now() + 23 * 60 * 60 * 1000
          };
          return token;
        }
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  if (staticApiKey) {
    return staticApiKey;
  }
  return null;
}

async function buildGlobalTixAuthHeaders(
  baseUrl: string,
  forceRefresh = false
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };
  const agentId = (process.env.GLOBALTIX_AGENT_ID || '').trim();
  if (agentId) headers['x-agent-id'] = agentId;

  const token = await getGlobalTixAuthToken(baseUrl, forceRefresh);
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

async function globalTixAuthenticatedFetch(
  baseUrl: string,
  pathWithQuery: string,
  init: RequestInit = {},
  timeoutMs = 10000
): Promise<Response> {
  const runOnce = async (forceRefresh: boolean) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const authHeaders = await buildGlobalTixAuthHeaders(baseUrl, forceRefresh);
      const mergedHeaders = {
        ...authHeaders,
        ...((init.headers as Record<string, string>) || {})
      };
      return await fetch(`${baseUrl}${pathWithQuery}`, {
        ...init,
        headers: mergedHeaders,
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeout);
    }
  };

  let res = await runOnce(false);
  if (res.status === 401 && process.env.GLOBALTIX_USERNAME && process.env.GLOBALTIX_PASSWORD) {
    cachedJwt = null;
    res = await runOnce(true);
  }
  return res;
}

// ---------------------------------------------------------------------------
// Authentic GlobalTix Sandbox Contract Catalog
// Malaysia (MY) default + optional regional countries (SG, TH, ID)
// ---------------------------------------------------------------------------
interface SandboxGlobalTixSeed {
  id: string;
  countryCode: string;
  supplierProductId: string;
  name: string;
  category: string;
  location: string;
  image: string;
  rating: number;
  reviews: number;
  wholesaleNetMyr: number;
  timings: string;
  info: string;
  addInfo: string;
  instructions: string;
  termsAndConditions: string;
  dynamicPricingEnabled: boolean;
  isCancellable: boolean;
  redemptionMethod: 'DIRECT_QR' | 'PDF_VOUCHER';
  questionList?: SupplierQuestionField[];
  trending?: boolean;
  featured?: boolean;
  options: Array<{
    name: string;
    description: string;
    supplierOptionId: string;
    supplierTicketTypeId: string;
    wholesaleNetMyr: number;
    isCancellable?: boolean;
    redemptionMethod?: 'DIRECT_QR' | 'PDF_VOUCHER';
    questionList?: SupplierQuestionField[];
  }>;
}

const SANDBOX_COUNTRIES: GlobalTixCountry[] = [
  { code: 'MY', name: 'Malaysia', currency: 'MYR', productCount: 8, isDefault: true },
  { code: 'SG', name: 'Singapore', currency: 'MYR', productCount: 2 },
  { code: 'TH', name: 'Thailand', currency: 'MYR', productCount: 1 },
  { code: 'ID', name: 'Indonesia', currency: 'MYR', productCount: 1 },
  { code: 'VN', name: 'Vietnam', currency: 'MYR', productCount: 0 },
  { code: 'JP', name: 'Japan', currency: 'MYR', productCount: 0 }
];

const SANDBOX_GLOBALTIX_CATALOG: SandboxGlobalTixSeed[] = [
  {
    id: 'tk-gtx-petronas',
    countryCode: 'MY',
    supplierProductId: 'GTX-MY-1001',
    name: 'Petronas Twin Towers Skybridge & Level 86 Observation Deck',
    category: 'Landmarks & Observation',
    location: 'KLCC, Kuala Lumpur',
    image: 'petronas',
    rating: 4.9,
    reviews: 2840,
    wholesaleNetMyr: 98,
    timings: 'Tue–Sun 09:00 AM – 09:00 PM (Closed Mondays)',
    info: 'Timed Entry · Official GlobalTix QR & PDF',
    addInfo: 'Direct turnstile scan · Fixed time slot',
    instructions:
      'Arrive at Concourse Level entrance 15 minutes before your booked GlobalTix time slot with passport/IC and digital QR voucher.',
    termsAndConditions:
      'Timed-entry ticket locked to your selected date and session. Strict no-cancellation once issued by GlobalTix.',
    dynamicPricingEnabled: true,
    isCancellable: false,
    redemptionMethod: 'PDF_VOUCHER',
    questionList: [
      {
        id: 'q-passport-no',
        question: 'Lead Guest Passport or MyKad / NRIC Number',
        type: 'TEXT',
        required: true,
        placeholder: 'e.g. A12345678 or 900101-14-5678'
      },
      {
        id: 'q-nationality',
        question: 'Guest Nationality',
        type: 'OPTION',
        required: true,
        optionList: ['India', 'Malaysia', 'Singapore', 'United Kingdom', 'Australia', 'United States', 'Other']
      }
    ],
    trending: true,
    featured: true,
    options: [
      {
        name: 'Non-Malaysian Adult (Skybridge + Level 86)',
        description: 'Full access to Level 41 Skybridge & Level 86 Observation Deck',
        supplierOptionId: 'OPT-1001-A',
        supplierTicketTypeId: 'TT-1001-ADULT',
        wholesaleNetMyr: 98,
        isCancellable: false,
        redemptionMethod: 'PDF_VOUCHER'
      },
      {
        name: 'Sunset Prime Slot (5:30 PM – 7:30 PM)',
        description: 'Golden-hour skyline admission with priority gate check-in',
        supplierOptionId: 'OPT-1001-B',
        supplierTicketTypeId: 'TT-1001-SUNSET',
        wholesaleNetMyr: 122,
        isCancellable: false,
        redemptionMethod: 'PDF_VOUCHER'
      }
    ]
  },
  {
    id: 'tk-gtx-kltower',
    countryCode: 'MY',
    supplierProductId: 'GTX-MY-1002',
    name: 'Menara KL Tower Observation Deck, Sky Deck & Sky Box',
    category: 'Landmarks & Observation',
    location: 'Bukit Nanas, Kuala Lumpur',
    image: 'kltower',
    rating: 4.8,
    reviews: 1930,
    wholesaleNetMyr: 72,
    timings: 'Daily 09:00 AM – 10:00 PM',
    info: 'Instant GlobalTix QR · Free Cancellation 24h Prior',
    addInfo: 'Includes glass-floor Sky Box photo slot',
    instructions:
      'Scan your GlobalTix QR code directly at the Menara KL Ground Floor redemption kiosk to receive your Sky Box queue number.',
    termsAndConditions:
      'Outdoor Sky Deck access is subject to weather safety; tickets remain valid for Observation Deck indoor views. Cancellable before redemption.',
    dynamicPricingEnabled: false,
    isCancellable: true,
    redemptionMethod: 'DIRECT_QR',
    trending: true,
    featured: true,
    options: [
      {
        name: 'Observation Deck Only (276m)',
        description: '360° indoor panoramic gallery over Kuala Lumpur',
        supplierOptionId: 'OPT-1002-A',
        supplierTicketTypeId: 'TT-1002-OBS',
        wholesaleNetMyr: 48,
        isCancellable: true,
        redemptionMethod: 'DIRECT_QR'
      },
      {
        name: 'Sky Deck + Sky Box + Observation Deck',
        description: 'Open-air 300m rooftop deck + iconic glass Sky Box',
        supplierOptionId: 'OPT-1002-B',
        supplierTicketTypeId: 'TT-1002-SKYBOX',
        wholesaleNetMyr: 72,
        isCancellable: true,
        redemptionMethod: 'DIRECT_QR'
      }
    ]
  },
  {
    id: 'tk-gtx-sunway',
    countryCode: 'MY',
    supplierProductId: 'GTX-MY-1003',
    name: 'Sunway Lagoon 6-Parks All-Access Theme Park Pass',
    category: 'Theme Parks & Waterparks',
    location: 'Bandar Sunway, Selangor',
    image: 'sunway',
    rating: 4.8,
    reviews: 3410,
    wholesaleNetMyr: 165,
    timings: 'Wed–Mon 10:00 AM – 06:00 PM (Closed Tuesdays)',
    info: 'All 6 Parks · Direct QR Turnstile',
    addInfo: 'Water, Amusement, Wildlife, Extreme, Scream & Nickelodeon',
    instructions:
      'Proceed straight to the Sunway Lagoon Main Entrance Surf Beach turnstiles and scan your GlobalTix QR voucher.',
    termsAndConditions:
      'Valid on chosen travel date. Re-entry is not permitted once exited. Cancellable via GlobalTix prior to travel date.',
    dynamicPricingEnabled: true,
    isCancellable: true,
    redemptionMethod: 'DIRECT_QR',
    questionList: [
      {
        id: 'q-visitor-type',
        question: 'Visitor Residency Category',
        type: 'OPTION',
        required: true,
        optionList: ['International Tourist', 'Malaysian MyKad Holder']
      }
    ],
    trending: true,
    featured: true,
    options: [
      {
        name: '1-Day All-6-Parks Standard Admission',
        description: 'Unlimited rides across all 6 theme zones',
        supplierOptionId: 'OPT-1003-A',
        supplierTicketTypeId: 'TT-1003-STD',
        wholesaleNetMyr: 165,
        isCancellable: true,
        redemptionMethod: 'DIRECT_QR'
      },
      {
        name: 'All-6-Parks + Quack Xpress Fast-Track',
        description: 'Skip regular queues on 20+ flagship rides & slides',
        supplierOptionId: 'OPT-1003-B',
        supplierTicketTypeId: 'TT-1003-EXPRESS',
        wholesaleNetMyr: 235,
        isCancellable: true,
        redemptionMethod: 'DIRECT_QR'
      }
    ]
  },
  {
    id: 'tk-gtx-genting',
    countryCode: 'MY',
    supplierProductId: 'GTX-MY-1004',
    name: 'Genting SkyWorlds Outdoor Theme Park + Awana SkyWay',
    category: 'Theme Parks & Waterparks',
    location: 'Genting Highlands, Pahang',
    image: 'genting',
    rating: 4.7,
    reviews: 2190,
    wholesaleNetMyr: 138,
    timings: 'Daily 11:00 AM – 06:00 PM',
    info: 'Instant GlobalTix QR · VQ App Ready',
    addInfo: 'Includes 9 themed worlds + Virtual Queue linking',
    instructions:
      'Link your GlobalTix ticket code inside the Genting SkyWorlds mobile app upon arrival to book free Virtual Queue ride slots.',
    termsAndConditions:
      'Fixed date ticket; rain-check policy follows Resort World Genting operational guidelines.',
    dynamicPricingEnabled: true,
    isCancellable: true,
    redemptionMethod: 'PDF_VOUCHER',
    questionList: [
      {
        id: 'q-lead-guest-dob',
        question: 'Lead Guest Date of Birth (for SkyWorlds VQ Registration)',
        type: 'DATE',
        required: true
      }
    ],
    trending: true,
    options: [
      {
        name: '1-Day Genting SkyWorlds Standard Ticket',
        description: 'Full access to all 9 outdoor themed worlds',
        supplierOptionId: 'OPT-1004-A',
        supplierTicketTypeId: 'TT-1004-PARK',
        wholesaleNetMyr: 138,
        isCancellable: true,
        redemptionMethod: 'PDF_VOUCHER'
      },
      {
        name: 'SkyWorlds + Return Awana SkyWay Cable Car',
        description: 'Theme park entry plus round-trip standard gondola pass',
        supplierOptionId: 'OPT-1004-B',
        supplierTicketTypeId: 'TT-1004-COMBO',
        wholesaleNetMyr: 158,
        isCancellable: true,
        redemptionMethod: 'PDF_VOUCHER'
      }
    ]
  },
  {
    id: 'tk-gtx-aquaria',
    countryCode: 'MY',
    supplierProductId: 'GTX-MY-1005',
    name: 'Aquaria KLCC Underwater Oceanarium Direct Entry',
    category: 'Marine & Wildlife',
    location: 'KLCC Convention Centre, Kuala Lumpur',
    image: 'aquaria',
    rating: 4.8,
    reviews: 1740,
    wholesaleNetMyr: 62,
    timings: 'Daily 10:00 AM – 07:00 PM (Last entry 06:00 PM)',
    info: 'Instant GlobalTix QR · Skip Ticket Counter',
    addInfo: '90-meter underwater shark tunnel + feeding shows',
    instructions:
      'Walk directly to the Aquaria KLCC Concourse Level entry gate and scan your QR e-ticket.',
    termsAndConditions:
      'Valid for single entry on your chosen date. Free cancellation prior to gate scan.',
    dynamicPricingEnabled: false,
    isCancellable: true,
    redemptionMethod: 'DIRECT_QR',
    featured: true,
    options: [
      {
        name: 'Standard Oceanarium Admission (Adult)',
        description: 'Direct turnstile admission to all marine zones & 90m tunnel',
        supplierOptionId: 'OPT-1005-A',
        supplierTicketTypeId: 'TT-1005-ADULT',
        wholesaleNetMyr: 62,
        isCancellable: true,
        redemptionMethod: 'DIRECT_QR'
      }
    ]
  },
  {
    id: 'tk-gtx-skycab',
    countryCode: 'MY',
    supplierProductId: 'GTX-MY-1006',
    name: 'Langkawi SkyCab Cable Car, SkyBridge & SkyRex Combo',
    category: 'Islands & Nature',
    location: 'Oriental Village, Langkawi',
    image: 'langkawi',
    rating: 4.9,
    reviews: 2510,
    wholesaleNetMyr: 79,
    timings: 'Daily 09:30 AM – 06:00 PM',
    info: 'Instant GlobalTix QR · All-in-One Combo',
    addInfo: 'Includes SkyCab + SkyDome + SkyRex + 3D Art',
    instructions:
      'Scan QR voucher at Oriental Village Counter 3 Express Lane to collect your boarding wristband.',
    termsAndConditions:
      'Cable car operations pause temporarily during high winds for guest safety.',
    dynamicPricingEnabled: false,
    isCancellable: true,
    redemptionMethod: 'DIRECT_QR',
    questionList: [
      {
        id: 'q-skycab-passport',
        question: 'Lead Passenger Passport / NRIC Number',
        type: 'TEXT',
        required: true,
        placeholder: 'Required by Panorama Langkawi entry desk'
      }
    ],
    trending: true,
    options: [
      {
        name: 'Standard Gondola + SkyDome + SkyRex + 3D Art',
        description: 'Complete Oriental Village & Gunung Mat Cincang pass',
        supplierOptionId: 'OPT-1006-A',
        supplierTicketTypeId: 'TT-1006-STD',
        wholesaleNetMyr: 79,
        isCancellable: true,
        redemptionMethod: 'DIRECT_QR'
      },
      {
        name: 'Express Lane + Glass-Bottom Gondola VIP',
        description: 'Priority boarding with transparent floor cabin',
        supplierOptionId: 'OPT-1006-B',
        supplierTicketTypeId: 'TT-1006-GLASS',
        wholesaleNetMyr: 135,
        isCancellable: true,
        redemptionMethod: 'DIRECT_QR'
      }
    ]
  },
  {
    id: 'tk-gtx-legoland',
    countryCode: 'MY',
    supplierProductId: 'GTX-MY-1007',
    name: 'LEGOLAND Malaysia Resort Theme Park & SEA LIFE Combo',
    category: 'Theme Parks & Waterparks',
    location: 'Iskandar Puteri, Johor Bahru',
    image: 'legoland',
    rating: 4.8,
    reviews: 1620,
    wholesaleNetMyr: 195,
    timings: 'Daily 10:00 AM – 06:00 PM',
    info: 'Instant GlobalTix QR · Family Favourite',
    addInfo: 'Direct gate entry · 40+ rides & aquarium',
    instructions:
      'Present your digital GlobalTix QR barcode directly at the LEGOLAND Malaysia main entrance turnstile.',
    termsAndConditions:
      'Valid only on selected visit date. Theme Park & SEA LIFE must be visited on the same day for 1-Day Double Park tickets.',
    dynamicPricingEnabled: true,
    isCancellable: false,
    redemptionMethod: 'PDF_VOUCHER',
    options: [
      {
        name: '1-Day Theme Park Only',
        description: 'Full admission to LEGOLAND Malaysia Theme Park',
        supplierOptionId: 'OPT-1007-A',
        supplierTicketTypeId: 'TT-1007-1PARK',
        wholesaleNetMyr: 165,
        isCancellable: false,
        redemptionMethod: 'PDF_VOUCHER'
      },
      {
        name: '1-Day Double Park (Theme Park + SEA LIFE)',
        description: 'Theme Park + SEA LIFE Malaysia Aquarium combo',
        supplierOptionId: 'OPT-1007-B',
        supplierTicketTypeId: 'TT-1007-2PARK',
        wholesaleNetMyr: 195,
        isCancellable: false,
        redemptionMethod: 'PDF_VOUCHER'
      },
      {
        name: '1-Day Triple Park (Theme + Water + SEA LIFE)',
        description: 'All three LEGOLAND Malaysia parks in one day',
        supplierOptionId: 'OPT-1007-C',
        supplierTicketTypeId: 'TT-1007-3PARK',
        wholesaleNetMyr: 245,
        isCancellable: false,
        redemptionMethod: 'PDF_VOUCHER'
      }
    ]
  },
  {
    id: 'tk-gtx-penanghabitat',
    countryCode: 'MY',
    supplierProductId: 'GTX-MY-1008',
    name: 'The Habitat Penang Hill Rainforest Canopy & Curtis Crest',
    category: 'Islands & Nature',
    location: 'Penang Hill, Penang',
    image: 'penang',
    rating: 4.9,
    reviews: 980,
    wholesaleNetMyr: 54,
    timings: 'Daily 09:00 AM – 07:00 PM',
    info: 'Instant GlobalTix QR · UNESCO Biosphere',
    addInfo: 'Langur Way Canopy Walk + 360° Tree Top Walk',
    instructions:
      'Show your GlobalTix QR code at The Habitat entrance gate (5-minute walk from Penang Hill Upper Funicular Station).',
    termsAndConditions:
      'Funicular train ticket sold separately unless combo selected. Cancellable up to 24 hours before visit.',
    dynamicPricingEnabled: false,
    isCancellable: true,
    redemptionMethod: 'DIRECT_QR',
    options: [
      {
        name: 'Standard Rainforest Admission',
        description: 'Full entry to Langur Way Canopy Walk & Curtis Crest Tree Top Walk',
        supplierOptionId: 'OPT-1008-A',
        supplierTicketTypeId: 'TT-1008-STD',
        wholesaleNetMyr: 54,
        isCancellable: true,
        redemptionMethod: 'DIRECT_QR'
      },
      {
        name: 'Sunset Walk Experience (5:30 PM Entry)',
        description: 'Twilight rainforest guided audio trail & sunset skyline views',
        supplierOptionId: 'OPT-1008-B',
        supplierTicketTypeId: 'TT-1008-SUNSET',
        wholesaleNetMyr: 74,
        isCancellable: true,
        redemptionMethod: 'DIRECT_QR'
      }
    ]
  },
  // Optional Regional Sandbox Items (synced when Admin selects SG, TH, or ID in Country Selector)
  {
    id: 'tk-gtx-sg-gbtb',
    countryCode: 'SG',
    supplierProductId: 'GTX-SG-2001',
    name: 'Gardens by the Bay: Flower Dome & Cloud Forest Admission',
    category: 'Landmarks & Observation',
    location: 'Marina Bay, Singapore',
    image: 'petronas',
    rating: 4.9,
    reviews: 4120,
    wholesaleNetMyr: 108,
    timings: 'Daily 09:00 AM – 09:00 PM',
    info: 'Instant GlobalTix QR · Direct Conservatory Entry',
    addInfo: 'Includes Flower Dome + Cloud Forest Avatar/Misty Walk',
    instructions: 'Scan your GlobalTix QR voucher directly at both conservatory entrance gantries.',
    termsAndConditions: 'Valid for single admission on booked date. Non-refundable once redeemed.',
    dynamicPricingEnabled: false,
    isCancellable: true,
    redemptionMethod: 'DIRECT_QR',
    options: [
      {
        name: 'Double Conservatory Pass (Flower Dome + Cloud Forest)',
        description: 'Direct turnstile entry to both cooled conservatories',
        supplierOptionId: 'OPT-2001-A',
        supplierTicketTypeId: 'TT-2001-DOUBLE',
        wholesaleNetMyr: 108,
        isCancellable: true,
        redemptionMethod: 'DIRECT_QR'
      }
    ]
  },
  {
    id: 'tk-gtx-sg-uss',
    countryCode: 'SG',
    supplierProductId: 'GTX-SG-2002',
    name: 'Universal Studios Singapore 1-Day Dated Admission',
    category: 'Theme Parks & Waterparks',
    location: 'Sentosa Island, Singapore',
    image: 'sunway',
    rating: 4.8,
    reviews: 5390,
    wholesaleNetMyr: 265,
    timings: 'Daily 10:00 AM – 07:00 PM',
    info: 'GlobalTix Official PDF E-Ticket · Resorts World Sentosa',
    addInfo: 'All 7 themed zones including Minion Land & Sci-Fi City',
    instructions: 'Present your official GlobalTix PDF barcode at the Resorts World Sentosa turnstiles.',
    termsAndConditions: 'Dated ticket locked to travel date; strictly non-cancellable once issued.',
    dynamicPricingEnabled: true,
    isCancellable: false,
    redemptionMethod: 'PDF_VOUCHER',
    questionList: [
      {
        id: 'q-uss-passport',
        question: 'Lead Guest Passport Number',
        type: 'TEXT',
        required: true,
        placeholder: 'Required for Resorts World Sentosa ticket issuance'
      }
    ],
    options: [
      {
        name: '1-Day Adult Admission',
        description: 'Full access to all rides and live shows at USS',
        supplierOptionId: 'OPT-2002-A',
        supplierTicketTypeId: 'TT-2002-ADULT',
        wholesaleNetMyr: 265,
        isCancellable: false,
        redemptionMethod: 'PDF_VOUCHER'
      }
    ]
  },
  {
    id: 'tk-gtx-th-safari',
    countryCode: 'TH',
    supplierProductId: 'GTX-TH-3001',
    name: 'Safari World Bangkok: Safari Park & Marine Park Combo',
    category: 'Marine & Wildlife',
    location: 'Khlong Sam Wa, Bangkok, Thailand',
    image: 'aquaria',
    rating: 4.7,
    reviews: 2150,
    wholesaleNetMyr: 135,
    timings: 'Tue–Sun 09:00 AM – 05:00 PM (Closed Mondays)',
    info: 'GlobalTix Voucher · Optional Buffet Lunch',
    addInfo: 'Open-air drive-through safari + dolphin & orangutan shows',
    instructions: 'Redeem your GlobalTix voucher at the Safari World Group Ticket Counter with passport ID.',
    termsAndConditions: 'Free cancellation up to 24 hours prior to visit date.',
    dynamicPricingEnabled: false,
    isCancellable: true,
    redemptionMethod: 'PDF_VOUCHER',
    questionList: [
      {
        id: 'q-bkk-hotel',
        question: 'Bangkok Hotel Name (Optional — for transfer coordination)',
        type: 'TEXT',
        required: false,
        placeholder: 'e.g. Sukhumvit / Pratunam hotel'
      }
    ],
    options: [
      {
        name: 'Safari Park + Marine Park + International Buffet Lunch',
        description: 'Complete full-day wildlife combo with lunch included',
        supplierOptionId: 'OPT-3001-A',
        supplierTicketTypeId: 'TT-3001-COMBO',
        wholesaleNetMyr: 135,
        isCancellable: true,
        redemptionMethod: 'PDF_VOUCHER'
      }
    ]
  },
  {
    id: 'tk-gtx-id-waterbom',
    countryCode: 'ID',
    supplierProductId: 'GTX-ID-4001',
    name: 'Waterbom Bali Single-Day All-Slides Admission Pass',
    category: 'Theme Parks & Waterparks',
    location: 'Kuta, Bali, Indonesia',
    image: 'langkawi',
    rating: 4.9,
    reviews: 3180,
    wholesaleNetMyr: 148,
    timings: 'Daily 09:00 AM – 06:00 PM',
    info: 'Instant GlobalTix QR · Asia #1 Waterpark',
    addInfo: '26 world-class slides in tropical gardens',
    instructions: 'Scan your GlobalTix QR code directly at Waterbom Bali express entrance.',
    termsAndConditions: 'Free cancellation up to 24 hours before selected date.',
    dynamicPricingEnabled: false,
    isCancellable: true,
    redemptionMethod: 'DIRECT_QR',
    options: [
      {
        name: '1-Day Standard Adult Pass',
        description: 'Full access to all slides and lazy river',
        supplierOptionId: 'OPT-4001-A',
        supplierTicketTypeId: 'TT-4001-STD',
        wholesaleNetMyr: 148,
        isCancellable: true,
        redemptionMethod: 'DIRECT_QR'
      }
    ]
  }
];

function mapLiveQuestionList(rawQuestions: any): SupplierQuestionField[] | undefined {
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) return undefined;
  return rawQuestions
    .slice(0, 12)
    .map((q: any, idx: number): SupplierQuestionField => {
      const rawType = String(q?.type || 'TEXT').toUpperCase();
      const type: SupplierQuestionField['type'] =
        rawType === 'DATE' ||
        rawType === 'OPTION' ||
        rawType === 'NUMBER' ||
        rawType === 'EMAIL'
          ? rawType
          : Array.isArray(q?.optionList) && q.optionList.length > 0
          ? 'OPTION'
          : 'TEXT';
      return {
        id: String(q?.id || q?.questionId || `q-${idx + 1}`),
        question: String(q?.question || q?.name || q?.label || `Guest Information ${idx + 1}`),
        type,
        required: q?.optional === true ? false : q?.required !== false,
        optionList: Array.isArray(q?.optionList)
          ? q.optionList.map((o: any) => String(o?.value || o?.label || o || '')).filter(Boolean)
          : undefined,
        placeholder: q?.placeholder ? String(q.placeholder) : undefined
      };
    });
}

// ---------------------------------------------------------------------------
// Connection Test & Listing Countries
// ---------------------------------------------------------------------------
export async function testGlobalTixConnection(
  requestedMode: SupplierApiMode
): Promise<{
  ok: boolean;
  mode: SupplierApiMode;
  status: 'connected' | 'sandbox_ready' | 'error';
  message: string;
  latencyMs: number;
  env: GlobalTixEnvStatus;
}> {
  const started = Date.now();
  const env = getGlobalTixEnvStatus();

  if (requestedMode === 'live_production') {
    if (!env.liveReady) {
      return {
        ok: false,
        mode: 'live_production',
        status: 'error',
        message:
          'Live Production requires GLOBALTIX_API_BASE_URL (https://*.globaltix.com) plus either GLOBALTIX_USERNAME & GLOBALTIX_PASSWORD (24h JWT login) or GLOBALTIX_AGENT_ID & GLOBALTIX_API_KEY in server secrets.',
        latencyMs: Date.now() - started,
        env
      };
    }

    const baseUrl = validateGlobalTixBaseUrl(process.env.GLOBALTIX_API_BASE_URL || '');
    if (!baseUrl) {
      return {
        ok: false,
        mode: 'live_production',
        status: 'error',
        message: 'GLOBALTIX_API_BASE_URL must be a valid https://*.globaltix.com endpoint.',
        latencyMs: Date.now() - started,
        env
      };
    }

    try {
      const res = await globalTixAuthenticatedFetch(
        baseUrl,
        '/country/getAllListingCountry',
        { method: 'GET' },
        9000
      );
      const latencyMs = Date.now() - started;
      const updatedEnv = getGlobalTixEnvStatus();
      if (res.ok) {
        return {
          ok: true,
          mode: 'live_production',
          status: 'connected',
          message: `Authenticated with GlobalTix API Connect v2 (${updatedEnv.baseUrlHost}) in ${latencyMs}ms.`,
          latencyMs,
          env: updatedEnv
        };
      }
      return {
        ok: false,
        mode: 'live_production',
        status: 'error',
        message: `GlobalTix API responded HTTP ${res.status}. Verify API Connect credentials and IP allowlisting.`,
        latencyMs,
        env: updatedEnv
      };
    } catch (err: any) {
      return {
        ok: false,
        mode: 'live_production',
        status: 'error',
        message: `GlobalTix live handshake failed: ${err?.message || 'Network timeout'}`,
        latencyMs: Date.now() - started,
        env: getGlobalTixEnvStatus()
      };
    }
  }

  return {
    ok: true,
    mode: 'sandbox_test',
    status: 'sandbox_ready',
    message:
      'GlobalTix API Connect v2 Sandbox active — 2-Step Reserve/Confirm, Dynamic Questions, Async PDF Webhooks, Cancel & GT Wallet ready.',
    latencyMs: Math.max(12, Date.now() - started),
    env
  };
}

export async function getGlobalTixCountries(requestedMode: SupplierApiMode): Promise<{
  ok: boolean;
  mode: SupplierApiMode;
  countries: GlobalTixCountry[];
}> {
  const env = getGlobalTixEnvStatus();
  if (requestedMode === 'live_production' && env.liveReady) {
    const baseUrl = validateGlobalTixBaseUrl(process.env.GLOBALTIX_API_BASE_URL || '');
    if (baseUrl) {
      try {
        const res = await globalTixAuthenticatedFetch(
          baseUrl,
          '/country/getAllListingCountry',
          { method: 'GET' },
          9000
        );
        if (res.ok) {
          const payload: any = await res.json().catch(() => ({}));
          const rawList: any[] = Array.isArray(payload?.data) ? payload.data : [];
          if (rawList.length > 0) {
            const countries: GlobalTixCountry[] = rawList
              .map((c: any) => {
                const code = String(c?.code || c?.countryCode || '').trim().toUpperCase();
                if (!/^[A-Z]{2}$/.test(code)) return null;
                return {
                  code,
                  name: String(c?.name || code),
                  currency: String(c?.currency || 'MYR'),
                  productCount: Number(c?.productCount || 0),
                  isDefault: code === 'MY'
                };
              })
              .filter(Boolean) as GlobalTixCountry[];
            if (countries.length > 0) {
              return { ok: true, mode: 'live_production', countries };
            }
          }
        }
      } catch {
        // Fallback to standard SEA country directory
      }
    }
  }

  return {
    ok: true,
    mode: requestedMode === 'live_production' && env.liveReady ? 'live_production' : 'sandbox_test',
    countries: SANDBOX_COUNTRIES
  };
}

// ---------------------------------------------------------------------------
// Catalog Sync (product/list + options + questionList, filtered by countryCodes)
// ---------------------------------------------------------------------------
export async function fetchGlobalTixCatalog(
  requestedMode: SupplierApiMode,
  b2cMarkupPercent: number,
  roundingStepMyr: 1 | 5 = 1,
  countryCodes: string[] = ['MY']
): Promise<{
  ok: boolean;
  mode: SupplierApiMode;
  tickets: Ticket[];
  syncedCountries: string[];
  syncedAt: string;
  syncLogId?: string;
  durationMs?: number;
  warning?: string;
}> {
  const startedMs = Date.now();
  const syncedAt = new Date().toISOString();
  const env = getGlobalTixEnvStatus();
  const cleanCountries = Array.from(
    new Set(
      (Array.isArray(countryCodes) ? countryCodes : ['MY'])
        .map((c) => String(c || '').trim().toUpperCase())
        .filter((c) => /^[A-Z]{2}$/.test(c))
    )
  );
  const effectiveCountries = cleanCountries.length > 0 ? cleanCountries : ['MY'];

  const roundRate = (net: number) => {
    const raw = net * (1 + Math.max(0, b2cMarkupPercent) / 100);
    return roundingStepMyr === 5
      ? Math.max(1, Math.ceil(raw / 5) * 5)
      : Math.max(1, Math.round(raw));
  };

  if (requestedMode === 'live_production') {
    const baseUrl = validateGlobalTixBaseUrl(process.env.GLOBALTIX_API_BASE_URL || '');
    if (!env.liveReady || !baseUrl) {
      const durationMs = Date.now() - startedMs;
      const errMsg =
        'Live Production catalog sync blocked: missing valid GLOBALTIX_API_BASE_URL (https://*.globaltix.com) or GlobalTix API Connect credentials in server secrets.';
      const log = recordGlobalTixCatalogError({
        mode: 'live_production',
        countryCodes: effectiveCountries,
        endpoint: '/product/list',
        httpStatus: 401,
        durationMs,
        errorMessage: errMsg
      });
      return {
        ok: false,
        mode: 'live_production',
        tickets: [],
        syncedCountries: effectiveCountries,
        syncedAt,
        syncLogId: log.id,
        durationMs,
        warning: errMsg
      };
    }

    try {
      const allMapped: Ticket[] = [];
      let lastHttpErrorStatus: number | undefined;
      const countryErrors: string[] = [];

      for (const countryCode of effectiveCountries.slice(0, 6)) {
        const endpointPath = `/product/list?countryId=${encodeURIComponent(countryCode)}&page=1`;
        const res = await globalTixAuthenticatedFetch(
          baseUrl,
          endpointPath,
          { method: 'GET' },
          12000
        );
        if (!res.ok) {
          lastHttpErrorStatus = res.status;
          countryErrors.push(`${countryCode}: HTTP ${res.status}`);
          recordGlobalTixCatalogError({
            mode: 'live_production',
            countryCodes: [countryCode],
            endpoint: endpointPath,
            httpStatus: res.status,
            durationMs: Date.now() - startedMs,
            errorMessage: `GlobalTix catalog endpoint returned HTTP ${res.status} for country ${countryCode}.`
          });
          continue;
        }
        const payload: any = await res.json().catch(() => ({}));
        const rawList: any[] = Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload?.products)
          ? payload.products
          : [];
        for (let idx = 0; idx < Math.min(rawList.length, 30); idx++) {
          const item = rawList[idx];
          const prodId = String(item.id || item.productId || `GTX-LIVE-${countryCode}-${idx + 1}`);
          const netMyr = Math.max(1, Number(item.fromPrice || item.netPrice || item.price || 80));
          const sellMyr = roundRate(netMyr);
          const productQuestions = mapLiveQuestionList(item.questionList || item.questions);
          const isCancellable = Boolean(item.isCancellable ?? item.cancellable ?? false);
          const redemptionMethod: 'DIRECT_QR' | 'PDF_VOUCHER' =
            String(item.redemptionMethod || '').toUpperCase().includes('PDF')
              ? 'PDF_VOUCHER'
              : 'DIRECT_QR';

          const rawOptions = Array.isArray(item.options || item.ticketTypes)
            ? item.options || item.ticketTypes
            : [];
          const opts =
            rawOptions.length > 0
              ? rawOptions.map((opt: any, oIdx: number) => {
                  const optNet = Math.max(1, Number(opt.netPrice || opt.price || netMyr));
                  return {
                    name: String(opt.name || opt.title || `Option ${oIdx + 1}`),
                    price: roundRate(optNet),
                    description: String(opt.description || 'Instant GlobalTix e-ticket'),
                    supplierOptionId: String(opt.optionId || opt.id || `OPT-${prodId}-${oIdx}`),
                    supplierTicketTypeId: String(opt.ticketTypeId || opt.id || `TT-${prodId}-${oIdx}`),
                    wholesaleNetMyr: optNet,
                    isCancellable: Boolean(opt.isCancellable ?? isCancellable),
                    redemptionMethod,
                    questionList: mapLiveQuestionList(opt.questionList || opt.questions) || productQuestions
                  };
                })
              : [
                  {
                    name: 'Standard Admission',
                    price: sellMyr,
                    description: 'Direct GlobalTix e-ticket',
                    supplierOptionId: `OPT-${prodId}-0`,
                    supplierTicketTypeId: `TT-${prodId}-0`,
                    wholesaleNetMyr: netMyr,
                    isCancellable,
                    redemptionMethod,
                    questionList: productQuestions
                  }
                ];

          allMapped.push({
            id: `tk-gtx-${prodId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
            name: String(item.name || item.title || 'Attraction Pass'),
            category: String(item.category || 'Attractions'),
            location: String(item.city || item.location || countryCode),
            image: 'petronas',
            rating: 4.8,
            reviews: 120,
            price: sellMyr,
            originalPrice: Math.round(sellMyr * 1.15),
            info: 'Official GlobalTix E-Ticket',
            addInfo: String(item.operatingHours || 'Live date & slot confirmation'),
            timings: String(item.operatingHours || 'Daily 09:00 AM – 06:00 PM'),
            instructions: String(
              item.redemptionInfo || 'Scan your GlobalTix QR voucher at the attraction entrance.'
            ),
            termsAndConditions: String(
              item.termsAndConditions ||
                (isCancellable
                  ? 'Cancellable via GlobalTix before redemption.'
                  : 'Strict no-cancellation once issued via GlobalTix.')
            ),
            ticketCategories: opts,
            instantVoucher: true,
            requiresAvailabilityCheck: false,
            supplierProvider: 'globaltix',
            supplierProductId: prodId,
            supplierOptionId: opts[0]?.supplierOptionId,
            supplierTicketTypeId: opts[0]?.supplierTicketTypeId,
            supplierCountryCode: countryCode,
            wholesaleNetMyr: netMyr,
            supplierCurrency: 'MYR',
            dynamicPricingEnabled: Boolean(item.isDynamicPricing),
            instantApiFulfillment: true,
            isCancellable,
            redemptionMethod,
            questionList: productQuestions,
            lastSyncedAt: syncedAt,
            supplierPublished: true
          });
        }
      }

      const durationMs = Date.now() - startedMs;
      if (allMapped.length > 0) {
        const log = pushCatalogSyncLog({
          timestamp: syncedAt,
          mode: 'live_production',
          status: 'SUCCESS',
          endpoint: '/product/list',
          countryCodes: effectiveCountries,
          importedCount: 0,
          updatedCount: allMapped.length,
          totalReturned: allMapped.length,
          durationMs,
          httpStatus: 200
        });
        return {
          ok: true,
          mode: 'live_production',
          tickets: allMapped,
          syncedCountries: effectiveCountries,
          syncedAt,
          syncLogId: log.id,
          durationMs,
          warning:
            countryErrors.length > 0
              ? `Partial sync completed; errors on ${countryErrors.join(', ')}`
              : undefined
        };
      }

      const warningMsg =
        countryErrors.length > 0
          ? `GlobalTix /product/list failed (${countryErrors.join(', ')}).`
          : `No GlobalTix products returned for ${effectiveCountries.join(', ')}. Verify account product assignments.`;
      const log = recordGlobalTixCatalogError({
        mode: 'live_production',
        countryCodes: effectiveCountries,
        endpoint: '/product/list',
        httpStatus: lastHttpErrorStatus || 204,
        durationMs,
        errorMessage: warningMsg
      });
      return {
        ok: false,
        mode: 'live_production',
        tickets: [],
        syncedCountries: effectiveCountries,
        syncedAt,
        syncLogId: log.id,
        durationMs,
        warning: warningMsg
      };
    } catch (err: any) {
      const durationMs = Date.now() - startedMs;
      const errMsg = `Live GlobalTix catalog fetch failed: ${err?.message || 'Request timeout'}`;
      const log = recordGlobalTixCatalogError({
        mode: 'live_production',
        countryCodes: effectiveCountries,
        endpoint: '/product/list',
        httpStatus: 502,
        durationMs,
        errorMessage: errMsg
      });
      return {
        ok: false,
        mode: 'live_production',
        tickets: [],
        syncedCountries: effectiveCountries,
        syncedAt,
        syncLogId: log.id,
        durationMs,
        warning: errMsg
      };
    }
  }

  // Sandbox Test Mode catalog filtered by selected countries (Malaysia MY default)
  const filteredSeeds = SANDBOX_GLOBALTIX_CATALOG.filter((seed) =>
    effectiveCountries.includes(seed.countryCode)
  );

  const sandboxTickets: Ticket[] = filteredSeeds.map((seed) => {
    const sellPrice = roundRate(seed.wholesaleNetMyr);
    return {
      id: seed.id,
      name: seed.name,
      category: seed.category,
      location: seed.location,
      image: seed.image,
      rating: seed.rating,
      reviews: seed.reviews,
      price: sellPrice,
      originalPrice: Math.round(sellPrice * 1.16),
      info: seed.info,
      addInfo: seed.addInfo,
      timings: seed.timings,
      instructions: seed.instructions,
      termsAndConditions: seed.termsAndConditions,
      featured: seed.featured,
      trending: seed.trending,
      instantVoucher: true,
      requiresAvailabilityCheck: false,
      ticketCategories: seed.options.map((o) => ({
        name: o.name,
        description: o.description,
        price: roundRate(o.wholesaleNetMyr),
        supplierOptionId: o.supplierOptionId,
        supplierTicketTypeId: o.supplierTicketTypeId,
        wholesaleNetMyr: o.wholesaleNetMyr,
        isCancellable: o.isCancellable ?? seed.isCancellable,
        redemptionMethod: o.redemptionMethod ?? seed.redemptionMethod,
        questionList: o.questionList ?? seed.questionList
      })),
      supplierProvider: 'globaltix',
      supplierProductId: seed.supplierProductId,
      supplierOptionId: seed.options[0]?.supplierOptionId,
      supplierTicketTypeId: seed.options[0]?.supplierTicketTypeId,
      supplierCountryCode: seed.countryCode,
      wholesaleNetMyr: seed.wholesaleNetMyr,
      supplierCurrency: 'MYR',
      dynamicPricingEnabled: seed.dynamicPricingEnabled,
      instantApiFulfillment: true,
      isCancellable: seed.isCancellable,
      redemptionMethod: seed.redemptionMethod,
      questionList: seed.questionList,
      lastSyncedAt: syncedAt,
      supplierPublished: true
    };
  });

  const durationMs = Math.max(14, Date.now() - startedMs);
  const log = pushCatalogSyncLog({
    timestamp: syncedAt,
    mode: 'sandbox_test',
    status: 'SUCCESS',
    endpoint: '/product/list (sandbox)',
    countryCodes: effectiveCountries,
    importedCount: 0,
    updatedCount: sandboxTickets.length,
    totalReturned: sandboxTickets.length,
    durationMs,
    httpStatus: 200
  });

  return {
    ok: true,
    mode: 'sandbox_test',
    tickets: sandboxTickets,
    syncedCountries: effectiveCountries,
    syncedAt,
    syncLogId: log.id,
    durationMs
  };
}

// ---------------------------------------------------------------------------
// Live Event Availability (ticketType/checkEventAvailability)
// ---------------------------------------------------------------------------
export async function checkGlobalTixAvailability(params: {
  mode: SupplierApiMode;
  supplierProductId: string;
  supplierTicketTypeId?: string;
  travelDate: string;
  quantity: number;
  fallbackNetMyr: number;
}): Promise<GlobalTixAvailabilityResult> {
  const checkedAt = new Date().toISOString();
  const safeQty = Math.max(1, Math.min(50, Math.floor(Number(params.quantity) || 1)));
  const ticketTypeId = params.supplierTicketTypeId || `TT-${params.supplierProductId}`;
  const env = getGlobalTixEnvStatus();

  if (params.mode === 'live_production' && env.liveReady) {
    const baseUrl = validateGlobalTixBaseUrl(process.env.GLOBALTIX_API_BASE_URL || '');
    if (baseUrl) {
      try {
        const query = `?ticketTypeId=${encodeURIComponent(ticketTypeId)}&fromDate=${encodeURIComponent(
          params.travelDate
        )}&toDate=${encodeURIComponent(params.travelDate)}`;
        const res = await globalTixAuthenticatedFetch(
          baseUrl,
          `/ticketType/checkEventAvailability${query}`,
          { method: 'GET' },
          9000
        );
        if (res.ok) {
          const data: any = await res.json().catch(() => ({}));
          const rawSlots: any[] = Array.isArray(data?.data)
            ? data.data
            : Array.isArray(data?.data?.slots)
            ? data.data.slots
            : Array.isArray(data?.slots)
            ? data.slots
            : [];
          const liveNet =
            Number(
              rawSlots[0]?.netPrice ||
                rawSlots[0]?.price ||
                data?.data?.netPrice ||
                data?.netPrice ||
                params.fallbackNetMyr
            ) || params.fallbackNetMyr;
          const slots: GlobalTixAvailabilitySlot[] =
            rawSlots.length > 0
              ? rawSlots.map((s: any) => {
                  const remaining = Math.max(
                    0,
                    Number(s.available ?? s.remaining ?? s.spotsLeft ?? 10)
                  );
                  return {
                    timeSlot: String(s.time || s.timeSlot || s.startTime || 'Open Entry'),
                    available: remaining >= safeQty,
                    spotsLeft: remaining,
                    wholesaleNetMyr: Number(s.netPrice || s.price || liveNet) || liveNet
                  };
                })
              : [
                  {
                    timeSlot: 'Open Entry Window',
                    available: Boolean(data?.available !== false),
                    spotsLeft: 25,
                    wholesaleNetMyr: liveNet
                  }
                ];
          const anyAvailable = slots.some((s) => s.available);
          return {
            ok: true,
            mode: 'live_production',
            supplierProductId: params.supplierProductId,
            supplierTicketTypeId: ticketTypeId,
            travelDate: params.travelDate,
            available: anyAvailable,
            currency: 'MYR',
            wholesaleNetMyr: liveNet,
            dynamicPricingApplied: liveNet !== params.fallbackNetMyr,
            rateNote: anyAvailable
              ? 'Live GlobalTix checkEventAvailability & rate verified.'
              : 'No remaining GlobalTix slots for this date.',
            slots,
            checkedAt
          };
        }
      } catch {
        return {
          ok: false,
          mode: 'live_production',
          supplierProductId: params.supplierProductId,
          supplierTicketTypeId: ticketTypeId,
          travelDate: params.travelDate,
          available: false,
          currency: 'MYR',
          wholesaleNetMyr: params.fallbackNetMyr,
          dynamicPricingApplied: false,
          rateNote:
            'Unable to reach GlobalTix checkEventAvailability API right now. Please retry.',
          slots: [],
          checkedAt
        };
      }
    }
  }

  // Deterministic Sandbox CEA Simulator
  const seed = SANDBOX_GLOBALTIX_CATALOG.find(
    (s) => s.supplierProductId === params.supplierProductId
  );
  const matchingOption = seed?.options.find(
    (o) => o.supplierTicketTypeId === params.supplierTicketTypeId
  );
  const baseNet =
    matchingOption?.wholesaleNetMyr ||
    seed?.wholesaleNetMyr ||
    Math.max(10, Number(params.fallbackNetMyr) || 80);

  const parsedDate = new Date(`${params.travelDate}T00:00:00Z`);
  const dayOfWeek = Number.isNaN(parsedDate.getTime()) ? 3 : parsedDate.getUTCDay();

  // Attraction maintenance closures: Petronas & Safari World closed Mondays (1), Sunway closed Tuesdays (2)
  if (
    (params.supplierProductId === 'GTX-MY-1001' || params.supplierProductId === 'GTX-TH-3001') &&
    dayOfWeek === 1
  ) {
    return {
      ok: true,
      mode: 'sandbox_test',
      supplierProductId: params.supplierProductId,
      supplierTicketTypeId: ticketTypeId,
      travelDate: params.travelDate,
      available: false,
      currency: 'MYR',
      wholesaleNetMyr: baseNet,
      dynamicPricingApplied: false,
      rateNote: 'This attraction is closed on Mondays. Select Tuesday–Sunday for instant slots.',
      slots: [],
      checkedAt
    };
  }
  if (params.supplierProductId === 'GTX-MY-1003' && dayOfWeek === 2) {
    return {
      ok: true,
      mode: 'sandbox_test',
      supplierProductId: params.supplierProductId,
      supplierTicketTypeId: ticketTypeId,
      travelDate: params.travelDate,
      available: false,
      currency: 'MYR',
      wholesaleNetMyr: baseNet,
      dynamicPricingApplied: false,
      rateNote: 'Sunway Lagoon is closed on Tuesdays for maintenance. Choose Wednesday–Monday.',
      slots: [],
      checkedAt
    };
  }

  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const dynamicEnabled = seed ? seed.dynamicPricingEnabled : true;
  const dynamicNet = dynamicEnabled && isWeekend ? Math.round(baseNet * 1.08) : baseNet;

  const hashNum = crypto
    .createHash('sha256')
    .update(`${params.supplierProductId}:${ticketTypeId}:${params.travelDate}`)
    .digest()[0];

  const isTimedEntry =
    params.supplierProductId === 'GTX-MY-1001' ||
    params.supplierTicketTypeId?.includes('SUNSET');

  const slotTemplates = isTimedEntry
    ? [
        { label: '09:30 AM Entry', extra: 0, capBase: 14 },
        { label: '11:30 AM Entry', extra: 0, capBase: 10 },
        { label: '02:30 PM Entry', extra: 0, capBase: 16 },
        { label: '05:30 PM Sunset Slot', extra: 12, capBase: 6 }
      ]
    : [
        { label: 'Morning Entry (09:30 AM – 12:30 PM)', extra: 0, capBase: 32 },
        { label: 'Afternoon Entry (12:30 PM – 04:30 PM)', extra: 0, capBase: 28 },
        { label: 'Full-Day Flexible Entry', extra: 0, capBase: 40 }
      ];

  const slots: GlobalTixAvailabilitySlot[] = slotTemplates.map((tpl, idx) => {
    const remaining = Math.max(0, tpl.capBase - ((hashNum + idx * 7) % 9));
    const slotNet = dynamicNet + tpl.extra;
    return {
      timeSlot: tpl.label,
      available: remaining >= safeQty,
      spotsLeft: remaining,
      wholesaleNetMyr: slotNet,
      dynamicRateLabel:
        tpl.extra > 0
          ? 'Peak Sunset Rate'
          : dynamicEnabled && isWeekend
          ? 'Weekend Rate'
          : 'Standard Rate'
    };
  });

  const anyAvailable = slots.some((s) => s.available);
  return {
    ok: true,
    mode: 'sandbox_test',
    supplierProductId: params.supplierProductId,
    supplierTicketTypeId: ticketTypeId,
    travelDate: params.travelDate,
    available: anyAvailable,
    currency: 'MYR',
    wholesaleNetMyr: dynamicNet,
    dynamicPricingApplied: dynamicEnabled && isWeekend,
    rateNote: anyAvailable
      ? dynamicEnabled && isWeekend
        ? 'Live weekend dynamic rate confirmed · Instant GlobalTix e-ticket ready.'
        : 'Live GlobalTix availability confirmed · Instant e-ticket ready.'
      : `Not enough seats left for ${safeQty} guests on ${params.travelDate}.`,
    slots,
    checkedAt
  };
}

// ---------------------------------------------------------------------------
// 2-Step Booking Reserve -> Confirm (with Automatic Release Rollback)
// Executed right after Stripe payment settles
// ---------------------------------------------------------------------------
function recordSandboxWalletEntry(entry: Omit<GlobalTixWalletLedgerEntry, 'id' | 'timestamp'>) {
  sandboxWalletLedger.unshift({
    id: `WLT-${Date.now().toString(36).toUpperCase()}`,
    timestamp: new Date().toISOString(),
    ...entry
  });
  if (sandboxWalletLedger.length > 30) {
    sandboxWalletLedger.length = 30;
  }
}

export async function createGlobalTixBooking(params: {
  mode: SupplierApiMode;
  bookingId: string;
  supplierProductId: string;
  supplierTicketTypeId?: string;
  travelDate: string;
  timeSlot?: string;
  quantity: number;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  netUnitMyr: number;
  questionAnswers?: SupplierQuestionAnswer[];
  forceRetry?: boolean;
  simulateFailure?: boolean;
  simulateAsyncTicket?: boolean;
}): Promise<GlobalTixBookingResult> {
  const existing = issuedBookingsById.get(params.bookingId);
  if (
    existing &&
    existing.ok &&
    existing.fulfillmentStatus !== 'CANCELLED' &&
    !params.forceRetry
  ) {
    return { ...existing, idempotentHit: true };
  }

  const safeQty = Math.max(1, Math.min(50, Math.floor(Number(params.quantity) || 1)));
  const ticketTypeId = params.supplierTicketTypeId || `TT-${params.supplierProductId}`;
  const wholesaleNetTotalMyr = Math.max(0, Math.round((Number(params.netUnitMyr) || 0) * safeQty));
  const cleanAnswers: SupplierQuestionAnswer[] = Array.isArray(params.questionAnswers)
    ? params.questionAnswers
        .slice(0, 15)
        .map((a) => ({
          questionId: String(a?.questionId || '').trim().slice(0, 80),
          question: String(a?.question || '').trim().slice(0, 160),
          answer: String(a?.answer || '').trim().slice(0, 300)
        }))
        .filter((a) => a.questionId && a.answer)
    : [];
  const env = getGlobalTixEnvStatus();

  if (params.simulateFailure) {
    return {
      ok: false,
      mode: params.mode,
      fulfillmentStatus: 'OPS_FALLBACK_REQUIRED',
      wholesaleNetTotalMyr,
      error:
        'Simulated GlobalTix gateway timeout during booking/reserve (Ops Fallback test). Customer payment is safe — retry in Admin Supplier Hub.'
    };
  }

  if (params.mode === 'live_production') {
    if (!env.liveReady) {
      return {
        ok: false,
        mode: 'live_production',
        fulfillmentStatus: 'OPS_FALLBACK_REQUIRED',
        wholesaleNetTotalMyr,
        error:
          'GlobalTix Live credentials are not configured on the server. Ops Desk must configure secrets or attach a manual ticket.'
      };
    }

    const baseUrl = validateGlobalTixBaseUrl(process.env.GLOBALTIX_API_BASE_URL || '');
    if (!baseUrl) {
      return {
        ok: false,
        mode: 'live_production',
        fulfillmentStatus: 'OPS_FALLBACK_REQUIRED',
        wholesaleNetTotalMyr,
        error: 'Invalid GLOBALTIX_API_BASE_URL configuration.'
      };
    }

    let reservationRef = '';
    try {
      // Step 1: POST /booking/reserve (deducts GT Wallet credit)
      const reservePayload = {
        alternateEmail: params.customerEmail || '',
        customerName: params.customerName || 'Guest',
        email: params.customerEmail || '',
        mobileNumber: params.customerPhone || '',
        paymentMethod: 'CREDIT',
        partnerReference: params.bookingId,
        ticketTypes: [
          {
            id: ticketTypeId,
            quantity: safeQty,
            visitDate: params.travelDate,
            eventTime: params.timeSlot || undefined,
            questionList: cleanAnswers.map((a) => ({
              id: a.questionId,
              answer: a.answer
            }))
          }
        ]
      };

      const reserveRes = await globalTixAuthenticatedFetch(
        baseUrl,
        '/booking/reserve',
        {
          method: 'POST',
          body: JSON.stringify(reservePayload)
        },
        12000
      );
      const reserveData: any = await reserveRes.json().catch(() => ({}));
      if (!reserveRes.ok || reserveData?.success === false) {
        return {
          ok: false,
          mode: 'live_production',
          fulfillmentStatus: 'OPS_FALLBACK_REQUIRED',
          wholesaleNetTotalMyr,
          error:
            reserveData?.error?.message ||
            reserveData?.message ||
            `GlobalTix booking/reserve failed (HTTP ${reserveRes.status})`
        };
      }

      reservationRef = String(
        reserveData?.data?.referenceNumber ||
          reserveData?.referenceNumber ||
          reserveData?.data?.reservationId ||
          ''
      ).trim();

      if (!reservationRef) {
        return {
          ok: false,
          mode: 'live_production',
          fulfillmentStatus: 'OPS_FALLBACK_REQUIRED',
          wholesaleNetTotalMyr,
          error: 'GlobalTix booking/reserve succeeded without returning a referenceNumber.'
        };
      }

      // Step 2: POST /booking/confirm (finalizes transaction immediately after Stripe payment)
      const confirmRes = await globalTixAuthenticatedFetch(
        baseUrl,
        '/booking/confirm',
        {
          method: 'POST',
          body: JSON.stringify({
            referenceNumber: reservationRef,
            partnerReference: params.bookingId
          })
        },
        12000
      );
      const confirmData: any = await confirmRes.json().catch(() => ({}));

      if (!confirmRes.ok || confirmData?.success === false) {
        // Automatic rollback via booking/release so GT Wallet credit is immediately refunded
        await globalTixAuthenticatedFetch(
          baseUrl,
          '/booking/release',
          {
            method: 'POST',
            body: JSON.stringify({ referenceNumber: reservationRef })
          },
          8000
        ).catch(() => {});

        return {
          ok: false,
          mode: 'live_production',
          fulfillmentStatus: 'OPS_FALLBACK_REQUIRED',
          wholesaleNetTotalMyr,
          error: `GlobalTix booking/confirm failed (${
            confirmData?.error?.message || confirmData?.message || `HTTP ${confirmRes.status}`
          }). Reservation ${reservationRef} was automatically released to protect GT Wallet credit.`
        };
      }

      const payloadData = confirmData?.data || confirmData || {};
      const finalRef = String(payloadData.referenceNumber || reservationRef);
      const voucherCode = String(
        payloadData.voucherCode || payloadData.eTicketCode || finalRef
      );
      const safePdfUrl = sanitizeSafeTicketPdfUrl(
        payloadData.ticketPdfUrl || payloadData.eTicketUrl || payloadData.voucherUrl
      );
      const rawStatus = String(payloadData.status || '').toUpperCase();
      const isProcessing =
        rawStatus.includes('PROCESS') || rawStatus.includes('PENDING') || (!safePdfUrl && !payloadData.qrCode);

      const result: GlobalTixBookingResult = {
        ok: true,
        mode: 'live_production',
        fulfillmentStatus: isProcessing ? 'PROCESSING_TICKET' : 'ISSUED',
        supplierBookingRef: finalRef,
        supplierReferenceNumber: finalRef,
        supplierReservationId: reservationRef,
        supplierVoucherCode: voucherCode,
        supplierVoucherUrl: safePdfUrl,
        supplierTicketPdfUrl: safePdfUrl,
        supplierQrData: String(payloadData.qrCode || voucherCode),
        supplierRedemptionInfo:
          payloadData.redemptionInfo ||
          'Present this GlobalTix Official E-Ticket at the attraction entrance.',
        supplierCancellable: Boolean(payloadData.isCancellable ?? false),
        wholesaleNetTotalMyr,
        fulfilledAt: new Date().toISOString()
      };
      issuedBookingsById.set(params.bookingId, result);
      return result;
    } catch (err: any) {
      if (reservationRef) {
        await globalTixAuthenticatedFetch(
          baseUrl,
          '/booking/release',
          {
            method: 'POST',
            body: JSON.stringify({ referenceNumber: reservationRef })
          },
          6000
        ).catch(() => {});
      }
      return {
        ok: false,
        mode: 'live_production',
        fulfillmentStatus: 'OPS_FALLBACK_REQUIRED',
        wholesaleNetTotalMyr,
        error: `GlobalTix reserve/confirm request failed: ${err?.message || 'Timeout'}`
      };
    }
  }

  // Sandbox Test Mode: 2-step Reserve (deduct GT Wallet) -> Confirm
  if (sandboxWalletBalanceMyr < wholesaleNetTotalMyr) {
    return {
      ok: false,
      mode: 'sandbox_test',
      fulfillmentStatus: 'OPS_FALLBACK_REQUIRED',
      wholesaleNetTotalMyr,
      walletBalanceAfterMyr: sandboxWalletBalanceMyr,
      error: `Insufficient GlobalTix Sandbox GT Wallet balance (RM ${sandboxWalletBalanceMyr.toFixed(
        2
      )} available, RM ${wholesaleNetTotalMyr.toFixed(2)} required). Top up wallet or resolve via Ops Desk.`
    };
  }

  const shortHash = crypto
    .createHash('sha256')
    .update(`${params.bookingId}:${params.supplierProductId}:${params.travelDate}`)
    .digest('hex')
    .slice(0, 6)
    .toUpperCase();

  const cleanSuffix = params.bookingId.replace(/[^A-Z0-9]/gi, '').slice(-4).toUpperCase();
  const supplierReferenceNumber = `GTREF-${shortHash}-${cleanSuffix}`;
  const supplierReservationId = `RSV-${shortHash}`;
  const supplierBookingRef = `GTX-${shortHash}-${cleanSuffix}`;
  const supplierVoucherCode = `EV-${params.supplierProductId.replace(/^GTX-/, '')}-${shortHash}`;

  const seed = SANDBOX_GLOBALTIX_CATALOG.find(
    (s) => s.supplierProductId === params.supplierProductId
  );
  const matchingOpt = seed?.options.find(
    (o) => o.supplierTicketTypeId === params.supplierTicketTypeId
  );
  const isCancellable = matchingOpt?.isCancellable ?? seed?.isCancellable ?? true;

  // Deduct Sandbox GT Wallet credit (only if not already deducted for this booking)
  if (!existing || existing.fulfillmentStatus === 'CANCELLED') {
    sandboxWalletBalanceMyr = Math.max(0, sandboxWalletBalanceMyr - wholesaleNetTotalMyr);
    recordSandboxWalletEntry({
      type: 'DEBIT_RESERVE',
      amountMyr: -wholesaleNetTotalMyr,
      balanceAfterMyr: sandboxWalletBalanceMyr,
      bookingId: params.bookingId,
      referenceNumber: supplierReferenceNumber,
      note: `Reserve + Confirm (${params.supplierProductId} × ${safeQty} pax)`
    });
  }

  const pdfUrl = `/api/suppliers/ticket-pdf/${encodeURIComponent(params.bookingId)}`;
  const issuedAt = new Date().toISOString();
  const isAsyncPending = Boolean(params.simulateAsyncTicket);

  const result: GlobalTixBookingResult = {
    ok: true,
    mode: 'sandbox_test',
    fulfillmentStatus: isAsyncPending ? 'PROCESSING_TICKET' : 'ISSUED',
    supplierBookingRef,
    supplierReferenceNumber,
    supplierReservationId,
    supplierVoucherCode,
    supplierVoucherUrl: isAsyncPending ? undefined : pdfUrl,
    supplierTicketPdfUrl: isAsyncPending ? undefined : pdfUrl,
    supplierQrData: `GLOBALTIX|${supplierReferenceNumber}|${supplierVoucherCode}|${params.travelDate}|PAX:${safeQty}`,
    supplierRedemptionInfo:
      seed?.instructions ||
      'Scan this GlobalTix QR E-Ticket directly at the attraction turnstile on your selected date.',
    supplierCancellable: isCancellable,
    wholesaleNetTotalMyr,
    walletBalanceAfterMyr: sandboxWalletBalanceMyr,
    fulfilledAt: issuedAt
  };

  issuedBookingsById.set(params.bookingId, result);
  sandboxReceiptRecords.set(params.bookingId, {
    bookingId: params.bookingId,
    supplierProductId: params.supplierProductId,
    supplierTicketTypeId: ticketTypeId,
    productName: seed?.name || params.supplierProductId,
    location: seed?.location || 'Malaysia',
    travelDate: params.travelDate,
    timeSlot: params.timeSlot || 'Open Entry Window',
    quantity: safeQty,
    customerName: params.customerName,
    customerEmail: params.customerEmail,
    supplierReferenceNumber,
    supplierBookingRef,
    supplierVoucherCode,
    supplierQrData: result.supplierQrData || supplierVoucherCode,
    supplierRedemptionInfo: result.supplierRedemptionInfo || '',
    questionAnswers: cleanAnswers,
    fulfillmentStatus: result.fulfillmentStatus || 'ISSUED',
    isCancellable,
    issuedAt
  });

  return result;
}

// ---------------------------------------------------------------------------
// Booking Details Lookup (booking/details — async ticket PDF polling)
// ---------------------------------------------------------------------------
export async function getGlobalTixBookingDetails(params: {
  mode: SupplierApiMode;
  bookingId: string;
  referenceNumber?: string;
}): Promise<GlobalTixBookingResult> {
  const env = getGlobalTixEnvStatus();

  if (params.mode === 'live_production' && env.liveReady && params.referenceNumber) {
    const baseUrl = validateGlobalTixBaseUrl(process.env.GLOBALTIX_API_BASE_URL || '');
    if (baseUrl) {
      try {
        const res = await globalTixAuthenticatedFetch(
          baseUrl,
          `/booking/details?referenceNumber=${encodeURIComponent(params.referenceNumber)}`,
          { method: 'GET' },
          9000
        );
        const data: any = await res.json().catch(() => ({}));
        if (res.ok && data?.success !== false) {
          const payload = data?.data || data || {};
          const safePdf = sanitizeSafeTicketPdfUrl(
            payload.ticketPdfUrl || payload.eTicketUrl || payload.voucherUrl
          );
          const rawStatus = String(payload.status || '').toUpperCase();
          const fulfillmentStatus: SupplierFulfillmentStatus = rawStatus.includes('CANCEL')
            ? 'CANCELLED'
            : rawStatus.includes('PROCESS') || rawStatus.includes('PENDING')
            ? 'PROCESSING_TICKET'
            : 'ISSUED';
          const updated: GlobalTixBookingResult = {
            ...(issuedBookingsById.get(params.bookingId) || {}),
            ok: true,
            mode: 'live_production',
            fulfillmentStatus,
            supplierBookingRef: String(payload.referenceNumber || params.referenceNumber),
            supplierReferenceNumber: String(payload.referenceNumber || params.referenceNumber),
            supplierVoucherCode: String(
              payload.voucherCode || payload.eTicketCode || params.referenceNumber
            ),
            supplierVoucherUrl: safePdf,
            supplierTicketPdfUrl: safePdf,
            supplierQrData: String(payload.qrCode || payload.voucherCode || params.referenceNumber),
            supplierCancellable: Boolean(payload.isCancellable ?? false),
            fulfilledAt: payload.confirmedAt || new Date().toISOString()
          };
          issuedBookingsById.set(params.bookingId, updated);
          return updated;
        }
      } catch (err: any) {
        return {
          ok: false,
          mode: 'live_production',
          error: `GlobalTix booking/details lookup failed: ${err?.message || 'Timeout'}`
        };
      }
    }
  }

  // Sandbox lookup: if booking was PROCESSING_TICKET, auto-complete PDF delivery on refresh check
  const existing = issuedBookingsById.get(params.bookingId);
  if (existing) {
    if (existing.fulfillmentStatus === 'PROCESSING_TICKET') {
      const pdfUrl = `/api/suppliers/ticket-pdf/${encodeURIComponent(params.bookingId)}`;
      const upgraded: GlobalTixBookingResult = {
        ...existing,
        fulfillmentStatus: 'ISSUED',
        supplierVoucherUrl: pdfUrl,
        supplierTicketPdfUrl: pdfUrl,
        webhookUpdatedAt: new Date().toISOString()
      };
      issuedBookingsById.set(params.bookingId, upgraded);
      const receipt = sandboxReceiptRecords.get(params.bookingId);
      if (receipt) {
        receipt.fulfillmentStatus = 'ISSUED';
      }
      return upgraded;
    }
    return existing;
  }

  // Reconstruct deterministic Sandbox ticket details if server restarted after booking
  const fallbackRef =
    params.referenceNumber || `GTREF-${params.bookingId.replace(/[^A-Z0-9]/gi, '').slice(-6)}`;
  const pdfUrl = `/api/suppliers/ticket-pdf/${encodeURIComponent(params.bookingId)}`;
  return {
    ok: true,
    mode: 'sandbox_test',
    fulfillmentStatus: 'ISSUED',
    supplierBookingRef: fallbackRef,
    supplierReferenceNumber: fallbackRef,
    supplierVoucherCode: `EV-${fallbackRef.slice(-6)}`,
    supplierVoucherUrl: pdfUrl,
    supplierTicketPdfUrl: pdfUrl,
    supplierQrData: `GLOBALTIX|${fallbackRef}|${params.bookingId}`,
    fulfilledAt: new Date().toISOString()
  };
}

// ---------------------------------------------------------------------------
// Unified Cancellation Endpoint (transaction/cancel)
// ---------------------------------------------------------------------------
export async function cancelGlobalTixTransaction(params: {
  mode: SupplierApiMode;
  bookingId: string;
  referenceNumber: string;
  reason?: string;
  refundNetMyr?: number;
}): Promise<{
  ok: boolean;
  mode: SupplierApiMode;
  bookingId: string;
  referenceNumber: string;
  cancelledAt?: string;
  refundedToWalletMyr?: number;
  walletBalanceAfterMyr?: number;
  error?: string;
}> {
  const cleanReason = String(params.reason || 'Cancelled by GFK Ops Desk').trim().slice(0, 240);
  const env = getGlobalTixEnvStatus();

  if (params.mode === 'live_production') {
    if (!env.liveReady) {
      return {
        ok: false,
        mode: 'live_production',
        bookingId: params.bookingId,
        referenceNumber: params.referenceNumber,
        error: 'GlobalTix Live credentials are not configured.'
      };
    }
    const baseUrl = validateGlobalTixBaseUrl(process.env.GLOBALTIX_API_BASE_URL || '');
    if (!baseUrl) {
      return {
        ok: false,
        mode: 'live_production',
        bookingId: params.bookingId,
        referenceNumber: params.referenceNumber,
        error: 'Invalid GLOBALTIX_API_BASE_URL.'
      };
    }

    try {
      const res = await globalTixAuthenticatedFetch(
        baseUrl,
        '/transaction/cancel',
        {
          method: 'POST',
          body: JSON.stringify({
            referenceNumber: params.referenceNumber,
            reason: cleanReason
          })
        },
        10000
      );
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        return {
          ok: false,
          mode: 'live_production',
          bookingId: params.bookingId,
          referenceNumber: params.referenceNumber,
          error:
            data?.error?.message ||
            data?.message ||
            `GlobalTix transaction/cancel rejected (HTTP ${res.status})`
        };
      }
      const cancelledAt = new Date().toISOString();
      const existing = issuedBookingsById.get(params.bookingId);
      if (existing) {
        issuedBookingsById.set(params.bookingId, {
          ...existing,
          fulfillmentStatus: 'CANCELLED',
          cancelledAt,
          cancellationReason: cleanReason
        });
      }
      return {
        ok: true,
        mode: 'live_production',
        bookingId: params.bookingId,
        referenceNumber: params.referenceNumber,
        cancelledAt
      };
    } catch (err: any) {
      return {
        ok: false,
        mode: 'live_production',
        bookingId: params.bookingId,
        referenceNumber: params.referenceNumber,
        error: `GlobalTix cancellation request failed: ${err?.message || 'Timeout'}`
      };
    }
  }

  // Sandbox cancellation
  const existing = issuedBookingsById.get(params.bookingId);
  if (existing?.fulfillmentStatus === 'CANCELLED') {
    return {
      ok: true,
      mode: 'sandbox_test',
      bookingId: params.bookingId,
      referenceNumber: params.referenceNumber,
      cancelledAt: existing.cancelledAt || new Date().toISOString(),
      refundedToWalletMyr: 0,
      walletBalanceAfterMyr: sandboxWalletBalanceMyr
    };
  }

  if (existing && existing.supplierCancellable === false) {
    return {
      ok: false,
      mode: 'sandbox_test',
      bookingId: params.bookingId,
      referenceNumber: params.referenceNumber,
      error:
        'This GlobalTix ticket type is non-cancellable once issued (timed-entry / attraction policy).'
    };
  }

  const refundAmount = Math.max(
    0,
    Math.round(Number(existing?.wholesaleNetTotalMyr ?? params.refundNetMyr ?? 0))
  );
  const cancelledAt = new Date().toISOString();

  if (refundAmount > 0) {
    sandboxWalletBalanceMyr += refundAmount;
    recordSandboxWalletEntry({
      type: 'CREDIT_CANCEL_REFUND',
      amountMyr: refundAmount,
      balanceAfterMyr: sandboxWalletBalanceMyr,
      bookingId: params.bookingId,
      referenceNumber: params.referenceNumber,
      note: `transaction/cancel refund (${cleanReason})`
    });
  }

  if (existing) {
    issuedBookingsById.set(params.bookingId, {
      ...existing,
      fulfillmentStatus: 'CANCELLED',
      cancelledAt,
      cancellationReason: cleanReason,
      walletBalanceAfterMyr: sandboxWalletBalanceMyr
    });
  }
  const receipt = sandboxReceiptRecords.get(params.bookingId);
  if (receipt) {
    receipt.fulfillmentStatus = 'CANCELLED';
    receipt.cancelledAt = cancelledAt;
    receipt.cancellationReason = cleanReason;
  }

  return {
    ok: true,
    mode: 'sandbox_test',
    bookingId: params.bookingId,
    referenceNumber: params.referenceNumber,
    cancelledAt,
    refundedToWalletMyr: refundAmount,
    walletBalanceAfterMyr: sandboxWalletBalanceMyr
  };
}

// ---------------------------------------------------------------------------
// GT Wallet Balance Monitor
// ---------------------------------------------------------------------------
export async function getGlobalTixWalletBalance(
  requestedMode: SupplierApiMode
): Promise<GlobalTixWalletStatus> {
  const updatedAt = new Date().toISOString();
  const env = getGlobalTixEnvStatus();

  if (requestedMode === 'live_production' && env.liveReady) {
    const baseUrl = validateGlobalTixBaseUrl(process.env.GLOBALTIX_API_BASE_URL || '');
    if (baseUrl) {
      try {
        const res = await globalTixAuthenticatedFetch(
          baseUrl,
          '/credit/balance',
          { method: 'GET' },
          8000
        );
        if (res.ok) {
          const data: any = await res.json().catch(() => ({}));
          const rawBal = Number(
            data?.data?.balance ?? data?.data?.creditBalance ?? data?.balance ?? 0
          );
          return {
            ok: true,
            mode: 'live_production',
            currency: String(data?.data?.currency || 'MYR'),
            balanceMyr: Number.isFinite(rawBal) ? rawBal : 0,
            updatedAt,
            recentTransactions: []
          };
        }
      } catch {
        return {
          ok: false,
          mode: 'live_production',
          currency: 'MYR',
          balanceMyr: 0,
          updatedAt,
          recentTransactions: [],
          warning: 'Unable to fetch Live GT Wallet credit balance right now.'
        };
      }
    }
  }

  return {
    ok: true,
    mode: 'sandbox_test',
    currency: 'MYR',
    balanceMyr: sandboxWalletBalanceMyr,
    updatedAt,
    recentTransactions: sandboxWalletLedger.slice(0, 8)
  };
}

// ---------------------------------------------------------------------------
// Async Ticket PDF Webhook Verification & Event Log
// ---------------------------------------------------------------------------
function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const processedGlobalTixWebhookIds = new Map<string, number>();

function pruneProcessedWebhookIds() {
  const now = Date.now();
  for (const [key, exp] of processedGlobalTixWebhookIds.entries()) {
    if (exp <= now) processedGlobalTixWebhookIds.delete(key);
  }
}

export function processGlobalTixWebhook(params: {
  payload: Record<string, any>;
  providedSecret?: string;
  allowSandboxBypass?: boolean;
}): {
  ok: boolean;
  statusCode: number;
  log: GlobalTixWebhookEventLog;
  bookingResult?: GlobalTixBookingResult;
  error?: string;
} {
  const configuredSecret = (process.env.GLOBALTIX_WEBHOOK_SECRET || '').trim();
  const receivedAt = new Date().toISOString();

  // Fail closed: external webhooks MUST be authenticated with GLOBALTIX_WEBHOOK_SECRET
  if (!params.allowSandboxBypass) {
    if (!configuredSecret) {
      const rejectedLog: GlobalTixWebhookEventLog = {
        id: `WH-${Date.now().toString(36).toUpperCase()}`,
        receivedAt,
        eventType: String(params.payload?.eventType || 'UNKNOWN').slice(0, 60),
        mode: 'live_production',
        status: 'REJECTED',
        summary: 'Webhook rejected — GLOBALTIX_WEBHOOK_SECRET is not configured on the server.'
      };
      recentWebhookLogs.unshift(rejectedLog);
      if (recentWebhookLogs.length > 40) recentWebhookLogs.length = 40;
      return {
        ok: false,
        statusCode: 401,
        log: rejectedLog,
        error: 'GlobalTix webhook verification secret is not configured.'
      };
    }

    const incoming = String(params.providedSecret || '').trim();
    if (!incoming || !safeTimingEqual(incoming, configuredSecret)) {
      const rejectedLog: GlobalTixWebhookEventLog = {
        id: `WH-${Date.now().toString(36).toUpperCase()}`,
        receivedAt,
        eventType: String(params.payload?.eventType || 'UNKNOWN').slice(0, 60),
        mode: 'live_production',
        status: 'REJECTED',
        summary: 'Webhook rejected — invalid signature or secret header.'
      };
      recentWebhookLogs.unshift(rejectedLog);
      if (recentWebhookLogs.length > 40) recentWebhookLogs.length = 40;
      return {
        ok: false,
        statusCode: 401,
        log: rejectedLog,
        error: 'Invalid GlobalTix webhook signature'
      };
    }

    // Replay / duplicate event-ID protection (24h window)
    const eventId = String(params.payload?.eventId || params.payload?.id || '').trim().slice(0, 120);
    if (eventId) {
      pruneProcessedWebhookIds();
      if (processedGlobalTixWebhookIds.has(eventId)) {
        const dupLog: GlobalTixWebhookEventLog = {
          id: `WH-${Date.now().toString(36).toUpperCase()}`,
          receivedAt,
          eventType: String(params.payload?.eventType || 'DUPLICATE').slice(0, 60),
          mode: 'live_production',
          status: 'IGNORED',
          summary: `Duplicate webhook event ${eventId} ignored (replay protection).`
        };
        return {
          ok: true,
          statusCode: 200,
          log: dupLog
        };
      }
      processedGlobalTixWebhookIds.set(eventId, Date.now() + 24 * 60 * 60 * 1000);
    }
  }

  const bookingId = String(
    params.payload?.bookingId || params.payload?.partnerReference || ''
  )
    .trim()
    .slice(0, 120);
  const referenceNumber = String(
    params.payload?.referenceNumber || params.payload?.data?.referenceNumber || ''
  )
    .trim()
    .slice(0, 120);
  const eventType = String(
    params.payload?.eventType || params.payload?.event || 'TICKET_PDF_READY'
  )
    .trim()
    .slice(0, 60);

  // Locate matching booking by bookingId or referenceNumber
  let matchedBookingId = bookingId;
  let existing = matchedBookingId ? issuedBookingsById.get(matchedBookingId) : undefined;
  if (!existing && referenceNumber) {
    for (const [bId, rec] of issuedBookingsById.entries()) {
      if (
        rec.supplierReferenceNumber === referenceNumber ||
        rec.supplierBookingRef === referenceNumber
      ) {
        matchedBookingId = bId;
        existing = rec;
        break;
      }
    }
  }

  const candidatePdfUrl =
    sanitizeSafeTicketPdfUrl(
      params.payload?.ticketPdfUrl ||
        params.payload?.eTicketUrl ||
        params.payload?.data?.ticketPdfUrl
    ) ||
    (matchedBookingId ? `/api/suppliers/ticket-pdf/${encodeURIComponent(matchedBookingId)}` : undefined);

  const isCancelEvent = eventType.toUpperCase().includes('CANCEL');
  const mode: SupplierApiMode = params.allowSandboxBypass ? 'sandbox_test' : existing?.mode || 'sandbox_test';

  if (existing && matchedBookingId) {
    const updated: GlobalTixBookingResult = {
      ...existing,
      fulfillmentStatus: isCancelEvent ? 'CANCELLED' : 'ISSUED',
      supplierVoucherUrl: candidatePdfUrl || existing.supplierVoucherUrl,
      supplierTicketPdfUrl: candidatePdfUrl || existing.supplierTicketPdfUrl,
      webhookUpdatedAt: receivedAt,
      cancelledAt: isCancelEvent ? receivedAt : existing.cancelledAt
    };
    issuedBookingsById.set(matchedBookingId, updated);
    const receipt = sandboxReceiptRecords.get(matchedBookingId);
    if (receipt) {
      receipt.fulfillmentStatus = updated.fulfillmentStatus || 'ISSUED';
      if (isCancelEvent) receipt.cancelledAt = receivedAt;
    }

    const appliedLog: GlobalTixWebhookEventLog = {
      id: `WH-${Date.now().toString(36).toUpperCase()}`,
      receivedAt,
      eventType,
      mode,
      bookingId: matchedBookingId,
      referenceNumber: updated.supplierReferenceNumber || referenceNumber,
      status: 'APPLIED',
      summary: isCancelEvent
        ? `Booking ${matchedBookingId} marked CANCELLED via GlobalTix webhook.`
        : `Official GlobalTix Ticket PDF delivered for ${matchedBookingId}.`,
      ticketPdfUrl: updated.supplierTicketPdfUrl
    };
    recentWebhookLogs.unshift(appliedLog);
    if (recentWebhookLogs.length > 40) recentWebhookLogs.length = 40;
    return { ok: true, statusCode: 200, log: appliedLog, bookingResult: updated };
  }

  const ignoredLog: GlobalTixWebhookEventLog = {
    id: `WH-${Date.now().toString(36).toUpperCase()}`,
    receivedAt,
    eventType,
    mode,
    bookingId: bookingId || undefined,
    referenceNumber: referenceNumber || undefined,
    status: 'IGNORED',
    summary: `Webhook logged (${eventType}) — no matching in-memory booking found for ${
      bookingId || referenceNumber || 'unknown reference'
    }.`,
    ticketPdfUrl: candidatePdfUrl
  };
  recentWebhookLogs.unshift(ignoredLog);
  if (recentWebhookLogs.length > 40) recentWebhookLogs.length = 40;
  return { ok: true, statusCode: 200, log: ignoredLog };
}

export function getRecentGlobalTixWebhooks(): GlobalTixWebhookEventLog[] {
  return recentWebhookLogs.slice(0, 25);
}

export function getSandboxTicketReceiptData(bookingId: string): SandboxTicketReceiptRecord | null {
  return sandboxReceiptRecords.get(bookingId) || null;
}

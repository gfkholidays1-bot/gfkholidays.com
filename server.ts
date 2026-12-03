import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import nodemailer from 'nodemailer';
import { registerFxGeoRoutes } from './server/routes/fxGeo';
import { registerStripeRoutes } from './server/routes/stripe';
import { registerSupplierRoutes } from './server/routes/suppliers';
import { registerSeoRoutes } from './server/routes/seo';
import {
  registerCustomerAccessAndSupportRoutes,
  resolveAuthenticatedCustomer,
  verifyScopedToken
} from './server/routes/customerAccessAndSupport';
import { registerAiConciergeRoutes } from './server/routes/aiConcierge';
import {
  AdminSessionPayload,
  createRateLimiter,
  getAdminSession,
  hasAdminTabAccess,
  isAdminRequest,
  registerAdminAuthRoutes,
  requireAdminAuth,
  requireAdminTab,
  requireSuperAdmin,
  sanitizeSettingsForPublic
} from './server/lib/adminAuth';
import {
  getEffectiveRequestHost,
  registerCsrfRoutes,
  requireCsrfProtection
} from './server/lib/csrfProtection';
import {
  HoldBroadcastEvent,
  buildResourceKey,
  commitInventorySlot,
  registerInventoryHoldRoutes,
  rollbackInventoryCommit,
  runWithResourceLock,
  validateActiveHold
} from './server/lib/inventoryHolds';
import {
  computeAuthoritativeTripPricing,
  configurePricingLedgerDir,
  detectProductCategory,
  evaluateCouponRule,
  signBookingAccessToken
} from './server/lib/pricingAndCoupons';
import { buildApiRateLimiterMiddleware } from './server/lib/rateLimitMiddleware';
import {
  buildSecurityHeadersMiddleware,
  configureSecurityAuditDir,
  detectImageMagicBytes,
  detectVideoMagicBytes,
  getClientIp,
  isAllowedOrigin,
  logSecurityEvent,
  resolveConfinedPath,
  sanitizeEmailHtml,
  sanitizeErrorMessage
} from './server/lib/securityAudit';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, 'data');
const VIDEOS_DIR = path.join(DATA_DIR, 'videos');
const STORE_FILE = path.join(DATA_DIR, 'cms-store.json');
const SMTP_CONFIG_FILE = path.join(DATA_DIR, 'smtp-config.json');
const MAIL_LOGS_FILE = path.join(DATA_DIR, 'mail-logs.json');

const CONFIG_FILE = path.join(__dirname, 'firebase-applet-config.json');
function getServerFirebaseConfig(): { projectId: string; databaseId: string; apiKey: string } {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
    return {
      projectId: raw.projectId || 'gen-lang-client-0612324688',
      databaseId: raw.firestoreDatabaseId || 'ai-studio-gfkholidays-415b8c9f-ece5-42b3-82d6-fea966b26d79',
      apiKey: raw.apiKey || ''
    };
  } catch (_e) {
    return {
      projectId: 'gen-lang-client-0612324688',
      databaseId: 'ai-studio-gfkholidays-415b8c9f-ece5-42b3-82d6-fea966b26d79',
      apiKey: ''
    };
  }
}

function getFirestoreBaseUrl(): { baseUrl: string; apiKey: string } {
  const cfg = getServerFirebaseConfig();
  return {
    baseUrl: `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${encodeURIComponent(cfg.databaseId)}/documents`,
    apiKey: cfg.apiKey
  };
}

let serverReadQuotaResetAt = 0;

interface CollectionEntry {
  data: any[];
  updatedAt: number;
}

interface CmsStore {
  collections: Record<string, CollectionEntry>;
}

function parseFirestoreField(val: any): any {
  if (!val || typeof val !== 'object') return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue.values.map(parseFirestoreField)
      : [];
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = parseFirestoreField(v);
    }
    return out;
  }
  return null;
}

function parseFirestoreDoc(docObj: any): any {
  const fields = docObj?.fields || {};
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = parseFirestoreField(v);
  }
  if (!out.id && typeof docObj?.name === 'string') {
    const parts = docObj.name.split('/');
    out.id = parts[parts.length - 1];
  }
  return out;
}

async function fetchFirestoreDocOnServer(collectionName: string, docId: string): Promise<any | null> {
  const { baseUrl, apiKey } = getFirestoreBaseUrl();
  const docUrl = `${baseUrl}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const keyParam = apiKey ? `key=${encodeURIComponent(apiKey)}` : '';

  if (Date.now() >= serverReadQuotaResetAt) {
    try {
      const res = await fetch(`${docUrl}${keyParam ? `?${keyParam}` : ''}`);
      if (res.ok) {
        serverReadQuotaResetAt = 0;
        return await res.json();
      }
      if (res.status === 404) return null;
      if (res.status === 429) {
        serverReadQuotaResetAt = Date.now() + 60_000;
      }
    } catch (_e) {}
  }

  try {
    const patchRes = await fetch(
      `${docUrl}?updateMask.fieldPaths=_noop${keyParam ? `&${keyParam}` : ''}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: {} })
      }
    );
    if (patchRes.ok) {
      return await patchRes.json();
    }
  } catch (_e) {}
  return null;
}

function toFirestoreFieldValue(val: any): any {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreFieldValue(item))
      }
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        fields[k] = toFirestoreFieldValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function saveFirestoreDocOnServer(
  collectionName: string,
  docId: string,
  payload: Record<string, any>,
  firebaseIdToken?: string
): Promise<{ ok: boolean; error?: string }> {
  const { baseUrl, apiKey } = getFirestoreBaseUrl();
  const docUrl = `${baseUrl}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const keyParam = apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';

  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v !== undefined) {
      fields[k] = toFirestoreFieldValue(v);
    }
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const safeToken = String(firebaseIdToken || '').trim();
  if (safeToken && safeToken.length < 8192 && !/[\r\n]/.test(safeToken)) {
    headers.Authorization = `Bearer ${safeToken}`;
  }

  try {
    const res = await fetch(`${docUrl}${keyParam}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ fields })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { ok: false, error: `Firestore HTTP ${res.status}: ${errText.slice(0, 140)}` };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error writing Firestore document' };
  }
}

async function deleteFirestoreDocOnServer(
  collectionName: string,
  docId: string,
  firebaseIdToken?: string
): Promise<{ ok: boolean; error?: string }> {
  const { baseUrl, apiKey } = getFirestoreBaseUrl();
  const docUrl = `${baseUrl}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const keyParam = apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';

  const headers: Record<string, string> = {};
  const safeToken = String(firebaseIdToken || '').trim();
  if (safeToken && safeToken.length < 8192 && !/[\r\n]/.test(safeToken)) {
    headers.Authorization = `Bearer ${safeToken}`;
  }

  try {
    const res = await fetch(`${docUrl}${keyParam}`, {
      method: 'DELETE',
      headers
    });
    if (!res.ok && res.status !== 404) {
      const errText = await res.text().catch(() => '');
      return { ok: false, error: `Firestore DELETE HTTP ${res.status}: ${errText.slice(0, 140)}` };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error deleting Firestore document' };
  }
}

async function runQueryCollectionOnServer(collectionName: string, limit = 500): Promise<any[] | null> {
  const { baseUrl, apiKey } = getFirestoreBaseUrl();
  const keyParam = apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';
  try {
    const res = await fetch(`${baseUrl}:runQuery${keyParam}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionName }],
          limit
        }
      })
    });
    if (!res.ok) return null;
    const rows: any = await res.json();
    if (!Array.isArray(rows)) return null;
    return rows
      .map((r: any) => (r?.document ? parseFirestoreDoc(r.document) : null))
      .filter((d: any) => d && d.id && !String(d.id).startsWith('_sync_probe'));
  } catch (_e) {
    return null;
  }
}

function loadStoreFromDisk(): CmsStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.collections === 'object') {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[CMS Store] Failed to read store file, initializing empty store:', err);
  }
  return { collections: {} };
}

const PUBLIC_SEED_FILE = path.join(__dirname, 'public', 'cms-seed.json');
const PUBLIC_UPLOADS_DIR = path.join(__dirname, 'public', 'uploads');
const PRIVATE_SEED_COLLECTIONS = new Set(['agents', 'bookings', 'flight_inquiries', 'support_tickets', 'visa_applications']);
const CATALOG_DRAFTABLE_COLLECTIONS = new Set(['packages', 'tickets', 'hotels', 'transport']);
const PHOTOS_DIR = path.join(DATA_DIR, 'photos');
const PUBLIC_PHOTOS_DIR = path.join(PUBLIC_UPLOADS_DIR, 'photos');

function isCatalogItemPubliclyVisible(col: string, item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  if (!CATALOG_DRAFTABLE_COLLECTIONS.has(col)) return true;
  if (item.publishStatus === 'draft') return false;
  if (col === 'tickets' && item.supplierPublished === false) return false;
  return true;
}

function splitPosHashServer(rawUrl: string): { base: string; hash: string } {
  const match = rawUrl.match(/(#pos=\d{1,3}(?:\.\d+)?,\d{1,3}(?:\.\d+)?)$/i);
  if (!match || match.index === undefined) return { base: rawUrl, hash: '' };
  return { base: rawUrl.slice(0, match.index), hash: match[1] };
}

function slimSingleDataUrlToPhotoKeyOnServer(
  rawUrl: any,
  scope: string,
  serviceId: string,
  slotTag: string,
  firebaseWrites: Array<{ key: string; dataUrl: string; contentType: string; fileName: string; updatedAt: number }>
): { url: any; converted: boolean } {
  if (typeof rawUrl !== 'string') return { url: rawUrl, converted: false };
  const trimmed = rawUrl.trim();
  const { base, hash } = splitPosHashServer(trimmed);
  if (!base.startsWith('data:image/')) return { url: rawUrl, converted: false };

  const match = base.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) return { url: rawUrl, converted: false };

  let buffer: Buffer;
  try {
    buffer = Buffer.from(match[2], 'base64');
  } catch {
    return { url: rawUrl, converted: false };
  }
  if (buffer.length === 0 || buffer.length > 900 * 1024) {
    return { url: rawUrl, converted: false };
  }

  const detected = detectImageMagicBytes(buffer);
  if (!detected.valid || !detected.mime || !detected.ext) {
    return { url: rawUrl, converted: false };
  }

  const safeScope = scope.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'cms';
  const safeId = serviceId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'svc';
  const safeSlot = slotTag.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'img';
  const version = Date.now();
  const hashSuffix = crypto.createHash('sha1').update(buffer).digest('hex').slice(0, 8);
  const key = `${safeScope}_${safeId}_slim_${safeSlot}_${hashSuffix}`.slice(0, 78);
  const fileName = `${key}.${detected.ext}`;

  try {
    if (!fs.existsSync(PHOTOS_DIR)) fs.mkdirSync(PHOTOS_DIR, { recursive: true });
    const binPath = resolveConfinedPath(PHOTOS_DIR, `${key}.bin`);
    const metaPath = resolveConfinedPath(PHOTOS_DIR, `${key}.meta.json`);
    if (!fs.existsSync(binPath)) {
      fs.writeFileSync(binPath, buffer);
    }
    fs.writeFileSync(
      metaPath,
      JSON.stringify({ contentType: detected.mime, fileName, updatedAt: version }),
      'utf-8'
    );
    if (!fs.existsSync(PUBLIC_PHOTOS_DIR)) fs.mkdirSync(PUBLIC_PHOTOS_DIR, { recursive: true });
    fs.writeFileSync(resolveConfinedPath(PUBLIC_PHOTOS_DIR, fileName), buffer);
  } catch (err) {
    console.warn('[CMS Photo Slimmer] Failed disk write:', err);
    return { url: rawUrl, converted: false };
  }

  const safeDataUrl = `data:${detected.mime};base64,${buffer.toString('base64')}`;
  firebaseWrites.push({
    key,
    dataUrl: safeDataUrl,
    contentType: detected.mime,
    fileName,
    updatedAt: version
  });

  return {
    url: `/api/cms-photo/${key}?v=${version}${hash}`,
    converted: true
  };
}

function slimCatalogItemsInlinePhotosOnServer(
  col: string,
  items: any[],
  firebaseIdToken?: string
): { items: any[]; convertedCount: number } {
  if (!CATALOG_DRAFTABLE_COLLECTIONS.has(col) || !Array.isArray(items)) {
    return { items, convertedCount: 0 };
  }
  const scope =
    col === 'packages' ? 'packages' : col === 'hotels' ? 'hotels' : col === 'transport' ? 'tours' : 'attractions';
  const firebaseWrites: Array<{
    key: string;
    dataUrl: string;
    contentType: string;
    fileName: string;
    updatedAt: number;
  }> = [];
  let convertedCount = 0;

  const slimmed = items.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const svcId = String(item.id || 'item');
    let itemChanged = false;
    const nextItem: any = { ...item };

    const coverRes = slimSingleDataUrlToPhotoKeyOnServer(item.image, scope, svcId, 'cover', firebaseWrites);
    if (coverRes.converted) {
      nextItem.image = coverRes.url;
      itemChanged = true;
      convertedCount += 1;
    }

    if (typeof item.imageUrl === 'string') {
      const legacyRes = slimSingleDataUrlToPhotoKeyOnServer(
        item.imageUrl,
        scope,
        svcId,
        'cov2',
        firebaseWrites
      );
      if (legacyRes.converted) {
        nextItem.imageUrl = legacyRes.url;
        itemChanged = true;
        convertedCount += 1;
      }
    }

    if (Array.isArray(item.mediaUrls) && item.mediaUrls.length > 0) {
      const nextGallery = item.mediaUrls.map((u: any, gIdx: number) => {
        const res = slimSingleDataUrlToPhotoKeyOnServer(u, scope, svcId, `g${gIdx}`, firebaseWrites);
        if (res.converted) {
          itemChanged = true;
          convertedCount += 1;
        }
        return res.url;
      });
      if (itemChanged) {
        nextItem.mediaUrls = nextGallery;
      }
    }

    if (itemChanged) {
      nextItem._updatedAt = Date.now();
    }
    return nextItem;
  });

  if (firebaseWrites.length > 0) {
    Promise.allSettled(
      firebaseWrites.map((fw) =>
        saveFirestoreDocOnServer(
          'cms_photos',
          fw.key,
          {
            id: fw.key,
            dataUrl: fw.dataUrl,
            contentType: fw.contentType,
            fileName: fw.fileName,
            updatedAt: fw.updatedAt
          },
          firebaseIdToken
        )
      )
    ).catch(() => {});
  }

  return { items: slimmed, convertedCount };
}

function isolateAndRepairCatalogCollection(
  col: string,
  items: any[]
): { items: any[]; repairedCount: number } {
  if (!CATALOG_DRAFTABLE_COLLECTIONS.has(col) || !Array.isArray(items)) {
    return { items, repairedCount: 0 };
  }

  const expectedPrefix =
    col === 'packages'
      ? 'pkg'
      : col === 'hotels'
      ? 'ht'
      : col === 'transport'
      ? 'tr'
      : 'tk';

  const foreignKeysByCol: Record<string, string[]> = {
    packages: ['ticketCategories', 'roomCategories', 'transferOptions', 'car', 'mpv', 'van7', 'van13'],
    tickets: ['packageOptions', 'roomCategories', 'transferOptions', 'car', 'mpv', 'van7', 'van13', 'base_price', 'duration_days', 'days', 'itinerary'],
    hotels: ['packageOptions', 'ticketCategories', 'transferOptions', 'car', 'mpv', 'van7', 'van13', 'base_price', 'itinerary'],
    transport: ['packageOptions', 'ticketCategories', 'roomCategories', 'base_price', 'itinerary']
  };
  const optionArrayKey =
    col === 'packages'
      ? 'packageOptions'
      : col === 'hotels'
      ? 'roomCategories'
      : col === 'transport'
      ? 'transferOptions'
      : 'ticketCategories';

  const foreignKeys = foreignKeysByCol[col] || [];
  let repairedCount = 0;
  const deduped = new Map<string, any>();

  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || !raw.id) continue;
    let next = { ...raw };
    let changed = false;

    const idStr = String(next.id).trim();
    const prefixMatch = /^(pkg|tk|ht|tr)-(\d+.*)$/.exec(idStr);
    if (prefixMatch && prefixMatch[1] !== expectedPrefix) {
      next.id = `${expectedPrefix}-${prefixMatch[2]}`;
      changed = true;
    }

    for (const fk of foreignKeys) {
      if (fk in next) {
        delete next[fk];
        changed = true;
      }
    }

    if (Array.isArray(next[optionArrayKey])) {
      const seenOptIds = new Set<string>();
      next[optionArrayKey] = next[optionArrayKey].map((opt: any, idx: number) => {
        if (!opt || typeof opt !== 'object') return opt;
        let optId = String(opt.id || '').trim();
        if (!optId || seenOptIds.has(optId)) {
          optId = `opt-${idx + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          changed = true;
        }
        seenOptIds.add(optId);
        return optId === opt.id ? opt : { ...opt, id: optId };
      });
    }

    if (changed) {
      next._updatedAt = Date.now();
      repairedCount += 1;
    }

    const existing = deduped.get(next.id);
    if (!existing) {
      deduped.set(next.id, next);
    } else {
      repairedCount += 1;
      const existingTs = Number(existing._updatedAt) || 0;
      const nextTs = Number(next._updatedAt) || 0;
      if (nextTs >= existingTs) {
        deduped.set(next.id, next);
      }
    }
  }

  return { items: Array.from(deduped.values()), repairedCount };
}

configureSecurityAuditDir(DATA_DIR);
configurePricingLedgerDir(DATA_DIR);

function buildSanitizedPublicSeed(sourceStore: CmsStore): CmsStore {
  const safeCollections: Record<string, CollectionEntry> = {};
  for (const [col, entry] of Object.entries(sourceStore.collections || {})) {
    if (PRIVATE_SEED_COLLECTIONS.has(col)) continue;
    if (!entry || !Array.isArray(entry.data)) continue;
    let publicData =
      col === 'settings' ? entry.data.map((item) => sanitizeSettingsForPublic(item)) : entry.data;
    if (CATALOG_DRAFTABLE_COLLECTIONS.has(col)) {
      publicData = publicData.filter((item) => isCatalogItemPubliclyVisible(col, item));
    } else if (col === 'visas') {
      publicData = publicData.filter((item) => item && item.publishStatus !== 'draft');
    }
    safeCollections[col] = {
      data: publicData,
      updatedAt: Number(entry.updatedAt) || Date.now()
    };
  }
  return { collections: safeCollections };
}

function saveStoreToDisk(store: CmsStore) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    const serialized = JSON.stringify(store);
    fs.writeFileSync(STORE_FILE, serialized, { encoding: 'utf-8', mode: 0o600 });
    if (fs.existsSync(path.join(__dirname, 'public'))) {
      // Strictly scrub private PII (bookings, agents, flight_inquiries) and sensitive settings before writing static public seed
      const publicSeed = buildSanitizedPublicSeed(store);
      fs.writeFileSync(PUBLIC_SEED_FILE, JSON.stringify(publicSeed), 'utf-8');
    }
  } catch (err) {
    console.warn('[CMS Store] Failed to write store file:', err);
  }
}

const store: CmsStore = loadStoreFromDisk();
// Automatically slim any oversized legacy base64 catalog photos & isolate/repair mismatched catalog entries on boot
let bootSlimmedCount = 0;
let bootRepairedCount = 0;
for (const col of CATALOG_DRAFTABLE_COLLECTIONS) {
  const entry = store.collections[col];
  if (entry && Array.isArray(entry.data)) {
    const isolatedRes = isolateAndRepairCatalogCollection(col, entry.data);
    const slimRes = slimCatalogItemsInlinePhotosOnServer(col, isolatedRes.items);
    if (isolatedRes.repairedCount > 0 || slimRes.convertedCount > 0) {
      store.collections[col] = {
        data: slimRes.items,
        updatedAt: Math.max(Number(entry.updatedAt) || 0, Date.now())
      };
      bootSlimmedCount += slimRes.convertedCount;
      bootRepairedCount += isolatedRes.repairedCount;
    }
  }
}
if (bootSlimmedCount > 0 || bootRepairedCount > 0) {
  if (bootSlimmedCount > 0) {
    console.log(`[CMS Photo Slimmer] Auto-converted ${bootSlimmedCount} oversized inline catalog photos to /api/cms-photo URLs on boot.`);
  }
  if (bootRepairedCount > 0) {
    console.log(`[CMS Catalog Isolation] Repaired ${bootRepairedCount} cross-service or mismatched catalog records on boot.`);
  }
  saveStoreToDisk(store);
} else if (fs.existsSync(path.join(__dirname, 'public'))) {
  // Ensure public/cms-seed.json is scrubbed on boot even before any mutation occurs
  try {
    fs.writeFileSync(PUBLIC_SEED_FILE, JSON.stringify(buildSanitizedPublicSeed(store)), 'utf-8');
  } catch (_e) {}
}

async function syncServerVideoWithFirestore(expectedFileName?: string, cloudUrl?: string) {
  // Never replace universal HTTPS Storage/CDN URLs with local disk files
  if (cloudUrl && (cloudUrl.startsWith('https://') || cloudUrl.startsWith('http://'))) {
    return;
  }
  if (!expectedFileName) return;
  try {
    const key = 'hero_background_video';
    const videoPath = path.join(VIDEOS_DIR, `${key}.bin`);
    const metaPath = path.join(VIDEOS_DIR, `${key}.meta.json`);
    const publicUploadPath = path.join(PUBLIC_UPLOADS_DIR, `${key}.mp4`);

    let localFileName = '';
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
        localFileName = meta.fileName || '';
      } catch (_e) {}
    }

    if (localFileName === expectedFileName && fs.existsSync(videoPath)) {
      return;
    }

    if (localFileName && localFileName !== expectedFileName) {
      console.log(
        `[CMS Video Sync] Evicting stale local server video "${localFileName}" (active Firestore video is "${expectedFileName}")`
      );
      if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
      if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
      if (fs.existsSync(publicUploadPath)) fs.unlinkSync(publicUploadPath);
    }

    const chunkMetaDoc = await fetchFirestoreDocOnServer('cms_video_chunks', `${key}_meta`);
    const metaFields = chunkMetaDoc?.fields;
    if (!metaFields) return;

    const totalChunks = Number(metaFields.totalChunks?.integerValue || 0);
    const cloudFileName = String(metaFields.fileName?.stringValue || expectedFileName);
    const contentType = String(metaFields.mimeType?.stringValue || 'video/mp4');
    const updatedAt = Number(metaFields.version?.integerValue || Date.now());

    if (totalChunks <= 0 || totalChunks > 220) return;
    if (cloudFileName !== expectedFileName) return;

    const buffers: Buffer[] = new Array(totalChunks);
    const BATCH = 12;
    for (let i = 0; i < totalChunks; i += BATCH) {
      const indices: number[] = [];
      for (let j = i; j < Math.min(i + BATCH, totalChunks); j++) {
        indices.push(j);
      }
      const docs = await Promise.all(
        indices.map((idx) => fetchFirestoreDocOnServer('cms_video_chunks', `${key}_${idx}`))
      );
      for (let k = 0; k < indices.length; k++) {
        const b64 = docs[k]?.fields?.data?.stringValue;
        if (!b64) return;
        buffers[indices[k]] = Buffer.from(b64, 'base64');
      }
    }

    if (!fs.existsSync(VIDEOS_DIR)) {
      fs.mkdirSync(VIDEOS_DIR, { recursive: true });
    }
    const finalBuf = Buffer.concat(buffers);
    fs.writeFileSync(videoPath, finalBuf);
    fs.writeFileSync(
      metaPath,
      JSON.stringify({
        contentType,
        fileName: cloudFileName,
        size: finalBuf.length,
        updatedAt
      }),
      'utf-8'
    );
    if (!fs.existsSync(PUBLIC_UPLOADS_DIR)) {
      fs.mkdirSync(PUBLIC_UPLOADS_DIR, { recursive: true });
    }
    fs.copyFileSync(videoPath, publicUploadPath);
    console.log(
      `[CMS Video Sync] Downloaded & synced "${cloudFileName}" (${(finalBuf.length / (1024 * 1024)).toFixed(1)} MB) from Firestore cms_video_chunks`
    );
  } catch (err) {
    console.warn('[CMS Video Sync] Non-fatal warning syncing video from Firestore:', err);
  }
}

async function seedFromFirestoreIfNeeded(onSeeded?: (col: string, entry: CollectionEntry) => void) {
  const collectionsToSeed = [
    'packages',
    'tickets',
    'hotels',
    'transport',
    'agents',
    'bookings',
    'allotments',
    'reviews',
    'flight_inquiries',
    'visas',
    'visa_applications',
    'help_articles',
    'support_tickets',
  ];

  let changed = false;

  // 1. Always pull latest `settings/global` from live Firestore so Netlify edits overwrite local Express cache
  try {
    const docJson = await fetchFirestoreDocOnServer('settings', 'global');
    if (docJson && docJson.fields) {
      const parsedDoc = parseFirestoreDoc(docJson);
      parsedDoc.id = 'global';
      const cloudUpdatedAt = Number(parsedDoc._updatedAt) || Date.now();
      const localUpdatedAt = Number(store.collections.settings?.updatedAt) || 0;
      if (!store.collections.settings || cloudUpdatedAt >= localUpdatedAt) {
        store.collections.settings = {
          data: [parsedDoc],
          updatedAt: cloudUpdatedAt,
        };
        changed = true;
        onSeeded?.('settings', store.collections.settings);
        console.log(`[CMS Store] Synced latest 'settings/global' from Firestore`);
      }

      if (parsedDoc.heroVideoSource === 'upload' && parsedDoc.heroVideoFileName) {
        await syncServerVideoWithFirestore(parsedDoc.heroVideoFileName, parsedDoc.heroVideoUrl);
      }
    }
  } catch (_e) {}

  // 2. Sync all catalog & operations collections via :runQuery & cms_snapshots (avoids 403 LIST)
  for (const colName of collectionsToSeed) {
    try {
      const [snapDoc, queryDocs] = await Promise.all([
        fetchFirestoreDocOnServer('cms_snapshots', colName),
        runQueryCollectionOnServer(colName, 500)
      ]);

      let snapItems: any[] | null = null;
      let snapTs = 0;

      const itemsJson = snapDoc?.fields?.itemsJson?.stringValue;
      if (itemsJson) {
        try {
          const parsedSnap = JSON.parse(itemsJson);
          if (Array.isArray(parsedSnap)) {
            snapItems = parsedSnap.filter((d: any) => d && typeof d.id === 'string' && !d.id.startsWith('_'));
            snapTs = Number(snapDoc?.fields?.updatedAt?.integerValue || 0);
          }
        } catch (_e) {}
      }

      const queryMaxTs = Array.isArray(queryDocs)
        ? queryDocs.reduce((m, d) => Math.max(m, Number(d?._updatedAt) || 0), 0)
        : 0;

      let nextData: any[] | null = null;
      let nextUpdatedAt = 0;

      if (snapItems && snapItems.length > 0 && snapTs >= queryMaxTs) {
        // Snapshot is authoritative for deletions, but merge in any newer individual doc updates from :runQuery
        const merged = new Map<string, any>();
        for (const sItem of snapItems) {
          merged.set(String(sItem.id), sItem);
        }
        if (Array.isArray(queryDocs)) {
          for (const qItem of queryDocs) {
            if ((Number(qItem?._updatedAt) || 0) > snapTs) {
              merged.set(String(qItem.id), qItem);
            }
          }
        }
        nextData = Array.from(merged.values());
        nextUpdatedAt = Math.max(snapTs, queryMaxTs);
      } else if (Array.isArray(queryDocs) && queryDocs.length > 0) {
        // Merge :runQuery docs over older snapshot items so skipped oversized docs are not dropped
        const merged = new Map<string, any>();
        if (snapItems) {
          for (const sItem of snapItems) {
            merged.set(String(sItem.id), sItem);
          }
        }
        for (const qItem of queryDocs) {
          const existing = merged.get(String(qItem.id));
          if (!existing || (Number(qItem?._updatedAt) || 0) >= (Number(existing?._updatedAt) || 0)) {
            merged.set(String(qItem.id), qItem);
          }
        }
        nextData = Array.from(merged.values());
        nextUpdatedAt = Math.max(queryMaxTs, snapTs);
      } else if (snapItems) {
        nextData = snapItems;
        nextUpdatedAt = snapTs;
      }

      const localUpdatedAt = Number(store.collections[colName]?.updatedAt) || 0;
      if (nextData && (nextData.length > 0 || colName === 'reviews') && nextUpdatedAt >= localUpdatedAt) {
        const slimRes = slimCatalogItemsInlinePhotosOnServer(colName, nextData);
        const finalData = slimRes.convertedCount > 0 ? slimRes.items : nextData;
        store.collections[colName] = {
          data: finalData,
          updatedAt: nextUpdatedAt || Date.now(),
        };
        changed = true;
        onSeeded?.(colName, store.collections[colName]);
        console.log(`[CMS Store] Synced '${colName}' from Firestore (${finalData.length} docs)`);
      }
    } catch (_e) {}
  }

  if (changed) {
    saveStoreToDisk(store);
  }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Respect X-Forwarded-Proto & X-Forwarded-Host behind Cloud Run / AI Studio reverse proxy
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers (iframe-compatible CSP, HSTS on HTTPS, nosniff, Referrer-Policy, Permissions-Policy, COOP)
  app.use(buildSecurityHeadersMiddleware());

  // Stripe Webhook MUST receive raw request body bytes BEFORE express.json() for HMAC signature verification
  app.use('/api/webhooks/stripe', express.raw({ type: 'application/json', limit: '2mb' }));

  // Tiered JSON body limits: 1MB default; elevated 25MB ONLY for verified admin CMS / photo sync calls
  const defaultJsonParser = express.json({ limit: '1mb' });
  const adminLargeJsonParser = express.json({ limit: '25mb' });
  app.use((req, res, next) => {
    if (
      req.path === '/api/webhooks/stripe' ||
      req.path.startsWith('/api/cms-video')
    ) {
      return next();
    }
    const isAdminLargePath =
      req.path.startsWith('/api/cms/') ||
      req.path.startsWith('/api/cms-photo/') ||
      req.path === '/api/send-email';
    if (isAdminLargePath && isAdminRequest(req)) {
      return adminLargeJsonParser(req, res, next);
    }
    return defaultJsonParser(req, res, next);
  });

  app.use((req, res, next) => {
    const origin = String(req.headers.origin || '').trim();
    const effectiveHost = getEffectiveRequestHost(req);
    if (origin && isAllowedOrigin(origin, effectiveHost)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-CSRF-Token, X-Requested-With, X-Hold-Token, X-Firebase-Auth, X-Customer-Auth-Type, Range, X-Video-Type, X-Video-Name'
    );
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Range, Accept-Ranges, Content-Length, X-Video-Size, X-Video-Name, X-Video-Url'
    );
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  // Unified multi-tier server-side API rate limiting middleware across ALL /api endpoints
  // Strictest ceilings on authentication & 2FA routes and checkout/payment/booking routes
  app.use('/api', buildApiRateLimiterMiddleware());
  const bookingLookupLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 15 });
  const couponValidateLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, maxAttempts: 30 });
  const guestWriteLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, maxAttempts: 25 });

  // Session-cookie CSRF token issuer + server-side CSRF validation for all state-changing /api routes
  registerCsrfRoutes(app);
  app.use(
    '/api',
    requireCsrfProtection({
      isAllowedOrigin,
      exemptPaths: [
        '/api/webhooks/stripe',
        '/api/webhooks/globaltix',
        '/api/suppliers/availability',
        '/api/holds/acquire',
        '/api/holds/verify',
        '/api/holds/complete',
        '/api/holds/release'
      ]
    })
  );

  const sseClients = new Set<express.Response>();
  const PRIVATE_CMS_COLLECTIONS = new Set(['agents', 'bookings', 'flight_inquiries', 'support_tickets', 'visa_applications']);
  const PUBLIC_APPEND_COLLECTIONS = new Set(['bookings', 'flight_inquiries', 'visa_applications']);

  const sanitizeCollectionForPublic = (collection: string, data: any[]): any[] => {
    if (PRIVATE_CMS_COLLECTIONS.has(collection)) return [];
    if (collection === 'settings') {
      return data.map((item) => sanitizeSettingsForPublic(item));
    }
    if (CATALOG_DRAFTABLE_COLLECTIONS.has(collection)) {
      return data.filter((item) => isCatalogItemPubliclyVisible(collection, item));
    }
    if (collection === 'visas') {
      return data.filter((item) => item && item.publishStatus !== 'draft');
    }
    return data;
  };

  const broadcastUpdate = (collection: string, entry: CollectionEntry) => {
    // Never push private customer PII or B2B agent credentials over the public SSE stream
    if (PRIVATE_CMS_COLLECTIONS.has(collection)) return;
    const safeData = sanitizeCollectionForPublic(collection, entry.data);
    const payload = `data: ${JSON.stringify({
      type: 'update',
      collection,
      data: safeData,
      updatedAt: entry.updatedAt
    })}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch (_e) {
        sseClients.delete(client);
      }
    }
  };

  const broadcastHoldUpdate = (event: HoldBroadcastEvent) => {
    const payload = `data: ${JSON.stringify({
      type: 'hold_update',
      ...event
    })}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch (_e) {
        sseClients.delete(client);
      }
    }
  };

  seedFromFirestoreIfNeeded(broadcastUpdate).catch(() => {});

  app.get('/api/cms-stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: Date.now() })}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(`: ping\n\n`);
      } catch (_e) {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  const COLLECTION_RBAC_TABS: Record<string, string[]> = {
    packages: ['packages'],
    tickets: ['attractions'],
    hotels: ['hotels'],
    transport: ['transport'],
    allotments: ['allotments', 'packages', 'attractions', 'hotels'],
    settings: ['settings', 'currency_fx', 'emails'],
    bookings: ['reservations', 'accounts_invoices'],
    flight_inquiries: ['flight_inquiries'],
    visas: ['packages', 'attractions', 'settings'],
    visa_applications: ['reservations', 'flight_inquiries'],
    agents: ['agents', 'accounts_invoices'],
    reviews: ['settings', 'reservations'],
    help_articles: ['settings', 'reservations'],
    support_tickets: ['settings', 'reservations']
  };

  const canSessionAccessCollection = (session: AdminSessionPayload | null, col: string): boolean => {
    if (!session) return false;
    if (session.staffRole === 'super_admin' || session.isPrimaryOwner) return true;
    const allowedTabs = COLLECTION_RBAC_TABS[col];
    if (!allowedTabs) return false;
    return allowedTabs.some((tab) => hasAdminTabAccess(session, tab));
  };

  const GUEST_ALLOWED_BOOKING_STATUSES = new Set([
    'PENDING',
    'REQUEST_RECEIVED',
    'INVOICE_SENT',
    'CONFIRMED_AWAITING_PAYMENT',
    'PENDING_CONFIRMATION'
  ]);
  const GUEST_ALLOWED_PAYMENT_STATUSES = new Set([
    'UNPAID',
    'PENDING_STRIPE',
    'PENDING_BANK_TRANSFER'
  ]);
  const GUEST_ALLOWED_OPS_STATUSES = new Set(['AWAITING_OPS', 'SUPPLIER_REQUESTED']);

  const sanitizeGuestBookingPayload = (rawItem: any): any | null => {
    if (!rawItem || typeof rawItem !== 'object') return null;
    const id = String(rawItem.id || '').trim().slice(0, 80);
    if (!id || !/^[a-zA-Z0-9._-]+$/.test(id)) return null;

    const email = String(rawItem.email || '').trim().toLowerCase().slice(0, 160);
    const customer = String(rawItem.client || rawItem.customer || rawItem.customerName || '')
      .trim()
      .slice(0, 140);
    if (!customer || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;

    const requestedStatus = String(rawItem.status || 'PENDING').trim().toUpperCase();
    const safeStatus = GUEST_ALLOWED_BOOKING_STATUSES.has(requestedStatus) ? requestedStatus : 'PENDING';
    const requestedPayStatus = String(rawItem.paymentStatus || 'UNPAID').trim().toUpperCase();
    const safePaymentStatus = GUEST_ALLOWED_PAYMENT_STATUSES.has(requestedPayStatus)
      ? requestedPayStatus
      : 'UNPAID';
    const requestedOpsStatus = String(rawItem.operationsStatus || 'AWAITING_OPS').trim().toUpperCase();
    const safeOpsStatus = GUEST_ALLOWED_OPS_STATUSES.has(requestedOpsStatus)
      ? requestedOpsStatus
      : 'AWAITING_OPS';

    const clean: Record<string, any> = {
      id,
      pkgId: String(rawItem.pkgId || '').trim().slice(0, 128),
      allotmentId: rawItem.allotmentId ? String(rawItem.allotmentId).trim().slice(0, 128) : undefined,
      agentId: rawItem.agentId ? String(rawItem.agentId).trim().slice(0, 128) : null,
      client: customer,
      customer,
      email,
      phone: String(rawItem.phone || '').trim().slice(0, 40),
      date: String(rawItem.date || '').trim().slice(0, 40),
      timeSlot: rawItem.timeSlot ? String(rawItem.timeSlot).trim().slice(0, 64) : undefined,
      optionName: rawItem.optionName ? String(rawItem.optionName).trim().slice(0, 200) : undefined,
      pax: Math.max(1, Math.min(500, Math.round(Number(rawItem.pax) || 1))),
      adults: Math.max(0, Math.min(500, Math.round(Number(rawItem.adults) || 1))),
      children: Math.max(0, Math.min(500, Math.round(Number(rawItem.children) || 0))),
      infants: Math.max(0, Math.min(500, Math.round(Number(rawItem.infants) || 0))),
      originCountry: String(rawItem.originCountry || 'India').trim().slice(0, 100),
      durationDays: rawItem.durationDays !== undefined ? Math.max(1, Math.min(60, Number(rawItem.durationDays) || 1)) : undefined,
      customisations: rawItem.customisations && typeof rawItem.customisations === 'object' ? rawItem.customisations : undefined,
      pricingBreakdown: rawItem.pricingBreakdown && typeof rawItem.pricingBreakdown === 'object' ? rawItem.pricingBreakdown : undefined,
      total: Math.max(0, Math.min(10_000_000, Number(rawItem.total) || 0)),
      commission: Math.max(0, Math.min(1_000_000, Number(rawItem.commission) || 0)),
      status: safeStatus,
      paymentMethod:
        rawItem.paymentMethod === 'bank_transfer' || rawItem.paymentMethod === 'credit'
          ? rawItem.paymentMethod
          : 'stripe',
      paymentStatus: safePaymentStatus,
      paymentPlan:
        rawItem.paymentPlan === 'deposit_30' || rawItem.paymentPlan === 'approved_arrangement'
          ? rawItem.paymentPlan
          : 'full',
      depositPercent: Math.max(0, Math.min(100, Number(rawItem.depositPercent) || 0)),
      depositAmountMyr: Math.max(0, Number(rawItem.depositAmountMyr) || 0),
      balanceDueMyr: Math.max(0, Number(rawItem.balanceDueMyr) || 0),
      arrangementNote: rawItem.arrangementNote ? String(rawItem.arrangementNote).trim().slice(0, 1000) : undefined,
      operationsStatus: safeOpsStatus,
      instantVoucherIssued: false,
      allowResale: Boolean(rawItem.allowResale),
      currency: String(rawItem.currency || 'MYR').trim().slice(0, 10),
      xeRate: Number.isFinite(Number(rawItem.xeRate)) ? Number(rawItem.xeRate) : undefined,
      chargedAmount: Number.isFinite(Number(rawItem.chargedAmount)) ? Number(rawItem.chargedAmount) : undefined,
      chargedAmountInr: Number.isFinite(Number(rawItem.chargedAmountInr)) ? Number(rawItem.chargedAmountInr) : undefined,
      paymentLinkUrl: rawItem.paymentLinkUrl ? String(rawItem.paymentLinkUrl).trim().slice(0, 400) : undefined,
      supplierQuestionAnswers: Array.isArray(rawItem.supplierQuestionAnswers)
        ? rawItem.supplierQuestionAnswers.slice(0, 30)
        : undefined,
      supplierProvider: rawItem.supplierProvider ? String(rawItem.supplierProvider).trim().slice(0, 40) : undefined,
      supplierProductId: rawItem.supplierProductId ? String(rawItem.supplierProductId).trim().slice(0, 128) : undefined,
      supplierOptionId: rawItem.supplierOptionId ? String(rawItem.supplierOptionId).trim().slice(0, 128) : undefined,
      supplierTicketTypeId: rawItem.supplierTicketTypeId ? String(rawItem.supplierTicketTypeId).trim().slice(0, 128) : undefined,
      hotelTierId: rawItem.hotelTierId ? String(rawItem.hotelTierId).trim().slice(0, 128) : undefined,
      transportChoiceId: rawItem.transportChoiceId ? String(rawItem.transportChoiceId).trim().slice(0, 128) : undefined,
      addonSelections: Array.isArray(rawItem.addonSelections) ? rawItem.addonSelections.slice(0, 20) : undefined,
      promoCode: rawItem.promoCode ? String(rawItem.promoCode).trim().slice(0, 64) : undefined,
      nights: rawItem.nights !== undefined ? Math.max(1, Math.min(60, Number(rawItem.nights) || 1)) : undefined,
      rooms: rawItem.rooms !== undefined ? Math.max(1, Math.min(30, Number(rawItem.rooms) || 1)) : undefined,
      createdAt: new Date().toISOString()
    };

    // Server-side authoritative pricing check when item matches our catalog
    if (clean.pkgId) {
      const normalizedPaymentMethod = String(clean.paymentMethod || 'stripe').toLowerCase();
      const normalizedPaymentPlan = String(clean.paymentPlan || 'full').toLowerCase();
      const pricing = computeAuthoritativeTripPricing({
        collections: store.collections,
        itemId: String(clean.pkgId),
        optionName: clean.optionName ? String(clean.optionName) : undefined,
        adults: Number(clean.adults) || 1,
        children: Number(clean.children) || 0,
        pax: Number(clean.pax) || undefined,
        nights: Number(clean.nights ?? clean.customisations?.nights) || 1,
        rooms: Number(clean.rooms ?? clean.customisations?.rooms) || 1,
        originCountry: String(clean.originCountry || 'India'),
        hotelTierId: clean.hotelTierId
          ? String(clean.hotelTierId)
          : clean.customisations?.hotelTierId
            ? String(clean.customisations.hotelTierId)
            : undefined,
        transportChoiceId: clean.transportChoiceId
          ? String(clean.transportChoiceId)
          : clean.customisations?.transportTierId
            ? String(clean.customisations.transportTierId)
            : undefined,
        addonSelections: Array.isArray(clean.addonSelections)
          ? clean.addonSelections
          : Array.isArray(clean.customisations?.activities)
            ? clean.customisations.activities
            : undefined,
        promoCode: clean.promoCode
          ? String(clean.promoCode)
          : clean.pricingBreakdown?.promoCode
            ? String(clean.pricingBreakdown.promoCode)
            : undefined,
        customerEmail: email,
        bookingId: id,
        paymentMethod: normalizedPaymentMethod === 'bank_transfer' ? 'bank_transfer' : 'stripe',
        paymentPlan: normalizedPaymentPlan === 'deposit_30' ? 'deposit_30' : 'full'
      });
      if (pricing) {
        clean.total = pricing.grandTotalMyr;
        clean.amountDueNowMyr = pricing.payableNowMyr;
        clean.balanceDueMyr = pricing.balanceDueMyr;
        clean.serverPricedMyr = pricing.grandTotalMyr;
        clean.promoDiscountMyr = pricing.discountAmountMyr;
      }
    }

    return clean;
  };

  const sanitizeBookingForCustomerLookup = (booking: any) => {
    if (!booking || typeof booking !== 'object') return null;
    const {
      adminNotes: _adminNotes,
      internalMargin: _internalMargin,
      supplierCostMyr: _supplierCostMyr,
      agentCommissionMyr: _agentCommissionMyr,
      ...customerSafe
    } = booking;
    return customerSafe;
  };

  app.get('/api/cms', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = getAdminSession(req);
    if (session) {
      const filtered: Record<string, CollectionEntry> = {};
      for (const [col, entry] of Object.entries(store.collections)) {
        if (PRIVATE_CMS_COLLECTIONS.has(col) && !canSessionAccessCollection(session, col)) {
          continue;
        }
        filtered[col] =
          col === 'settings' && !canSessionAccessCollection(session, 'settings')
            ? { data: entry.data.map((i) => sanitizeSettingsForPublic(i)), updatedAt: entry.updatedAt }
            : entry;
      }
      return res.json({ collections: filtered });
    }
    const sanitized: Record<string, CollectionEntry> = {};
    for (const [col, entry] of Object.entries(store.collections)) {
      if (PRIVATE_CMS_COLLECTIONS.has(col)) continue;
      sanitized[col] = {
        data: sanitizeCollectionForPublic(col, entry.data),
        updatedAt: entry.updatedAt
      };
    }
    return res.json({ collections: sanitized });
  });

  app.get('/api/cms/:collection', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const col = String(req.params.collection || '').trim();
    const session = getAdminSession(req);
    if (PRIVATE_CMS_COLLECTIONS.has(col)) {
      if (!session || !canSessionAccessCollection(session, col)) {
        return res.json({ data: [], updatedAt: 0 });
      }
    }
    const entry = store.collections[col];
    if (!entry) {
      return res.json({ data: null, updatedAt: 0 });
    }
    if (!session || (col === 'settings' && !canSessionAccessCollection(session, 'settings'))) {
      return res.json({
        data: sanitizeCollectionForPublic(col, entry.data),
        updatedAt: entry.updatedAt
      });
    }
    return res.json(entry);
  });

  app.post('/api/cms/:collection', async (req, res) => {
    const col = String(req.params.collection || '').trim();
    const incomingData = req.body?.data;
    const incomingUpdatedAt = Number(req.body?.updatedAt) || Date.now();
    const session = getAdminSession(req);

    if (!Array.isArray(incomingData)) {
      return res.status(400).json({ error: 'Expected data array' });
    }

    if (!session) {
      if (!PUBLIC_APPEND_COLLECTIONS.has(col)) {
        return res.status(401).json({
          ok: false,
          code: 'ADMIN_AUTH_REQUIRED',
          error: 'Admin sign-in is required to modify this collection.'
        });
      }
      const limit = guestWriteLimiter(req);
      if (!limit.allowed) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: `Too many submissions. Please retry in ${limit.retryAfterSec}s.`
        });
      }

      const authedCustomer =
        col === 'bookings'
          ? await resolveAuthenticatedCustomer(req, getServerFirebaseConfig().apiKey).catch(() => null)
          : null;

      // Create-only additive append for guest bookings, flight inquiries & reviews (never overwrite existing records)
      const existingList = Array.isArray(store.collections[col]?.data)
        ? store.collections[col].data
        : [];
      const existingById = new Map<string, any>();
      for (const item of existingList) {
        if (item?.id) existingById.set(String(item.id), item);
      }

      let addedCount = 0;
      let rejectedUnverifiedEmail = false;
      const createdTokens: Record<string, string> = {};
      for (const rawItem of incomingData) {
        if (!rawItem || typeof rawItem !== 'object' || !rawItem.id) continue;
        const id = String(rawItem.id).trim();
        if (existingById.has(id)) {
          // Never allow unauthenticated callers to overwrite an existing record
          continue;
        }
        if (addedCount >= 3) break;

        if (col === 'bookings') {
          const safeBooking = sanitizeGuestBookingPayload(rawItem);
          if (!safeBooking) continue;

          // Enforce verified visitor email OTP proof (or matching authenticated customer session)
          const checkoutTokenPayload = verifyScopedToken(
            typeof rawItem.emailVerificationToken === 'string' ? rawItem.emailVerificationToken : '',
            'checkout_email'
          );
          const customerSessionPayload = verifyScopedToken(
            typeof rawItem.emailVerificationToken === 'string' ? rawItem.emailVerificationToken : '',
            'customer_session'
          );
          const verifiedTokenEmail = String(
            checkoutTokenPayload?.email || customerSessionPayload?.email || authedCustomer?.email || ''
          )
            .trim()
            .toLowerCase();

          if (!verifiedTokenEmail || verifiedTokenEmail !== safeBooking.email) {
            rejectedUnverifiedEmail = true;
            logSecurityEvent({
              type: 'GUEST_BOOKING_EMAIL_UNVERIFIED',
              severity: 'warn',
              ip: getClientIp(req),
              route: req.originalUrl,
              detail: `Blocked unverified booking submission for ${safeBooking.id}`
            });
            continue;
          }

          existingById.set(safeBooking.id, safeBooking);
          createdTokens[safeBooking.id] = signBookingAccessToken(safeBooking.id, safeBooking.email);
          addedCount += 1;
        } else if (col === 'reviews') {
          const rating = Math.max(1, Math.min(5, Math.round(Number(rawItem.rating) || 5)));
          const author = String(rawItem.author || rawItem.name || '').trim().slice(0, 80);
          const text = String(rawItem.text || rawItem.comment || '').trim().slice(0, 1200);
          if (!author || !text) continue;
          existingById.set(id, {
            id: id.slice(0, 80),
            pkgId: rawItem.pkgId ? String(rawItem.pkgId).trim().slice(0, 128) : undefined,
            productId: rawItem.productId ? String(rawItem.productId).trim().slice(0, 128) : undefined,
            title: rawItem.title ? String(rawItem.title).trim().slice(0, 140) : undefined,
            author,
            text,
            rating,
            verified: false,
            createdAt: new Date().toISOString()
          });
          addedCount += 1;
        } else if (col === 'flight_inquiries') {
          const email = String(rawItem.email || rawItem.customerEmail || '').trim().toLowerCase().slice(0, 160);
          const customerName = String(rawItem.customerName || rawItem.name || '').trim().slice(0, 140);
          if (!customerName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
          existingById.set(id, {
            id: id.slice(0, 80),
            airline: String(rawItem.airline || 'Malaysia Airlines').trim().slice(0, 120),
            flightCode: rawItem.flightCode ? String(rawItem.flightCode).trim().slice(0, 40) : '',
            origin: String(rawItem.origin || '').trim().slice(0, 120),
            destination: String(rawItem.destination || '').trim().slice(0, 120),
            departureDate: String(rawItem.departureDate || '').trim().slice(0, 40),
            pax: Math.max(1, Math.min(500, Math.round(Number(rawItem.pax) || 1))),
            inquiryType: String(rawItem.inquiryType || 'fare_quote').trim().slice(0, 40),
            customerName,
            customerEmail: email,
            email,
            customerPhone: String(rawItem.customerPhone || '').trim().slice(0, 40),
            notes: String(rawItem.notes || '').trim().slice(0, 2000),
            targetEmail: String(rawItem.targetEmail || 'flights@gfkholidays.com').trim().slice(0, 160),
            status: 'NEW',
            createdAt: new Date().toISOString()
          });
          addedCount += 1;
        } else if (col === 'visa_applications') {
          const applicantEmail = String(rawItem.applicantEmail || '').trim().toLowerCase().slice(0, 160);
          const applicantName = String(rawItem.applicantName || '').trim().slice(0, 140);
          const visaTitle = String(rawItem.visaTitle || 'Visa Assistance').trim().slice(0, 180);
          if (!applicantName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(applicantEmail)) continue;
          const applicantsCount = Math.max(1, Math.min(30, Number(rawItem.applicantsCount) || 1));
          const mode = rawItem.mode === 'inquiry' ? 'inquiry' : 'direct_apply';
          existingById.set(id, {
            id: id.slice(0, 80),
            visaId: String(rawItem.visaId || 'visa-custom').slice(0, 80),
            visaTitle,
            country: String(rawItem.country || 'Malaysia').slice(0, 80),
            mode,
            applicantName,
            applicantEmail,
            applicantPhone: String(rawItem.applicantPhone || '').trim().slice(0, 40),
            nationality: String(rawItem.nationality || '').trim().slice(0, 80),
            passportNumber: String(rawItem.passportNumber || '').trim().slice(0, 40),
            travelDate: String(rawItem.travelDate || '').trim().slice(0, 40),
            applicantsCount,
            totalFeeMyr: Math.max(0, Number(rawItem.totalFeeMyr) || 0),
            notes: String(rawItem.notes || '').trim().slice(0, 1500),
            status: 'NEW',
            createdAt: new Date().toISOString()
          });
          addedCount += 1;
        }
      }

      if (addedCount === 0 && rejectedUnverifiedEmail) {
        return res.status(401).json({
          ok: false,
          code: 'EMAIL_VERIFICATION_REQUIRED',
          error: 'Please verify your visitor email with the 6-digit OTP code before submitting a booking.'
        });
      }

      if (addedCount > 0) {
        const mergedEntry: CollectionEntry = {
          data: Array.from(existingById.values()),
          updatedAt: incomingUpdatedAt
        };
        store.collections[col] = mergedEntry;
        saveStoreToDisk(store);
        if (col === 'reviews') {
          broadcastUpdate(col, mergedEntry);
        }
      }
      return res.json({
        ok: true,
        addedCount,
        updatedAt: store.collections[col]?.updatedAt || incomingUpdatedAt,
        ...(Object.keys(createdTokens).length > 0 ? { accessTokens: createdTokens } : {})
      });
    }

    if (!canSessionAccessCollection(session, col)) {
      logSecurityEvent({
        type: 'RBAC_DENIED',
        severity: 'warn',
        ip: getClientIp(req),
        actor: session.sub,
        route: req.originalUrl,
        detail: `Staff role ${session.staffRole} denied write access to collection '${col}'`,
        meta: { staffRole: session.staffRole, collection: col }
      });
      return res.status(403).json({
        ok: false,
        code: 'TAB_ACCESS_DENIED',
        error: `Your staff role (${session.staffRole}) does not have permission to update '${col}'.`
      });
    }

    const firebaseIdToken = String(req.headers['x-firebase-auth'] || '').trim() || undefined;
    const isolatedRes = isolateAndRepairCatalogCollection(col, incomingData);
    const slimRes = slimCatalogItemsInlinePhotosOnServer(col, isolatedRes.items, firebaseIdToken);
    const entry: CollectionEntry = {
      data: slimRes.items,
      updatedAt: incomingUpdatedAt
    };

    store.collections[col] = entry;
    saveStoreToDisk(store);
    broadcastUpdate(col, entry);

    if (
      col === 'settings' &&
      incomingData[0]?.heroVideoSource === 'upload' &&
      incomingData[0]?.heroVideoFileName
    ) {
      syncServerVideoWithFirestore(
        incomingData[0].heroVideoFileName,
        incomingData[0].heroVideoUrl
      ).catch(() => {});
    }

    return res.json({
      ok: true,
      updatedAt: entry.updatedAt,
      convertedPhotos: slimRes.convertedCount
    });
  });

  app.post('/api/cms-repair-photos', requireAdminAuth, (req, res) => {
    const firebaseIdToken = String(req.headers['x-firebase-auth'] || '').trim() || undefined;
    let totalConverted = 0;
    const updatedCollections: Record<string, any[]> = {};
    const now = Date.now();
    for (const col of CATALOG_DRAFTABLE_COLLECTIONS) {
      const current = Array.isArray(store.collections[col]?.data) ? store.collections[col].data : [];
      const slimRes = slimCatalogItemsInlinePhotosOnServer(col, current, firebaseIdToken);
      if (slimRes.convertedCount > 0) {
        store.collections[col] = { data: slimRes.items, updatedAt: now };
        totalConverted += slimRes.convertedCount;
        updatedCollections[col] = slimRes.items;
        broadcastUpdate(col, store.collections[col]);
      }
    }
    if (totalConverted > 0) {
      saveStoreToDisk(store);
    }
    return res.json({ ok: true, convertedCount: totalConverted, updatedCollections });
  });

  // Guest booking lookup: requires exact Booking Reference ID + matching traveler email
  app.post('/api/bookings/lookup', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const limit = bookingLookupLimiter(req);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      return res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: `Too many lookup attempts. Please wait ${limit.retryAfterSec}s.`
      });
    }

    const bookingId = String(req.body?.bookingId || '').trim().toUpperCase().slice(0, 80);
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 160);
    if (!bookingId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_LOOKUP_INPUT',
        error: 'Please enter both your Booking Reference ID and the email address used at checkout.'
      });
    }

    const allBookings = Array.isArray(store.collections.bookings?.data)
      ? store.collections.bookings.data
      : [];
    const matched = allBookings.find(
      (b: any) =>
        String(b?.id || '').trim().toUpperCase() === bookingId &&
        String(b?.email || '').trim().toLowerCase() === email
    );

    if (!matched) {
      logSecurityEvent({
        type: 'BOOKING_LOOKUP_FAILED',
        severity: 'info',
        ip: getClientIp(req),
        route: req.originalUrl,
        detail: `Failed guest booking lookup for ${bookingId}`,
        meta: { bookingId }
      });
      return res.status(404).json({
        ok: false,
        code: 'BOOKING_NOT_FOUND',
        error: 'No matching booking found. Please verify your Booking Reference ID and email address.'
      });
    }

    const accessToken = signBookingAccessToken(String(matched.id), email);
    return res.json({
      ok: true,
      booking: sanitizeBookingForCustomerLookup(matched),
      accessToken
    });
  });

  // Server-authoritative promo code validation (rules, expiry, min spend, caps)
  app.post('/api/coupons/validate', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const limit = couponValidateLimiter(req);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      return res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: `Too many promo code attempts. Please retry in ${limit.retryAfterSec}s.`
      });
    }

    const promoCode = String(req.body?.promoCode || '').trim().slice(0, 40);
    const subtotalMyr = Number(req.body?.subtotalMyr) || 0;
    const itemId = String(req.body?.itemId || '').trim().slice(0, 120);
    const customerEmail = String(req.body?.customerEmail || '').trim().toLowerCase().slice(0, 160);

    const allCatalog = [
      ...(store.collections.packages?.data || []),
      ...(store.collections.tickets?.data || []),
      ...(store.collections.hotels?.data || []),
      ...(store.collections.transport?.data || [])
    ];
    const product = itemId ? allCatalog.find((x: any) => String(x?.id || '') === itemId) : undefined;

    const productCategory = itemId || product ? detectProductCategory(itemId, product) : undefined;
    const result = evaluateCouponRule({
      promoCode,
      subtotalMyr,
      productCategory,
      customerEmail
    });

    if (!result.valid) {
      return res.status(400).json({ ok: false, ...result });
    }
    return res.json({ ok: true, ...result });
  });

  const finalizeUploadedVideo = (
    key: string,
    videoPath: string,
    metaPath: string,
    contentType: string,
    rawFileName: string
  ) => {
    const stat = fs.statSync(videoPath);
    const version = Date.now();
    let decodedFileName = rawFileName;
    try {
      decodedFileName = decodeURIComponent(rawFileName);
    } catch (_e) {}

    fs.writeFileSync(
      metaPath,
      JSON.stringify({
        contentType,
        fileName: decodedFileName,
        size: stat.size,
        updatedAt: version
      }),
      'utf-8'
    );

    try {
      if (!fs.existsSync(PUBLIC_UPLOADS_DIR)) {
        fs.mkdirSync(PUBLIC_UPLOADS_DIR, { recursive: true });
      }
      fs.copyFileSync(videoPath, path.join(PUBLIC_UPLOADS_DIR, `${key}.mp4`));
    } catch (_e) {}

    const videoUrl = `/api/cms-video/${key}?v=${version}`;

    return {
      ok: true,
      complete: true,
      videoUrl,
      staticUrl: `/uploads/${key}.mp4?v=${version}`,
      fileName: decodedFileName,
      size: stat.size,
      updatedAt: version
    };
  };

  app.post(
    '/api/cms-video-chunk/:key',
    requireAdminTab('settings'),
    express.raw({ type: '*/*', limit: '20mb' }),
    (req, res) => {
      try {
        const key = String(req.params.key || 'hero_background_video')
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .slice(0, 64);
        if (!key) return res.status(400).json({ error: 'Invalid video key' });
        if (!fs.existsSync(VIDEOS_DIR)) {
          fs.mkdirSync(VIDEOS_DIR, { recursive: true });
        }
        const buf = req.body;
        if (!Buffer.isBuffer(buf) || buf.length === 0) {
          return res.status(400).json({ error: 'Empty video chunk buffer' });
        }

        const chunkIndex = Math.max(0, Number(req.query.index || 0));
        const totalChunks = Math.max(1, Math.min(250, Number(req.query.total || 1)));
        const fileName = String(
          req.query.fileName || req.headers['x-video-name'] || 'uploaded-video.mp4'
        ).slice(0, 120);

        const partPath = resolveConfinedPath(VIDEOS_DIR, `${key}.part`);
        const videoPath = resolveConfinedPath(VIDEOS_DIR, `${key}.bin`);
        const metaPath = resolveConfinedPath(VIDEOS_DIR, `${key}.meta.json`);

        if (chunkIndex === 0) {
          fs.writeFileSync(partPath, buf);
        } else {
          fs.appendFileSync(partPath, buf);
        }

        if (chunkIndex < totalChunks - 1) {
          return res.json({
            ok: true,
            complete: false,
            chunkIndex,
            totalChunks
          });
        }

        // Validate assembled video header magic bytes before promoting
        const headerBuf = Buffer.alloc(32);
        const fd = fs.openSync(partPath, 'r');
        try {
          fs.readSync(fd, headerBuf, 0, 32, 0);
        } finally {
          fs.closeSync(fd);
        }
        const detected = detectVideoMagicBytes(headerBuf);
        if (!detected.valid || !detected.mime) {
          try {
            fs.unlinkSync(partPath);
          } catch (_e) {}
          logSecurityEvent({
            type: 'UPLOAD_REJECTED',
            severity: 'warn',
            ip: getClientIp(req),
            route: req.originalUrl,
            detail: `Rejected video chunk upload with invalid signature for key '${key}'`,
            meta: { reason: 'invalid_video_magic_bytes', key }
          });
          return res.status(400).json({
            ok: false,
            code: 'INVALID_VIDEO_SIGNATURE',
            error: 'Uploaded file is not a valid MP4, MOV, WebM, or Ogg video.'
          });
        }

        if (fs.existsSync(videoPath)) {
          try {
            fs.unlinkSync(videoPath);
          } catch (_e) {}
        }
        fs.renameSync(partPath, videoPath);

        const result = finalizeUploadedVideo(key, videoPath, metaPath, detected.mime, fileName);
        return res.json(result);
      } catch (err: any) {
        console.error('[CMS Video Chunk Upload Error]:', err);
        return res.status(500).json({ error: sanitizeErrorMessage(err, 'Failed to save video chunk') });
      }
    }
  );

  app.post(
    '/api/cms-video/:key',
    requireAdminTab('settings'),
    express.raw({ type: '*/*', limit: '250mb' }),
    (req, res) => {
      try {
        const key = String(req.params.key || 'hero_background_video')
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .slice(0, 64);
        if (!key) return res.status(400).json({ error: 'Invalid video key' });
        if (!fs.existsSync(VIDEOS_DIR)) {
          fs.mkdirSync(VIDEOS_DIR, { recursive: true });
        }
        const buf = req.body;
        if (!Buffer.isBuffer(buf) || buf.length === 0) {
          return res.status(400).json({ error: 'Empty video buffer' });
        }
        const detected = detectVideoMagicBytes(buf);
        if (!detected.valid || !detected.mime) {
          logSecurityEvent({
            type: 'UPLOAD_REJECTED',
            severity: 'warn',
            ip: getClientIp(req),
            route: req.originalUrl,
            detail: `Rejected video upload with invalid signature for key '${key}'`,
            meta: { reason: 'invalid_video_magic_bytes', key }
          });
          return res.status(400).json({
            ok: false,
            code: 'INVALID_VIDEO_SIGNATURE',
            error: 'Uploaded file is not a valid MP4, MOV, WebM, or Ogg video.'
          });
        }
        const fileName = String(req.headers['x-video-name'] || 'uploaded-video.mp4').slice(0, 120);
        const videoPath = resolveConfinedPath(VIDEOS_DIR, `${key}.bin`);
        const metaPath = resolveConfinedPath(VIDEOS_DIR, `${key}.meta.json`);

        fs.writeFileSync(videoPath, buf);
        const result = finalizeUploadedVideo(key, videoPath, metaPath, detected.mime, fileName);
        return res.json(result);
      } catch (err: any) {
        console.error('[CMS Video Upload Error]:', err);
        return res.status(500).json({ error: sanitizeErrorMessage(err, 'Failed to save video') });
      }
    }
  );

  app.post('/api/firebase-config', requireSuperAdmin, (req, res) => {
    try {
      const cfg = req.body;
      if (!cfg || typeof cfg !== 'object' || !cfg.projectId || !cfg.apiKey) {
        return res.status(400).json({ error: 'Invalid Firebase config' });
      }
      const configPath = path.join(__dirname, 'firebase-applet-config.json');
      fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), { encoding: 'utf-8', mode: 0o600 });
      return res.json({ ok: true, config: cfg });
    } catch (err: any) {
      return res.status(500).json({ error: sanitizeErrorMessage(err, 'Failed to save Firebase config') });
    }
  });

  const handleStreamVideo = (req: express.Request, res: express.Response) => {
    try {
      const key = String(req.params.key || 'hero_background_video').replace(
        /[^a-zA-Z0-9_-]/g,
        ''
      );
      const binPath = path.join(VIDEOS_DIR, `${key}.bin`);
      const fallbackPublicPath = path.join(PUBLIC_UPLOADS_DIR, `${key}.mp4`);
      const videoPath = fs.existsSync(binPath)
        ? binPath
        : fs.existsSync(fallbackPublicPath)
        ? fallbackPublicPath
        : null;

      if (!videoPath) {
        return res.status(404).json({ error: 'No uploaded video found' });
      }

      const metaPath = path.join(VIDEOS_DIR, `${key}.meta.json`);
      const stat = fs.statSync(videoPath);
      const fileSize = stat.size;

      let contentType = 'video/mp4';
      let fileName = `${key}.mp4`;
      let updatedAt = Math.floor(stat.mtimeMs);

      if (fs.existsSync(metaPath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
          if (meta.contentType && meta.contentType.startsWith('video/')) {
            contentType = meta.contentType;
          }
          if (meta.fileName) {
            fileName = meta.fileName;
          }
          if (meta.updatedAt) {
            updatedAt = meta.updatedAt;
          }
        } catch (_e) {}
      }

      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Video-Size', String(fileSize));
      res.setHeader('X-Video-Name', encodeURIComponent(fileName));
      res.setHeader('X-Video-Url', `/api/cms-video/${key}?v=${updatedAt}`);
      res.setHeader('Cache-Control', 'public, max-age=3600');

      if (req.method === 'HEAD') {
        res.setHeader('Content-Length', String(fileSize));
        return res.status(200).end();
      }

      const MAX_STREAM_CHUNK = 8 * 1024 * 1024;
      const rangeHeader = req.headers.range;

      if (rangeHeader) {
        const parts = rangeHeader.replace(/bytes=/, '').split('-');
        const start = Math.max(0, parseInt(parts[0], 10) || 0);
        if (start >= fileSize) {
          res.setHeader('Content-Range', `bytes */${fileSize}`);
          return res.status(416).end();
        }
        const requestedEnd = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const end = Math.min(
          isNaN(requestedEnd) ? fileSize - 1 : requestedEnd,
          start + MAX_STREAM_CHUNK - 1,
          fileSize - 1
        );
        const chunkLength = end - start + 1;

        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
        res.setHeader('Content-Length', String(chunkLength));

        const stream = fs.createReadStream(videoPath, { start, end });
        stream.on('error', () => {
          if (!res.headersSent) res.status(500).end();
        });
        return stream.pipe(res);
      }

      if (fileSize > 20 * 1024 * 1024) {
        const end = Math.min(MAX_STREAM_CHUNK - 1, fileSize - 1);
        const chunkLength = end + 1;
        res.status(206);
        res.setHeader('Content-Range', `bytes 0-${end}/${fileSize}`);
        res.setHeader('Content-Length', String(chunkLength));
        const stream = fs.createReadStream(videoPath, { start: 0, end });
        stream.on('error', () => {
          if (!res.headersSent) res.status(500).end();
        });
        return stream.pipe(res);
      }

      res.setHeader('Content-Length', String(fileSize));
      const stream = fs.createReadStream(videoPath);
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
      });
      return stream.pipe(res);
    } catch (err: any) {
      return res.status(500).json({ error: 'Failed to stream video' });
    }
  };

  app.head('/api/cms-video/:key', handleStreamVideo);
  app.get('/api/cms-video/:key', handleStreamVideo);

  app.delete('/api/cms-video/:key', requireAdminTab('settings'), (req, res) => {
    try {
      const key = String(req.params.key || 'hero_background_video')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 64);
      if (!key) return res.status(400).json({ ok: false });
      const videoPath = resolveConfinedPath(VIDEOS_DIR, `${key}.bin`);
      const metaPath = resolveConfinedPath(VIDEOS_DIR, `${key}.meta.json`);
      const publicUploadPath = resolveConfinedPath(PUBLIC_UPLOADS_DIR, `${key}.mp4`);
      if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
      if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
      if (fs.existsSync(publicUploadPath)) fs.unlinkSync(publicUploadPath);
      return res.json({ ok: true });
    } catch (_e) {
      return res.json({ ok: false });
    }
  });

  // Persistent Catalog Photo Upload & Stream (/api/cms-photo/:key)
  app.post('/api/cms-photo/:key', requireAdminAuth, async (req, res) => {
    try {
      const key = String(req.params.key || `photo_${Date.now()}`)
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 80);
      if (!key) {
        return res.status(400).json({ ok: false, error: 'Invalid photo key' });
      }
      const dataUrl = String(req.body?.dataUrl || '').trim();
      const fileName = String(req.body?.fileName || `${key}.webp`)
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(0, 100);
      const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (!match) {
        return res.status(400).json({ ok: false, error: 'Invalid image dataUrl payload' });
      }
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length === 0 || buffer.length > 900 * 1024) {
        return res.status(400).json({ ok: false, error: 'Image too large after compression (max 900KB)' });
      }

      // Strictly inspect binary magic bytes (allows PNG, JPEG, WebP, GIF; blocks SVG/HTML/XML XSS payloads)
      const detected = detectImageMagicBytes(buffer);
      if (!detected.valid || !detected.mime || !detected.ext) {
        logSecurityEvent({
          type: 'UPLOAD_REJECTED',
          severity: 'warn',
          ip: getClientIp(req),
          route: req.originalUrl,
          detail: `Rejected photo upload with invalid signature for key '${key}'`,
          meta: { reason: 'invalid_image_magic_bytes', claimedMime: match[1], key }
        });
        return res.status(400).json({
          ok: false,
          code: 'INVALID_IMAGE_SIGNATURE',
          error: 'Only valid PNG, JPEG, WebP, or GIF images are allowed (SVG/HTML uploads are blocked).'
        });
      }

      const safeContentType = detected.mime;
      const safeDataUrl = `data:${safeContentType};base64,${buffer.toString('base64')}`;
      const version = Date.now();
      try {
        if (!fs.existsSync(PHOTOS_DIR)) fs.mkdirSync(PHOTOS_DIR, { recursive: true });
        const binPath = resolveConfinedPath(PHOTOS_DIR, `${key}.bin`);
        const metaPath = resolveConfinedPath(PHOTOS_DIR, `${key}.meta.json`);
        fs.writeFileSync(binPath, buffer);
        fs.writeFileSync(
          metaPath,
          JSON.stringify({ contentType: safeContentType, fileName, updatedAt: version }),
          'utf-8'
        );
        if (!fs.existsSync(PUBLIC_PHOTOS_DIR)) fs.mkdirSync(PUBLIC_PHOTOS_DIR, { recursive: true });
        fs.writeFileSync(resolveConfinedPath(PUBLIC_PHOTOS_DIR, `${key}.${detected.ext}`), buffer);
      } catch (diskErr) {
        console.warn('[CMS Photo] Non-fatal disk write warning:', diskErr);
      }

      // Persist in Firestore cms_photos so image survives container redeploys
      const firebaseIdToken = String(req.headers['x-firebase-auth'] || '').trim() || undefined;
      const firestoreRes = await saveFirestoreDocOnServer(
        'cms_photos',
        key,
        {
          id: key,
          dataUrl: safeDataUrl,
          contentType: safeContentType,
          fileName,
          updatedAt: version
        },
        firebaseIdToken
      ).catch((err: any) => ({ ok: false, error: err?.message || 'Firestore photo save failed' }));

      return res.json({
        ok: true,
        photoUrl: `/api/cms-photo/${key}?v=${version}`,
        staticUrl: `/uploads/photos/${key}.${detected.ext}?v=${version}`,
        key,
        sizeBytes: buffer.length,
        firestoreSaved: Boolean(firestoreRes?.ok)
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: sanitizeErrorMessage(err, 'Failed to save photo') });
    }
  });

  app.get('/api/cms-photo/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '')
        .replace(/[^a-zA-Z0-9._-]/g, '')
        .slice(0, 160);
      if (!key) return res.status(400).send('Invalid photo key');

      const binPath = resolveConfinedPath(PHOTOS_DIR, `${key}.bin`);
      const metaPath = resolveConfinedPath(PHOTOS_DIR, `${key}.meta.json`);
      if (fs.existsSync(binPath)) {
        const buf = fs.readFileSync(binPath);
        const detected = detectImageMagicBytes(buf);
        if (!detected.valid || !detected.mime) {
          return res.status(415).send('Unsupported media type');
        }
        res.setHeader('Content-Type', detected.mime);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
        return res.send(buf);
      }

      const distPhotosDir = path.join(__dirname, 'dist', 'uploads', 'photos');
      for (const staticDir of [PUBLIC_PHOTOS_DIR, distPhotosDir]) {
        if (!fs.existsSync(staticDir)) continue;
        for (const ext of ['webp', 'jpg', 'jpeg', 'png', 'gif']) {
          const pubPath = resolveConfinedPath(staticDir, `${key}.${ext}`);
          if (fs.existsSync(pubPath)) {
            const buf = fs.readFileSync(pubPath);
            const detected = detectImageMagicBytes(buf);
            if (!detected.valid || !detected.mime) continue;
            try {
              if (!fs.existsSync(PHOTOS_DIR)) fs.mkdirSync(PHOTOS_DIR, { recursive: true });
              fs.writeFileSync(binPath, buf);
            } catch (_e) {}
            res.setHeader('Content-Type', detected.mime);
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
            res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
            return res.send(buf);
          }
        }
      }

      const firestoreDoc = await fetchFirestoreDocOnServer('cms_photos', key);
      if (firestoreDoc?.fields?.dataUrl?.stringValue) {
        const parsed = parseFirestoreDoc(firestoreDoc);
        const match = String(parsed.dataUrl || '').match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (match) {
          const buf = Buffer.from(match[2], 'base64');
          const detected = detectImageMagicBytes(buf);
          if (!detected.valid || !detected.mime) {
            return res.status(415).send('Unsupported media type');
          }
          try {
            if (!fs.existsSync(PHOTOS_DIR)) fs.mkdirSync(PHOTOS_DIR, { recursive: true });
            fs.writeFileSync(binPath, buf);
            fs.writeFileSync(
              metaPath,
              JSON.stringify({
                contentType: detected.mime,
                fileName: parsed.fileName || `${key}.${detected.ext || 'webp'}`,
                updatedAt: parsed.updatedAt || Date.now()
              }),
              'utf-8'
            );
          } catch (_e) {}
          res.setHeader('Content-Type', detected.mime);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
          res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
          return res.send(buf);
        }
      }

      return res.status(404).send('Photo not found');
    } catch (_err: any) {
      return res.status(500).send('Failed to load photo');
    }
  });

  app.delete('/api/cms-photo/:key', requireAdminAuth, async (req, res) => {
    try {
      const key = String(req.params.key || '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 80);
      if (!key) {
        return res.status(400).json({ ok: false, error: 'Invalid photo key' });
      }

      // 1. Delete local disk copies (data/photos + public/uploads/photos)
      try {
        const binPath = resolveConfinedPath(PHOTOS_DIR, `${key}.bin`);
        const metaPath = resolveConfinedPath(PHOTOS_DIR, `${key}.meta.json`);
        if (fs.existsSync(binPath)) fs.unlinkSync(binPath);
        if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
        for (const ext of ['webp', 'jpg', 'jpeg', 'png', 'gif']) {
          const pubPath = resolveConfinedPath(PUBLIC_PHOTOS_DIR, `${key}.${ext}`);
          if (fs.existsSync(pubPath)) fs.unlinkSync(pubPath);
        }
      } catch (diskErr) {
        console.warn('[CMS Photo Delete] Non-fatal disk cleanup warning:', diskErr);
      }

      // 2. Permanently delete document from Firestore cms_photos collection
      const firebaseIdToken = String(req.headers['x-firebase-auth'] || '').trim() || undefined;
      const firestoreRes = await deleteFirestoreDocOnServer('cms_photos', key, firebaseIdToken);

      return res.json({
        ok: true,
        key,
        firestoreDeleted: firestoreRes.ok
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: sanitizeErrorMessage(err, 'Failed to delete photo') });
    }
  });

  interface ServerSmtpConfig {
    smtpHost: string;
    smtpPort: string;
    smtpUser: string;
    smtpPass: string;
    fromEmail: string;
    fromName: string;
    updatedAt?: string;
  }

  interface MailDispatchLog {
    id: string;
    timestamp: string;
    bookingId?: string;
    categoryKey?: string;
    categoryLabel?: string;
    to: string;
    cc?: string;
    subject: string;
    status: 'SENT' | 'FAILED';
    provider: 'smtp' | 'resend' | 'none';
    messageId?: string;
    attachments?: string[];
    error?: string;
  }

  let memorySmtpCache: ServerSmtpConfig | null = null;
  let memorySmtpFetchedAt = 0;

  const readLocalSmtpConfig = (): Partial<ServerSmtpConfig> => {
    try {
      if (fs.existsSync(SMTP_CONFIG_FILE)) {
        return JSON.parse(fs.readFileSync(SMTP_CONFIG_FILE, 'utf-8')) || {};
      }
    } catch (_e) {}
    return {};
  };

  const normalizeSmtpConfig = (saved: Partial<ServerSmtpConfig>): ServerSmtpConfig => {
    const smtpHost = String(saved.smtpHost || process.env.SMTP_HOST || 'smtp.gmail.com').trim();
    const smtpUser = String(
      saved.smtpUser || process.env.SMTP_USER || process.env.GMAIL_USER || ''
    ).trim();
    const rawPass = String(
      saved.smtpPass || process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || ''
    ).trim();
    // Gmail App Passwords are often copied with 4-char space groups ("abcd efgh ijkl mnop")
    const smtpPass = /gmail\.com$/i.test(smtpHost) ? rawPass.replace(/\s+/g, '') : rawPass;
    return {
      smtpHost,
      smtpPort: String(saved.smtpPort || process.env.SMTP_PORT || '465').trim(),
      smtpUser,
      smtpPass,
      fromEmail: String(
        saved.fromEmail ||
          process.env.SMTP_FROM ||
          smtpUser ||
          'booking@gfkholidays.com'
      ).trim(),
      fromName: String(saved.fromName || process.env.SMTP_FROM_NAME || 'GFK Holidays Malaysia').trim(),
      updatedAt: saved.updatedAt
    };
  };

  const writeLocalSmtpConfig = (next: ServerSmtpConfig) => {
    memorySmtpCache = next;
    memorySmtpFetchedAt = Date.now();
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
      }
      fs.writeFileSync(SMTP_CONFIG_FILE, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
    } catch (err) {
      console.warn('[SMTP] Non-fatal local disk write warning:', err);
    }
  };

  const readServerSmtpConfigAsync = async (forceRefresh = false): Promise<{
    config: ServerSmtpConfig;
    persistedInDatabase: boolean;
  }> => {
    const localSaved = memorySmtpCache || readLocalSmtpConfig();
    const cacheFresh = memorySmtpCache && Date.now() - memorySmtpFetchedAt < 60_000;
    const hasLocalCreds = Boolean(localSaved?.smtpUser && localSaved?.smtpPass);

    if (!forceRefresh && cacheFresh && hasLocalCreds) {
      return { config: normalizeSmtpConfig(localSaved), persistedInDatabase: true };
    }

    try {
      const firestoreDoc = await fetchFirestoreDocOnServer('email_config', 'smtp');
      if (firestoreDoc?.fields) {
        const parsed = parseFirestoreDoc(firestoreDoc);
        const merged: ServerSmtpConfig = normalizeSmtpConfig({
          ...localSaved,
          smtpHost: parsed.smtpHost ?? localSaved.smtpHost,
          smtpPort: parsed.smtpPort ?? localSaved.smtpPort,
          smtpUser: parsed.smtpUser ?? localSaved.smtpUser,
          smtpPass: parsed.smtpPass ?? localSaved.smtpPass,
          fromEmail: parsed.fromEmail ?? localSaved.fromEmail,
          fromName: parsed.fromName ?? localSaved.fromName,
          updatedAt: parsed.updatedAt ?? localSaved.updatedAt
        });
        writeLocalSmtpConfig(merged);
        return {
          config: merged,
          persistedInDatabase: Boolean(parsed.smtpUser && parsed.smtpPass)
        };
      }
    } catch (err) {
      console.warn('[SMTP] Firestore read fallback to local config:', err);
    }

    return {
      config: normalizeSmtpConfig(localSaved),
      persistedInDatabase: false
    };
  };

  // Warm SMTP config cache from Firestore immediately on server boot
  readServerSmtpConfigAsync(true).catch(() => {});

  const readMailLogs = (): MailDispatchLog[] => {
    try {
      if (fs.existsSync(MAIL_LOGS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(MAIL_LOGS_FILE, 'utf-8'));
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch (_e) {}
    return [];
  };

  const readMailLogsAsync = async (): Promise<MailDispatchLog[]> => {
    const localLogs = readMailLogs();
    try {
      const docJson = await fetchFirestoreDocOnServer('email_config', 'mail_logs');
      const itemsJson = docJson?.fields?.itemsJson?.stringValue;
      if (itemsJson) {
        const parsed = JSON.parse(itemsJson);
        if (Array.isArray(parsed)) {
          const mergedMap = new Map<string, MailDispatchLog>();
          for (const item of [...localLogs, ...parsed]) {
            if (item?.id) mergedMap.set(item.id, item);
          }
          const combined = Array.from(mergedMap.values())
            .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))
            .slice(0, 200);
          return combined;
        }
      }
    } catch (_e) {}
    return localLogs;
  };

  const appendMailLog = (entry: MailDispatchLog) => {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const existing = readMailLogs();
      const next = [entry, ...existing].slice(0, 200);
      fs.writeFileSync(MAIL_LOGS_FILE, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
      saveFirestoreDocOnServer('email_config', 'mail_logs', {
        id: 'mail_logs',
        itemsJson: JSON.stringify(next),
        updatedAt: new Date().toISOString()
      }).catch(() => {});
    } catch (err) {
      console.warn('[Mail Logs] Failed writing mail dispatch log:', err);
    }
  };

  const buildSmtpTransporter = (cfg: { host: string; port: string; user: string; pass: string }) => {
    const portNum = Number(cfg.port) || 465;
    return nodemailer.createTransport({
      host: cfg.host || 'smtp.gmail.com',
      port: portNum,
      secure: portNum === 465,
      auth: {
        user: cfg.user,
        pass: cfg.pass
      },
      connectionTimeout: 12000,
      greetingTimeout: 10000,
      socketTimeout: 15000
    });
  };

  app.get('/api/smtp-config', requireSuperAdmin, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { config: cfg, persistedInDatabase } = await readServerSmtpConfigAsync(true);
    return res.json({
      ok: true,
      configured: Boolean((cfg.smtpUser && cfg.smtpPass) || process.env.RESEND_API_KEY),
      persistedInDatabase,
      smtpHost: cfg.smtpHost,
      smtpPort: cfg.smtpPort,
      smtpUser: cfg.smtpUser,
      hasPass: Boolean(cfg.smtpPass),
      fromEmail: cfg.fromEmail,
      fromName: cfg.fromName,
      hasResendKey: Boolean(process.env.RESEND_API_KEY),
      updatedAt: cfg.updatedAt || null
    });
  });

  app.post('/api/smtp-config', requireSuperAdmin, async (req, res) => {
    try {
      const { config: current } = await readServerSmtpConfigAsync(true);
      const body = req.body || {};
      const next: ServerSmtpConfig = {
        smtpHost: String(body.smtpHost ?? current.smtpHost ?? 'smtp.gmail.com').trim(),
        smtpPort: String(body.smtpPort ?? current.smtpPort ?? '465').trim(),
        smtpUser: String(body.smtpUser ?? current.smtpUser ?? '').trim(),
        smtpPass:
          typeof body.smtpPass === 'string' && body.smtpPass.trim()
            ? body.smtpPass.trim()
            : current.smtpPass,
        fromEmail: String(
          body.fromEmail ?? current.fromEmail ?? body.smtpUser ?? 'booking@gfkholidays.com'
        ).trim(),
        fromName: String(body.fromName ?? current.fromName ?? 'GFK Holidays Malaysia').trim(),
        updatedAt: new Date().toISOString()
      };

      writeLocalSmtpConfig(next);

      const firebaseToken = String(req.headers['x-firebase-auth'] || '').trim() || undefined;
      const dbSave = await saveFirestoreDocOnServer(
        'email_config',
        'smtp',
        {
          id: 'smtp',
          smtpHost: next.smtpHost,
          smtpPort: next.smtpPort,
          smtpUser: next.smtpUser,
          smtpPass: next.smtpPass,
          fromEmail: next.fromEmail,
          fromName: next.fromName,
          updatedAt: next.updatedAt
        },
        firebaseToken
      );

      if (body.verify) {
        if (!next.smtpUser || !next.smtpPass) {
          return res.status(400).json({
            ok: false,
            persistedInDatabase: dbSave.ok,
            code: 'SMTP_MISSING_CREDENTIALS',
            error: 'Please enter both SMTP username and app password before verifying.'
          });
        }
        const transporter = buildSmtpTransporter({
          host: next.smtpHost,
          port: next.smtpPort,
          user: next.smtpUser,
          pass: next.smtpPass
        });
        await transporter.verify();
      }

      return res.json({
        ok: true,
        configured: Boolean((next.smtpUser && next.smtpPass) || process.env.RESEND_API_KEY),
        persistedInDatabase: dbSave.ok,
        databaseError: dbSave.ok ? null : dbSave.error,
        smtpHost: next.smtpHost,
        smtpPort: next.smtpPort,
        smtpUser: next.smtpUser,
        hasPass: Boolean(next.smtpPass),
        fromEmail: next.fromEmail,
        fromName: next.fromName,
        updatedAt: next.updatedAt
      });
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        code: 'SMTP_VERIFY_FAILED',
        error: sanitizeErrorMessage(err, 'SMTP server verification failed')
      });
    }
  });

  app.get('/api/mail-logs', requireAdminTab('emails'), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const logs = await readMailLogsAsync();
    return res.json({ ok: true, logs });
  });

  app.delete('/api/mail-logs', requireSuperAdmin, async (_req, res) => {
    try {
      if (fs.existsSync(MAIL_LOGS_FILE)) {
        fs.writeFileSync(MAIL_LOGS_FILE, '[]', { encoding: 'utf-8', mode: 0o600 });
      }
      await saveFirestoreDocOnServer('email_config', 'mail_logs', {
        id: 'mail_logs',
        itemsJson: '[]',
        updatedAt: new Date().toISOString()
      });
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: sanitizeErrorMessage(err, 'Failed to clear mail logs') });
    }
  });

  const emailRateLimit = createRateLimiter({ windowMs: 10 * 60 * 1000, maxAttempts: 8 });
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const DEFAULT_GFK_OPS_EMAILS = [
    'booking@gfkholidays.com',
    'bookings@gfkholidays.com',
    'flights@gfkholidays.com',
    'tickets@gfkholidays.com',
    'hotels@gfkholidays.com',
    'transfers@gfkholidays.com',
    'dining@gfkholidays.com',
    'packages@gfkholidays.com',
    'operations@gfkholidays.com',
    'info@gfkholidays.com'
  ];

  const getAllowedGuestEmailRecipients = (rawBookingId?: string): Set<string> => {
    const allowed = new Set<string>(DEFAULT_GFK_OPS_EMAILS);
    const settingsDoc = store.collections.settings?.data?.find((d: any) => d?.id === 'global') ||
      store.collections.settings?.data?.[0];
    if (settingsDoc && typeof settingsDoc === 'object') {
      for (const candidate of [
        settingsDoc.contactEmail,
        settingsDoc.supportEmail,
        settingsDoc.bookingEmail,
        settingsDoc.opsEmail
      ]) {
        const clean = String(candidate || '').trim().toLowerCase();
        if (EMAIL_REGEX.test(clean)) allowed.add(clean);
      }
      if (settingsDoc.emailRouting && typeof settingsDoc.emailRouting === 'object') {
        for (const val of Object.values(settingsDoc.emailRouting)) {
          for (const part of String(val || '').split(',')) {
            const clean = part.trim().toLowerCase();
            if (EMAIL_REGEX.test(clean)) allowed.add(clean);
          }
        }
      }
    }

    if (rawBookingId) {
      const normalizedId = rawBookingId
        .trim()
        .replace(/-(CUST|PAID|OPS|FLIGHT|CONFIRM|RECEIPT)$/i, '')
        .toUpperCase();
      const bookingMatch = (store.collections.bookings?.data || []).find(
        (b: any) =>
          String(b?.id || '').trim().toUpperCase() === normalizedId ||
          String(b?.id || '').trim().toUpperCase() === rawBookingId.trim().toUpperCase()
      );
      if (bookingMatch?.email && EMAIL_REGEX.test(String(bookingMatch.email).trim())) {
        allowed.add(String(bookingMatch.email).trim().toLowerCase());
      }
      const inquiryMatch = (store.collections.flight_inquiries?.data || []).find(
        (f: any) =>
          String(f?.id || '').trim().toUpperCase() === normalizedId ||
          String(f?.id || '').trim().toUpperCase() === rawBookingId.trim().toUpperCase()
      );
      if (inquiryMatch?.email && EMAIL_REGEX.test(String(inquiryMatch.email).trim())) {
        allowed.add(String(inquiryMatch.email).trim().toLowerCase());
      }
    }
    return allowed;
  };

  app.post('/api/send-email', async (req, res) => {
    const isAdmin = isAdminRequest(req);
    if (!isAdmin) {
      const limit = emailRateLimit(req);
      if (!limit.allowed) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: `Too many email requests. Please retry in ${limit.retryAfterSec}s.`
        });
      }
    }

    const body = req.body || {};
    const toList = (Array.isArray(body.to) ? body.to : String(body.to || '').split(','))
      .map((s: any) => String(s || '').trim().toLowerCase())
      .filter((s: string) => EMAIL_REGEX.test(s) && !/[\r\n]/.test(s));
    const ccList = (Array.isArray(body.cc) ? body.cc : String(body.cc || '').split(','))
      .map((s: any) => String(s || '').trim().toLowerCase())
      .filter((s: string) => EMAIL_REGEX.test(s) && !/[\r\n]/.test(s));

    if (toList.length === 0) {
      return res.status(400).json({
        ok: false,
        code: 'MISSING_RECIPIENT',
        error: 'A valid recipient email address (to) is required.'
      });
    }
    if (!isAdmin && toList.length + ccList.length > 5) {
      return res.status(400).json({
        ok: false,
        code: 'TOO_MANY_RECIPIENTS',
        error: 'Too many recipients specified.'
      });
    }

    const bookingId = body.bookingId ? String(body.bookingId).trim().slice(0, 80) : undefined;

    // Anti-spam / anti-relay guard: unauthenticated callers can ONLY dispatch to GFK ops desks or the verified customer email of a matching booking/inquiry
    if (!isAdmin) {
      const allowedRecipients = getAllowedGuestEmailRecipients(bookingId);
      const unauthorized = [...toList, ...ccList].filter((addr) => !allowedRecipients.has(addr));
      if (unauthorized.length > 0) {
        logSecurityEvent({
          type: 'EMAIL_RELAY_BLOCKED',
          severity: 'warn',
          ip: getClientIp(req),
          route: req.originalUrl,
          detail: 'Blocked unauthenticated email dispatch to unauthorized recipient',
          meta: { bookingId: bookingId || null, blockedCount: unauthorized.length }
        });
        return res.status(403).json({
          ok: false,
          code: 'EMAIL_RECIPIENT_NOT_ALLOWED',
          error: 'Unauthenticated email dispatch is restricted to verified booking and GFK operations recipients.'
        });
      }
    }

    const rawTo = toList.join(', ');
    const rawCc = ccList.join(', ');
    const subject =
      String(body.subject || '')
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, 240) || 'GFK Holidays Notification';
    const html = sanitizeEmailHtml(String(body.html || '').slice(0, 250_000));
    const text = String(body.text || '').trim().slice(0, 50_000);
    const replyToRaw = String(body.replyTo || '').replace(/[\r\n]/g, '').trim();
    const replyTo = EMAIL_REGEX.test(replyToRaw) ? replyToRaw : '';
    const categoryKey = body.categoryKey ? String(body.categoryKey).slice(0, 60) : undefined;
    const categoryLabel = body.categoryLabel ? String(body.categoryLabel).slice(0, 120) : undefined;

    const ALLOWED_ATTACHMENT_TYPES = new Set([
      'application/pdf',
      'text/plain',
      'text/html'
    ]);
    const validatedAttachments: Array<{
      filename: string;
      contentBuffer: Buffer;
      contentBase64: string;
      contentType: string;
    }> = [];

    if (Array.isArray(body.attachments)) {
      for (const rawAtt of body.attachments.slice(0, 3)) {
        if (!rawAtt || typeof rawAtt !== 'object') continue;
        const safeName = String(rawAtt.filename || 'GFK-Invoice.pdf')
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .slice(0, 120) || 'GFK-Invoice.pdf';
        const rawType = String(rawAtt.contentType || 'application/pdf').split(';')[0].trim().toLowerCase();
        const contentType = ALLOWED_ATTACHMENT_TYPES.has(rawType) ? rawType : 'application/pdf';
        const rawB64 = String(rawAtt.contentBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
        if (!rawB64) continue;
        const buf = Buffer.from(rawB64, 'base64');
        if (buf.length > 0 && buf.length <= 5 * 1024 * 1024) {
          validatedAttachments.push({
            filename: safeName,
            contentBuffer: buf,
            contentBase64: buf.toString('base64'),
            contentType
          });
        }
      }
    }
    const attachmentNames = validatedAttachments.map((a) => a.filename);

    const { config: storedSmtp } = await readServerSmtpConfigAsync(false);
    // Only authenticated admins may override SMTP host/credentials (e.g. during Admin SMTP connection tests)
    const smtpHost = String((isAdmin && body.smtpHost) || storedSmtp.smtpHost || 'smtp.gmail.com').trim();
    const smtpPort = String((isAdmin && body.smtpPort) || storedSmtp.smtpPort || '465').trim();
    const smtpUser = String((isAdmin && body.smtpUser) || storedSmtp.smtpUser || '').trim();
    const smtpPass = String((isAdmin && body.smtpPass) || storedSmtp.smtpPass || '').trim();
    const fromEmail = String((isAdmin && body.fromEmail) || storedSmtp.fromEmail || smtpUser || 'booking@gfkholidays.com').trim();
    const fromName = String((isAdmin && body.fromName) || storedSmtp.fromName || 'GFK Holidays Malaysia').trim();
    const resendKey = process.env.RESEND_API_KEY;

    const logId = `MAIL-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const nowIso = new Date().toISOString();

    const prepareSmtpEmailImages = (rawHtml: string) => {
      if (!rawHtml) {
        return {
          html: rawHtml,
          inlineAttachments: [] as Array<{
            filename: string;
            content: Buffer;
            cid: string;
            contentType: string;
            contentDisposition: 'inline';
          }>
        };
      }
      const inlineAttachments: Array<{
        filename: string;
        content: Buffer;
        cid: string;
        contentType: string;
        contentDisposition: 'inline';
      }> = [];
      const cidBySource = new Map<string, string>();
      let imgSeq = 0;

      const parseDataUrlLogo = (candidateSrc: string): { buf: Buffer; mime: string; ext: string } | null => {
        const match = candidateSrc.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([\s\S]+)$/i);
        if (!match) return null;
        const extRaw = match[1].toLowerCase();
        const ext = extRaw === 'jpeg' ? 'jpg' : extRaw;
        const mime = ext === 'jpg' ? 'image/jpeg' : `image/${extRaw}`;
        try {
          const cleanBase64 = match[2].replace(/\s+/g, '');
          const buf = Buffer.from(cleanBase64, 'base64');
          if (buf.length > 0 && buf.length <= 4 * 1024 * 1024) {
            return { buf, mime, ext };
          }
        } catch {
          // Ignore malformed data URL
        }
        return null;
      };

      const loadSavedGlobalLogoBuffer = (): { buf: Buffer; mime: string; ext: string } | null => {
        try {
          const settingsList = store.collections['settings']?.data;
          if (Array.isArray(settingsList)) {
            const globalDoc = settingsList.find((d: any) => d && d.id === 'global');
            const candidates = [globalDoc?.invoiceLogoUrl, globalDoc?.logoUrl];
            for (const c of candidates) {
              if (typeof c === 'string' && c.trim().startsWith('data:image/')) {
                const parsed = parseDataUrlLogo(c.trim());
                if (parsed) return parsed;
              }
            }
          }
        } catch {
          // Ignore store lookup error
        }
        return null;
      };

      const loadLocalLogoBuffer = (srcPath: string): { buf: Buffer; mime: string; ext: string } | null => {
        const savedGlobal = loadSavedGlobalLogoBuffer();
        if (savedGlobal) return savedGlobal;

        const publicDir = path.join(__dirname, 'public');
        const cleaned = srcPath.replace(/^https?:\/\/[^/]+/i, '').split('?')[0].split('#')[0];
        const candidates: string[] = [];
        if (cleaned.endsWith('.svg') || cleaned.includes('logo-transparent') || cleaned.includes('gfk-custom-logo')) {
          candidates.push(path.join(publicDir, 'gfk-custom-logo.webp'));
          candidates.push(path.join(publicDir, 'android-chrome-192x192.png'));
        } else if (cleaned.startsWith('/')) {
          const rel = cleaned.replace(/^\/+/, '');
          const resolved = path.resolve(publicDir, rel);
          const ext = path.extname(resolved).toLowerCase();
          const ALLOWED_IMG_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
          if (resolved.startsWith(publicDir + path.sep) && ALLOWED_IMG_EXTS.has(ext)) {
            candidates.push(resolved);
          }
        }
        for (const cand of candidates) {
          try {
            if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
              const ext = path.extname(cand).toLowerCase().replace('.', '') || 'png';
              const mime =
                ext === 'png'
                  ? 'image/png'
                  : ext === 'webp'
                  ? 'image/webp'
                  : ext === 'jpg' || ext === 'jpeg'
                  ? 'image/jpeg'
                  : 'image/png';
              return { buf: fs.readFileSync(cand), mime, ext };
            }
          } catch {
            // Try next candidate
          }
        }
        return null;
      };

      const rewrittenHtml = rawHtml.replace(
        /<img\b([^>]*?)src=(["'])([^"']+)\2([^>]*?)>/gi,
        (fullMatch, before, quote, rawSrc, after) => {
          const src = String(rawSrc || '').trim();
          if (!src || src.startsWith('cid:')) return fullMatch;

          if (cidBySource.has(src)) {
            const existingCid = cidBySource.get(src)!;
            return `<img${before}src=${quote}cid:${existingCid}${quote}${after}>`;
          }

          const parsedData = parseDataUrlLogo(src);
          if (parsedData) {
            const cid = `company-logo-${++imgSeq}@gfkholidays.com`;
            cidBySource.set(src, cid);
            inlineAttachments.push({
              filename: `company-logo-${imgSeq}.${parsedData.ext}`,
              content: parsedData.buf,
              cid,
              contentType: parsedData.mime,
              contentDisposition: 'inline'
            });
            return `<img${before}src=${quote}cid:${cid}${quote}${after}>`;
          }

          const isLocalOrBrandAsset =
            src.startsWith('/') ||
            /https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?\//i.test(src) ||
            /logo-transparent\.svg|gfk-custom-logo\.webp|android-chrome-/i.test(src);

          if (isLocalOrBrandAsset) {
            const loaded = loadLocalLogoBuffer(src);
            if (loaded) {
              const cid = `company-logo-${++imgSeq}@gfkholidays.com`;
              cidBySource.set(src, cid);
              inlineAttachments.push({
                filename: `company-logo-${imgSeq}.${loaded.ext}`,
                content: loaded.buf,
                cid,
                contentType: loaded.mime,
                contentDisposition: 'inline'
              });
              return `<img${before}src=${quote}cid:${cid}${quote}${after}>`;
            }
          }

          return fullMatch;
        }
      );

      return { html: rewrittenHtml, inlineAttachments };
    };

    const { html: emailHtmlWithCids, inlineAttachments } = prepareSmtpEmailImages(html);
    const allSmtpAttachments = [
      ...inlineAttachments.map((img) => ({
        filename: img.filename,
        content: img.content,
        cid: img.cid,
        contentType: img.contentType,
        contentDisposition: img.contentDisposition
      })),
      ...validatedAttachments.map((a) => ({
        filename: a.filename,
        content: a.contentBuffer,
        contentType: a.contentType
      }))
    ];

    if (smtpUser && smtpPass) {
      try {
        const transporter = buildSmtpTransporter({
          host: smtpHost,
          port: smtpPort,
          user: smtpUser,
          pass: smtpPass
        });
        const fromHeader = fromName ? `"${fromName.replace(/"/g, '')}" <${smtpUser}>` : smtpUser;
        const info = await transporter.sendMail({
          from: fromHeader,
          to: rawTo,
          cc: rawCc || undefined,
          replyTo: replyTo || fromEmail || smtpUser,
          subject,
          html: emailHtmlWithCids || undefined,
          text: text || undefined,
          ...(allSmtpAttachments.length > 0 ? { attachments: allSmtpAttachments } : {})
        });

        appendMailLog({
          id: logId,
          timestamp: nowIso,
          bookingId,
          categoryKey,
          categoryLabel,
          to: rawTo,
          cc: rawCc || undefined,
          subject,
          status: 'SENT',
          provider: 'smtp',
          messageId: info.messageId,
          ...(attachmentNames.length > 0 ? { attachments: attachmentNames } : {})
        });

        return res.json({
          ok: true,
          provider: 'smtp',
          messageId: info.messageId,
          accepted: info.accepted,
          deliveredTo: rawTo,
          cc: rawCc || undefined,
          attachments: attachmentNames
        });
      } catch (err: any) {
        const errMsg = err?.message || 'SMTP transport failed';
        appendMailLog({
          id: logId,
          timestamp: nowIso,
          bookingId,
          categoryKey,
          categoryLabel,
          to: rawTo,
          cc: rawCc || undefined,
          subject,
          status: 'FAILED',
          provider: 'smtp',
          error: errMsg,
          ...(attachmentNames.length > 0 ? { attachments: attachmentNames } : {})
        });
        return res.status(502).json({
          ok: false,
          code: 'SMTP_SEND_FAILED',
          error: errMsg
        });
      }
    }

    if (resendKey) {
      try {
        const resendAttachments: Array<{ filename: string; content: string; content_id?: string }> = [
          ...inlineAttachments.map((img) => ({
            filename: img.filename,
            content: img.content.toString('base64'),
            content_id: img.cid
          })),
          ...validatedAttachments.map((a) => ({
            filename: a.filename,
            content: a.contentBase64
          }))
        ];
        const resendPayload: Record<string, any> = {
          from: `${fromName} <${fromEmail}>`,
          to: rawTo.split(',').map((s) => s.trim()).filter(Boolean),
          subject,
          html: emailHtmlWithCids || `<p>${text}</p>`,
          reply_to: replyTo || fromEmail
        };
        if (rawCc) {
          resendPayload.cc = rawCc.split(',').map((s) => s.trim()).filter(Boolean);
        }
        if (resendAttachments.length > 0) {
          resendPayload.attachments = resendAttachments;
        }

        const rRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${resendKey}`
          },
          body: JSON.stringify(resendPayload)
        });
        const rData: any = await rRes.json().catch(() => ({}));
        if (!rRes.ok) {
          throw new Error(rData?.message || `Resend HTTP ${rRes.status}`);
        }

        appendMailLog({
          id: logId,
          timestamp: nowIso,
          bookingId,
          categoryKey,
          categoryLabel,
          to: rawTo,
          cc: rawCc || undefined,
          subject,
          status: 'SENT',
          provider: 'resend',
          messageId: rData?.id,
          ...(attachmentNames.length > 0 ? { attachments: attachmentNames } : {})
        });
        return res.json({
          ok: true,
          provider: 'resend',
          messageId: rData?.id,
          deliveredTo: rawTo,
          cc: rawCc || undefined,
          attachments: attachmentNames
        });
      } catch (err: any) {
        const errMsg = err?.message || 'Resend dispatch failed';
        appendMailLog({
          id: logId,
          timestamp: nowIso,
          bookingId,
          categoryKey,
          categoryLabel,
          to: rawTo,
          cc: rawCc || undefined,
          subject,
          status: 'FAILED',
          provider: 'resend',
          error: errMsg,
          ...(attachmentNames.length > 0 ? { attachments: attachmentNames } : {})
        });
        return res.status(502).json({
          ok: false,
          code: 'RESEND_SEND_FAILED',
          error: errMsg
        });
      }
    }

    const missingMsg = 'SMTP credentials are not configured yet. Open Admin Portal -> Email Routing to set SMTP Host, Port, Username, and App Password.';
    appendMailLog({
      id: logId,
      timestamp: nowIso,
      bookingId,
      categoryKey,
      categoryLabel,
      to: rawTo,
      cc: rawCc || undefined,
      subject,
      status: 'FAILED',
      provider: 'none',
      error: missingMsg
    });
    return res.status(400).json({
      ok: false,
      code: 'SMTP_NOT_CONFIGURED',
      error: missingMsg
    });
  });

  // Helper used by Admin Password Reset to email single-use recovery token via configured SMTP or Resend
  const sendAdminResetEmail = async (params: {
    to: string;
    adminId: string;
    resetToken: string;
    expiresMinutes: number;
  }): Promise<boolean> => {
    try {
      const { config: storedSmtp } = await readServerSmtpConfigAsync(false);
      const subject = 'GFK Holidays Admin Password Reset Code (15-Minute Single-Use)';
      const text = [
        `A password reset was requested for Admin ID: ${params.adminId}.`,
        `Single-use reset token (expires in ${params.expiresMinutes} minutes):`,
        params.resetToken,
        '',
        'If you did not request this reset, ignore this email — your password has not changed.'
      ].join('\n');
      const html = `<div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="margin:0 0 12px;color:#0f172a;">GFK Holidays Admin Password Reset</h2>
        <p style="color:#334155;font-size:14px;">A password reset was requested for Admin ID <strong>${params.adminId.replace(/[<>&]/g, '')}</strong>.</p>
        <p style="color:#334155;font-size:14px;">Enter this single-use reset token within <strong>${params.expiresMinutes} minutes</strong>:</p>
        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:12px 16px;font-family:monospace;font-size:15px;letter-spacing:1px;word-break:break-all;color:#0f172a;">${params.resetToken}</div>
        <p style="color:#64748b;font-size:12px;margin-top:16px;">If you did not request this reset, you can safely ignore this email.</p>
      </div>`;

      if (storedSmtp.smtpUser && storedSmtp.smtpPass) {
        const transporter = buildSmtpTransporter({
          host: storedSmtp.smtpHost,
          port: storedSmtp.smtpPort,
          user: storedSmtp.smtpUser,
          pass: storedSmtp.smtpPass
        });
        await transporter.sendMail({
          from: `"${storedSmtp.fromName.replace(/"/g, '')}" <${storedSmtp.smtpUser}>`,
          to: params.to,
          subject,
          text,
          html
        });
        return true;
      }
      if (process.env.RESEND_API_KEY) {
        const rRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.RESEND_API_KEY}`
          },
          body: JSON.stringify({
            from: `${storedSmtp.fromName} <${storedSmtp.fromEmail}>`,
            to: [params.to],
            subject,
            text,
            html
          })
        });
        return rRes.ok;
      }
    } catch (err) {
      console.warn('[Admin Reset Email] Dispatch failed:', err);
    }
    return false;
  };

  // Server-authoritative payment confirmation hook (invoked ONLY by verified Stripe webhook or Stripe API verification)
  const applyVerifiedPaymentToBooking = (update: {
    bookingId: string;
    stripeSessionId?: string;
    paymentIntent?: string;
    amountPaidMinor?: number;
    amountPaidMajor?: number;
    currency?: string;
    paymentPlan?: string;
    paymentMode?: 'sandbox' | 'live';
    verifiedBy: 'stripe_webhook' | 'stripe_api';
    eventId?: string;
  }) => {
    const bookingsEntry = store.collections.bookings;
    if (!bookingsEntry || !Array.isArray(bookingsEntry.data)) return;
    const idx = bookingsEntry.data.findIndex(
      (b: any) => String(b?.id || '').trim().toUpperCase() === String(update.bookingId || '').trim().toUpperCase()
    );
    if (idx === -1) return;
    const existing = bookingsEntry.data[idx];
    const normalizedPlan = String(update.paymentPlan || existing.paymentPlan || '').toLowerCase();
    const isDeposit = normalizedPlan === 'deposit_30';
    const nextPaymentStatus = isDeposit ? 'PARTIAL_DEPOSIT' : 'PAID';
    bookingsEntry.data[idx] = {
      ...existing,
      status: 'CONFIRMED',
      paymentStatus: nextPaymentStatus,
      paymentVerifiedBy: update.verifiedBy,
      stripeSessionId: update.stripeSessionId || existing.stripeSessionId,
      stripePaymentIntentId: update.paymentIntent || existing.stripePaymentIntentId,
      stripePaymentIntent: update.paymentIntent || existing.stripePaymentIntent,
      paymentMode: update.paymentMode || existing.paymentMode,
      paidAt: existing.paidAt || new Date().toISOString(),
      verifiedPaymentCurrency: update.currency || existing.verifiedPaymentCurrency,
      verifiedPaymentAmount: update.amountPaidMajor ?? existing.verifiedPaymentAmount
    };
    bookingsEntry.updatedAt = Date.now();
    saveStoreToDisk(store);
  };

  const getBookingById = (bookingId: string) => {
    const list = Array.isArray(store.collections.bookings?.data)
      ? store.collections.bookings.data
      : [];
    const target = String(bookingId || '').trim().toUpperCase();
    return list.find((b: any) => String(b?.id || '').trim().toUpperCase() === target) || null;
  };

  // Admin Portal & B2B Agent Authentication Routes
  registerAdminAuthRoutes(app, {
    dataDir: DATA_DIR,
    getFirebaseApiKey: () => getServerFirebaseConfig().apiKey,
    getFirestoreBaseUrl: () => getFirestoreBaseUrl(),
    getAgents: () => (Array.isArray(store.collections['agents']?.data) ? store.collections['agents'].data : []),
    sendAdminResetEmail
  });

  // Server-authoritative 5-minute checkout reservation holds & concurrent access protection
  registerInventoryHoldRoutes(app, {
    getCollections: () => store.collections,
    broadcastHoldUpdate
  });

  // Modular Domain Route Registrars (see /server/routes/*)
  registerFxGeoRoutes(app);
  registerStripeRoutes(app, PORT, {
    dataDir: DATA_DIR,
    getCollections: () => store.collections,
    onPaymentVerified: applyVerifiedPaymentToBooking,
    validateActiveHold,
    commitInventorySlot,
    rollbackInventoryCommit,
    runWithResourceLock,
    buildResourceKey
  });
  registerSupplierRoutes(app, {
    getBookingById,
    commitInventorySlot,
    rollbackInventoryCommit,
    runWithResourceLock,
    buildResourceKey
  });
  registerSeoRoutes(app, () => store.collections);

  // Reusable system SMTP / Resend dispatcher for OTP verification & Help Center support emails
  const sendSystemEmail = async (params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    replyTo?: string;
    categoryKey?: string;
    categoryLabel?: string;
    bookingId?: string;
  }): Promise<{ ok: boolean; provider?: string; error?: string; code?: string }> => {
    const { config: storedSmtp } = await readServerSmtpConfigAsync(false);
    const logId = `MAIL-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const nowIso = new Date().toISOString();

    if (storedSmtp.smtpUser && storedSmtp.smtpPass) {
      try {
        const transporter = buildSmtpTransporter({
          host: storedSmtp.smtpHost,
          port: storedSmtp.smtpPort,
          user: storedSmtp.smtpUser,
          pass: storedSmtp.smtpPass
        });
        const fromHeader = storedSmtp.fromName
          ? `"${storedSmtp.fromName.replace(/"/g, '')}" <${storedSmtp.smtpUser}>`
          : storedSmtp.smtpUser;
        const info = await transporter.sendMail({
          from: fromHeader,
          to: params.to,
          replyTo: params.replyTo || storedSmtp.fromEmail || storedSmtp.smtpUser,
          subject: params.subject,
          html: params.html,
          text: params.text
        });
        appendMailLog({
          id: logId,
          timestamp: nowIso,
          bookingId: params.bookingId,
          categoryKey: params.categoryKey,
          categoryLabel: params.categoryLabel,
          to: params.to,
          subject: params.subject,
          status: 'SENT',
          provider: 'smtp',
          messageId: info.messageId
        });
        return { ok: true, provider: 'smtp' };
      } catch (err: any) {
        const errMsg = err?.message || 'SMTP send failed';
        appendMailLog({
          id: logId,
          timestamp: nowIso,
          bookingId: params.bookingId,
          categoryKey: params.categoryKey,
          categoryLabel: params.categoryLabel,
          to: params.to,
          subject: params.subject,
          status: 'FAILED',
          provider: 'smtp',
          error: errMsg
        });
        return { ok: false, code: 'SMTP_SEND_FAILED', error: errMsg };
      }
    }

    if (process.env.RESEND_API_KEY) {
      try {
        const rRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.RESEND_API_KEY}`
          },
          body: JSON.stringify({
            from: `${storedSmtp.fromName} <${storedSmtp.fromEmail}>`,
            to: [params.to],
            reply_to: params.replyTo || storedSmtp.fromEmail,
            subject: params.subject,
            html: params.html,
            text: params.text
          })
        });
        const rData: any = await rRes.json().catch(() => ({}));
        if (!rRes.ok) {
          throw new Error(rData?.message || `Resend HTTP ${rRes.status}`);
        }
        appendMailLog({
          id: logId,
          timestamp: nowIso,
          bookingId: params.bookingId,
          categoryKey: params.categoryKey,
          categoryLabel: params.categoryLabel,
          to: params.to,
          subject: params.subject,
          status: 'SENT',
          provider: 'resend',
          messageId: rData?.id
        });
        return { ok: true, provider: 'resend' };
      } catch (err: any) {
        return { ok: false, code: 'RESEND_SEND_FAILED', error: err?.message || 'Resend failed' };
      }
    }

    return {
      ok: false,
      code: 'SMTP_NOT_CONFIGURED',
      error: 'SMTP credentials are not configured yet.'
    };
  };

  registerCustomerAccessAndSupportRoutes(app, {
    getCollections: () => store.collections,
    saveStore: () => saveStoreToDisk(store),
    getFirebaseApiKey: () => getServerFirebaseConfig().apiKey,
    saveFirestoreDoc: (col, id, payload) => saveFirestoreDocOnServer(col, id, payload),
    deleteFirestoreDoc: (col, id) => deleteFirestoreDocOnServer(col, id),
    runFirestoreQuery: (col, lim) => runQueryCollectionOnServer(col, lim),
    sendSystemEmail
  });

  registerAiConciergeRoutes(app, {
    getCollections: () => store.collections,
    dataDir: DATA_DIR,
    saveFirestoreDoc: (col, id, payload) => saveFirestoreDocOnServer(col, id, payload),
    runFirestoreQuery: (col, lim) => runQueryCollectionOnServer(col, lim)
  });

  // --- APPROVED CUSTOMER REVIEWS FEED ---
  const stripReviewText = (value: unknown, maxLen: number): string =>
    String(value ?? '')
      .replace(/<[^>]*>/g, '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim()
      .slice(0, maxLen);

  app.get('/api/reviews', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const filterProductId = stripReviewText(req.query?.productId, 128);
    try {
      const { baseUrl, apiKey } = getFirestoreBaseUrl();
      const runQueryUrl = `${baseUrl}:runQuery${apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''}`;
      const queryRes = await fetch(runQueryUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'reviews' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'status' },
                op: 'EQUAL',
                value: { stringValue: 'approved' }
              }
            },
            limit: 500
          }
        })
      });
      if (queryRes.ok) {
        const rows = (await queryRes.json()) as any[];
        const reviews = rows
          .filter((r) => r?.document)
          .map((r) => parseFirestoreDoc(r.document))
          .filter((r) => r && r.status === 'approved')
          .filter((r) => !filterProductId || r.productId === filterProductId)
          .sort((a, b) => String(b.createdAt || b.date || '').localeCompare(String(a.createdAt || a.date || '')));
        return res.json({ ok: true, reviews });
      }
    } catch (_e) {}

    const fallbackList = Array.isArray(store.collections.reviews?.data)
      ? store.collections.reviews.data
      : [];
    const approved = fallbackList
      .filter((r: any) => r && r.status === 'approved')
      .filter((r: any) => !filterProductId || r.productId === filterProductId)
      .sort((a: any, b: any) => String(b.createdAt || b.date || '').localeCompare(String(a.createdAt || a.date || '')));
    return res.json({ ok: true, reviews: approved });
  });

  // Global error handler — never leak raw stack traces or internal file paths to clients
  app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[Server Error]', req.method, req.originalUrl, err);
    if (res.headersSent) return;
    const status = Number(err?.status || err?.statusCode) || 500;
    const safeStatus = status >= 400 && status < 600 ? status : 500;
    return res.status(safeStatus).json({
      ok: false,
      code: err?.type === 'entity.too.large' ? 'PAYLOAD_TOO_LARGE' : 'SERVER_ERROR',
      error:
        err?.type === 'entity.too.large'
          ? 'Request payload exceeds allowed size limit.'
          : sanitizeErrorMessage(err, 'An unexpected server error occurred.')
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        maxAge: '1y',
        immutable: true
      })
    );
    app.use(
      express.static(distPath, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        }
      })
    );
    app.get('*all', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

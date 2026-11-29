import express from 'express';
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
  createRateLimiter,
  isAdminRequest,
  registerAdminAuthRoutes,
  requireAdminAuth,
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

let serverReadQuotaExceeded = false;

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

  if (!serverReadQuotaExceeded) {
    try {
      const res = await fetch(`${docUrl}${keyParam ? `?${keyParam}` : ''}`);
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
      if (res.status === 429) {
        serverReadQuotaExceeded = true;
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

async function runQueryCollectionOnServer(collectionName: string, limit = 200): Promise<any[] | null> {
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

function saveStoreToDisk(store: CmsStore) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const serialized = JSON.stringify(store);
    fs.writeFileSync(STORE_FILE, serialized, 'utf-8');
    if (fs.existsSync(path.join(__dirname, 'public'))) {
      fs.writeFileSync(PUBLIC_SEED_FILE, serialized, 'utf-8');
    }
  } catch (err) {
    console.warn('[CMS Store] Failed to write store file:', err);
  }
}

const store: CmsStore = loadStoreFromDisk();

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
        runQueryCollectionOnServer(colName, 200)
      ]);

      let nextData: any[] | null = null;
      let nextUpdatedAt = 0;

      const itemsJson = snapDoc?.fields?.itemsJson?.stringValue;
      if (itemsJson) {
        try {
          const parsedSnap = JSON.parse(itemsJson);
          if (Array.isArray(parsedSnap)) {
            nextData = parsedSnap;
            nextUpdatedAt = Number(snapDoc?.fields?.updatedAt?.integerValue || 0);
          }
        } catch (_e) {}
      }

      const queryMaxTs = Array.isArray(queryDocs)
        ? queryDocs.reduce((m, d) => Math.max(m, Number(d?._updatedAt) || 0), 0)
        : 0;

      if (Array.isArray(queryDocs) && queryDocs.length > 0 && (!nextData || queryMaxTs > nextUpdatedAt)) {
        nextData = queryDocs;
        nextUpdatedAt = queryMaxTs;
      }

      const localUpdatedAt = Number(store.collections[colName]?.updatedAt) || 0;
      if (nextData && (nextData.length > 0 || colName === 'reviews') && nextUpdatedAt >= localUpdatedAt) {
        store.collections[colName] = {
          data: nextData,
          updatedAt: nextUpdatedAt || Date.now(),
        };
        changed = true;
        onSeeded?.(colName, store.collections[colName]);
        console.log(`[CMS Store] Synced '${colName}' from Firestore (${nextData.length} docs)`);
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

  app.use(express.json({ limit: '50mb' }));

  const isAllowedOrigin = (rawOrigin: string, reqHost?: string): boolean => {
    try {
      const parsed = new URL(rawOrigin);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      const currentHost = String(reqHost || '').split(':')[0].toLowerCase();
      const appHost = process.env.APP_URL
        ? (() => {
            try {
              return new URL(process.env.APP_URL).hostname.toLowerCase();
            } catch {
              return '';
            }
          })()
        : '';
      return (
        (Boolean(currentHost) && host === currentHost) ||
        (Boolean(appHost) && host === appHost) ||
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === 'gfkholidays.com' ||
        host.endsWith('.gfkholidays.com') ||
        host === 'aistudio.google.com'
      );
    } catch {
      return false;
    }
  };

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');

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
      'Content-Type, Authorization, X-CSRF-Token, X-Requested-With, X-Hold-Token, X-Firebase-Auth, Range, X-Video-Type, X-Video-Name'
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

  // Session-cookie CSRF token issuer + server-side CSRF validation for all state-changing /api routes
  registerCsrfRoutes(app);
  app.use(
    '/api',
    requireCsrfProtection({
      isAllowedOrigin,
      exemptPaths: [
        '/api/webhooks/globaltix',
        '/api/suppliers/availability',
        '/api/suppliers/booking-details',
        '/api/holds/acquire',
        '/api/holds/verify',
        '/api/holds/complete',
        '/api/holds/release',
        '/api/stripe-cancel-release'
      ]
    })
  );

  const sseClients = new Set<express.Response>();
  const PRIVATE_CMS_COLLECTIONS = new Set(['agents', 'bookings', 'flight_inquiries']);
  const PUBLIC_APPEND_COLLECTIONS = new Set(['bookings', 'flight_inquiries', 'reviews']);

  const sanitizeCollectionForPublic = (collection: string, data: any[]): any[] => {
    if (PRIVATE_CMS_COLLECTIONS.has(collection)) return [];
    if (collection === 'settings') {
      return data.map((item) => sanitizeSettingsForPublic(item));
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

  app.get('/api/cms', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (isAdminRequest(req)) {
      return res.json({ collections: store.collections });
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
    const isAdmin = isAdminRequest(req);
    if (!isAdmin && PRIVATE_CMS_COLLECTIONS.has(col)) {
      return res.json({ data: [], updatedAt: 0 });
    }
    const entry = store.collections[col];
    if (!entry) {
      return res.json({ data: null, updatedAt: 0 });
    }
    if (!isAdmin) {
      return res.json({
        data: sanitizeCollectionForPublic(col, entry.data),
        updatedAt: entry.updatedAt
      });
    }
    return res.json(entry);
  });

  app.post('/api/cms/:collection', (req, res) => {
    const col = String(req.params.collection || '').trim();
    const incomingData = req.body?.data;
    const incomingUpdatedAt = Number(req.body?.updatedAt) || Date.now();
    const isAdmin = isAdminRequest(req);

    if (!Array.isArray(incomingData)) {
      return res.status(400).json({ error: 'Expected data array' });
    }

    if (!isAdmin) {
      if (!PUBLIC_APPEND_COLLECTIONS.has(col)) {
        return res.status(401).json({
          ok: false,
          code: 'ADMIN_AUTH_REQUIRED',
          error: 'Admin sign-in is required to modify this collection.'
        });
      }
      // For public guest bookings, flight inquiries & reviews: allow additive merges only (block wipes/mass overwrites)
      const existingList = Array.isArray(store.collections[col]?.data)
        ? store.collections[col].data
        : [];
      const existingById = new Map<string, any>();
      for (const item of existingList) {
        if (item?.id) existingById.set(String(item.id), item);
      }
      let addedCount = 0;
      for (const item of incomingData) {
        if (!item || typeof item !== 'object' || !item.id) continue;
        const id = String(item.id);
        if (!existingById.has(id)) {
          existingById.set(id, item);
          addedCount += 1;
        } else if (col === 'bookings') {
          // Allow guest checkout flow to update payment/supplier metadata on a freshly created booking (< 2 hours old)
          const prev = existingById.get(id);
          const createdTs = prev?.createdAt ? Date.parse(String(prev.createdAt)) : 0;
          const isRecent = !createdTs || Date.now() - createdTs < 24 * 60 * 60 * 1000;
          if (isRecent) {
            existingById.set(id, { ...prev, ...item });
          }
        }
      }
      if (addedCount > 5) {
        return res.status(400).json({ ok: false, error: 'Too many records submitted at once.' });
      }
      const mergedEntry: CollectionEntry = {
        data: Array.from(existingById.values()),
        updatedAt: incomingUpdatedAt
      };
      store.collections[col] = mergedEntry;
      saveStoreToDisk(store);
      return res.json({ ok: true, updatedAt: mergedEntry.updatedAt });
    }

    const entry: CollectionEntry = {
      data: incomingData,
      updatedAt: incomingUpdatedAt,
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

    return res.json({ ok: true, updatedAt: entry.updatedAt });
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
    requireAdminAuth,
    express.raw({ type: '*/*', limit: '20mb' }),
    (req, res) => {
      try {
        const key = String(req.params.key || 'hero_background_video').replace(
          /[^a-zA-Z0-9_-]/g,
          ''
        );
        if (!fs.existsSync(VIDEOS_DIR)) {
          fs.mkdirSync(VIDEOS_DIR, { recursive: true });
        }
        const buf = req.body;
        if (!Buffer.isBuffer(buf) || buf.length === 0) {
          return res.status(400).json({ error: 'Empty video chunk buffer' });
        }

        const chunkIndex = Math.max(0, Number(req.query.index || 0));
        const totalChunks = Math.max(1, Number(req.query.total || 1));
        const contentType = String(
          req.query.videoType ||
            req.headers['x-video-type'] ||
            req.headers['content-type'] ||
            'video/mp4'
        );
        const fileName = String(
          req.query.fileName || req.headers['x-video-name'] || 'uploaded-video.mp4'
        );

        const partPath = path.join(VIDEOS_DIR, `${key}.part`);
        const videoPath = path.join(VIDEOS_DIR, `${key}.bin`);
        const metaPath = path.join(VIDEOS_DIR, `${key}.meta.json`);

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

        if (fs.existsSync(videoPath)) {
          try {
            fs.unlinkSync(videoPath);
          } catch (_e) {}
        }
        fs.renameSync(partPath, videoPath);

        const result = finalizeUploadedVideo(key, videoPath, metaPath, contentType, fileName);
        return res.json(result);
      } catch (err: any) {
        console.error('[CMS Video Chunk Upload Error]:', err);
        return res.status(500).json({ error: err?.message || 'Failed to save video chunk' });
      }
    }
  );

  app.post(
    '/api/cms-video/:key',
    requireAdminAuth,
    express.raw({ type: '*/*', limit: '250mb' }),
    (req, res) => {
      try {
        const key = String(req.params.key || 'hero_background_video').replace(
          /[^a-zA-Z0-9_-]/g,
          ''
        );
        if (!fs.existsSync(VIDEOS_DIR)) {
          fs.mkdirSync(VIDEOS_DIR, { recursive: true });
        }
        const buf = req.body;
        if (!Buffer.isBuffer(buf) || buf.length === 0) {
          return res.status(400).json({ error: 'Empty video buffer' });
        }
        const contentType = String(
          req.headers['x-video-type'] || req.headers['content-type'] || 'video/mp4'
        );
        const fileName = String(req.headers['x-video-name'] || 'uploaded-video.mp4');
        const videoPath = path.join(VIDEOS_DIR, `${key}.bin`);
        const metaPath = path.join(VIDEOS_DIR, `${key}.meta.json`);

        fs.writeFileSync(videoPath, buf);
        const result = finalizeUploadedVideo(key, videoPath, metaPath, contentType, fileName);
        return res.json(result);
      } catch (err: any) {
        console.error('[CMS Video Upload Error]:', err);
        return res.status(500).json({ error: err?.message || 'Failed to save video' });
      }
    }
  );

  app.post('/api/firebase-config', requireAdminAuth, (req, res) => {
    try {
      const cfg = req.body;
      if (!cfg || !cfg.projectId || !cfg.apiKey) {
        return res.status(400).json({ error: 'Invalid Firebase config' });
      }
      const configPath = path.join(__dirname, 'firebase-applet-config.json');
      fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), 'utf-8');
      return res.json({ ok: true, config: cfg });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to save Firebase config' });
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

  app.delete('/api/cms-video/:key', requireAdminAuth, (req, res) => {
    try {
      const key = String(req.params.key || 'hero_background_video').replace(
        /[^a-zA-Z0-9_-]/g,
        ''
      );
      const videoPath = path.join(VIDEOS_DIR, `${key}.bin`);
      const metaPath = path.join(VIDEOS_DIR, `${key}.meta.json`);
      const publicUploadPath = path.join(PUBLIC_UPLOADS_DIR, `${key}.mp4`);
      if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
      if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
      if (fs.existsSync(publicUploadPath)) fs.unlinkSync(publicUploadPath);
      return res.json({ ok: true });
    } catch (_e) {
      return res.json({ ok: false });
    }
  });

  // Persistent Catalog Photo Upload & Stream (/api/cms-photo/:key)
  const PHOTOS_DIR = path.join(DATA_DIR, 'photos');
  const PUBLIC_PHOTOS_DIR = path.join(PUBLIC_UPLOADS_DIR, 'photos');

  app.post('/api/cms-photo/:key', requireAdminAuth, async (req, res) => {
    try {
      const key = String(req.params.key || `photo_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');
      const dataUrl = String(req.body?.dataUrl || '').trim();
      const fileName = String(req.body?.fileName || `${key}.webp`);
      const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (!match) {
        return res.status(400).json({ ok: false, error: 'Invalid image dataUrl payload' });
      }
      const contentType = String(req.body?.contentType || match[1] || 'image/webp');
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length === 0 || buffer.length > 900 * 1024) {
        return res.status(400).json({ ok: false, error: 'Image too large after compression (max 900KB)' });
      }

      const version = Date.now();
      try {
        if (!fs.existsSync(PHOTOS_DIR)) fs.mkdirSync(PHOTOS_DIR, { recursive: true });
        fs.writeFileSync(path.join(PHOTOS_DIR, `${key}.bin`), buffer);
        fs.writeFileSync(
          path.join(PHOTOS_DIR, `${key}.meta.json`),
          JSON.stringify({ contentType, fileName, updatedAt: version }),
          'utf-8'
        );
        if (!fs.existsSync(PUBLIC_PHOTOS_DIR)) fs.mkdirSync(PUBLIC_PHOTOS_DIR, { recursive: true });
        fs.writeFileSync(path.join(PUBLIC_PHOTOS_DIR, `${key}.webp`), buffer);
      } catch (diskErr) {
        console.warn('[CMS Photo] Non-fatal disk write warning:', diskErr);
      }

      // Persist in Firestore cms_photos so image survives container redeploys
      const firebaseIdToken = String(req.headers['x-firebase-auth'] || '').trim() || undefined;
      await saveFirestoreDocOnServer(
        'cms_photos',
        key,
        {
          id: key,
          dataUrl,
          contentType,
          fileName,
          updatedAt: version
        },
        firebaseIdToken
      ).catch(() => {});

      return res.json({
        ok: true,
        photoUrl: `/api/cms-photo/${key}?v=${version}`,
        staticUrl: `/uploads/photos/${key}.webp?v=${version}`,
        key
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to save photo' });
    }
  });

  app.get('/api/cms-photo/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!key) return res.status(400).send('Invalid photo key');

      const binPath = path.join(PHOTOS_DIR, `${key}.bin`);
      const metaPath = path.join(PHOTOS_DIR, `${key}.meta.json`);
      if (fs.existsSync(binPath)) {
        let contentType = 'image/webp';
        if (fs.existsSync(metaPath)) {
          try {
            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
            if (meta?.contentType) contentType = meta.contentType;
          } catch (_e) {}
        }
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        return fs.createReadStream(binPath).pipe(res);
      }

      const firestoreDoc = await fetchFirestoreDocOnServer('cms_photos', key);
      if (firestoreDoc?.fields?.dataUrl?.stringValue) {
        const parsed = parseFirestoreDoc(firestoreDoc);
        const match = String(parsed.dataUrl || '').match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (match) {
          const contentType = parsed.contentType || match[1] || 'image/webp';
          const buf = Buffer.from(match[2], 'base64');
          try {
            if (!fs.existsSync(PHOTOS_DIR)) fs.mkdirSync(PHOTOS_DIR, { recursive: true });
            fs.writeFileSync(binPath, buf);
            fs.writeFileSync(
              metaPath,
              JSON.stringify({ contentType, fileName: parsed.fileName || `${key}.webp`, updatedAt: parsed.updatedAt || Date.now() }),
              'utf-8'
            );
          } catch (_e) {}
          res.setHeader('Content-Type', contentType);
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          return res.send(buf);
        }
      }

      return res.status(404).send('Photo not found');
    } catch (err: any) {
      return res.status(500).send('Failed to load photo');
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

  const normalizeSmtpConfig = (saved: Partial<ServerSmtpConfig>): ServerSmtpConfig => ({
    smtpHost: String(saved.smtpHost || process.env.SMTP_HOST || 'smtp.gmail.com').trim(),
    smtpPort: String(saved.smtpPort || process.env.SMTP_PORT || '465').trim(),
    smtpUser: String(saved.smtpUser || process.env.SMTP_USER || '').trim(),
    smtpPass: String(saved.smtpPass || process.env.SMTP_PASS || '').trim(),
    fromEmail: String(
      saved.fromEmail || process.env.SMTP_FROM || saved.smtpUser || process.env.SMTP_USER || 'booking@gfkholidays.com'
    ).trim(),
    fromName: String(saved.fromName || process.env.SMTP_FROM_NAME || 'GFK Holidays Malaysia').trim(),
    updatedAt: saved.updatedAt
  });

  const writeLocalSmtpConfig = (next: ServerSmtpConfig) => {
    memorySmtpCache = next;
    memorySmtpFetchedAt = Date.now();
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(SMTP_CONFIG_FILE, JSON.stringify(next, null, 2), 'utf-8');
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
      fs.writeFileSync(MAIL_LOGS_FILE, JSON.stringify(next, null, 2), 'utf-8');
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

  app.get('/api/smtp-config', requireAdminAuth, async (_req, res) => {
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

  app.post('/api/smtp-config', requireAdminAuth, async (req, res) => {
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

      const dbSave = await saveFirestoreDocOnServer('email_config', 'smtp', {
        id: 'smtp',
        smtpHost: next.smtpHost,
        smtpPort: next.smtpPort,
        smtpUser: next.smtpUser,
        smtpPass: next.smtpPass,
        fromEmail: next.fromEmail,
        fromName: next.fromName,
        updatedAt: next.updatedAt
      });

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
        error: err?.message || 'SMTP server verification failed'
      });
    }
  });

  app.get('/api/mail-logs', requireAdminAuth, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const logs = await readMailLogsAsync();
    return res.json({ ok: true, logs });
  });

  app.delete('/api/mail-logs', requireAdminAuth, async (_req, res) => {
    try {
      if (fs.existsSync(MAIL_LOGS_FILE)) {
        fs.writeFileSync(MAIL_LOGS_FILE, '[]', 'utf-8');
      }
      await saveFirestoreDocOnServer('email_config', 'mail_logs', {
        id: 'mail_logs',
        itemsJson: '[]',
        updatedAt: new Date().toISOString()
      });
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to clear mail logs' });
    }
  });

  const emailRateLimit = createRateLimiter({ windowMs: 10 * 60 * 1000, maxAttempts: 20 });
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
      .map((s: any) => String(s || '').trim())
      .filter((s: string) => EMAIL_REGEX.test(s));
    const ccList = (Array.isArray(body.cc) ? body.cc : String(body.cc || '').split(','))
      .map((s: any) => String(s || '').trim())
      .filter((s: string) => EMAIL_REGEX.test(s));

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

    const rawTo = toList.join(', ');
    const rawCc = ccList.join(', ');
    const subject = String(body.subject || '').trim().slice(0, 240) || 'GFK Holidays Notification';
    const html = String(body.html || '').slice(0, 250_000);
    const text = String(body.text || '').trim().slice(0, 50_000);
    const replyToRaw = String(body.replyTo || '').trim();
    const replyTo = EMAIL_REGEX.test(replyToRaw) ? replyToRaw : '';
    const categoryKey = body.categoryKey ? String(body.categoryKey).slice(0, 60) : undefined;
    const categoryLabel = body.categoryLabel ? String(body.categoryLabel).slice(0, 120) : undefined;
    const bookingId = body.bookingId ? String(body.bookingId).slice(0, 80) : undefined;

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

  // Admin Portal & B2B Agent Authentication Routes
  registerAdminAuthRoutes(app, {
    dataDir: DATA_DIR,
    getFirebaseApiKey: () => getServerFirebaseConfig().apiKey,
    getFirestoreBaseUrl: () => getFirestoreBaseUrl(),
    getAgents: () => (Array.isArray(store.collections['agents']?.data) ? store.collections['agents'].data : [])
  });

  // Server-authoritative 5-minute checkout reservation holds & concurrent access protection
  registerInventoryHoldRoutes(app, {
    getCollections: () => store.collections,
    broadcastHoldUpdate
  });

  // Modular Domain Route Registrars (see /server/routes/*)
  registerFxGeoRoutes(app);
  registerStripeRoutes(app, PORT, {
    validateActiveHold,
    commitInventorySlot,
    rollbackInventoryCommit,
    runWithResourceLock,
    buildResourceKey
  });
  registerSupplierRoutes(app, {
    commitInventorySlot,
    rollbackInventoryCommit,
    runWithResourceLock,
    buildResourceKey
  });
  registerSeoRoutes(app, () => store.collections);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*all', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

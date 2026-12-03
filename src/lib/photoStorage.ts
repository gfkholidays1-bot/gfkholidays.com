import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { doc, deleteDoc, setDoc, getDoc } from 'firebase/firestore';
import {
  fetchFirestoreDocRest,
  getAdminFirebaseAuth,
  getAdminFirebaseFirestore,
  getAdminFirebaseStorage,
  getFirebaseFirestore,
  inspectFirebaseStorage
} from './firebase';
import { getAdminAuthHeaders } from './adminSession';
import { apiFetch } from './csrf';
import heroMalaysiaFallbackImg from '../assets/images/hero_malaysia_editorial_1795960881864.jpg';

export const DEFAULT_VERIFIED_FALLBACK_PHOTO = heroMalaysiaFallbackImg;

const BROKEN_UNSPLASH_REWRITES: Array<[string, string]> = [
  ['photo-1596422846543-75c6fc1f4767', 'photo-1596422846543-75c6fc197f07'],
  ['photo-1509144933932-a5e012920fca', 'photo-1596422846543-75c6fc197f07'],
  ['photo-1500930287596-c1ecadcbee7e', 'photo-1540202404-a2f29016b523']
];

/**
 * Rewrites known dead Unsplash photo IDs saved in legacy Firestore/JSON records
 * so every card and fallback renders a verified HTTP 200 photograph.
 */
export function repairKnownBrokenPhotoUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let out = rawUrl;
  for (const [brokenId, workingId] of BROKEN_UNSPLASH_REWRITES) {
    if (out.includes(brokenId)) {
      out = out.split(brokenId).join(workingId);
    }
  }
  return out;
}

export const MAX_RAW_PHOTO_MB = 15;
export const MAX_RAW_PHOTO_BYTES = MAX_RAW_PHOTO_MB * 1024 * 1024;
export const MAX_COMPRESSED_BINARY_BYTES = 540 * 1024; // 540KB binary (~720KB base64 — safely under Firestore 1MB & Express 900KB)
export const MAX_COMPRESSED_DATAURL_CHARS = 740 * 1024;
export const MAX_PHOTOS_PER_SERVICE = 12;

const BLOCKED_IMAGE_EXTENSIONS = /\.(heic|heif|tiff?|bmp|raw|cr2|nef|arw|psd|svg|pdf|mp4|mov)$/i;
const ALLOWED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|gif|avif)$/i;

export function validatePhotoFileBeforeUpload(file: File): { ok: boolean; error?: string } {
  const name = file?.name || 'selected file';
  if (!file || file.size === 0) {
    return { ok: false, error: `"${name}" is empty (0 bytes). Please choose a valid image.` };
  }
  if (file.size > MAX_RAW_PHOTO_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      error: `"${name}" is ${mb} MB (max ${MAX_RAW_PHOTO_MB} MB per photo). Resize or compress it below ${MAX_RAW_PHOTO_MB} MB and retry.`
    };
  }
  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/svg+xml' || mime === 'image/heic' || mime === 'image/heif' || BLOCKED_IMAGE_EXTENSIONS.test(name)) {
    return {
      ok: false,
      error: `"${name}" uses an unsupported format (${mime || name.split('.').pop()?.toUpperCase()}). Please upload JPG, PNG, or WebP images only.`
    };
  }
  if (mime && !mime.startsWith('image/')) {
    return {
      ok: false,
      error: `"${name}" is not an image file (${mime}). Please select JPG, PNG, or WebP photos.`
    };
  }
  if (!mime && !ALLOWED_IMAGE_EXTENSIONS.test(name)) {
    return {
      ok: false,
      error: `"${name}" could not be verified as a JPG, PNG, or WebP photo. Please re-save it as JPG or WebP.`
    };
  }
  return { ok: true };
}

export interface UploadedPhotoResult {
  url: string;
  backend: 'firebase-storage' | 'server-firestore' | 'data-url';
  sizeKb?: number;
}

export interface ParsedPhotoPosition {
  src: string;
  x: number;
  y: number;
  objectPosition: string;
  hasCustomPosition: boolean;
}

const POS_HASH_REGEX = /#pos=(\d{1,3}(?:\.\d+)?),(\d{1,3}(?:\.\d+)?)$/i;

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Extracts optional focal position encoded as `#pos=X,Y` at the end of a photo URL or key.
 * Returns a clean `src` (safe for `<img src>` and CDN query transforms) plus CSS `objectPosition`.
 */
export function parsePhotoPosition(rawUrl?: string): ParsedPhotoPosition {
  if (!rawUrl) {
    return { src: '', x: 50, y: 50, objectPosition: '50% 50%', hasCustomPosition: false };
  }
  const trimmed = rawUrl.trim();
  const match = trimmed.match(POS_HASH_REGEX);
  if (!match) {
    return { src: trimmed, x: 50, y: 50, objectPosition: '50% 50%', hasCustomPosition: false };
  }
  const x = clampPercent(parseFloat(match[1]));
  const y = clampPercent(parseFloat(match[2]));
  const cleanSrc = trimmed.slice(0, match.index);
  return {
    src: cleanSrc,
    x,
    y,
    objectPosition: `${x}% ${y}%`,
    hasCustomPosition: true
  };
}

/**
 * Attaches or updates `#pos=X,Y` on a photo URL or stock key without breaking query parameters.
 */
export function attachPhotoPosition(rawUrl: string, x: number, y: number): string {
  const { src } = parsePhotoPosition(rawUrl);
  if (!src) return '';
  const cx = clampPercent(x);
  const cy = clampPercent(y);
  if (cx === 50 && cy === 50) return src;
  return `${src}#pos=${cx},${cy}`;
}

/**
 * Optimizes known external CDN URLs (e.g., Unsplash) to crisp WebP sizing for fast loading.
 * Preserves local `/api/cms-photo/*`, Firebase Storage, and `data:` URLs unchanged.
 */
export function getOptimizedImageUrl(rawUrl: string, targetWidth = 960, quality = 86): string {
  const repaired = repairKnownBrokenPhotoUrl(rawUrl);
  const { src } = parsePhotoPosition(repaired);
  if (!src) return '';
  if (src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('/')) {
    return src;
  }
  try {
    if (src.includes('images.unsplash.com/')) {
      const u = new URL(src);
      u.searchParams.set('auto', 'format');
      u.searchParams.set('fit', 'crop');
      u.searchParams.set('fm', 'webp');
      u.searchParams.set('w', String(Math.max(240, Math.min(1800, targetWidth))));
      u.searchParams.set('q', String(Math.max(60, Math.min(94, quality))));
      return u.toString();
    }
  } catch {
    // Keep original URL if malformed
  }
  return src;
}

const cmsPhotoMemoryCache = new Map<string, string | null>();
const cmsPhotoInflightCache = new Map<string, Promise<string | null>>();

/**
 * Recovers an uploaded `/api/cms-photo/:key` image directly from Firestore `cms_photos/{key}`
 * or static `/uploads/photos/{key}.webp` when the live Express photo route 404s or serves SPA HTML.
 */
export async function fetchCmsPhotoDataUrlFromFirestore(rawUrl: string): Promise<string | null> {
  const key = extractCmsPhotoKey(rawUrl);
  if (!key) return null;

  if (cmsPhotoMemoryCache.has(key)) {
    return cmsPhotoMemoryCache.get(key) ?? null;
  }

  const existing = cmsPhotoInflightCache.get(key);
  if (existing) return existing;

  const task = (async (): Promise<string | null> => {
    // 1. Firestore Web SDK single-doc get (works across Cloud Run, ais-pre, Netlify)
    try {
      const db = getFirebaseFirestore();
      const snap = await withTimeout(getDoc(doc(db, 'cms_photos', key)), 6000, 'Firestore photo read');
      if (snap.exists()) {
        const dataUrl = snap.data()?.dataUrl;
        if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
          cmsPhotoMemoryCache.set(key, dataUrl);
          return dataUrl;
        }
      }
    } catch {
      // Fall through to REST + static asset probe
    }

    // 2. Firestore REST single-doc get
    try {
      const restDoc = await fetchFirestoreDocRest('cms_photos', key);
      const dataUrl = restDoc?.fields?.dataUrl?.stringValue;
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
        cmsPhotoMemoryCache.set(key, dataUrl);
        return dataUrl;
      }
    } catch {
      // Fall through to static asset probe
    }

    // 3. Bundled public/uploads/photos static probe (verifying real image content-type vs SPA HTML)
    if (typeof fetch === 'function') {
      for (const ext of ['webp', 'jpg', 'png']) {
        try {
          const staticPath = `/uploads/photos/${encodeURIComponent(key)}.${ext}`;
          const res = await fetch(staticPath, { method: 'HEAD' });
          const ctype = (res.headers.get('content-type') || '').toLowerCase();
          if (res.ok && ctype.startsWith('image/')) {
            cmsPhotoMemoryCache.set(key, staticPath);
            return staticPath;
          }
        } catch {
          // Continue checking next extension
        }
      }
    }

    cmsPhotoMemoryCache.set(key, null);
    return null;
  })().finally(() => {
    cmsPhotoInflightCache.delete(key);
  });

  cmsPhotoInflightCache.set(key, task);
  return task;
}

/**
 * Progressive `onError` handler for raw `<img>` tags: recovers `/api/cms-photo/...` from
 * Firestore/static assets first, then tries repaired `fallbackUrl`, then bundled local asset.
 */
export function handleSmartPhotoError(
  img: HTMLImageElement,
  rawUrl?: string,
  fallbackUrl?: string
): void {
  const trackKey = rawUrl || img.getAttribute('src') || '';
  if (img.dataset.gfkPhotoTrack !== undefined && img.dataset.gfkPhotoTrack !== trackKey) {
    img.dataset.gfkPhotoStep = '';
  }
  img.dataset.gfkPhotoTrack = trackKey;

  const step = img.dataset.gfkPhotoStep || '';
  if (step === 'done' || step === 'recovering') return;

  const applyFallbackChain = () => {
    const cleanFb = parsePhotoPosition(repairKnownBrokenPhotoUrl(fallbackUrl)).src;
    if (
      cleanFb &&
      img.dataset.gfkPhotoStep !== 'fallback' &&
      img.src !== cleanFb &&
      !img.src.endsWith(cleanFb)
    ) {
      img.dataset.gfkPhotoStep = 'fallback';
      img.src = cleanFb;
      return;
    }
    img.dataset.gfkPhotoStep = 'done';
    if (img.src !== DEFAULT_VERIFIED_FALLBACK_PHOTO) {
      img.src = DEFAULT_VERIFIED_FALLBACK_PHOTO;
    }
  };

  const cmsCandidate = rawUrl || img.getAttribute('src') || '';
  if (!step && extractCmsPhotoKey(cmsCandidate)) {
    img.dataset.gfkPhotoStep = 'recovering';
    fetchCmsPhotoDataUrlFromFirestore(cmsCandidate)
      .then((recovered) => {
        if (!img.isConnected) return;
        if (recovered && img.src !== recovered) {
          img.dataset.gfkPhotoStep = 'recovered';
          img.src = recovered;
          return;
        }
        applyFallbackChain();
      })
      .catch(() => {
        if (img.isConnected) applyFallbackChain();
      });
    return;
  }

  applyFallbackChain();
}

let cachedStorageWritable: boolean | null = null;

async function isFirebaseStorageWritable(): Promise<boolean> {
  if (cachedStorageWritable !== null) return cachedStorageWritable;
  try {
    const status = await inspectFirebaseStorage();
    cachedStorageWritable = status.exists && !status.rulesLocked;
    return cachedStorageWritable;
  } catch {
    cachedStorageWritable = false;
    return false;
  }
}

export function resolveCatalogPhoto(
  keyOrUrl: string | undefined,
  imageMap: Record<string, string>,
  fallbackKey = 'kl'
): string {
  const fallbackResolved =
    repairKnownBrokenPhotoUrl(imageMap[fallbackKey] || imageMap.kl) || DEFAULT_VERIFIED_FALLBACK_PHOTO;
  if (!keyOrUrl) return fallbackResolved;
  const parsed = parsePhotoPosition(repairKnownBrokenPhotoUrl(keyOrUrl));
  const base = parsed.src;
  let resolvedBase: string;
  if (
    base.startsWith('http://') ||
    base.startsWith('https://') ||
    base.startsWith('/') ||
    base.startsWith('data:') ||
    base.startsWith('blob:')
  ) {
    resolvedBase = base;
  } else {
    resolvedBase = repairKnownBrokenPhotoUrl(imageMap[base]) || fallbackResolved;
  }
  return parsed.hasCustomPosition
    ? attachPhotoPosition(resolvedBase, parsed.x, parsed.y)
    : resolvedBase;
}

export function resolveCatalogGallery(
  primaryImage: string | undefined,
  mediaUrls: string[] | undefined,
  imageMap: Record<string, string>,
  fallbackKey = 'kl'
): string[] {
  const seenBase = new Set<string>();
  const out: string[] = [];

  const addResolved = (raw?: string) => {
    if (!raw || !raw.trim()) return;
    const resolved = resolveCatalogPhoto(raw.trim(), imageMap, fallbackKey);
    const baseKey = parsePhotoPosition(resolved).src;
    if (resolved && baseKey && !seenBase.has(baseKey)) {
      seenBase.add(baseKey);
      out.push(resolved);
    }
  };

  addResolved(primaryImage);
  if (Array.isArray(mediaUrls)) {
    for (const url of mediaUrls) {
      addResolved(url);
    }
  }

  if (out.length === 0) {
    out.push(imageMap[fallbackKey] || imageMap.kl);
  }
  return out;
}

function encodeCanvasToPhoto(
  canvas: HTMLCanvasElement,
  quality: number,
  preserveAlpha: boolean
): Promise<{ blob: Blob; dataUrl: string; contentType: string }> {
  return new Promise((resolve) => {
    let contentType = 'image/webp';
    let dataUrl = canvas.toDataURL('image/webp', quality);
    if (!dataUrl.startsWith('data:image/webp')) {
      contentType = preserveAlpha ? 'image/png' : 'image/jpeg';
      dataUrl = canvas.toDataURL(contentType, quality);
    }

    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve({ blob, dataUrl, contentType });
        } else {
          const parts = dataUrl.split(',');
          const bstr = atob(parts[1] || '');
          const u8 = new Uint8Array(bstr.length);
          for (let i = 0; i < bstr.length; i++) u8[i] = bstr.charCodeAt(i);
          resolve({
            blob: new Blob([u8], { type: contentType }),
            dataUrl,
            contentType
          });
        }
      },
      contentType,
      quality
    );
  });
}

function loadViaObjectUrl(
  file: File,
  maxDimension: number,
  quality: number,
  preserveAlpha: boolean
): Promise<{ blob: Blob; dataUrl: string; contentType: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    const cleanup = () => URL.revokeObjectURL(objectUrl);

    img.onerror = () => {
      cleanup();
      reject(new Error('Unsupported or corrupt image format'));
    };
    img.onload = async () => {
      try {
        let width = img.naturalWidth || img.width || 800;
        let height = img.naturalHeight || img.height || 600;
        if (width >= height && width > maxDimension) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else if (height > maxDimension) {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        cleanup();

        const encoded = await encodeCanvasToPhoto(canvas, quality, preserveAlpha);
        resolve(encoded);
      } catch (err) {
        cleanup();
        reject(err);
      }
    };
    img.src = objectUrl;
  });
}

/**
 * Mobile & Android-safe image compressor.
 * Uses hardware-accelerated `createImageBitmap` (with auto EXIF orientation + native
 * downscaling) or `URL.createObjectURL` so 12MP–50MP Android camera photos never freeze
 * Chrome or run out of RAM allocating huge base64 strings.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 1200,
  quality = 0.78,
  preserveAlpha = false
): Promise<{ blob: Blob; dataUrl: string; contentType: string }> {
  if (file.type === 'image/svg+xml') {
    const text = await file.text();
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
    return { blob: file, dataUrl, contentType: 'image/svg+xml' };
  }

  // Fast path: createImageBitmap decodes off the main thread & respects Android EXIF orientation
  if (typeof window !== 'undefined' && typeof window.createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await window.createImageBitmap(file, {
        imageOrientation: 'from-image'
      });
      let width = bitmap.width || 800;
      let height = bitmap.height || 600;
      if (width >= height && width > maxDimension) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else if (height > maxDimension) {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context unavailable');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      bitmap = null;

      return await encodeCanvasToPhoto(canvas, quality, preserveAlpha);
    } catch {
      if (bitmap) {
        try {
          bitmap.close();
        } catch {
          // ignore
        }
      }
      // Fall through cleanly to URL.createObjectURL path
    }
  }

  return loadViaObjectUrl(file, maxDimension, quality, preserveAlpha);
}

async function getOptionalFirebaseIdToken(): Promise<string | null> {
  try {
    const user = getAdminFirebaseAuth().currentUser;
    if (!user) return null;
    return await user.getIdToken();
  } catch {
    return null;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function compressImageToSafeBudget(
  file: File,
  initialMaxDim = 1600,
  preserveAlpha = false
): Promise<{ blob: Blob; dataUrl: string; contentType: string }> {
  const attempts: Array<{ dim: number; quality: number }> = [
    { dim: initialMaxDim, quality: preserveAlpha ? 0.92 : 0.90 },
    { dim: Math.min(initialMaxDim, 1440), quality: 0.84 },
    { dim: Math.min(initialMaxDim, 1240), quality: 0.76 },
    { dim: Math.min(initialMaxDim, 1020), quality: 0.66 },
    { dim: Math.min(initialMaxDim, 840), quality: 0.56 }
  ];

  let lastResult: { blob: Blob; dataUrl: string; contentType: string } | null = null;
  for (const step of attempts) {
    const res = await compressImageFile(file, step.dim, step.quality, preserveAlpha);
    lastResult = res;
    if (
      res.blob.size <= MAX_COMPRESSED_BINARY_BYTES &&
      res.dataUrl.length <= MAX_COMPRESSED_DATAURL_CHARS
    ) {
      return res;
    }
  }
  if (!lastResult) {
    throw new Error('Could not process image. Please try another JPG, PNG, or WebP file.');
  }
  if (
    lastResult.blob.size > 850 * 1024 ||
    lastResult.dataUrl.length > 950 * 1024
  ) {
    throw new Error(
      `"${file.name}" is still too large after compression (${Math.round(
        lastResult.blob.size / 1024
      )} KB). Please export a smaller JPG/WebP version.`
    );
  }
  return lastResult;
}

function buildIsolatedPhotoKey(
  scope: string,
  fileName: string,
  serviceId?: string
): string {
  const safeScope = scope.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'photo';
  const safeService = (serviceId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 18);
  const safeBase =
    fileName
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 20) || 'img';
  const rand = Math.floor(1000 + Math.random() * 9000);
  const parts = safeService
    ? [safeScope, safeService, String(Date.now()), String(rand), safeBase]
    : [safeScope, String(Date.now()), String(rand), safeBase];
  return parts.join('_').slice(0, 76);
}

async function persistEncodedPhotoToCloud(params: {
  key: string;
  ext: string;
  blob: Blob;
  dataUrl: string;
  contentType: string;
  scope: 'packages' | 'attractions' | 'tours' | 'hotels' | 'cms' | 'ota';
}): Promise<UploadedPhotoResult> {
  const { key, ext, blob, dataUrl, contentType, scope } = params;
  const sizeKb = Math.max(1, Math.round(blob.size / 1024));
  const version = Date.now();

  // 1. Try Firebase Storage CDN when bucket is unlocked (bounded by 10s timeout)
  if (await isFirebaseStorageWritable()) {
    try {
      const storage = getAdminFirebaseStorage();
      const photoRef = ref(storage, `cms-photos/${scope}/${key}.${ext}`);
      await withTimeout(
        uploadBytes(photoRef, blob, {
          contentType,
          cacheControl: 'public,max-age=31536000'
        }),
        10000,
        'Firebase Storage upload'
      );
      const downloadUrl = await withTimeout(getDownloadURL(photoRef), 6000, 'Download URL');
      if (downloadUrl) {
        return { url: downloadUrl, backend: 'firebase-storage', sizeKb };
      }
    } catch {
      cachedStorageWritable = false;
    }
  }

  // 2. Persist via backend Express (/api/cms-photo/:key -> disk + Firestore cms_photos)
  let serverPhotoUrl: string | null = null;
  let serverFirestoreSaved = false;
  let serverError = '';

  try {
    const firebaseToken = await getOptionalFirebaseIdToken();
    const headers = getAdminAuthHeaders({
      'Content-Type': 'application/json',
      ...(firebaseToken ? { 'X-Firebase-Auth': firebaseToken } : {})
    });
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 18000);
    try {
      const res = await apiFetch(`/api/cms-photo/${encodeURIComponent(key)}`, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          dataUrl,
          contentType,
          fileName: `${key}.${ext}`
        })
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.photoUrl) {
        serverPhotoUrl = String(json.photoUrl);
        serverFirestoreSaved = Boolean(json.firestoreSaved);
      } else {
        serverError = json?.error || `Server rejected photo (HTTP ${res.status})`;
      }
    } finally {
      window.clearTimeout(timer);
    }
  } catch (err: any) {
    serverError = err?.name === 'AbortError' ? 'Photo upload timed out' : err?.message || 'Upload network error';
  }

  // 3. Ensure Firestore `cms_photos/{key}` is ALWAYS written via authenticated client SDK if server didn't confirm it
  let clientFirestoreSaved = false;
  if (!serverFirestoreSaved) {
    try {
      const db = getAdminFirebaseFirestore();
      await withTimeout(
        setDoc(doc(db, 'cms_photos', key), {
          id: key,
          dataUrl,
          contentType,
          fileName: `${key}.${ext}`,
          updatedAt: version
        }),
        10000,
        'Firestore photo save'
      );
      clientFirestoreSaved = true;
    } catch (err: any) {
      if (!serverError) {
        serverError = err?.message || 'Firebase Firestore photo save failed';
      }
    }
  }

  if (serverPhotoUrl && (serverFirestoreSaved || clientFirestoreSaved)) {
    return { url: serverPhotoUrl, backend: 'server-firestore', sizeKb };
  }
  if (clientFirestoreSaved) {
    return { url: `/api/cms-photo/${key}?v=${version}`, backend: 'server-firestore', sizeKb };
  }
  if (serverPhotoUrl) {
    // Saved on Express disk even if Firestore backup failed (e.g., quota/auth)
    return { url: serverPhotoUrl, backend: 'server-firestore', sizeKb };
  }

  // 4. For tiny CMS/OTA icons (< 120 KB), allow compact inline data URL fallback;
  // NEVER dump huge raw base64 into service catalog documents (which blows Firestore's 1 MB snapshot limit!)
  if ((scope === 'ota' || scope === 'cms') && dataUrl.length <= 120 * 1024) {
    return { url: dataUrl, backend: 'data-url', sizeKb };
  }

  throw new Error(
    serverError ||
      'Could not save photo to cloud storage. Make sure you are signed into Admin Portal and try a JPG/PNG/WebP photo under 15 MB.'
  );
}

export async function uploadCatalogPhoto(
  file: File,
  scope: 'packages' | 'attractions' | 'tours' | 'hotels' | 'cms' | 'ota' = 'packages',
  maxDimension = 1600,
  preserveAlpha = false,
  serviceId?: string
): Promise<UploadedPhotoResult> {
  const check = validatePhotoFileBeforeUpload(file);
  if (!check.ok) {
    throw new Error(check.error || 'Please select a valid JPG, PNG, or WebP photo under 15 MB.');
  }

  const { blob, dataUrl, contentType } = await compressImageToSafeBudget(
    file,
    maxDimension,
    preserveAlpha
  );
  const ext =
    contentType === 'image/png'
      ? 'png'
      : contentType === 'image/jpeg'
      ? 'jpg'
      : 'webp';
  const key = buildIsolatedPhotoKey(scope, file.name || 'photo', serviceId);

  return persistEncodedPhotoToCloud({
    key,
    ext,
    blob,
    dataUrl,
    contentType,
    scope
  });
}

/**
 * Migrates a legacy embedded `data:image/...` string out of a catalog document
 * into isolated cloud storage (`/api/cms-photo/:key` + Firestore `cms_photos/{key}`),
 * preserving any `#pos=X,Y` focal crop suffix.
 */
export async function migrateDataUrlPhotoToCloud(
  rawUrl: string,
  scope: 'packages' | 'attractions' | 'tours' | 'hotels',
  serviceId?: string
): Promise<string> {
  const parsed = parsePhotoPosition(rawUrl);
  if (!parsed.src.startsWith('data:image/')) return rawUrl;

  const res = await fetch(parsed.src);
  const blob = await res.blob();
  const mime = blob.type || 'image/webp';
  const ext = mime.includes('png') ? 'png' : mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : 'webp';
  const file = new File([blob], `migrated.${ext}`, { type: mime });

  const uploaded = await uploadCatalogPhoto(file, scope, 1200, false, serviceId);
  return parsed.hasCustomPosition
    ? attachPhotoPosition(uploaded.url, parsed.x, parsed.y)
    : uploaded.url;
}

export async function uploadCmsPhoto(
  file: File,
  scope: 'cms' | 'ota' = 'ota',
  maxDimension = 440
): Promise<UploadedPhotoResult> {
  return uploadCatalogPhoto(file, scope, maxDimension, true);
}

export type PhotoStorageKind =
  | 'firebase-storage'
  | 'firestore-cms'
  | 'data-url'
  | 'stock-preset'
  | 'external-url';

/**
 * Extracts the Firebase Storage object path (e.g. `cms-photos/packages/...`) from a
 * Firebase Storage download URL or gs:// URI. Restricted to `cms-photos/` for safety.
 */
export function extractFirebaseStoragePath(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  const clean = parsePhotoPosition(rawUrl).src;
  if (!clean) return null;

  const v0Match = clean.match(/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/([^?#]+)/i);
  if (v0Match?.[1]) {
    try {
      const decoded = decodeURIComponent(v0Match[1]);
      if (decoded.startsWith('cms-photos/')) return decoded;
    } catch {
      return null;
    }
  }

  const gcsMatch = clean.match(/storage\.googleapis\.com\/[^/]+\/(cms-photos\/[^?#]+)/i);
  if (gcsMatch?.[1]) {
    try {
      return decodeURIComponent(gcsMatch[1]);
    } catch {
      return null;
    }
  }

  const gsMatch = clean.match(/^gs:\/\/[^/]+\/(cms-photos\/.+)$/i);
  if (gsMatch?.[1]) {
    return gsMatch[1];
  }

  return null;
}

/**
 * Extracts the CMS photo key from `/api/cms-photo/:key` URLs stored in Firestore `cms_photos/{key}`.
 */
export function extractCmsPhotoKey(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  const clean = parsePhotoPosition(rawUrl).src;
  if (!clean) return null;

  const match = clean.match(/(?:^https?:\/\/[^/]+)?\/api\/cms-photo\/([^/?#]+)/i);
  if (!match?.[1]) return null;
  try {
    const decoded = decodeURIComponent(match[1]);
    return /^[a-zA-Z0-9._-]{3,160}$/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

/**
 * Classifies where a catalog photo is hosted so the admin UI can badge Firebase-hosted
 * photos and cleanly delete them from cloud storage when removed.
 */
export function classifyPhotoStorage(rawUrl?: string): PhotoStorageKind {
  if (!rawUrl) return 'stock-preset';
  const clean = parsePhotoPosition(rawUrl).src;
  if (!clean) return 'stock-preset';
  if (extractFirebaseStoragePath(clean)) return 'firebase-storage';
  if (extractCmsPhotoKey(clean)) return 'firestore-cms';
  if (clean.startsWith('data:image/')) return 'data-url';
  if (/^https?:\/\//i.test(clean) || clean.startsWith('/')) return 'external-url';
  return 'stock-preset';
}

/**
 * Permanently deletes an uploaded catalog photo from Firebase Storage (`cms-photos/...`)
 * or Firestore `cms_photos/{key}` + Express disk cache (`/api/cms-photo/:key`).
 * Stock presets and external URLs are safely ignored.
 */
export async function deleteCatalogPhotoFromCloud(rawUrl?: string): Promise<{
  deleted: boolean;
  target: 'firebase-storage' | 'firestore-cms' | 'none';
  error?: string;
}> {
  if (!rawUrl) return { deleted: false, target: 'none' };

  // 1. Firebase Storage object deletion
  const storagePath = extractFirebaseStoragePath(rawUrl);
  if (storagePath) {
    try {
      const storage = getAdminFirebaseStorage();
      const photoRef = ref(storage, storagePath);
      await withTimeout(deleteObject(photoRef), 8000, 'Firebase Storage delete');
      return { deleted: true, target: 'firebase-storage' };
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'storage/object-not-found') {
        return { deleted: true, target: 'firebase-storage' };
      }
      return {
        deleted: false,
        target: 'firebase-storage',
        error: err?.message || 'Failed to delete from Firebase Storage'
      };
    }
  }

  // 2. Firestore cms_photos/{key} + Express local cache deletion
  const cmsKey = extractCmsPhotoKey(rawUrl);
  if (cmsKey) {
    let firestoreDeleted = false;
    let serverDeleted = false;
    let lastError: string | undefined;

    // 2a. Direct Firestore SDK delete (works on both Netlify & Cloud Run)
    try {
      const db = getAdminFirebaseFirestore();
      await withTimeout(deleteDoc(doc(db, 'cms_photos', cmsKey)), 8000, 'Firestore photo delete');
      firestoreDeleted = true;
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'not-found') {
        firestoreDeleted = true;
      } else {
        lastError = err?.message || 'Firestore delete failed';
      }
    }

    // 2b. Express server cleanup (removes disk cache & Firestore fallback when Express is active)
    try {
      const firebaseToken = await getOptionalFirebaseIdToken();
      const headers = getAdminAuthHeaders({
        ...(firebaseToken ? { 'X-Firebase-Auth': firebaseToken } : {})
      });
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 8000);
      try {
        const res = await apiFetch(`/api/cms-photo/${encodeURIComponent(cmsKey)}`, {
          method: 'DELETE',
          headers,
          signal: controller.signal
        });
        if (res.ok || res.status === 404) {
          serverDeleted = true;
        }
      } finally {
        window.clearTimeout(timer);
      }
    } catch {
      // Static hosts (e.g. Netlify) don't run Express; Firestore SDK delete above handles cloud cleanup
    }

    if (firestoreDeleted || serverDeleted) {
      return { deleted: true, target: 'firestore-cms' };
    }
    return {
      deleted: false,
      target: 'firestore-cms',
      error: lastError || 'Failed to delete uploaded photo from Firestore'
    };
  }

  return { deleted: false, target: 'none' };
}

/**
 * Batch-deletes multiple uploaded catalog photos from Firebase Storage / Firestore in parallel.
 * Safely skips stock presets, external URLs, and duplicates.
 */
export async function deleteMultipleCatalogPhotosFromCloud(
  urls: Array<string | undefined | null>
): Promise<{ deletedCount: number; failedCount: number }> {
  const uniqueCloudUrls = Array.from(
    new Set(
      (urls || [])
        .map((u) => (typeof u === 'string' ? parsePhotoPosition(u).src : ''))
        .filter((u) => {
          const kind = classifyPhotoStorage(u);
          return kind === 'firebase-storage' || kind === 'firestore-cms';
        })
    )
  );

  if (uniqueCloudUrls.length === 0) {
    return { deletedCount: 0, failedCount: 0 };
  }

  const results = await Promise.allSettled(
    uniqueCloudUrls.map((url) => deleteCatalogPhotoFromCloud(url))
  );

  let deletedCount = 0;
  let failedCount = 0;
  for (const r of results) {
    if (r.status === 'fulfilled' && r.value.deleted) {
      deletedCount += 1;
    } else {
      failedCount += 1;
    }
  }
  return { deletedCount, failedCount };
}


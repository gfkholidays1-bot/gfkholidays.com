import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { getFirebaseAuth, getFirebaseStorage, inspectFirebaseStorage } from './firebase';
import { getAdminAuthHeaders } from './adminSession';
import { apiFetch } from './csrf';

export interface UploadedPhotoResult {
  url: string;
  backend: 'firebase-storage' | 'server-firestore' | 'data-url';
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
export function getOptimizedImageUrl(rawUrl: string, targetWidth = 800, quality = 76): string {
  const { src } = parsePhotoPosition(rawUrl);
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
      u.searchParams.set('w', String(Math.max(240, Math.min(1600, targetWidth))));
      u.searchParams.set('q', String(Math.max(50, Math.min(90, quality))));
      return u.toString();
    }
  } catch {
    // Keep original URL if malformed
  }
  return src;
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
  if (!keyOrUrl) return imageMap[fallbackKey] || imageMap.kl;
  const parsed = parsePhotoPosition(keyOrUrl);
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
    resolvedBase = imageMap[base] || imageMap[fallbackKey] || imageMap.kl;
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
    const user = getFirebaseAuth().currentUser;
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

export async function uploadCatalogPhoto(
  file: File,
  scope: 'packages' | 'attractions' | 'tours' | 'hotels' | 'cms' | 'ota' = 'packages',
  maxDimension = 1200,
  preserveAlpha = false
): Promise<UploadedPhotoResult> {
  const { blob, dataUrl, contentType } = await compressImageFile(
    file,
    maxDimension,
    preserveAlpha ? 0.88 : 0.78,
    preserveAlpha
  );
  const safeBaseName =
    file.name
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 32) || 'photo';
  const ext =
    contentType === 'image/svg+xml'
      ? 'svg'
      : contentType === 'image/png'
      ? 'png'
      : contentType === 'image/jpeg'
      ? 'jpg'
      : 'webp';
  const key = `${scope}_${Date.now()}_${Math.floor(Math.random() * 1000)}_${safeBaseName}`;

  // 1. Try Firebase Storage CDN when bucket is unlocked (bounded by 10s timeout)
  if (await isFirebaseStorageWritable()) {
    try {
      const storage = getFirebaseStorage();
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
        return { url: downloadUrl, backend: 'firebase-storage' };
      }
    } catch {
      cachedStorageWritable = false;
    }
  }

  // 2. Persist via backend Express (/api/cms-photo/:key -> disk + Firestore cms_photos)
  try {
    const firebaseToken = await getOptionalFirebaseIdToken();
    const headers = getAdminAuthHeaders({
      'Content-Type': 'application/json',
      ...(firebaseToken ? { 'X-Firebase-Auth': firebaseToken } : {})
    });
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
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
      if (res.ok) {
        const json = await res.json();
        if (json?.photoUrl) {
          return { url: json.photoUrl, backend: 'server-firestore' };
        }
      }
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    // Fall through to compact compressed data URL fallback
  }

  // 3. Compact WebP/PNG Data URL fallback
  return { url: dataUrl, backend: 'data-url' };
}

export async function uploadCmsPhoto(
  file: File,
  scope: 'cms' | 'ota' = 'ota',
  maxDimension = 440
): Promise<UploadedPhotoResult> {
  return uploadCatalogPhoto(file, scope, maxDimension, true);
}

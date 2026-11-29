import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { getFirebaseStorage, inspectFirebaseStorage } from './firebase';
import { getAdminAuthHeaders } from './adminSession';

export interface UploadedPhotoResult {
  url: string;
  backend: 'firebase-storage' | 'server-firestore' | 'data-url';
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
  if (
    keyOrUrl.startsWith('http://') ||
    keyOrUrl.startsWith('https://') ||
    keyOrUrl.startsWith('/') ||
    keyOrUrl.startsWith('data:')
  ) {
    return keyOrUrl;
  }
  return imageMap[keyOrUrl] || imageMap[fallbackKey] || imageMap.kl;
}

export function resolveCatalogGallery(
  primaryImage: string | undefined,
  mediaUrls: string[] | undefined,
  imageMap: Record<string, string>,
  fallbackKey = 'kl'
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const addResolved = (raw?: string) => {
    if (!raw || !raw.trim()) return;
    const resolved = resolveCatalogPhoto(raw.trim(), imageMap, fallbackKey);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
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

export async function compressImageFile(
  file: File,
  maxDimension = 1280,
  quality = 0.82
): Promise<{ blob: Blob; dataUrl: string; contentType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = (ev) => {
      const src = ev.target?.result as string;
      if (!src) {
        reject(new Error('Empty image data'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupt image format'));
      img.onload = () => {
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
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        let contentType = 'image/webp';
        let dataUrl = canvas.toDataURL('image/webp', quality);
        if (!dataUrl.startsWith('data:image/webp')) {
          contentType = 'image/jpeg';
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve({ blob, dataUrl, contentType });
            } else {
              // Construct Blob from dataUrl fallback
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
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadCatalogPhoto(
  file: File,
  scope: 'packages' | 'attractions' | 'tours' | 'hotels' = 'packages'
): Promise<UploadedPhotoResult> {
  const { blob, dataUrl, contentType } = await compressImageFile(file, 1280, 0.82);
  const safeBaseName = file.name
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 32) || 'photo';
  const ext = contentType === 'image/jpeg' ? 'jpg' : 'webp';
  const key = `${scope}_${Date.now()}_${Math.floor(Math.random() * 1000)}_${safeBaseName}`;

  // 1. Try Firebase Storage CDN when bucket is unlocked
  if (await isFirebaseStorageWritable()) {
    try {
      const storage = getFirebaseStorage();
      const photoRef = ref(storage, `cms-photos/${scope}/${key}.${ext}`);
      await uploadBytes(photoRef, blob, {
        contentType,
        cacheControl: 'public,max-age=31536000'
      });
      const downloadUrl = await getDownloadURL(photoRef);
      if (downloadUrl) {
        return { url: downloadUrl, backend: 'firebase-storage' };
      }
    } catch {
      cachedStorageWritable = false;
    }
  }

  // 2. Persist via backend Express + Firestore `cms_photos` (keeps collection docs tiny & survives restarts)
  try {
    const res = await fetch(`/api/cms-photo/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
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
  } catch {
    // Fall through to compact compressed data URL fallback
  }

  // 3. Compact WebP Data URL fallback (typically ~35-85KB)
  return { url: dataUrl, backend: 'data-url' };
}

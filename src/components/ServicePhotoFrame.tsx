import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_VERIFIED_FALLBACK_PHOTO,
  extractCmsPhotoKey,
  fetchCmsPhotoDataUrlFromFirestore,
  parsePhotoPosition,
  repairKnownBrokenPhotoUrl
} from '../lib/photoStorage';

export interface ServicePhotoFrameProps {
  src: string;
  /** Optional raw URL containing `#pos=X,Y` when `src` has already been CDN-optimized */
  positionSrc?: string;
  alt: string;
  fallbackSrc?: string;
  backupUrls?: string[];
  className?: string;
  imgClassName?: string;
  loading?: 'lazy' | 'eager';
  fetchPriority?: 'high' | 'low' | 'auto';
  tone?: 'light' | 'dark';
  hoverZoom?: boolean;
  onLoad?: () => void;
  children?: React.ReactNode;
}

/**
 * Clean full-bleed aspect-ratio photo frame for GFK Holidays cards & galleries.
 * Fills the exact container aspect ratio with `object-cover`, honors admin-saved
 * `#pos=X,Y` focal crop positions, and auto-recovers `/api/cms-photo/...` or
 * failed CDN URLs via Firestore `cms_photos`, sibling gallery backups, and a
 * bundled verified local fallback asset.
 */
export default function ServicePhotoFrame({
  src,
  positionSrc,
  alt,
  fallbackSrc,
  backupUrls,
  className = '',
  imgClassName = '',
  loading = 'lazy',
  fetchPriority = 'auto',
  tone = 'light',
  hoverZoom = true,
  onLoad,
  children
}: ServicePhotoFrameProps) {
  const parsedPosition = parsePhotoPosition(positionSrc || src);
  const cleanSrc = parsePhotoPosition(repairKnownBrokenPhotoUrl(src)).src;
  const cleanFallback = parsePhotoPosition(repairKnownBrokenPhotoUrl(fallbackSrc)).src;

  const cleanBackups = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    if (cleanSrc) seen.add(cleanSrc);
    for (const raw of backupUrls || []) {
      const candidate = parsePhotoPosition(repairKnownBrokenPhotoUrl(raw)).src;
      if (candidate && !seen.has(candidate)) {
        seen.add(candidate);
        out.push(candidate);
      }
    }
    return out;
  }, [backupUrls, cleanSrc]);

  const initialSrc = cleanSrc || cleanBackups[0] || cleanFallback || DEFAULT_VERIFIED_FALLBACK_PHOTO;
  const [resolvedSrc, setResolvedSrc] = useState(initialSrc);
  const triedUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    triedUrlsRef.current = new Set();
    setResolvedSrc(cleanSrc || cleanBackups[0] || cleanFallback || DEFAULT_VERIFIED_FALLBACK_PHOTO);
  }, [cleanSrc, cleanFallback, cleanBackups]);

  const handleError = () => {
    const failedUrl = resolvedSrc;
    triedUrlsRef.current.add(failedUrl);

    const advanceToNextFallback = () => {
      for (const candidate of cleanBackups) {
        if (!triedUrlsRef.current.has(candidate)) {
          setResolvedSrc(candidate);
          return;
        }
      }
      if (cleanFallback && !triedUrlsRef.current.has(cleanFallback)) {
        setResolvedSrc(cleanFallback);
        return;
      }
      if (!triedUrlsRef.current.has(DEFAULT_VERIFIED_FALLBACK_PHOTO)) {
        setResolvedSrc(DEFAULT_VERIFIED_FALLBACK_PHOTO);
      }
    };

    if (extractCmsPhotoKey(failedUrl)) {
      const recoveryKey = `cms:${failedUrl}`;
      if (!triedUrlsRef.current.has(recoveryKey)) {
        triedUrlsRef.current.add(recoveryKey);
        fetchCmsPhotoDataUrlFromFirestore(failedUrl)
          .then((recovered) => {
            if (recovered && !triedUrlsRef.current.has(recovered)) {
              setResolvedSrc(recovered);
              return;
            }
            advanceToNextFallback();
          })
          .catch(() => {
            advanceToNextFallback();
          });
        return;
      }
    }

    advanceToNextFallback();
  };

  return (
    <div
      className={`relative overflow-hidden select-none ${
        tone === 'dark' ? 'bg-slate-900' : 'bg-slate-100'
      } ${className}`}
    >
      {resolvedSrc && (
        <img
          src={resolvedSrc}
          alt={alt}
          loading={loading}
          decoding="async"
          fetchPriority={fetchPriority}
          referrerPolicy="no-referrer"
          onLoad={onLoad}
          onError={handleError}
          style={{ objectPosition: parsedPosition.objectPosition }}
          className={`w-full h-full object-cover transition-transform duration-500 ${
            hoverZoom ? 'group-hover:scale-[1.04]' : ''
          } ${imgClassName}`}
        />
      )}

      {children}
    </div>
  );
}

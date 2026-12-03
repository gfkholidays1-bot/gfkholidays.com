import React, { useEffect, useState } from 'react';
import { parsePhotoPosition } from '../lib/photoStorage';

export interface ServicePhotoFrameProps {
  src: string;
  /** Optional raw URL containing `#pos=X,Y` when `src` has already been CDN-optimized */
  positionSrc?: string;
  alt: string;
  fallbackSrc?: string;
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
 * Fills the exact container aspect ratio with `object-cover` and honors admin-saved
 * `#pos=X,Y` focal crop positions from PhotoCropPositionModal.
 */
export default function ServicePhotoFrame({
  src,
  positionSrc,
  alt,
  fallbackSrc,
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
  const cleanSrc = parsePhotoPosition(src).src;
  const cleanFallback = parsePhotoPosition(fallbackSrc).src;

  const [resolvedSrc, setResolvedSrc] = useState(cleanSrc || cleanFallback || '');

  useEffect(() => {
    setResolvedSrc(cleanSrc || cleanFallback || '');
  }, [cleanSrc, cleanFallback]);

  const handleError = () => {
    if (cleanFallback && resolvedSrc !== cleanFallback) {
      setResolvedSrc(cleanFallback);
    }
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

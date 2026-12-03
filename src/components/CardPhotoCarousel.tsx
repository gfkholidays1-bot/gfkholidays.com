import React, { useState, useMemo, useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, Camera } from 'lucide-react';
import {
  DEFAULT_VERIFIED_FALLBACK_PHOTO,
  getOptimizedImageUrl,
  handleSmartPhotoError,
  parsePhotoPosition,
  repairKnownBrokenPhotoUrl,
  resolveCatalogGallery
} from '../lib/photoStorage';

interface CardPhotoCarouselProps {
  primaryImage?: string;
  mediaUrls?: string[];
  imageMap: Record<string, string>;
  fallbackKey?: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  accentColorClass?: string;
  showCounter?: boolean;
  counterPositionClass?: string;
  priority?: boolean;
  targetWidth?: number;
  children?: React.ReactNode;
}

export default function CardPhotoCarousel({
  primaryImage,
  mediaUrls,
  imageMap,
  fallbackKey = 'kl',
  alt,
  className = '',
  imgClassName = 'w-full h-full object-cover',
  accentColorClass = 'text-emerald-300',
  showCounter = true,
  counterPositionClass = 'top-3 right-3',
  priority = false,
  targetWidth = 840,
  children
}: CardPhotoCarouselProps) {
  const photos = useMemo(
    () => resolveCatalogGallery(primaryImage, mediaUrls, imageMap, fallbackKey),
    [primaryImage, mediaUrls, imageMap, fallbackKey]
  );

  const [activeIdx, setActiveIdx] = useState(0);
  const [loadedSrc, setLoadedSrc] = useState<string>('');
  const imgRef = useRef<HTMLImageElement | null>(null);
  const safeIdx = Math.min(activeIdx, Math.max(0, photos.length - 1));
  const hasMultiple = photos.length > 1;

  const currentRaw = photos[safeIdx] || '';
  const parsedPos = useMemo(() => parsePhotoPosition(currentRaw), [currentRaw]);
  const optimizedSrc = useMemo(
    () => getOptimizedImageUrl(currentRaw, targetWidth, 86),
    [currentRaw, targetWidth]
  );
  const fallbackOptimized = useMemo(
    () =>
      getOptimizedImageUrl(
        repairKnownBrokenPhotoUrl(imageMap[fallbackKey] || imageMap.kl) || DEFAULT_VERIFIED_FALLBACK_PHOTO,
        targetWidth,
        84
      ) || DEFAULT_VERIFIED_FALLBACK_PHOTO,
    [imageMap, fallbackKey, targetWidth]
  );
  const displaySrc = optimizedSrc || fallbackOptimized;

  useEffect(() => {
    setActiveIdx(0);
  }, [primaryImage]);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoadedSrc(displaySrc);
    }
  }, [displaySrc]);

  const prefetchNextSlide = () => {
    if (!hasMultiple) return;
    const nextRaw = photos[(safeIdx + 1) % photos.length];
    if (!nextRaw) return;
    const pre = new Image();
    pre.referrerPolicy = 'no-referrer';
    pre.src = getOptimizedImageUrl(nextRaw, targetWidth, 86);
  };

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveIdx((prev) => (prev - 1 + photos.length) % photos.length);
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveIdx((prev) => (prev + 1) % photos.length);
  };

  const isCurrentLoaded = loadedSrc === displaySrc;

  return (
    <div
      onMouseEnter={prefetchNextSlide}
      className={`relative overflow-hidden bg-slate-100 ${className}`}
    >
      {!isCurrentLoaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-slate-100 pointer-events-none"
        />
      )}
      <img
        ref={imgRef}
        src={displaySrc}
        alt={`${alt}${hasMultiple ? ` (${safeIdx + 1}/${photos.length})` : ''}`}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : 'auto'}
        referrerPolicy="no-referrer"
        style={{ objectPosition: parsedPos.objectPosition }}
        onLoad={() => setLoadedSrc(displaySrc)}
        onError={(e) => {
          const siblingBackup = photos.find((p, idx) => idx !== safeIdx && p !== currentRaw);
          const backupUrl = siblingBackup
            ? getOptimizedImageUrl(siblingBackup, targetWidth, 84)
            : fallbackOptimized;
          handleSmartPhotoError(e.currentTarget, currentRaw, backupUrl || fallbackOptimized);
          setLoadedSrc(displaySrc);
        }}
        className={`transition-transform duration-500 group-hover:scale-[1.04] ${imgClassName}`}
      />

      {hasMultiple && (
        <>
          {showCounter && (
            <span
              className={`absolute ${counterPositionClass} z-10 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-950/75 text-white text-[10px] font-bold backdrop-blur-xs tabular-nums pointer-events-none`}
            >
              <Camera className={`w-3 h-3 ${accentColorClass}`} />
              <span>
                {safeIdx + 1}/{photos.length}
              </span>
            </span>
          )}

          {/* Left / Right Slide Controls */}
          <button
            type="button"
            onClick={handlePrev}
            aria-label="Previous photo"
            className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-zinc-950/65 hover:bg-zinc-950/90 text-white border border-white/20 flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleNext}
            aria-label="Next photo"
            className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-zinc-950/65 hover:bg-zinc-950/90 text-white border border-white/20 flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          {/* Mini Dot Indicators */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-9 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-zinc-950/45 backdrop-blur-xs"
          >
            {photos.slice(0, 6).map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`View photo ${idx + 1}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveIdx(idx);
                }}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  safeIdx === idx ? 'w-3.5 bg-white' : 'w-1.5 bg-white/55 hover:bg-white/85'
                }`}
              />
            ))}
          </div>
        </>
      )}

      {children}
    </div>
  );
}

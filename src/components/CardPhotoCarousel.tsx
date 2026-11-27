import React, { useState, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Camera } from 'lucide-react';
import { resolveCatalogGallery } from '../lib/photoStorage';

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
  children
}: CardPhotoCarouselProps) {
  const photos = useMemo(
    () => resolveCatalogGallery(primaryImage, mediaUrls, imageMap, fallbackKey),
    [primaryImage, mediaUrls, imageMap, fallbackKey]
  );

  const [activeIdx, setActiveIdx] = useState(0);
  const safeIdx = Math.min(activeIdx, Math.max(0, photos.length - 1));
  const hasMultiple = photos.length > 1;

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveIdx((prev) => (prev - 1 + photos.length) % photos.length);
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveIdx((prev) => (prev + 1) % photos.length);
  };

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <img
        src={photos[safeIdx]}
        alt={`${alt}${hasMultiple ? ` (${safeIdx + 1}/${photos.length})` : ''}`}
        referrerPolicy="no-referrer"
        onError={(e) => {
          (e.target as HTMLImageElement).src = imageMap[fallbackKey] || imageMap.kl;
        }}
        className={imgClassName}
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

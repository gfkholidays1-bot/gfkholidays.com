import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Camera,
  Loader2
} from 'lucide-react';
import { getOptimizedImageUrl, handleSmartPhotoError, parsePhotoPosition } from '../lib/photoStorage';

interface PhotoLightboxModalProps {
  images: string[];
  initialIndex?: number;
  title?: string;
  fallbackUrl?: string;
  onClose: () => void;
}

/**
 * Full-frame studio photo lightbox (Viator / GetYourGuide / Giphy style).
 * Portaled to `document.body` so mobile/Android modal transforms never clip it.
 * Displays the complete uncropped image (`object-contain`) immediately without
 * hiding cached images behind opacity-0 loading traps.
 */
export default function PhotoLightboxModal({
  images,
  initialIndex = 0,
  title = 'Gallery',
  fallbackUrl,
  onClose
}: PhotoLightboxModalProps) {
  const safeImages = Array.isArray(images) ? images.filter(Boolean) : [];
  const [activeIdx, setActiveIdx] = useState(() =>
    Math.max(0, Math.min(initialIndex, Math.max(0, safeImages.length - 1)))
  );
  const [zoomed, setZoomed] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const touchStartX = useRef<number | null>(null);

  // Match mobile screen width so Android loads fast instead of forcing a huge 1600px re-download
  const targetWidth =
    typeof window !== 'undefined' && window.innerWidth < 768 ? 960 : 1200;

  useEffect(() => {
    setActiveIdx(Math.max(0, Math.min(initialIndex, Math.max(0, safeImages.length - 1))));
    setZoomed(false);
  }, [initialIndex, safeImages.length]);

  const currentRaw = safeImages[activeIdx] || safeImages[0] || '';
  const currentSrc = getOptimizedImageUrl(currentRaw, targetWidth, 80);

  useEffect(() => {
    setZoomed(false);
    // Check if image is already synchronously loaded from browser cache
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }

    // Failsafe: never stay stuck in loading indicator on flaky mobile connections
    const timer = window.setTimeout(() => setIsLoading(false), 3000);

    // Gently preload only the immediate next image on desktop (avoid saturating mobile data)
    if (safeImages.length > 1 && typeof window !== 'undefined' && window.innerWidth >= 768) {
      const nextIdx = (activeIdx + 1) % safeImages.length;
      const pre = new Image();
      pre.referrerPolicy = 'no-referrer';
      pre.src = getOptimizedImageUrl(safeImages[nextIdx], targetWidth, 78);
    }

    return () => window.clearTimeout(timer);
  }, [currentSrc, activeIdx, safeImages, targetWidth]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' && safeImages.length > 1) {
        setActiveIdx((prev) => (prev + 1) % safeImages.length);
      } else if (e.key === 'ArrowLeft' && safeImages.length > 1) {
        setActiveIdx((prev) => (prev - 1 + safeImages.length) % safeImages.length);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, safeImages.length]);

  if (safeImages.length === 0 || typeof document === 'undefined') return null;

  const handlePrev = () => {
    setActiveIdx((prev) => (prev - 1 + safeImages.length) % safeImages.length);
  };

  const handleNext = () => {
    setActiveIdx((prev) => (prev + 1) % safeImages.length);
  };

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${title} full photo viewer`}
      onClick={onClose}
      className="fixed inset-0 z-[200] bg-zinc-950/95 flex flex-col select-none"
    >
      {/* Top Studio Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-white/10 bg-zinc-950/90 shrink-0"
      >
        <div className="min-w-0 flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 text-white text-xs font-bold tabular-nums shrink-0">
            <Camera className="w-3.5 h-3.5 text-emerald-400" />
            {activeIdx + 1} / {safeImages.length}
          </span>
          <h3 className="text-sm sm:text-base font-bold text-white truncate">{title}</h3>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            aria-label={zoomed ? 'Fit image to screen' : 'Zoom in'}
            className="min-h-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
            <span className="hidden sm:inline">{zoomed ? 'Fit Screen' : 'Zoom 1.75x'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo viewer"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Uncropped Photo Stage (always visible immediately, never hidden at opacity-0) */}
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null || safeImages.length <= 1) return;
          const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
          const delta = endX - touchStartX.current;
          touchStartX.current = null;
          if (Math.abs(delta) > 48) {
            if (delta < 0) handleNext();
            else handlePrev();
          }
        }}
        className="relative flex-1 min-h-0 flex items-center justify-center p-3 sm:p-6 overflow-auto"
      >
        {safeImages.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handlePrev();
              }}
              aria-label="Previous photo"
              className="fixed left-3 sm:left-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-zinc-900/85 hover:bg-zinc-800 text-white border border-white/20 flex items-center justify-center shadow-lg cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleNext();
              }}
              aria-label="Next photo"
              className="fixed right-3 sm:right-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-zinc-900/85 hover:bg-zinc-800 text-white border border-white/20 flex items-center justify-center shadow-lg cursor-pointer transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}

        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
            <div className="px-3.5 py-2 rounded-xl bg-zinc-900/90 border border-white/15 text-white text-xs font-bold inline-flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
              <span>Loading photo...</span>
            </div>
          </div>
        )}

        <div
          onClick={(e) => {
            e.stopPropagation();
            setZoomed((z) => !z);
          }}
          className={`relative flex items-center justify-center transition-transform duration-200 ${
            zoomed ? 'cursor-zoom-out scale-[1.65]' : 'cursor-zoom-in'
          }`}
        >
          <img
            ref={imgRef}
            key={currentSrc}
            src={currentSrc}
            alt={`${title} photo ${activeIdx + 1}`}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            referrerPolicy="no-referrer"
            onLoad={() => setIsLoading(false)}
            onError={(e) => {
              setIsLoading(false);
              handleSmartPhotoError(e.currentTarget, currentRaw, fallbackUrl);
            }}
            className="max-h-[76vh] max-w-[92vw] sm:max-w-[84vw] w-auto h-auto object-contain rounded-xl shadow-2xl bg-zinc-900/50"
          />
        </div>
      </div>

      {/* Bottom Thumbnail Strip */}
      {safeImages.length > 1 && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="px-4 sm:px-6 py-3 border-t border-white/10 bg-zinc-950/90 shrink-0"
        >
          <div className="flex items-center justify-start sm:justify-center gap-2 overflow-x-auto pb-0.5">
            {safeImages.map((rawUrl, idx) => {
              const parsed = parsePhotoPosition(rawUrl);
              const thumbSrc = getOptimizedImageUrl(rawUrl, 220, 68);
              const isActive = idx === activeIdx;
              return (
                <button
                  key={`${parsed.src}-${idx}`}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  aria-label={`View photo ${idx + 1}`}
                  className={`relative w-16 h-12 sm:w-20 sm:h-14 rounded-lg overflow-hidden shrink-0 border-2 transition-all cursor-pointer bg-zinc-900 ${
                    isActive
                      ? 'border-emerald-400 opacity-100 ring-2 ring-emerald-400/30'
                      : 'border-white/15 opacity-55 hover:opacity-95'
                  }`}
                >
                  <img
                    src={thumbSrc}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={(e) => handleSmartPhotoError(e.currentTarget, rawUrl, fallbackUrl)}
                    style={{ objectPosition: parsed.objectPosition }}
                    className="w-full h-full object-cover"
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return createPortal(modalContent, document.body);
}

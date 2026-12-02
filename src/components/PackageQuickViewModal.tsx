import React, { useEffect, useState } from 'react';
import {
  X,
  MapPin,
  Clock,
  Star,
  Calendar,
  CheckCircle2,
  FileText,
  ArrowRight,
  Flame,
  Info,
  Camera,
  Car,
  UtensilsCrossed,
  Maximize2
} from 'lucide-react';
import { Package } from '../types';
import {
  extractInclusionsExclusions,
  formatDaysNights,
  formatItineraryDayDetails
} from '../lib/editorialCopy';
import { getOptimizedImageUrl, parsePhotoPosition } from '../lib/photoStorage';
import PhotoLightboxModal from './PhotoLightboxModal';

interface PackageQuickViewModalProps {
  pkg: Package | null;
  imageUrl: string;
  galleryImages?: string[];
  fallbackImageUrl?: string;
  displayPrice: number;
  originalPrice?: number;
  formatPrice: (amount: number) => string;
  onClose: () => void;
  onSelectBook?: (pkg: Package) => void;
  onViewFullDetails?: (pkg: Package) => void;
}

export default function PackageQuickViewModal({
  pkg,
  imageUrl,
  galleryImages,
  fallbackImageUrl,
  displayPrice,
  originalPrice,
  formatPrice,
  onClose,
  onSelectBook,
  onViewFullDetails
}: PackageQuickViewModalProps) {
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    setActivePhotoIdx(0);
    setLightboxOpen(false);
  }, [pkg?.id]);

  useEffect(() => {
    if (!pkg) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !lightboxOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pkg, onClose, lightboxOpen]);

  if (!pkg) return null;

  const durationDays = Math.max(1, Number(pkg.duration_days) || 1);
  const nights = Math.max(0, durationDays - 1);
  const safeOriginal = Number(originalPrice) || Math.round((Number(displayPrice) || 0) * 1.22);
  const savingsPct =
    safeOriginal > displayPrice && safeOriginal > 0
      ? Math.max(5, Math.round(((safeOriginal - displayPrice) / safeOriginal) * 100))
      : 0;

  const itineraryPreview = Array.isArray(pkg.itinerary) ? pkg.itinerary.slice(0, 4) : [];
  const remainingDaysCount =
    Array.isArray(pkg.itinerary) && pkg.itinerary.length > 4 ? pkg.itinerary.length - 4 : 0;

  const normalizedGallery =
    Array.isArray(galleryImages) && galleryImages.length > 0
      ? galleryImages
      : [imageUrl].filter(Boolean);
  const safePhotoIdx = Math.min(activePhotoIdx, Math.max(0, normalizedGallery.length - 1));
  const activeHeroRaw = normalizedGallery[safePhotoIdx] || imageUrl;
  const activeHeroParsed = parsePhotoPosition(activeHeroRaw);
  const activeHeroSrc = getOptimizedImageUrl(activeHeroRaw, 1100, 80);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-view-package-title"
      onClick={onClose}
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-zinc-950/75 backdrop-blur-xs animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl max-h-[92vh] flex flex-col overflow-hidden text-zinc-900 shadow-2xl border border-zinc-200/80"
      >
        {/* Balanced 16:10 Hero Cover (click photo to view full uncropped lightbox) */}
        <div
          onClick={() => setLightboxOpen(true)}
          title="Click to view full uncropped photo"
          className="group relative w-full aspect-[16/10] max-h-[300px] sm:max-h-[340px] bg-zinc-900 shrink-0 overflow-hidden cursor-zoom-in"
        >
          <img
            src={activeHeroSrc}
            alt={pkg.title}
            decoding="async"
            referrerPolicy="no-referrer"
            style={{ objectPosition: activeHeroParsed.objectPosition }}
            onError={(e) => {
              if (fallbackImageUrl) {
                (e.target as HTMLImageElement).src = fallbackImageUrl;
              }
            }}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/25 to-zinc-950/15 pointer-events-none" />

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Close Quick View"
            className="absolute top-3 right-3 min-w-[44px] min-h-[44px] rounded-full bg-zinc-950/65 hover:bg-zinc-950 text-white backdrop-blur-md border border-white/20 flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          {pkg.trending && (
            <span className="absolute top-3.5 left-3.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-400 text-zinc-950 text-[11px] font-extrabold shadow-xs pointer-events-none">
              <Flame className="w-3 h-3 shrink-0" />
              Trending
            </span>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxOpen(true);
            }}
            className="absolute top-3.5 right-16 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-950/75 hover:bg-zinc-950 text-white text-[11px] font-bold backdrop-blur-md border border-white/15 cursor-pointer transition-colors"
          >
            <Maximize2 className="w-3 h-3 text-emerald-300" />
            <span>
              {normalizedGallery.length > 1
                ? `${safePhotoIdx + 1} / ${normalizedGallery.length} · Full View`
                : 'Full Photo'}
            </span>
          </button>

          <div className="absolute bottom-3.5 left-4 right-4 sm:left-6 sm:right-6 pointer-events-none">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-200 font-semibold mb-1.5">
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                {pkg.destination}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {formatDaysNights(durationDays)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-amber-300 tabular-nums">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
                {pkg.rating || 4.9}
              </span>
            </div>
            <h2
              id="quick-view-package-title"
              className="font-editorial text-xl sm:text-2xl font-bold text-white leading-snug tracking-tight line-clamp-2"
            >
              {pkg.title}
            </h2>
          </div>
        </div>

        {/* Gallery Thumbnail Strip (when package has multiple photos) */}
        {normalizedGallery.length > 1 && (
          <div className="px-4 sm:px-6 py-2.5 bg-zinc-50 border-b border-zinc-200 flex items-center gap-2 overflow-x-auto shrink-0">
            {normalizedGallery.map((url, idx) => {
              const thumbParsed = parsePhotoPosition(url);
              const thumbSrc = getOptimizedImageUrl(url, 240, 72);
              return (
                <button
                  key={`${thumbParsed.src}-${idx}`}
                  type="button"
                  onClick={() => setActivePhotoIdx(idx)}
                  className={`w-16 h-12 rounded-lg overflow-hidden shrink-0 border-2 transition-all cursor-pointer bg-zinc-200 ${
                    safePhotoIdx === idx
                      ? 'border-emerald-600 opacity-100'
                      : 'border-zinc-200 opacity-70 hover:opacity-100'
                  }`}
                >
                  <img
                    src={thumbSrc}
                    alt={`${pkg.title} photo ${idx + 1}`}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    style={{ objectPosition: thumbParsed.objectPosition }}
                    onError={(e) => {
                      if (fallbackImageUrl) {
                        (e.target as HTMLImageElement).src = fallbackImageUrl;
                      }
                    }}
                    className="w-full h-full object-cover"
                  />
                </button>
              );
            })}
          </div>
        )}

        {lightboxOpen && (
          <PhotoLightboxModal
            images={normalizedGallery}
            initialIndex={safePhotoIdx}
            title={pkg.title}
            fallbackUrl={fallbackImageUrl}
            onClose={() => setLightboxOpen(false)}
          />
        )}

        {/* Scrollable Summary Content */}
        <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain space-y-5 flex-1">
          {/* Overview Description */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                Package Summary
              </span>
              {savingsPct > 0 && (
                <span className="text-[11px] font-extrabold text-amber-700 tabular-nums">
                  Save {savingsPct}% Direct Operator Rate
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed">
              {pkg.description ||
                'Curated private tour with vetted Malaysian hotel accommodations, airport transfers, and guided sightseeing.'}
            </p>
          </div>

          {/* Key Specs Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-zinc-50 border border-zinc-200/80 rounded-2xl p-3.5 text-xs">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                Duration
              </span>
              <span className="font-bold text-zinc-900 inline-flex items-center gap-1 mt-0.5 tabular-nums">
                <Calendar className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                {durationDays} {durationDays === 1 ? 'Day' : 'Days'} / {nights}N
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                Destination
              </span>
              <span className="font-bold text-zinc-900 inline-flex items-center gap-1 mt-0.5 truncate max-w-full">
                <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="truncate">{pkg.destination}</span>
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                Category
              </span>
              <span className="font-bold text-zinc-900 block mt-0.5 truncate">
                {pkg.category || 'Packages'}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                Schedule
              </span>
              <span className="font-bold text-zinc-900 inline-flex items-center gap-1 mt-0.5 truncate max-w-full">
                <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="truncate">{pkg.timings || 'Daily Departures'}</span>
              </span>
            </div>
          </div>

          {/* Itinerary Snapshot */}
          {itineraryPreview.length > 0 && (
            <div>
              <h3 className="font-editorial text-base font-bold text-zinc-950 mb-3">
                Day-by-Day Itinerary Preview
              </h3>
              <div className="space-y-2.5">
                {itineraryPreview.map((day, idx) => {
                  const formatted = formatItineraryDayDetails(
                    day,
                    idx,
                    Array.isArray(pkg.itinerary) ? pkg.itinerary.length : itineraryPreview.length,
                    pkg
                  );
                  return (
                    <div
                      key={idx}
                      className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200/80 space-y-2"
                    >
                      <h4 className="text-xs sm:text-sm font-bold text-zinc-950 leading-snug">
                        Day {formatted.day}: {formatted.title}
                      </h4>
                      <ul className="space-y-1 text-xs text-zinc-600 leading-relaxed">
                        {formatted.bullets.slice(0, 3).map((b, bIdx) => (
                          <li key={bIdx} className="flex items-start gap-2">
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full bg-emerald-600 mt-1.5 shrink-0"
                            />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-zinc-500">
                        <span className="inline-flex items-center gap-1">
                          <UtensilsCrossed className="w-3 h-3 text-amber-600 shrink-0" />
                          <span>{formatted.meals}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Car className="w-3 h-3 text-emerald-700 shrink-0" />
                          <span>{formatted.transport}</span>
                        </span>
                      </div>
                    </div>
                  );
                })}
                {remainingDaysCount > 0 && (
                  <p className="text-xs font-semibold text-zinc-500 pl-1">
                    + {remainingDaysCount} more {remainingDaysCount === 1 ? 'day' : 'days'} covered in full itinerary
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Clear Inclusions vs Exclusions */}
          {(() => {
            const { inclusions, exclusions } = extractInclusionsExclusions(pkg);
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200/80 space-y-2">
                  <h4 className="font-bold text-emerald-950 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    Included
                  </h4>
                  <ul className="space-y-1.5 text-[11px] text-emerald-950/85 leading-relaxed">
                    {inclusions.slice(0, 3).map((inc, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span aria-hidden="true">•</span>
                        <span>{inc}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200/80 space-y-2">
                  <h4 className="font-bold text-zinc-900 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                    Not Included
                  </h4>
                  <ul className="space-y-1.5 text-[11px] text-zinc-600 leading-relaxed">
                    {exclusions.slice(0, 3).map((exc, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span aria-hidden="true">•</span>
                        <span>{exc}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Sticky Footer Actions */}
        <div className="bg-zinc-50 border-t border-zinc-200 px-4 sm:px-6 py-3.5 pb-[calc(0.9rem+env(safe-area-inset-bottom,0px))] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="tabular-nums">
            {safeOriginal > displayPrice && (
              <span className="text-[11px] text-zinc-400 line-through block leading-none">
                {formatPrice(safeOriginal)}
              </span>
            )}
            <div className="text-lg sm:text-xl font-black text-zinc-950 leading-tight mt-0.5">
              {formatPrice(Number(displayPrice) || 0)}
              <span className="text-xs font-medium text-zinc-500"> / pax</span>
            </div>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {onViewFullDetails && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewFullDetails(pkg);
                }}
                className="px-3.5 py-2.5 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-800 text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
              >
                Full Details
              </button>
            )}
            {onSelectBook && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSelectBook(pkg);
                }}
                className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-sm cursor-pointer inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <span>Select &amp; Book</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

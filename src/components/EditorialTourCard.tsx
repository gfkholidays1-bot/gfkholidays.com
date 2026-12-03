import React, { useState } from 'react';
import {
  Bookmark,
  Clock,
  Image as ImageIcon,
  MapPin,
  ChevronRight,
  X
} from 'lucide-react';
import { DayItinerary } from '../types';
import { useCurrencyRate } from '../lib/currency';
import ServicePhotoFrame from './ServicePhotoFrame';

export interface EditorialTourCardProps {
  id: string;
  title: string;
  imageUrl: string;
  gallery?: string[];
  durationBadge: string;
  categoryLocation: string;
  summaryLine: string;
  startingPriceMyr: number;
  originalPriceMyr?: number;
  priceUnit?: string;
  bestTime?: string;
  itinerary?: DayItinerary[];
  showPlanDays?: boolean;
  dayCount?: number;
  isSaved?: boolean;
  onToggleSave?: (id: string) => void;
  onClick: () => void;
  fallbackImage?: string;
}

export default function EditorialTourCard({
  id,
  title,
  imageUrl,
  gallery = [],
  durationBadge,
  categoryLocation,
  summaryLine,
  startingPriceMyr,
  originalPriceMyr,
  priceUnit,
  bestTime,
  itinerary = [],
  showPlanDays = false,
  dayCount = 3,
  isSaved = false,
  onToggleSave,
  onClick,
  fallbackImage
}: EditorialTourCardProps) {
  const { formatPrice } = useCurrencyRate();
  const [photoIdx, setPhotoIdx] = useState(0);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  const photos = Array.from(new Set([imageUrl, ...gallery].filter(Boolean)));
  const activePhoto = photos[photoIdx] || imageUrl || fallbackImage || '';

  const totalPlanDays = Math.min(
    3,
    Math.max(itinerary.length > 0 ? itinerary.length : dayCount, 1)
  );
  const planDaysList = Array.from({ length: totalPlanDays }, (_, idx) => {
    const dayNum = idx + 1;
    const match = itinerary.find((d) => Number(d.day) === dayNum) || itinerary[idx];
    return {
      day: dayNum,
      title:
        match?.title ||
        (dayNum === 1
          ? `Arrival & ${title.split(':')[0].trim()} Highlights`
          : dayNum === 2
          ? 'Signature Sightseeing & Local Experiences'
          : 'Leisure Morning & Departure Transfer'),
      activities:
        match?.activities ||
        summaryLine ||
        'Curated GFK Holidays local guided itinerary with private transfers and verified entry passes.'
    };
  });

  const activeDayPreview =
    selectedDay !== null
      ? planDaysList.find((d) => d.day === selectedDay) || null
      : null;

  const handleCyclePhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (photos.length > 1) {
      setPhotoIdx((prev) => (prev + 1) % photos.length);
    } else {
      onClick();
    }
  };

  return (
    <article
      onClick={onClick}
      className="group flex flex-col bg-white cursor-pointer select-none min-w-0 max-w-full overflow-hidden"
    >
      {/* Standardized Full-Fit Blurred-Backdrop Photo Frame */}
      <ServicePhotoFrame
        src={activePhoto}
        alt={title}
        fallbackSrc={fallbackImage}
        backupUrls={photos.filter((p) => p !== activePhoto)}
        tone="light"
        className="aspect-[16/10] w-full rounded-[24px] shadow-xs border border-slate-100"
      >
        {/* Top-Right Circular White Bookmark Button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (onToggleSave) onToggleSave(id);
          }}
          aria-label={isSaved ? 'Remove from saved trips' : 'Save trip'}
          className={`absolute top-3.5 right-3.5 z-10 w-10 h-10 rounded-full flex items-center justify-center shadow-md transition-all cursor-pointer ${
            isSaved
              ? 'bg-[#0066FF] text-white'
              : 'bg-white/95 hover:bg-white text-[#0D1B3E]'
          }`}
        >
          <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
        </button>

        {/* Bottom-Left Dark Frosted Gallery Button */}
        <button
          type="button"
          onClick={handleCyclePhoto}
          aria-label={
            photos.length > 1
              ? `Next photo (${photoIdx + 1} of ${photos.length})`
              : 'Open gallery'
          }
          className="absolute bottom-3.5 left-3.5 z-10 h-9 min-w-9 px-2.5 rounded-full bg-[#0D1B3E]/75 hover:bg-[#0D1B3E]/90 backdrop-blur-md text-white flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer"
        >
          <ImageIcon className="w-4 h-4 shrink-0" />
          {photos.length > 1 && (
            <span className="tabular-nums text-[11px] pr-0.5">
              {photoIdx + 1}/{photos.length}
            </span>
          )}
        </button>
      </ServicePhotoFrame>

      {/* Editorial Metadata Below Photo */}
      <div className="pt-4 flex-1 flex flex-col gap-2 min-w-0">
        {/* Title + Crisp Starting Price */}
        <div className="flex items-start justify-between gap-3 min-w-0">
          <h3 className="text-[19px] sm:text-[20px] font-extrabold text-[#0D1B3E] tracking-tight leading-snug line-clamp-2 break-words min-w-0 flex-1 group-hover:text-[#0066FF] transition-colors">
            {title}
          </h3>
          {startingPriceMyr > 0 && (
            <div className="shrink-0 text-right pt-0.5">
              {originalPriceMyr && originalPriceMyr > startingPriceMyr && (
                <div className="text-[11px] text-slate-400 line-through tabular-nums leading-none">
                  {formatPrice(originalPriceMyr)}
                </div>
              )}
              <div className="text-sm sm:text-[15px] font-extrabold text-[#0D1B3E] tabular-nums whitespace-nowrap">
                From {formatPrice(startingPriceMyr)}
              </div>
              {priceUnit && (
                <div className="text-[11px] text-slate-500 font-medium leading-tight whitespace-nowrap">
                  {priceUnit}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Blue Duration Pill + Unboxed Category · Location */}
        <div className="flex flex-wrap items-center gap-2 text-sm min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1967FF] text-white text-xs font-bold tabular-nums shrink-0 whitespace-nowrap">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>{durationBadge}</span>
          </span>
          <span className="text-slate-500 font-medium truncate min-w-0 flex-1">
            {categoryLocation}
          </span>
        </div>

        {/* Location Pin + 1-Line Summary */}
        <div className="flex items-start gap-1.5 text-[14px] text-slate-600 leading-snug min-w-0">
          <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <span className="line-clamp-1 break-words min-w-0 flex-1">{summaryLine}</span>
        </div>

        {/* Cobalt Highlight Tip (Best time) */}
        {bestTime && (
          <div className="text-[13px] font-semibold text-[#0066FF] leading-snug line-clamp-1 break-words">
            Best time: {bestTime}
          </div>
        )}

        {/* Interactive "Plan a trip: [Day 1] [Day 2] [Day 3]" Row */}
        {showPlanDays && totalPlanDays > 1 && (
          <div
            className="pt-2 space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13.5px] font-semibold text-[#0D1B3E] mr-0.5">
                Plan a trip:
              </span>
              {planDaysList.map((d) => {
                const isOpen = selectedDay === d.day;
                return (
                  <button
                    key={d.day}
                    type="button"
                    onClick={() => setSelectedDay(isOpen ? null : d.day)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-xl border text-[13px] font-semibold transition-all cursor-pointer tabular-nums ${
                      isOpen
                        ? 'border-[#0066FF] bg-[#0066FF] text-white shadow-xs'
                        : 'border-slate-200 bg-white text-[#0D1B3E] hover:border-[#0066FF] hover:text-[#0066FF]'
                    }`}
                  >
                    Day {d.day}
                  </button>
                );
              })}
            </div>

            {activeDayPreview && (
              <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-blue-200/80 text-xs space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-bold text-[#0D1B3E]">
                    Day {activeDayPreview.day}: {activeDayPreview.title}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedDay(null)}
                    aria-label="Close day preview"
                    className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-slate-600 leading-relaxed line-clamp-3">
                  {activeDayPreview.activities}
                </p>
                <button
                  type="button"
                  onClick={onClick}
                  className="inline-flex items-center gap-1 text-[#0066FF] font-bold hover:underline pt-0.5 cursor-pointer"
                >
                  <span>View full itinerary &amp; prices</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

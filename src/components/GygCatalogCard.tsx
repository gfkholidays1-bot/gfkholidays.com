import React, { useCallback, useEffect, useState } from 'react';
import { Heart, Star, ShieldCheck, Flame, Award } from 'lucide-react';
import CardPhotoCarousel from './CardPhotoCarousel';
import ServicePhotoFrame from './ServicePhotoFrame';
import { getOptimizedImageUrl, parsePhotoPosition } from '../lib/photoStorage';

const WISHLIST_KEY = 'gfk_saved_wishlist_v1';
const WISHLIST_EVENT = 'gfk_wishlist_updated';

export function useWishlist() {
  const [ids, setIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(WISHLIST_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const sync = () => {
      try {
        const raw = localStorage.getItem(WISHLIST_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) setIds(parsed.map(String));
      } catch {}
    };
    window.addEventListener(WISHLIST_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(WISHLIST_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const toggle = useCallback((itemId: string) => {
    const key = String(itemId);
    setIds((prev) => {
      const next = prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key];
      try {
        localStorage.setItem(WISHLIST_KEY, JSON.stringify(next));
      } catch {}
      window.dispatchEvent(new CustomEvent(WISHLIST_EVENT));
      return next;
    });
  }, []);

  const has = useCallback((itemId: string) => ids.includes(String(itemId)), [ids]);

  return { ids, toggle, has };
}

export interface GygCatalogCardProps {
  id: string;
  title: string;
  kicker: string; // e.g. "KUALA LUMPUR · 4D / 3N"
  highlightText?: string; // e.g. "Skip the line" or "Instant E-Ticket"
  secondaryLine?: string; // e.g. "Hotel, Sightseeing & Private Transfers"
  badgeText?: string; // Max 1 top-left badge e.g. "Certified" | "Top rated" | "Trending"
  badgeVariant?: 'dark' | 'amber' | 'emerald';
  primaryImage?: string;
  mediaUrls?: string[];
  imageMap: Record<string, string>;
  fallbackKey: string;
  priceFormatted: string;
  originalPriceFormatted?: string;
  priceUnit?: string; // e.g. "per person", "per pass", "per night"
  reviewAverage?: number;
  reviewCount?: number;
  isSaved: boolean;
  onToggleSave: (id: string) => void;
  onOpen: () => void;
  variant?: 'listing' | 'carousel';
  footerActions?: React.ReactNode;
}

export const GygCatalogCard: React.FC<GygCatalogCardProps> = ({
  id,
  title,
  kicker,
  highlightText,
  secondaryLine,
  badgeText,
  badgeVariant = 'dark',
  primaryImage,
  mediaUrls,
  imageMap,
  fallbackKey,
  priceFormatted,
  originalPriceFormatted,
  priceUnit,
  reviewAverage = 0,
  reviewCount = 0,
  isSaved,
  onToggleSave,
  onOpen,
  variant = 'listing',
  footerActions
}) => {
  const { src: rawUrl, objectPosition } = parsePhotoPosition(primaryImage || '');
  const resolvedThumb =
    rawUrl && (rawUrl.startsWith('http') || rawUrl.startsWith('data:') || rawUrl.startsWith('/'))
      ? getOptimizedImageUrl(rawUrl, 480)
      : imageMap[rawUrl] || imageMap[fallbackKey] || imageMap.kl || '';

  const badgeStyle =
    badgeVariant === 'amber'
      ? 'bg-[#0D1B3E]/90 text-amber-300 border border-amber-400/30'
      : badgeVariant === 'emerald'
      ? 'bg-[#0D1B3E]/90 text-blue-200 border border-blue-400/30'
      : 'bg-[#0D1B3E]/90 text-white border border-white/15';

  const renderBadge = () =>
    badgeText ? (
      <span
        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-tight backdrop-blur-xs shadow-xs ${badgeStyle}`}
      >
        {badgeVariant === 'amber' ? (
          <Flame className="w-3 h-3 text-amber-400 shrink-0" />
        ) : (
          <Award className="w-3 h-3 text-[#60A5FA] shrink-0" />
        )}
        <span>{badgeText}</span>
      </span>
    ) : null;

  const renderHeart = (sizeClass = 'w-8 h-8') => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggleSave(id);
      }}
      aria-label={isSaved ? 'Remove from wishlist' : 'Save to wishlist'}
      className={`${sizeClass} rounded-full bg-white/95 hover:bg-white shadow-sm flex items-center justify-center transition-transform active:scale-95 cursor-pointer`}
    >
      <Heart
        className={`w-4 h-4 transition-colors ${
          isSaved ? 'fill-[#0066FF] text-[#0066FF]' : 'text-[#0D1B3E]'
        }`}
      />
    </button>
  );

  const renderRatingRow = () =>
    reviewCount > 0 ? (
      <div className="inline-flex items-center gap-1 text-xs tabular-nums">
        <Star className="w-3.5 h-3.5 fill-[#0066FF] text-[#0066FF] shrink-0" />
        <span className="font-bold text-[#0D1B3E]">{reviewAverage.toFixed(1)}</span>
        <span className="text-slate-500">({reviewCount.toLocaleString()})</span>
      </div>
    ) : (
      <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0066FF]">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>GFK Verified</span>
      </div>
    );

  // Horizontal recommendation carousel card
  if (variant === 'carousel') {
    return (
      <article
        onClick={onOpen}
        className="w-[265px] sm:w-[290px] shrink-0 snap-start bg-white rounded-[22px] border border-slate-200/90 hover:border-blue-300 hover:shadow-md transition-all overflow-hidden flex flex-col justify-between cursor-pointer group"
      >
        <div>
          <ServicePhotoFrame
            src={resolvedThumb}
            alt={title}
            fallbackSrc={imageMap[fallbackKey] || imageMap.kl || ''}
            tone="light"
            className="aspect-[4/3] w-full"
          >
            <div className="absolute top-2.5 left-2.5 z-10">{renderBadge()}</div>
            <div className="absolute top-2.5 right-2.5 z-10">{renderHeart('w-8 h-8')}</div>
          </ServicePhotoFrame>

          <div className="p-3.5 space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 truncate">
              {kicker}
            </div>
            <h3 className="text-[15px] font-extrabold text-slate-950 leading-snug line-clamp-2 group-hover:text-blue-700 transition-colors">
              {title}
            </h3>
            {highlightText && (
              <div className="text-xs font-medium text-slate-600 truncate">{highlightText}</div>
            )}
          </div>
        </div>

        <div className="px-3.5 pb-3.5 pt-1 flex items-end justify-between gap-2">
          {renderRatingRow()}
          <div className="text-right tabular-nums leading-tight">
            {originalPriceFormatted && (
              <span className="text-[11px] text-slate-400 line-through block">
                {originalPriceFormatted}
              </span>
            )}
            <div className="text-sm font-extrabold text-slate-950">
              <span className="text-xs font-medium text-slate-500 mr-1">From</span>
              {priceFormatted}
            </div>
          </div>
        </div>
      </article>
    );
  }

  // Systematic Listing Card:
  // Mobile (< md): Clean GetYourGuide horizontal thumbnail card
  // Desktop (>= md): Uniform crisp 4:3 GetYourGuide vertical card
  return (
    <article
      onClick={onOpen}
      className="bg-white rounded-[22px] border border-slate-200/90 hover:border-blue-300 hover:shadow-md transition-all overflow-hidden cursor-pointer group flex flex-col h-full"
    >
      {/* MOBILE HORIZONTAL LAYOUT (< md) */}
      <div className="flex md:hidden gap-3 p-3 items-stretch">
        <ServicePhotoFrame
          src={resolvedThumb}
          alt={title}
          fallbackSrc={imageMap[fallbackKey] || imageMap.kl || ''}
          tone="light"
          hoverZoom={false}
          className="w-28 min-h-[118px] rounded-xl shrink-0"
        >
          {badgeText && (
            <span className="absolute bottom-1.5 left-1.5 right-1.5 z-10 text-center px-1.5 py-0.5 rounded-md bg-slate-950/85 text-white text-[10px] font-bold truncate">
              {badgeText}
            </span>
          )}
        </ServicePhotoFrame>

        <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
          <div>
            <div className="flex items-start justify-between gap-2">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 truncate pt-0.5">
                {kicker}
              </div>
              <div className="-mt-0.5 -mr-0.5 shrink-0">{renderHeart('w-7 h-7')}</div>
            </div>
            <h3 className="text-[14px] font-extrabold text-slate-950 leading-snug line-clamp-2 break-words mt-0.5 group-hover:text-blue-700">
              {title}
            </h3>
            {highlightText && (
              <div className="text-[11.5px] text-slate-600 font-medium truncate mt-0.5">
                {highlightText}
              </div>
            )}
          </div>

          <div className="flex items-end justify-between gap-2 pt-1">
            {renderRatingRow()}
            <div className="text-right tabular-nums leading-tight shrink-0">
              {originalPriceFormatted && (
                <span className="text-[10.5px] text-slate-400 line-through block">
                  {originalPriceFormatted}
                </span>
              )}
              <div className="text-[15px] font-extrabold text-slate-950">
                <span className="text-[11px] font-medium text-slate-500 mr-0.5">From</span>{' '}
                {priceFormatted}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile optional footer utility row (e.g., Compare / Quick View) */}
      {footerActions && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="md:hidden px-3 pb-2.5 pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2"
        >
          {footerActions}
        </div>
      )}

      {/* DESKTOP VERTICAL GETYOURGUIDE CARD (>= md) */}
      <div className="hidden md:flex md:flex-col h-full justify-between">
        <div>
          <div className="relative">
            <CardPhotoCarousel
              primaryImage={primaryImage}
              mediaUrls={mediaUrls}
              imageMap={imageMap}
              fallbackKey={fallbackKey}
              alt={title}
              className="aspect-[4/3] bg-slate-100"
              accentColorClass="text-white"
              counterPositionClass="bottom-2.5 right-2.5"
            >
              <div className="absolute top-3 left-3 pointer-events-none">{renderBadge()}</div>
              <div className="absolute top-3 right-3 z-20">{renderHeart('w-8 h-8')}</div>
            </CardPhotoCarousel>
          </div>

          <div className="p-4 space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 truncate">
              {kicker}
            </div>
            <h3 className="text-[16px] font-extrabold text-[#0D1B3E] leading-snug line-clamp-2 group-hover:text-[#0066FF] transition-colors min-h-[2.75rem]">
              {title}
            </h3>
            {highlightText && (
              <div className="text-xs font-medium text-slate-700 truncate">{highlightText}</div>
            )}
            {secondaryLine && (
              <div className="text-xs text-slate-500 truncate">{secondaryLine}</div>
            )}
          </div>
        </div>

        <div className="px-4 pb-4 pt-2 space-y-2.5">
          <div className="pt-2.5 border-t border-slate-100 flex items-end justify-between gap-2">
            {renderRatingRow()}
            <div className="text-right tabular-nums leading-tight">
              {originalPriceFormatted && (
                <span className="text-[11px] text-slate-400 line-through block">
                  {originalPriceFormatted}
                </span>
              )}
              <div className="text-[17px] font-extrabold text-slate-950">
                <span className="text-xs font-medium text-slate-500 mr-1">From</span>
                {priceFormatted}
              </div>
              {priceUnit && (
                <span className="text-[11px] text-slate-500 block">{priceUnit}</span>
              )}
            </div>
          </div>

          {footerActions && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2"
            >
              {footerActions}
            </div>
          )}
        </div>
      </div>
    </article>
  );
};

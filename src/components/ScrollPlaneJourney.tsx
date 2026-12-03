import React, { useEffect, useRef } from 'react';
import { GlobalSettings } from '../types';
import { getMergedHeadingAnimations } from '../lib/serviceModules';

interface ScrollPlaneJourneyProps {
  settings?: Partial<GlobalSettings> | null;
  currentPath: string;
  className?: string;
}

/**
 * Straight, GPU-accelerated horizontal Airport-to-Landing plane animation inside the white top bar.
 * Updates DOM transforms directly inside requestAnimationFrame with zero React re-renders on scroll.
 */
export default function ScrollPlaneJourney({
  settings,
  currentPath,
  className = ''
}: ScrollPlaneJourneyProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const planeRef = useRef<HTMLDivElement | null>(null);
  const planeSvgRef = useRef<SVGSVGElement | null>(null);
  const fillLineRef = useRef<HTMLDivElement | null>(null);
  const arrivalRef = useRef<HTMLDivElement | null>(null);

  const animCfg = getMergedHeadingAnimations(settings);
  const isDisabled =
    !animCfg.scrollPlaneEnabled ||
    animCfg.scrollPlaneScope === 'off' ||
    currentPath === '/admin';

  useEffect(() => {
    if (isDisabled || typeof window === 'undefined') return;

    let rafId: number | null = null;

    const applyPosition = () => {
      rafId = null;
      const track = trackRef.current;
      const plane = planeRef.current;
      if (!track || !plane) return;

      const doc = document.documentElement;
      const scrollTop = window.scrollY || doc.scrollTop || 0;
      const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
      const startOffset = Math.min(120, maxScroll * 0.12);
      const span = Math.max(1, maxScroll - startOffset);
      const t = Math.min(1, Math.max(0, (scrollTop - startOffset) / span));

      const width = track.clientWidth || 180;
      const startX = 18;
      const endX = Math.max(startX + 20, width - 18);
      const x = startX + t * (endX - startX);

      // Keep plane flight dead-straight horizontally; slight nose lift only at initial runway departure
      const y = t < 0.08 ? 4 * (1 - t / 0.08) : 0;
      const pitchDeg = t < 0.08 ? -8 * (1 - t / 0.08) : 0;

      plane.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;

      if (planeSvgRef.current) {
        planeSvgRef.current.style.transform =
          pitchDeg !== 0 ? `rotate(${pitchDeg.toFixed(1)}deg)` : 'rotate(0deg)';
      }

      if (fillLineRef.current) {
        fillLineRef.current.style.transform = `scaleX(${t.toFixed(4)})`;
      }

      if (arrivalRef.current) {
        arrivalRef.current.style.opacity = t >= 0.94 ? '1' : '0.45';
      }
    };

    const handleScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(applyPosition);
      }
    };

    applyPosition();
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && trackRef.current
        ? new ResizeObserver(() => handleScroll())
        : null;
    if (resizeObserver && trackRef.current) {
      resizeObserver.observe(trackRef.current);
    }
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, [isDisabled]);

  if (isDisabled) return null;

  return (
    <div
      ref={trackRef}
      aria-hidden="true"
      className={`relative w-full h-[36px] select-none pointer-events-none overflow-hidden flex items-center ${className}`}
    >
      {/* Left Airport Departure Silhouette */}
      <div className="absolute left-0 top-1/2 -translate-y-1/2 text-zinc-950 z-10 flex items-center">
        <svg width="14" height="14" viewBox="0 0 18 18" fill="none">
          <rect x="2.5" y="7" width="4" height="9" rx="0.6" fill="currentColor" />
          <path d="M1 4.8h7l-.8 2.6H1.8L1 4.8z" fill="currentColor" />
          <rect x="3.9" y="1.5" width="1.2" height="3.3" fill="currentColor" />
          <rect x="7" y="12" width="7" height="4" rx="0.5" fill="currentColor" opacity="0.82" />
        </svg>
      </div>

      {/* Straight Dashed Flight Path */}
      <div className="absolute left-[18px] right-[18px] top-1/2 -translate-y-1/2 h-[2px] border-t border-dashed border-zinc-950/25" />

      {/* Straight Traveled Flight Line (GPU scaleX) */}
      <div
        ref={fillLineRef}
        className="absolute left-[18px] right-[18px] top-1/2 -translate-y-1/2 h-[1.5px] bg-zinc-950/65 origin-left will-change-transform"
        style={{ transform: 'scaleX(0)' }}
      />

      {/* Straight-Flying Black Plane Silhouette (GPU translate3d) */}
      <div
        ref={planeRef}
        className="absolute left-0 top-1/2 -mt-[9px] -ml-[9px] z-20 will-change-transform"
        style={{ transform: 'translate3d(18px, 4px, 0)' }}
      >
        <svg
          ref={planeSvgRef}
          width="18"
          height="18"
          viewBox="0 0 28 28"
          fill="none"
          className="text-zinc-950 will-change-transform"
        >
          <path
            d="M25.5 14c0 1-.8 1.7-2 1.7h-6.6l-4.5 7.6H10l2.2-7.6H7.4l-2.3 2.7H3.5l1.1-4.4-1.1-4.4h1.6l2.3 2.7h4.8L10 4.7h2.4l4.5 7.6h6.6c1.2 0 2 .7 2 1.7z"
            fill="currentColor"
          />
        </svg>
      </div>

      {/* Right Landing Strip Marker next to 3-dot Menu */}
      <div
        ref={arrivalRef}
        className="absolute right-0 top-1/2 -translate-y-1/2 text-zinc-950 z-10 flex items-center"
        style={{ opacity: 0.45 }}
      >
        <svg width="16" height="14" viewBox="0 0 20 16" fill="none">
          <rect x="2" y="11" width="16" height="2.4" rx="1.2" fill="currentColor" />
          <rect x="14.5" y="3.5" width="1.4" height="8" rx="0.7" fill="currentColor" />
          <path d="M15 3.6l-4.8 1.8 4.8 1.8V3.6z" fill="currentColor" />
        </svg>
      </div>
    </div>
  );
}

import React, { type CSSProperties } from 'react';
import { GfkLoaderConfig, GlobalSettings } from '../types';
import { getMergedLoaderConfig } from '../lib/siteConfig';

interface GfkBrandLoaderProps {
  settings?: Partial<GlobalSettings> | null;
  overrideConfig?: Partial<GfkLoaderConfig>;
  logoUrl?: string;
  label?: string;
  variant?: 'fullscreen' | 'section' | 'inline';
  className?: string;
}

export default function GfkBrandLoader({
  settings,
  overrideConfig,
  logoUrl,
  label,
  variant = 'section',
  className = ''
}: GfkBrandLoaderProps) {
  const baseCfg = getMergedLoaderConfig(settings);
  const cfg: GfkLoaderConfig = {
    ...baseCfg,
    ...(overrideConfig || {})
  };
  const resolvedLogo =
    logoUrl ||
    (settings?.logoUrl && settings.logoUrl !== 'https://iili.io/ChVw1zF.png'
      ? settings.logoUrl
      : '/logo-transparent.svg');
  const displayTagline = label || cfg.tagline;
  const glowStyle: CSSProperties = {
    ['--gfk-glow-color' as any]: cfg.glowColor
  };

  if (!cfg.enabled) {
    return (
      <div
        className={`flex items-center justify-center gap-2.5 text-slate-600 ${
          variant === 'fullscreen'
            ? 'min-h-[60vh]'
            : variant === 'section'
            ? 'py-16'
            : 'py-4'
        } ${className}`}
        role="status"
        aria-live="polite"
      >
        <span className="w-5 h-5 rounded-full border-2 border-slate-300 border-t-slate-800 animate-spin" />
        <span className="text-xs font-semibold">{displayTagline}</span>
      </div>
    );
  }

  if (variant === 'inline') {
    return (
      <div
        style={glowStyle}
        className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-white border border-slate-200 ${className}`}
        role="status"
        aria-live="polite"
      >
        <div className={`relative w-7 h-7 flex items-center justify-center gfk-loader-${cfg.style}`}>
          <span className="gfk-loader-halo rounded-full" />
          <img
            src={resolvedLogo}
            alt="GFK Holidays"
            className="relative z-10 w-6 h-6 object-contain"
            onError={(e) => {
              const target = e.target as HTMLImageElement;
              if (!target.src.endsWith('/logo-transparent.svg')) {
                target.src = '/logo-transparent.svg';
              }
            }}
          />
        </div>
        <span className="text-xs font-bold text-slate-700">{displayTagline}</span>
      </div>
    );
  }

  const containerHeight =
    variant === 'fullscreen' ? 'min-h-[65vh] py-16' : 'min-h-[260px] py-12';

  return (
    <div
      style={glowStyle}
      className={`w-full flex flex-col items-center justify-center text-center px-6 ${containerHeight} ${className}`}
      role="status"
      aria-live="polite"
    >
      <div
        className={`relative w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center gfk-loader-${cfg.style}`}
      >
        {/* Ambient radial halo */}
        <span className="gfk-loader-halo rounded-full" />

        {/* Optional orbiting ring for orbit_halo preset */}
        {cfg.style === 'orbit_halo' && <span className="gfk-loader-orbit-ring rounded-full" />}

        {/* Framed GFK Brand Medallion */}
        <div className="relative z-10 w-20 h-20 sm:w-24 sm:h-24 rounded-3xl bg-white border border-slate-200/90 shadow-lg flex items-center justify-center p-3 overflow-hidden">
          {cfg.style === 'minimal_shimmer' && <span className="gfk-loader-shimmer-sweep" />}
          <img
            src={resolvedLogo}
            alt="GFK Holidays Malaysia"
            referrerPolicy="no-referrer"
            className="relative z-10 w-full h-full object-contain gfk-loader-logo"
            onError={(e) => {
              const target = e.target as HTMLImageElement;
              if (!target.src.endsWith('/logo-transparent.svg')) {
                target.src = '/logo-transparent.svg';
              }
            }}
          />
        </div>
      </div>

      <div className="mt-5 space-y-1 max-w-xs">
        <p className="text-sm font-extrabold text-slate-900 tracking-tight">GFK Holidays</p>
        <p className="text-xs font-medium text-slate-500">{displayTagline}</p>
      </div>
    </div>
  );
}

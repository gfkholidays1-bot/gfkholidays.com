import React from 'react';
import { GlobalSettings, OtaPartner, PartnerLogoItem } from '../types';
import { DEFAULT_GLOBAL_SETTINGS, DEFAULT_OTA_PARTNERS } from '../data';

export interface PartnerLogoContainerConfig {
  /** Uniform tile size preset across mobile & desktop grids */
  size?: 'sm' | 'md' | 'lg';
  /** Show subtle hairline border around each standardized white logo container */
  bordered?: boolean;
  /** Optional layout mode: 'marquee' (default) or static 'grid' */
  layout?: 'marquee' | 'grid';
  /** Optional extra classes appended after the enforced pure-white container base */
  className?: string;
}

interface PartnerAllianceSectionProps {
  settings: Partial<GlobalSettings>;
  onNavigate?: (path: string, params?: any) => void;
  variant?: 'mobile' | 'desktop';
  /** Standardized container configuration that enforces a pure-white background for all uploaded partner logos */
  logoContainer?: PartnerLogoContainerConfig;
  /** Optional shorthand class override merged into the pure-white logo container */
  logoContainerClassName?: string;
}

interface DisplayPartnerTile {
  id: string;
  name: string;
  logoUrl?: string;
}

export default function PartnerAllianceSection({
  settings,
  variant = 'desktop',
  logoContainer,
  logoContainerClassName
}: PartnerAllianceSectionProps) {
  if (settings.partnerMarqueeEnabled === false) {
    return null;
  }

  const otaList: OtaPartner[] =
    Array.isArray(settings.otaPartners) && settings.otaPartners.length > 0
      ? settings.otaPartners
      : DEFAULT_OTA_PARTNERS;

  const rawLogos: PartnerLogoItem[] =
    Array.isArray(settings.partnerMarqueeLogos) && settings.partnerMarqueeLogos.length > 0
      ? settings.partnerMarqueeLogos
      : DEFAULT_GLOBAL_SETTINGS.partnerMarqueeLogos || [];

  if (rawLogos.length === 0) {
    return null;
  }

  const marqueeItems: DisplayPartnerTile[] = rawLogos.map((logo) => {
    if (logo.category === 'hotel' || logo.category === 'flight' || logo.category === 'transport') {
      return {
        id: logo.id,
        name: logo.name,
        logoUrl: logo.logoUrl
      };
    }

    const matchingOta = otaList.find((o) =>
      o.name.toLowerCase().includes(logo.name.toLowerCase().split(' ')[0])
    );

    if (matchingOta) {
      const isUploadedAsset = (url?: string) =>
        Boolean(
          url &&
            (url.startsWith('/api/cms-photo/') ||
              url.startsWith('https://firebasestorage') ||
              url.startsWith('data:image/'))
        );
      const preferredLogoUrl =
        isUploadedAsset(matchingOta.logoUrl) && !isUploadedAsset(logo.logoUrl)
          ? matchingOta.logoUrl
          : logo.logoUrl || matchingOta.logoUrl;
      return {
        id: matchingOta.id || logo.id,
        name: matchingOta.name || logo.name,
        logoUrl: preferredLogoUrl
      };
    }

    return {
      id: logo.id,
      name: logo.name,
      logoUrl: logo.logoUrl
    };
  });

  const isMobile = variant === 'mobile';
  const speed = settings.partnerMarqueeSpeed || 'normal';
  const marqueeTrackClass =
    settings.partnerMarqueeDirection === 'left'
      ? `gfk-marquee-right-${speed}`
      : `gfk-marquee-left-${speed}`;

  const isBordered = Boolean(logoContainer?.bordered);
  const containerSize = logoContainer?.size || (isMobile ? 'sm' : 'md');
  const containerSizeClasses = isBordered
    ? containerSize === 'sm'
      ? 'h-14 w-36 px-3.5 py-2'
      : containerSize === 'lg'
      ? 'h-20 w-52 px-5 py-3'
      : 'h-16 sm:h-[72px] w-40 sm:w-44 px-4 py-2.5'
    : containerSize === 'lg'
    ? 'h-14 w-44 px-2 py-1'
    : 'h-11 sm:h-12 w-32 sm:w-40 px-2 py-1';

  const containerBoxClasses = isBordered
    ? 'rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden'
    : 'rounded-none border-0 shadow-none opacity-90';

  const standardizedLogoContainerClass = [
    '!bg-white bg-white',
    'flex items-center justify-center shrink-0 select-none cursor-default pointer-events-none',
    containerSizeClasses,
    containerBoxClasses,
    logoContainer?.className || '',
    logoContainerClassName || ''
  ]
    .filter(Boolean)
    .join(' ');

  // Strictly non-clickable display tile: clicking an OTA or partner photograph does nothing
  const renderPartnerLogoTile = (item: DisplayPartnerTile, key: string) => (
    <div
      key={key}
      aria-label={item.name}
      className={standardizedLogoContainerClass}
    >
      {item.logoUrl ? (
        <div className="w-full h-full !bg-white bg-white flex items-center justify-center">
          <img
            src={item.logoUrl}
            alt={item.name}
            draggable={false}
            referrerPolicy="no-referrer"
            className="max-h-full max-w-full w-auto h-auto object-contain !bg-white mix-blend-multiply select-none"
          />
        </div>
      ) : (
        <span className="font-editorial text-sm sm:text-base font-bold text-zinc-800 whitespace-nowrap truncate">
          {item.name}
        </span>
      )}
    </div>
  );

  const isStaticGrid = logoContainer?.layout === 'grid';

  return (
    <section
      aria-label="Official Partners, OTAs, Hotels, Airlines & Transport Network"
      className={
        isMobile
          ? 'w-full max-w-full bg-white border-y border-zinc-200 py-7 overflow-hidden'
          : 'w-full max-w-full bg-white border-y border-zinc-200 py-12 overflow-hidden'
      }
      style={{ contain: 'layout paint' }}
    >
      <div
        className={
          isMobile
            ? 'px-4 mb-5 text-center space-y-1'
            : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-8 text-center space-y-1.5'
        }
      >
        <p className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#0066FF]">
          Trusted Global &amp; Local Supply Network
        </p>
        <h2
          className={
            isMobile
              ? 'text-lg font-extrabold text-[#0D1B3E] tracking-tight'
              : 'text-2xl sm:text-3xl font-extrabold text-[#0D1B3E] tracking-tight'
          }
        >
          Official Partners, OTAs &amp; Airline Network
        </h2>
      </div>

      {isStaticGrid ? (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-5 sm:gap-6 place-items-center">
            {marqueeItems.map((item, idx) => renderPartnerLogoTile(item, `${item.id}-${idx}`))}
          </div>
        </div>
      ) : (
        <div className="relative w-full max-w-full overflow-hidden py-2 bg-white select-none">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-10 sm:w-20 bg-gradient-to-r from-white to-transparent z-10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-10 sm:w-20 bg-gradient-to-l from-white to-transparent z-10"
          />

          <div
            className={`flex items-center ${isBordered ? 'gap-4 sm:gap-5 md:gap-6' : 'gap-8 sm:gap-12'} w-max gfk-marquee-track ${marqueeTrackClass}`}
          >
            {[...marqueeItems, ...marqueeItems].map((item, idx) =>
              renderPartnerLogoTile(item, `${item.id}-${idx}`)
            )}
          </div>
        </div>
      )}
    </section>
  );
}

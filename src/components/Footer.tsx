import React, { useState, useEffect, useMemo } from 'react';
import { MapPin, Mail, Phone, ExternalLink } from 'lucide-react';
import { GlobalSettings, SocialMediaChannel } from '../types';
import { FEATURES } from '../config/features';
import { getMergedHelpCenterConfig, getSiteCopy } from '../lib/siteConfig';

interface FooterProps {
  onNavigate: (path: string, params?: any) => void;
  onLoginAs: (role: 'guest' | 'customer' | 'agent' | 'admin') => void;
  onRequestLogin?: (role: 'customer' | 'agent') => void;
  logoUrl?: string;
  socialChannels?: SocialMediaChannel[];
  globalSettings?: GlobalSettings;
}

export default function Footer({
  onNavigate,
  onRequestLogin,
  logoUrl,
  socialChannels = [],
  globalSettings
}: FooterProps) {
  const siteCopy = useMemo(() => getSiteCopy(globalSettings), [globalSettings]);
  const helpCfg = useMemo(() => getMergedHelpCenterConfig(globalSettings), [globalSettings]);
  const [liveLogo, setLiveLogo] = useState<string>(() => {
    return logoUrl && logoUrl !== 'https://iili.io/ChVw1zF.png'
      ? logoUrl
      : '/logo-transparent.svg';
  });

  useEffect(() => {
    if (logoUrl && logoUrl !== 'https://iili.io/ChVw1zF.png') {
      setLiveLogo(logoUrl);
    }
  }, [logoUrl]);

  useEffect(() => {
    const handleLogoUpdate = (e: any) => {
      const newUrl = typeof e.detail === 'string' ? e.detail : e.detail?.logoUrl;
      if (newUrl && newUrl !== 'https://iili.io/ChVw1zF.png') {
        setLiveLogo(newUrl);
      }
    };
    window.addEventListener('gfk-logo-updated', handleLogoUpdate);
    return () => window.removeEventListener('gfk-logo-updated', handleLogoUpdate);
  }, []);

  const activeSocials = socialChannels.filter((s) => s.enabled !== false);
  const companyAddress =
    siteCopy.companyAddress ||
    globalSettings?.invoiceConfig?.companyAddress ||
    '299a First Floor, Jalan Pudu, 55100 Kuala Lumpur, Malaysia';
  const supportPhoneDisplay =
    helpCfg.supportPhone || helpCfg.whatsappNumber || '+60 11-1143 1353';

  return (
    <footer className="w-full max-w-full overflow-x-clip bg-[#0D1B3E] text-white pt-14 pb-24 md:pb-10 border-t border-slate-800 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10 lg:gap-12 pb-12 border-b border-white/10">
          {/* Brand Column */}
          <div className="space-y-4 min-w-0">
            <div className="flex items-center gap-3">
              <img
                src={liveLogo}
                onError={(e) => {
                  const target = e.target as HTMLImageElement;
                  if (!target.src.endsWith('/android-chrome-512x512.png')) {
                    target.src = '/android-chrome-512x512.png';
                  }
                }}
                alt="GFK Holidays Logo"
                referrerPolicy="no-referrer"
                className="h-12 w-auto max-h-14 object-contain shrink-0"
              />
              <div className="min-w-0">
                <span className="text-xl font-extrabold tracking-tight text-white block leading-none">
                  {siteCopy.brandName || 'GFK Holidays'}
                </span>
                <span className="text-xs text-blue-300 font-medium mt-1 block">
                  {siteCopy.brandSubline || 'Licensed Malaysia DMC & OTA Supplier'}
                </span>
              </div>
            </div>
            <p className="text-slate-300/85 text-sm leading-relaxed">
              {siteCopy.footerTagline}
            </p>
            {activeSocials.length > 0 && (
              <div className="pt-2 flex flex-wrap gap-2">
                {activeSocials.map((soc) => (
                  <a
                    key={soc.id}
                    href={soc.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-slate-200 hover:text-white bg-white/10 hover:bg-[#0066FF] border border-white/10 px-3 py-1.5 rounded-full transition-colors inline-flex items-center gap-1"
                  >
                    <span>{soc.platform}</span>
                    <ExternalLink className="w-3 h-3 opacity-70" />
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Malaysia Destinations & Services */}
          <div className="min-w-0">
            <h4 className="text-base font-bold mb-5 tracking-tight text-white">
              Malaysia Experiences
            </h4>
            <ul className="space-y-2.5 text-slate-300 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/search', { category: 'Packages' })}
                  className="hover:text-blue-300 transition-colors text-left cursor-pointer"
                >
                  Malaysia Holiday Packages
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/tickets')}
                  className="hover:text-blue-300 transition-colors text-left cursor-pointer"
                >
                  Skip-The-Line Attraction Tickets
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/hotels')}
                  className="hover:text-blue-300 transition-colors text-left cursor-pointer"
                >
                  Direct Contracted Hotels &amp; Resorts
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/transport')}
                  className="hover:text-blue-300 transition-colors text-left cursor-pointer"
                >
                  KLIA &amp; Intercity Chauffeur Transfers
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/flights')}
                  className="hover:text-blue-300 transition-colors text-left cursor-pointer"
                >
                  Available Flights &amp; Group Fares
                </button>
              </li>
            </ul>
          </div>

          {/* Other Services & Portals */}
          <div className="min-w-0">
            <h4 className="text-base font-bold mb-4 tracking-tight text-white">
              Other Services &amp; Portals
            </h4>
            <p className="text-xs text-slate-300/80 leading-relaxed mb-3">
              Book direct or through verified global travel marketplaces.
            </p>
            <ul className="space-y-2.5 text-slate-300 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/marketplaces')}
                  className="hover:text-white transition-colors text-left cursor-pointer font-semibold text-blue-300"
                >
                  OTA Marketplaces (GYG / Viator / Trip.com)
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/restaurants')}
                  className="hover:text-blue-300 transition-colors text-left cursor-pointer"
                >
                  Restaurants &amp; Dining Experiences
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/cruises')}
                  className="hover:text-blue-300 transition-colors text-left cursor-pointer"
                >
                  Cruises &amp; Island Charters
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/my-bookings')}
                  className="hover:text-blue-300 transition-colors text-left cursor-pointer"
                >
                  My Bookings &amp; Voucher Center
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/help')}
                  className="hover:text-white transition-colors text-left cursor-pointer font-semibold text-blue-300"
                >
                  Help Center &amp; Booking Support
                </button>
              </li>
              {FEATURES.B2B_AGENTS_ENABLED && (
                <li>
                  <button
                    type="button"
                    onClick={() => (onRequestLogin ? onRequestLogin('agent') : onNavigate('/agent'))}
                    className="hover:text-blue-300 transition-colors text-left cursor-pointer"
                  >
                    B2B Travel Agent Portal
                  </button>
                </li>
              )}
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/terms')}
                  className="hover:text-blue-300 transition-colors text-left cursor-pointer"
                >
                  Terms, Cancellation &amp; Refund Policy
                </button>
              </li>
            </ul>
          </div>

          {/* Contact & Malaysia HQ (Live Connected to Admin Settings) */}
          <div className="min-w-0 space-y-4">
            <h4 className="text-base font-bold tracking-tight text-white">
              Operations &amp; Support
            </h4>
            <div className="space-y-3 text-sm text-slate-300">
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <span>{companyAddress}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-blue-400 shrink-0" />
                <a
                  href={`tel:${supportPhoneDisplay.replace(/\s+/g, '')}`}
                  className="tabular-nums hover:text-blue-300 transition-colors"
                >
                  {supportPhoneDisplay}
                </a>
              </div>
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-blue-400 shrink-0" />
                <a
                  href={`mailto:${helpCfg.supportEmail}`}
                  className="hover:text-blue-300 transition-colors break-all"
                >
                  {helpCfg.supportEmail}
                </a>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-400">
          <p>
            &copy; {new Date().getFullYear()} GFK Holidays Sdn Bhd. Licensed Malaysia Destination Management Company.
          </p>
          <p>Instant INR &middot; MYR &middot; SGD &middot; USD Rates</p>
        </div>
      </div>
    </footer>
  );
}

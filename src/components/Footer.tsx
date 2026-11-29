import React, { useState, useEffect } from 'react';
import { MapPin, Mail, Phone, ExternalLink } from 'lucide-react';
import { SocialMediaChannel } from '../types';
import { FEATURES } from '../config/features';

interface FooterProps {
  onNavigate: (path: string, params?: any) => void;
  onLoginAs: (role: 'guest' | 'customer' | 'agent' | 'admin') => void;
  onRequestLogin?: (role: 'customer' | 'agent') => void;
  logoUrl?: string;
  socialChannels?: SocialMediaChannel[];
}

export default function Footer({
  onNavigate,
  onRequestLogin,
  logoUrl,
  socialChannels = []
}: FooterProps) {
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

  return (
    <footer className="w-full max-w-full overflow-x-clip bg-zinc-950 text-white pt-12 pb-20 md:pb-8 border-t border-zinc-800 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10 lg:gap-12 pb-12 border-b border-zinc-800/80">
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
                  GFK Holidays
                </span>
                <span className="text-xs text-emerald-400 font-medium mt-1 block">
                  Licensed Malaysia DMC &amp; OTA Supplier
                </span>
              </div>
            </div>
            <p className="text-zinc-400 text-sm leading-relaxed">
              Malaysia's premier Destination Management Company. Direct supplier for GetYourGuide, Trip.com &amp; Viator with contracted 3-to-5 star hotels, attraction passes, and private tours across Peninsular &amp; East Malaysia.
            </p>
            {activeSocials.length > 0 && (
              <div className="pt-2 flex flex-wrap gap-2">
                {activeSocials.map((soc) => (
                  <a
                    key={soc.id}
                    href={soc.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-zinc-300 hover:text-emerald-400 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 px-3 py-1.5 rounded-lg transition-colors inline-flex items-center gap-1"
                  >
                    <span>{soc.platform}</span>
                    <ExternalLink className="w-3 h-3 opacity-60" />
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Malaysia Destinations & Services */}
          <div className="min-w-0">
            <h4 className="text-base font-bold mb-5 tracking-tight text-zinc-100">
              Malaysia Experiences
            </h4>
            <ul className="space-y-2.5 text-zinc-400 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/search', { category: 'Packages' })}
                  className="hover:text-emerald-400 transition-colors text-left cursor-pointer"
                >
                  Malaysia Holiday Packages
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/tickets')}
                  className="hover:text-emerald-400 transition-colors text-left cursor-pointer"
                >
                  Skip-The-Line Attraction Tickets
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/hotels')}
                  className="hover:text-emerald-400 transition-colors text-left cursor-pointer"
                >
                  Direct Contracted Hotels &amp; Resorts
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/transport')}
                  className="hover:text-emerald-400 transition-colors text-left cursor-pointer"
                >
                  KLIA &amp; Intercity Chauffeur Transfers
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/flights')}
                  className="hover:text-emerald-400 transition-colors text-left cursor-pointer"
                >
                  Available Flights &amp; Group Fares
                </button>
              </li>
            </ul>
          </div>

          {/* Other Services & Portals */}
          <div className="min-w-0">
            <h4 className="text-base font-bold mb-4 tracking-tight text-zinc-100">
              Other Services &amp; Portals
            </h4>
            <p className="text-xs text-zinc-400 leading-relaxed mb-3">
              Book direct or through verified global travel marketplaces.
            </p>
            <ul className="space-y-2.5 text-zinc-400 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/marketplaces')}
                  className="hover:text-emerald-400 transition-colors text-left cursor-pointer font-semibold text-emerald-300"
                >
                  Marketplace Booking (Viator / GYG)
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/restaurants')}
                  className="hover:text-emerald-400 transition-colors text-left cursor-pointer"
                >
                  Restaurants &amp; Dining Experiences
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/cruises')}
                  className="hover:text-emerald-400 transition-colors text-left cursor-pointer"
                >
                  Cruises &amp; Island Charters
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/my-bookings')}
                  className="hover:text-emerald-400 transition-colors text-left cursor-pointer"
                >
                  My Bookings &amp; Voucher Center
                </button>
              </li>
              {FEATURES.B2B_AGENTS_ENABLED && (
                <li>
                  <button
                    type="button"
                    onClick={() => (onRequestLogin ? onRequestLogin('agent') : onNavigate('/agent'))}
                    className="hover:text-emerald-400 transition-colors text-left cursor-pointer"
                  >
                    B2B Travel Agent Portal
                  </button>
                </li>
              )}
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/terms')}
                  className="hover:text-emerald-400 transition-colors text-left cursor-pointer"
                >
                  Terms, Cancellation &amp; Refund Policy
                </button>
              </li>
            </ul>
          </div>

          {/* Contact & Malaysia HQ */}
          <div className="min-w-0 space-y-4">
            <h4 className="text-base font-bold tracking-tight text-zinc-100">
              Operations &amp; Support
            </h4>
            <div className="space-y-3 text-sm text-zinc-400">
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>299a First Floor, Jalan Pudu, 55100 Kuala Lumpur, Malaysia</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="tabular-nums">+60 18-941 3812 (MY) &middot; +91 78889 71303 (IN)</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-emerald-400 shrink-0" />
                <a href="mailto:booking@gfkholidays.com" className="hover:text-emerald-400 transition-colors">
                  booking@gfkholidays.com
                </a>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-zinc-500">
          <p>&copy; {new Date().getFullYear()} GFK Holidays Sdn Bhd. Licensed Malaysia Destination Management Company.</p>
          <p>Instant INR &middot; MYR &middot; SGD &middot; USD Rates</p>
        </div>
      </div>
    </footer>
  );
}

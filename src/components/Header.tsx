import { useState, useEffect, type CSSProperties } from 'react';
import { Menu, X, Briefcase, Users, LogOut, ChevronRight, Globe, FileText, Shield } from 'lucide-react';
import { Agent } from '../types';
import {
  useCurrencyRate,
  SUPPORTED_CURRENCIES,
  CURRENCY_ORDER,
  SupportedCurrency
} from '../lib/currency';
import { HOME_SECTIONS } from '../lib/homeSections';
import { FEATURES } from '../config/features';

interface HeaderProps {
  onRequestLogin?: (role: 'customer' | 'agent') => void;
  logoUrl?: string;
  showBrandText?: boolean;
  logoHeight?: number;
  logoAlign?: 'left' | 'center';
  userRole: 'guest' | 'customer' | 'agent' | 'admin';
  currentUser: Agent | null;
  onNavigate: (path: string, params?: any) => void;
  onLoginAs: (role: 'guest' | 'customer' | 'agent' | 'admin') => void;
}

export default function Header({
  userRole,
  currentUser,
  onNavigate,
  onLoginAs,
  logoUrl,
  showBrandText = true,
  logoHeight = 54,
  logoAlign = 'left',
  onRequestLogin
}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [currencyMenuOpen, setCurrencyMenuOpen] = useState(false);
  const { currency, setCurrency, geoInfo } = useCurrencyRate();
  const activeCurrencyMeta = SUPPORTED_CURRENCIES[currency] || SUPPORTED_CURRENCIES.INR;

  const handleNavClick = (path: string, params?: any) => {
    onNavigate(path, params);
    setMobileMenuOpen(false);
    setCurrencyMenuOpen(false);
  };

  const [logoSettings, setLogoSettings] = useState(() => ({
    url: logoUrl || '/logo-transparent.svg',
    height: logoHeight || 54,
    align: logoAlign || 'left',
    showBrandText: showBrandText !== undefined ? showBrandText : true
  }));

  useEffect(() => {
    if (logoUrl) setLogoSettings((prev) => ({ ...prev, url: logoUrl }));
  }, [logoUrl]);

  useEffect(() => {
    if (showBrandText !== undefined) {
      setLogoSettings((prev) => ({ ...prev, showBrandText: Boolean(showBrandText) }));
    }
  }, [showBrandText]);

  useEffect(() => {
    if (logoHeight !== undefined) {
      setLogoSettings((prev) => ({ ...prev, height: Number(logoHeight) || 54 }));
    }
  }, [logoHeight]);

  useEffect(() => {
    if (logoAlign) setLogoSettings((prev) => ({ ...prev, align: logoAlign }));
  }, [logoAlign]);

  useEffect(() => {
    const handleLogoUpdate = (e: any) => {
      if (!e.detail) return;
      const rawNew = typeof e.detail === 'string' ? e.detail : e.detail?.logoUrl;
      if (rawNew === '/android-chrome-512x512.png' || rawNew === 'https://iili.io/ChVw1zF.png') {
        return;
      }
      if (typeof e.detail === 'string') {
        setLogoSettings((prev) => ({ ...prev, url: e.detail }));
      } else if (typeof e.detail === 'object') {
        setLogoSettings((prev) => ({
          url: e.detail.logoUrl || prev.url,
          height:
            e.detail.logoHeight !== undefined
              ? Number(e.detail.logoHeight)
              : e.detail.height !== undefined
                ? Number(e.detail.height)
                : prev.height,
          align: e.detail.logoAlign || e.detail.alignment || prev.align,
          showBrandText:
            e.detail.showBrandText !== undefined
              ? Boolean(e.detail.showBrandText)
              : prev.showBrandText
        }));
      }
    };
    window.addEventListener('gfk-logo-updated', handleLogoUpdate);
    return () => window.removeEventListener('gfk-logo-updated', handleLogoUpdate);
  }, []);

  const navItems = [
    { label: 'Packages', path: '/search', params: { category: 'Packages' } },
    { label: 'Tickets', path: '/tickets' },
    { label: 'Hotels', path: '/hotels' },
    { label: 'Transport', path: '/transport' },
    { label: 'Flights', path: `/#${HOME_SECTIONS.flights}` },
    { label: 'My Bookings', path: '/my-bookings' }
  ];

  const desktopLogoStyle: CSSProperties = {
    height: `${Math.min(60, Math.max(34, Number(logoSettings.height) || 52))}px`
  };

  return (
    <header className="fixed w-full max-w-[100vw] top-0 z-50 bg-white/95 backdrop-blur-xl border-b border-zinc-200/80 pt-[env(safe-area-inset-top,0px)]">
      <div className="max-w-7xl mx-auto px-3 sm:px-5 lg:px-8">
        <div className="flex items-center justify-between gap-3 lg:gap-6 h-[68px] lg:h-20">
          {/* Brand Logo */}
          <div
            onClick={() => handleNavClick('/')}
            className="flex items-center gap-2.5 cursor-pointer group min-w-0 shrink-0 select-none py-1"
          >
            <img
              src={logoSettings.url}
              onError={(e) => {
                const target = e.target as HTMLImageElement;
                if (!target.src.endsWith('/logo-transparent.svg') && !target.src.startsWith('data:')) {
                  target.src = '/logo-transparent.svg';
                }
              }}
              alt="GFK Holidays Logo"
              referrerPolicy="no-referrer"
              style={desktopLogoStyle}
              className="w-auto max-h-[56px] object-contain shrink-0"
            />
            {logoSettings.showBrandText && (
              <div className="min-w-0">
                <span className="text-lg sm:text-xl font-black tracking-tight text-zinc-950 block leading-none whitespace-nowrap">
                  GFK Holidays
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block mt-0.5 whitespace-nowrap">
                  Malaysia DMC
                </span>
              </div>
            )}
          </div>

          {/* Primary Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-bold text-zinc-700">
            {navItems.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => handleNavClick(item.path, item.params)}
                className="hover:text-emerald-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Right Controls: Currency + Auth/Portal */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Live Multi-Currency Selector */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setCurrencyMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-extrabold text-zinc-800 whitespace-nowrap cursor-pointer transition-colors"
                title={geoInfo?.countryName ? `Detected region: ${geoInfo.countryName}` : 'Change currency'}
              >
                <Globe className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span className="tabular-nums">
                  {activeCurrencyMeta.symbol} {currency}
                </span>
              </button>

              {currencyMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setCurrencyMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-white border border-zinc-200 shadow-xl p-2 z-50">
                    <div className="px-2.5 py-1.5 text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                      Select Currency
                    </div>
                    <div className="space-y-0.5">
                      {CURRENCY_ORDER.map((code: SupportedCurrency) => {
                        const meta = SUPPORTED_CURRENCIES[code];
                        const isSelected = currency === code;
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => {
                              setCurrency(code);
                              setCurrencyMenuOpen(false);
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-emerald-50 text-emerald-800'
                                : 'text-zinc-700 hover:bg-zinc-50'
                            }`}
                          >
                            <span>
                              {meta.symbol} {code}
                            </span>
                            <span className="text-[11px] font-medium text-zinc-500 truncate ml-2">
                              {meta.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Desktop Auth / Role Actions */}
            <div className="hidden md:flex items-center gap-2">
              {userRole === 'guest' && (
                <>
                  {FEATURES.B2B_AGENTS_ENABLED && (
                    <button
                      type="button"
                      onClick={() => (onRequestLogin ? onRequestLogin('agent') : handleNavClick('/agent'))}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-bold text-zinc-800 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Briefcase className="w-3.5 h-3.5 text-emerald-700" />
                      <span>B2B Agent</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => (onRequestLogin ? onRequestLogin('customer') : handleNavClick('/my-bookings'))}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer transition-colors shadow-xs"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Sign In</span>
                  </button>
                </>
              )}

              {userRole === 'customer' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleNavClick('/my-bookings')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>My Trips</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoginAs('guest')}
                    className="p-2 rounded-xl border border-zinc-200 text-zinc-600 hover:bg-zinc-100 cursor-pointer"
                    title="Sign Out"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </>
              )}

              {FEATURES.B2B_AGENTS_ENABLED && userRole === 'agent' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleNavClick('/agent')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    <Briefcase className="w-3.5 h-3.5" />
                    <span className="max-w-[140px] truncate">{currentUser?.company || 'Agent Portal'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoginAs('guest')}
                    className="p-2 rounded-xl border border-zinc-200 text-zinc-600 hover:bg-zinc-100 cursor-pointer"
                    title="Sign Out"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </>
              )}

              {userRole === 'admin' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleNavClick('/admin')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    <Shield className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Admin Portal</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoginAs('guest')}
                    className="p-2 rounded-xl border border-zinc-200 text-zinc-600 hover:bg-zinc-100 cursor-pointer"
                    title="Sign Out"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>

            {/* Mobile Menu Trigger */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-800 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 top-[68px] z-40 bg-black/50 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="bg-white border-b border-zinc-200 p-4 space-y-4 shadow-2xl max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="grid grid-cols-1 divide-y divide-zinc-100">
              {navItems.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => handleNavClick(item.path, item.params)}
                  className="py-3 px-2 flex items-center justify-between text-sm font-bold text-zinc-900 hover:text-emerald-700 cursor-pointer"
                >
                  <span>{item.label}</span>
                  <ChevronRight className="w-4 h-4 text-zinc-400" />
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleNavClick('/marketplaces')}
                className="py-3 px-2 flex items-center justify-between text-sm font-bold text-emerald-700 cursor-pointer"
              >
                <span>OTA Marketplaces (GYG / Viator)</span>
                <ChevronRight className="w-4 h-4 text-emerald-500" />
              </button>
            </div>

            <div className="pt-2 border-t border-zinc-100 flex flex-wrap gap-2">
              {userRole === 'guest' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      if (onRequestLogin) onRequestLogin('customer');
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Customer Sign In
                  </button>
                  {FEATURES.B2B_AGENTS_ENABLED && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        if (onRequestLogin) onRequestLogin('agent');
                      }}
                      className="flex-1 py-2.5 px-4 rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-900 text-xs font-bold cursor-pointer"
                    >
                      B2B Agent Login
                    </button>
                  )}
                </>
              ) : (
                <>
                  {FEATURES.B2B_AGENTS_ENABLED && userRole === 'agent' && (
                    <button
                      type="button"
                      onClick={() => handleNavClick('/agent')}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      Agent Portal
                    </button>
                  )}
                  {userRole === 'admin' && (
                    <button
                      type="button"
                      onClick={() => handleNavClick('/admin')}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-zinc-900 text-white text-xs font-bold cursor-pointer"
                    >
                      Admin Portal
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onLoginAs('guest');
                      setMobileMenuOpen(false);
                    }}
                    className="py-2.5 px-4 rounded-xl border border-zinc-200 text-zinc-700 text-xs font-bold cursor-pointer"
                  >
                    Sign Out
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

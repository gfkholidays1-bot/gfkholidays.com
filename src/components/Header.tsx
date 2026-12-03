import { useState, useEffect, useMemo, type CSSProperties } from 'react';
import {
  Menu,
  X,
  Briefcase,
  LogOut,
  ChevronRight,
  Globe,
  FileText,
  Shield,
  Search,
  MoreVertical
} from 'lucide-react';
import { Agent, GlobalSettings } from '../types';
import {
  useCurrencyRate,
  SUPPORTED_CURRENCIES,
  CURRENCY_ORDER,
  SupportedCurrency
} from '../lib/currency';
import { HOME_SECTIONS } from '../lib/homeSections';
import { FEATURES } from '../config/features';
import { getSiteCopy } from '../lib/siteConfig';
import {
  getMergedHeadingAnimations,
  getMergedServiceModules,
  getServiceModuleState
} from '../lib/serviceModules';
import { clearCustomerSession, useCustomerSession } from '../lib/customerSession';
import ScrollPlaneJourney from './ScrollPlaneJourney';

interface HeaderProps {
  onRequestLogin?: (role: 'customer' | 'agent') => void;
  logoUrl?: string;
  showBrandText?: boolean;
  logoHeight?: number;
  logoAlign?: 'left' | 'center';
  userRole: 'guest' | 'customer' | 'agent' | 'admin';
  currentUser: Agent | null;
  globalSettings?: GlobalSettings;
  currentPath?: string;
  onNavigate: (path: string, params?: any) => void;
  onLoginAs: (role: 'guest' | 'customer' | 'agent' | 'admin') => void;
}

export default function Header({
  userRole,
  currentUser,
  globalSettings,
  currentPath = '/',
  onNavigate,
  onLoginAs,
  logoUrl,
  showBrandText = true,
  logoHeight = 44,
  logoAlign = 'left',
  onRequestLogin
}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [currencyMenuOpen, setCurrencyMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const { currency, setCurrency, geoInfo } = useCurrencyRate();
  const customerSession = useCustomerSession();
  const siteCopy = useMemo(() => getSiteCopy(globalSettings), [globalSettings]);
  const headingAnimCfg = useMemo(
    () => getMergedHeadingAnimations(globalSettings),
    [globalSettings]
  );
  const activeCurrencyMeta = SUPPORTED_CURRENCIES[currency] || SUPPORTED_CURRENCIES.INR;
  const effectiveRole =
    userRole === 'guest' && customerSession ? 'customer' : userRole;

  useEffect(() => {
    const onScroll = () => {
      setIsScrolled(window.scrollY > 120);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleSignOutAll = () => {
    clearCustomerSession();
    onLoginAs('guest');
  };

  const handleNavClick = (path: string, params?: any) => {
    onNavigate(path, params);
    setMobileMenuOpen(false);
    setCurrencyMenuOpen(false);
  };

  const handleQuickDestinationJump = () => {
    const el = document.getElementById('gfk-discover-search');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const input = el.querySelector('input');
      if (input instanceof HTMLInputElement) {
        setTimeout(() => input.focus(), 350);
      }
      return;
    }
    handleNavClick('/');
  };

  const [logoSettings, setLogoSettings] = useState(() => ({
    url: logoUrl || '/logo-transparent.svg',
    height: logoHeight || 44,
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
      setLogoSettings((prev) => ({ ...prev, height: Number(logoHeight) || 44 }));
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

  const navItems = useMemo(() => {
    const coreCandidates: Array<{
      serviceKey?: string;
      label: string;
      path: string;
      params?: any;
    }> = [
      {
        serviceKey: 'packages',
        label: siteCopy.navPackages || 'Packages',
        path: '/search',
        params: { category: 'Packages' }
      },
      { serviceKey: 'tickets', label: siteCopy.navTickets || 'Tickets', path: '/tickets' },
      { serviceKey: 'hotels', label: siteCopy.navHotels || 'Hotels', path: '/hotels' },
      { serviceKey: 'transport', label: siteCopy.navTransport || 'Transfers', path: '/transport' },
      { serviceKey: 'flights', label: siteCopy.navFlights || 'Flights', path: `/#${HOME_SECTIONS.flights}` },
      { serviceKey: 'visa', label: siteCopy.navVisa || 'Visa', path: '/visa' }
    ];

    const visibleCore = coreCandidates.filter((item) =>
      item.serviceKey ? getServiceModuleState(globalSettings, item.serviceKey).visible : true
    );

    const customItems = getMergedServiceModules(globalSettings)
      .filter((m) => m.isCustom && m.visible)
      .map((m) => ({
        serviceKey: m.key,
        label: m.label,
        path: m.route || `/#${HOME_SECTIONS.packages}`
      }));

    return [
      ...visibleCore,
      ...customItems,
      { label: siteCopy.navMyBookings || 'My Bookings', path: '/my-bookings' }
    ];
  }, [globalSettings, siteCopy]);

  const diningVisible = getServiceModuleState(globalSettings, 'dining').visible;

  const brandDisplay = siteCopy.brandName || 'GFK Holidays';
  const brandParts = brandDisplay.split(' ');
  const brandPrefix = brandParts[0] || 'GFK';
  const brandSuffix = brandParts.slice(1).join(' ') || 'Holidays';

  const logoStyle: CSSProperties = {
    height: `${Math.min(42, Math.max(30, Number(logoSettings.height) || 38))}px`
  };

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 pt-[env(safe-area-inset-top,0px)] bg-white ${
        isScrolled
          ? 'border-b border-slate-200/80 shadow-[0_2px_10px_rgba(13,27,62,0.05)]'
          : 'border-b border-slate-100'
      }`}
    >
      <div className="mx-auto max-w-7xl px-3.5 sm:px-6 lg:px-8">
        <div
          className={`flex items-center justify-between gap-2 lg:gap-5 min-w-0 ${
            isScrolled ? 'h-[56px] lg:h-[64px]' : 'h-[62px] lg:h-[72px]'
          }`}
        >
          {/* Zone 1: GFK Holidays Brand Mark (Clean, no template toggle) */}
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => handleNavClick('/')}
              className="flex items-center gap-2 cursor-pointer select-none min-w-0"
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
                style={logoStyle}
                className="w-auto max-h-[38px] object-contain shrink-0"
              />
              {logoSettings.showBrandText && (
                <span
                  className={`tracking-tight whitespace-nowrap leading-none ${
                    isScrolled
                      ? 'hidden sm:inline text-[17px]'
                      : 'text-[18px] sm:text-[20px]'
                  }`}
                >
                  <strong className="font-extrabold text-[#0D1B3E]">{brandPrefix}</strong>{' '}
                  <span className="font-medium text-slate-600">{brandSuffix}</span>
                </span>
              )}
            </button>
          </div>

          {/* Zone 2: Clean Desktop Navigation OR Scrolled Header Flight Track (Mobile + Desktop) */}
          {isScrolled ? (
            <div className="flex flex-1 items-center justify-center min-w-0 px-2 md:px-4 gap-3 lg:gap-5">
              <button
                type="button"
                onClick={handleQuickDestinationJump}
                className="hidden md:inline-flex items-center gap-2 px-3.5 lg:px-4 h-[38px] rounded-full bg-slate-50 hover:bg-blue-50/70 border border-slate-200/90 hover:border-[#0066FF] text-slate-700 text-[13px] font-semibold transition-colors cursor-pointer max-w-[210px] lg:max-w-[260px] shrink-0 min-w-0"
              >
                <Search className="w-3.5 h-3.5 text-[#0066FF] shrink-0" />
                <span className="truncate">Search Malaysia trips...</span>
              </button>
              {headingAnimCfg.scrollPlaneEnabled &&
                headingAnimCfg.scrollPlaneScope !== 'off' && (
                  <ScrollPlaneJourney
                    settings={globalSettings}
                    currentPath={currentPath}
                    className={
                      headingAnimCfg.scrollPlaneScope === 'mobile_only'
                        ? 'md:hidden flex-1 min-w-0'
                        : headingAnimCfg.scrollPlaneScope === 'desktop_only'
                          ? 'hidden md:block flex-1 max-w-[380px] min-w-[140px]'
                          : 'flex-1 md:max-w-[380px] md:min-w-[140px] min-w-0'
                    }
                  />
                )}
            </div>
          ) : (
            <nav className="hidden lg:flex items-center gap-6 text-[14px] font-semibold text-slate-600">
              {navItems.map((item) => (
                <button
                  key={`${item.path}-${item.label}`}
                  type="button"
                  onClick={() => handleNavClick(item.path, item.params)}
                  className="hover:text-[#0066FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </nav>
          )}

          {/* Zone 3: Currency + Compact Account CTA + Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Currency Selector */}
            <div className={`relative ${isScrolled ? 'hidden md:block' : 'block'}`}>
              <button
                type="button"
                onClick={() => setCurrencyMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 h-[36px] sm:h-[38px] rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-[#0D1B3E] whitespace-nowrap cursor-pointer transition-colors"
                title={geoInfo?.countryName ? `Detected region: ${geoInfo.countryName}` : 'Change currency'}
              >
                <Globe className="w-3.5 h-3.5 text-[#0066FF] shrink-0" />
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
                  <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-white border border-slate-200 shadow-xl p-2 z-50">
                    <div className="px-2.5 py-1.5 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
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
                                ? 'bg-blue-50 text-[#0066FF]'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span>
                              {meta.symbol} {code}
                            </span>
                            <span className="text-[11px] font-medium text-slate-500 truncate ml-2">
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

            {/* Auth CTA: Desktop only on mobile scroll so Logo + White Plane Track + Three Dots stay clean */}
            <div className="hidden md:flex items-center gap-2">
              {effectiveRole === 'guest' && (
                <>
                  {FEATURES.B2B_AGENTS_ENABLED && !isScrolled && (
                    <button
                      type="button"
                      onClick={() => (onRequestLogin ? onRequestLogin('agent') : handleNavClick('/agent'))}
                      className="hidden xl:inline-flex items-center gap-1.5 px-3.5 h-[38px] rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-[#0D1B3E] whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Briefcase className="w-3.5 h-3.5 text-[#0066FF]" />
                      <span>B2B Agent</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => (onRequestLogin ? onRequestLogin('customer') : handleNavClick('/my-bookings'))}
                    className="inline-flex items-center justify-center px-3.5 sm:px-4 h-[36px] sm:h-[38px] rounded-full bg-[#1967FF] hover:bg-[#0052CC] text-white text-xs sm:text-[13px] font-bold whitespace-nowrap cursor-pointer transition-colors shadow-[0_4px_14px_rgba(0,102,255,0.3)]"
                  >
                    Sign in
                  </button>
                </>
              )}

              {effectiveRole === 'customer' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleNavClick('/my-bookings')}
                    className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 h-[36px] sm:h-[38px] rounded-full bg-blue-50 text-[#0066FF] border border-blue-200 text-xs font-bold whitespace-nowrap cursor-pointer max-w-[168px] sm:max-w-[190px]"
                    title={customerSession?.email || 'My Bookings'}
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {customerSession?.email
                        ? `${customerSession.email.split('@')[0]}`
                        : siteCopy.navMyBookings}
                    </span>
                  </button>
                  {!isScrolled && (
                    <button
                      type="button"
                      onClick={handleSignOutAll}
                      className="p-2 rounded-full border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                      title="Sign Out"
                    >
                      <LogOut className="w-4 h-4" />
                    </button>
                  )}
                </>
              )}

              {FEATURES.B2B_AGENTS_ENABLED && effectiveRole === 'agent' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleNavClick('/agent')}
                    className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 h-[36px] sm:h-[38px] rounded-full bg-[#0066FF] hover:bg-blue-700 text-white text-xs font-bold whitespace-nowrap cursor-pointer max-w-[120px]"
                  >
                    <Briefcase className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{currentUser?.company || 'Agent'}</span>
                  </button>
                  {!isScrolled && (
                    <button
                      type="button"
                      onClick={handleSignOutAll}
                      className="p-2 rounded-full border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                      title="Sign Out"
                    >
                      <LogOut className="w-4 h-4" />
                    </button>
                  )}
                </>
              )}

              {effectiveRole === 'admin' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleNavClick('/admin')}
                    className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 h-[36px] sm:h-[38px] rounded-full bg-[#0D1B3E] hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    <Shield className="w-3.5 h-3.5 text-blue-300 shrink-0" />
                    <span>Admin</span>
                  </button>
                  {!isScrolled && (
                    <button
                      type="button"
                      onClick={handleSignOutAll}
                      className="p-2 rounded-full border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                      title="Sign Out"
                    >
                      <LogOut className="w-4 h-4" />
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Menu Trigger: Clean Hamburger at top, Circular 3-Dot Overflow when scrolled */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className={`${
                isScrolled
                  ? 'inline-flex items-center justify-center w-[36px] h-[36px] sm:w-[40px] sm:h-[40px] rounded-full border border-slate-200 bg-white text-[#0D1B3E] shadow-2xs hover:bg-slate-50 cursor-pointer shrink-0'
                  : 'lg:hidden inline-flex items-center justify-center w-[40px] h-[40px] rounded-full text-[#0D1B3E] hover:bg-slate-100 cursor-pointer shrink-0'
              }`}
            >
              {mobileMenuOpen ? (
                <X className="w-5 h-5" />
              ) : isScrolled ? (
                <MoreVertical className="w-5 h-5" />
              ) : (
                <Menu className="w-6 h-6" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Navigation Drawer Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 top-[70px] z-40 bg-[#0D1B3E]/40 backdrop-blur-xs pointer-events-auto"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="mx-auto max-w-2xl bg-white rounded-b-3xl border border-slate-200 p-5 space-y-4 shadow-2xl max-h-[82vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="grid grid-cols-1 divide-y divide-slate-100">
              {navItems.map((item) => (
                <button
                  key={`${item.path}-${item.label}`}
                  type="button"
                  onClick={() => handleNavClick(item.path, item.params)}
                  className="py-3.5 px-2 flex items-center justify-between text-[15px] font-bold text-[#0D1B3E] hover:text-[#0066FF] cursor-pointer"
                >
                  <span>{item.label}</span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </button>
              ))}
              {diningVisible && (
                <>
                  <button
                    type="button"
                    onClick={() => handleNavClick('/restaurants')}
                    className="py-3.5 px-2 flex items-center justify-between text-[15px] font-bold text-[#0D1B3E] hover:text-[#0066FF] cursor-pointer"
                  >
                    <span>Dining &amp; High-Tea</span>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavClick('/cruises')}
                    className="py-3.5 px-2 flex items-center justify-between text-[15px] font-bold text-[#0D1B3E] hover:text-[#0066FF] cursor-pointer"
                  >
                    <span>Cruises &amp; Charters</span>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => handleNavClick('/marketplaces')}
                className="py-3.5 px-2 flex items-center justify-between text-[15px] font-bold text-[#0066FF] cursor-pointer"
              >
                <span>OTA Marketplaces (GYG / Viator / Trip.com)</span>
                <ChevronRight className="w-4 h-4 text-[#0066FF]" />
              </button>
            </div>

            {/* Currency Quick Pills inside drawer for mobile convenience */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
                Currency
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CURRENCY_ORDER.map((code: SupportedCurrency) => {
                  const meta = SUPPORTED_CURRENCIES[code];
                  const active = currency === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setCurrency(code)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0066FF] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {meta.symbol} {code}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2">
              {effectiveRole === 'guest' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      if (onRequestLogin) onRequestLogin('customer');
                    }}
                    className="flex-1 py-3 px-4 rounded-full bg-[#0066FF] hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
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
                      className="flex-1 py-3 px-4 rounded-full border border-slate-200 bg-slate-50 text-[#0D1B3E] text-xs font-bold cursor-pointer"
                    >
                      B2B Agent Login
                    </button>
                  )}
                </>
              ) : (
                <>
                  {effectiveRole === 'customer' && (
                    <button
                      type="button"
                      onClick={() => handleNavClick('/my-bookings')}
                      className="flex-1 py-3 px-4 rounded-full bg-[#0066FF] text-white text-xs font-bold cursor-pointer truncate"
                    >
                      {customerSession?.email || siteCopy.navMyBookings}
                    </button>
                  )}
                  {FEATURES.B2B_AGENTS_ENABLED && effectiveRole === 'agent' && (
                    <button
                      type="button"
                      onClick={() => handleNavClick('/agent')}
                      className="flex-1 py-3 px-4 rounded-full bg-[#0066FF] text-white text-xs font-bold cursor-pointer"
                    >
                      Agent Portal
                    </button>
                  )}
                  {effectiveRole === 'admin' && (
                    <button
                      type="button"
                      onClick={() => handleNavClick('/admin')}
                      className="flex-1 py-3 px-4 rounded-full bg-[#0D1B3E] text-white text-xs font-bold cursor-pointer"
                    >
                      Admin Portal
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      handleSignOutAll();
                      setMobileMenuOpen(false);
                    }}
                    className="py-3 px-4 rounded-full border border-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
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

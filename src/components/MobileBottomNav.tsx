import React, { useMemo, useState } from 'react';
import {
  Home,
  Compass,
  Ticket,
  Building2,
  UtensilsCrossed,
  Car,
  Waves,
  Menu,
  X,
  ChevronRight,
  Plane,
  Globe,
  FileText,
  LifeBuoy,
  Stamp,
  Sparkles
} from 'lucide-react';
import { Agent, GlobalSettings } from '../types';
import { HOME_SECTIONS } from '../lib/homeSections';
import { getMergedServiceModules, getServiceModuleState } from '../lib/serviceModules';

interface MobileBottomNavProps {
  currentPath: string;
  userRole: 'guest' | 'customer' | 'agent' | 'admin';
  currentAgent: Agent | null;
  globalSettings?: GlobalSettings;
  onNavigate: (path: string, params?: any) => void;
  onRequestLogin?: (role: 'customer' | 'agent') => void;
}

export default function MobileBottomNav({
  currentPath,
  globalSettings,
  onNavigate
}: MobileBottomNavProps) {
  const [otherMenuOpen, setOtherMenuOpen] = useState(false);

  const pkgState = useMemo(() => getServiceModuleState(globalSettings, 'packages'), [globalSettings]);
  const tkState = useMemo(() => getServiceModuleState(globalSettings, 'tickets'), [globalSettings]);
  const htState = useMemo(() => getServiceModuleState(globalSettings, 'hotels'), [globalSettings]);
  const trState = useMemo(() => getServiceModuleState(globalSettings, 'transport'), [globalSettings]);
  const flState = useMemo(() => getServiceModuleState(globalSettings, 'flights'), [globalSettings]);
  const diningState = useMemo(() => getServiceModuleState(globalSettings, 'dining'), [globalSettings]);
  const visaState = useMemo(() => getServiceModuleState(globalSettings, 'visa'), [globalSettings]);
  const customModules = useMemo(
    () => getMergedServiceModules(globalSettings).filter((m) => m.isCustom && m.visible),
    [globalSettings]
  );

  if (currentPath === '/admin') return null;

  const isHome = currentPath === '/';
  const isPackages = currentPath === '/search';
  const isTickets = currentPath === '/tickets';
  const isHotels = currentPath === '/hotels';
  const isOther =
    currentPath === '/transport' ||
    currentPath === '/flights' ||
    currentPath === '/restaurants' ||
    currentPath === '/cruises' ||
    currentPath === '/visa' ||
    currentPath === '/marketplaces' ||
    currentPath === '/my-bookings' ||
    currentPath === '/help' ||
    otherMenuOpen;

  const handleSelectService = (path: string, params?: any) => {
    onNavigate(path, params);
    setOtherMenuOpen(false);
  };

  const drawerEntries: Array<{
    key: string;
    title: string;
    subtitle: string;
    badge?: string;
    icon: any;
    iconClass: string;
    onClick: () => void;
  }> = [];

  if (visaState.visible) {
    drawerEntries.push({
      key: 'visa',
      title: 'Visa Services & Arrival Cards',
      subtitle: visaState.bookable
        ? 'Malaysia MDAC, 30-day eVisa & outbound visa filing'
        : 'Visa Inquiry Desk — submit travel details for checklist',
      badge: visaState.bookable ? undefined : 'Inquiry Desk',
      icon: Stamp,
      iconClass: 'bg-teal-100 text-teal-800',
      onClick: () => handleSelectService('/visa')
    });
  }

  if (trState.visible) {
    drawerEntries.push({
      key: 'transport',
      title: 'Transport Services',
      subtitle: trState.bookable
        ? 'KLIA cabs, VIP MPVs & private chauffeurs'
        : 'Chauffeur dispatch — inquiry mode',
      badge: trState.bookable ? undefined : 'Inquiry',
      icon: Car,
      iconClass: 'bg-blue-100 text-blue-700',
      onClick: () => handleSelectService('/transport')
    });
  }

  if (flState.visible) {
    drawerEntries.push({
      key: 'flights',
      title: 'Available Flights & Live Status',
      subtitle: 'GFK fixed flight stock for upcoming trips',
      icon: Plane,
      iconClass: 'bg-sky-100 text-sky-700',
      onClick: () => handleSelectService(`/#${HOME_SECTIONS.flights}`)
    });
  }

  if (diningState.visible) {
    drawerEntries.push({
      key: 'restaurants',
      title: 'Restaurants & Dining',
      subtitle: diningState.bookable
        ? 'Curated trails, high-tea & local highlights'
        : 'Opening soon for instant booking — send table inquiry',
      badge: diningState.bookable ? undefined : 'Inquiry Desk',
      icon: UtensilsCrossed,
      iconClass: 'bg-rose-100 text-rose-700',
      onClick: () => handleSelectService('/restaurants')
    });
    drawerEntries.push({
      key: 'cruises',
      title: 'Cruises & Island Charters',
      subtitle: diningState.bookable
        ? 'Sunset sails, Langkawi yachts & regional cruises'
        : 'Opening soon for direct booking — request charter quote',
      badge: diningState.bookable ? undefined : 'Inquiry Desk',
      icon: Waves,
      iconClass: 'bg-cyan-100 text-cyan-700',
      onClick: () => handleSelectService('/cruises')
    });
  }

  customModules.forEach((mod) => {
    drawerEntries.push({
      key: `custom-${mod.key}`,
      title: mod.label,
      subtitle: mod.subtitle || (mod.bookable ? 'Explore service' : 'Inquiry Desk'),
      badge: mod.bookable ? undefined : 'Inquiry Desk',
      icon: Sparkles,
      iconClass: 'bg-violet-100 text-violet-700',
      onClick: () => handleSelectService(mod.route || '/search')
    });
  });

  drawerEntries.push(
    {
      key: 'marketplaces',
      title: 'OTA Marketplaces (GYG / Viator)',
      subtitle: 'Book through verified global travel platforms',
      icon: Globe,
      iconClass: 'bg-emerald-100 text-emerald-700',
      onClick: () => handleSelectService('/marketplaces')
    },
    {
      key: 'my-bookings',
      title: 'My Bookings & Vouchers',
      subtitle: 'Sign in to access your private trips & e-tickets',
      icon: FileText,
      iconClass: 'bg-amber-100 text-amber-700',
      onClick: () => handleSelectService('/my-bookings')
    },
    {
      key: 'help',
      title: 'Help Center & Support',
      subtitle: 'FAQs, WhatsApp desk & booking reference support',
      icon: LifeBuoy,
      iconClass: 'bg-indigo-100 text-indigo-700',
      onClick: () => handleSelectService('/help')
    }
  );

  return (
    <>
      {otherMenuOpen && (
        <div
          className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-xs flex flex-col justify-end md:hidden"
          onClick={() => setOtherMenuOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-zinc-900 shadow-2xl border-t border-zinc-200 max-h-[85dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-zinc-100">
              <div>
                <h3 className="text-base font-extrabold text-zinc-950">More Services &amp; Desk</h3>
                <p className="text-xs text-zinc-500">
                  Visa, transfers, flights, dining, cruises, and your bookings
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOtherMenuOpen(false)}
                className="p-2 rounded-full bg-zinc-100 text-zinc-600 hover:bg-zinc-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5 pb-6">
              {drawerEntries.map((entry) => {
                const Icon = entry.icon;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={entry.onClick}
                    className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 transition-all cursor-pointer group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${entry.iconClass}`}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="text-left min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="text-xs font-extrabold text-[#0D1B3E] group-hover:text-[#0066FF]">
                            {entry.title}
                          </h4>
                          {entry.badge && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9.5px] font-bold">
                              {entry.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">{entry.subtitle}</p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#0066FF] shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <nav className="fixed bottom-0 inset-x-0 z-50 md:hidden bg-white/95 backdrop-blur-xl border-t border-slate-200/90 pb-[env(safe-area-inset-bottom,0px)]">
        <div className="flex items-center justify-around h-16">
          <button
            type="button"
            onClick={() => handleSelectService('/')}
            className={`flex-1 h-full flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
              isHome ? 'text-[#0066FF]' : 'text-slate-500'
            }`}
          >
            <Home className="w-5 h-5" />
            <span>Home</span>
          </button>
          {pkgState.visible && (
            <button
              type="button"
              onClick={() => handleSelectService('/search', { category: 'Packages' })}
              className={`flex-1 h-full flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
                isPackages ? 'text-[#0066FF]' : 'text-slate-500'
              }`}
            >
              <Compass className="w-5 h-5" />
              <span>Packages</span>
            </button>
          )}
          {tkState.visible && (
            <button
              type="button"
              onClick={() => handleSelectService('/tickets')}
              className={`flex-1 h-full flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
                isTickets ? 'text-[#0066FF]' : 'text-slate-500'
              }`}
            >
              <Ticket className="w-5 h-5" />
              <span>Tickets</span>
            </button>
          )}
          {htState.visible && (
            <button
              type="button"
              onClick={() => handleSelectService('/hotels')}
              className={`flex-1 h-full flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
                isHotels ? 'text-[#0066FF]' : 'text-slate-500'
              }`}
            >
              <Building2 className="w-5 h-5" />
              <span>Hotels</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setOtherMenuOpen((prev) => !prev)}
            className={`flex-1 h-full flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
              isOther ? 'text-[#0066FF]' : 'text-slate-500'
            }`}
          >
            <Menu className="w-5 h-5" />
            <span>More</span>
          </button>
        </div>
      </nav>
    </>
  );
}


import React, { useState } from 'react';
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
  FileText
} from 'lucide-react';
import { Agent } from '../types';
import { HOME_SECTIONS } from '../lib/homeSections';

interface MobileBottomNavProps {
  currentPath: string;
  userRole: 'guest' | 'customer' | 'agent' | 'admin';
  currentAgent: Agent | null;
  onNavigate: (path: string, params?: any) => void;
  onRequestLogin?: (role: 'customer' | 'agent') => void;
}

export default function MobileBottomNav({
  currentPath,
  onNavigate
}: MobileBottomNavProps) {
  const [otherMenuOpen, setOtherMenuOpen] = useState(false);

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
    currentPath === '/marketplaces' ||
    currentPath === '/my-bookings' ||
    otherMenuOpen;

  const handleSelectService = (path: string, params?: any) => {
    onNavigate(path, params);
    setOtherMenuOpen(false);
  };

  return (
    <>
      {otherMenuOpen && (
        <div
          className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-xs flex flex-col justify-end md:hidden"
          onClick={() => setOtherMenuOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl p-5 text-zinc-900 shadow-2xl border-t border-zinc-200 max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-zinc-100">
              <div>
                <h3 className="text-base font-extrabold text-zinc-950">Other Services &amp; Exploration</h3>
                <p className="text-xs text-zinc-500">Transport, flights, dining, cruises, and your bookings</p>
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
              {[
                {
                  title: 'Transport Services',
                  subtitle: 'KLIA cabs, VIP MPVs & private chauffeurs',
                  icon: Car,
                  iconClass: 'bg-blue-100 text-blue-700',
                  onClick: () => handleSelectService('/transport')
                },
                {
                  title: 'Available Flights & Live Status',
                  subtitle: 'GFK fixed flight stock for upcoming trips',
                  icon: Plane,
                  iconClass: 'bg-sky-100 text-sky-700',
                  onClick: () => handleSelectService(`/#${HOME_SECTIONS.flights}`)
                },
                {
                  title: 'Restaurants & Dining',
                  subtitle: 'Curated trails, high-tea & local highlights',
                  icon: UtensilsCrossed,
                  iconClass: 'bg-rose-100 text-rose-700',
                  onClick: () => handleSelectService('/restaurants')
                },
                {
                  title: 'Cruises & Island Charters',
                  subtitle: 'Sunset sails, Langkawi yachts & regional cruises',
                  icon: Waves,
                  iconClass: 'bg-teal-100 text-teal-700',
                  onClick: () => handleSelectService('/cruises')
                },
                {
                  title: 'OTA Marketplaces (GYG / Viator)',
                  subtitle: 'Book through verified global travel platforms',
                  icon: Globe,
                  iconClass: 'bg-emerald-100 text-emerald-700',
                  onClick: () => handleSelectService('/marketplaces')
                },
                {
                  title: 'My Bookings & Vouchers',
                  subtitle: 'Track invoices, Stripe status & instant e-tickets',
                  icon: FileText,
                  iconClass: 'bg-amber-100 text-amber-700',
                  onClick: () => handleSelectService('/my-bookings')
                }
              ].map((entry) => {
                const Icon = entry.icon;
                return (
                  <button
                    key={entry.title}
                    type="button"
                    onClick={entry.onClick}
                    className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-zinc-50 hover:bg-emerald-50 border border-zinc-200 hover:border-emerald-300 transition-all cursor-pointer group"
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${entry.iconClass}`}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="text-left">
                        <h4 className="text-xs font-black text-zinc-900 group-hover:text-emerald-800">
                          {entry.title}
                        </h4>
                        <p className="text-[11px] text-zinc-500">{entry.subtitle}</p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:text-emerald-700" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <nav className="fixed bottom-0 inset-x-0 z-50 md:hidden bg-white/95 backdrop-blur-xl border-t border-zinc-200 pb-[env(safe-area-inset-bottom,0px)]">
        <div className="grid grid-cols-5 h-16">
          <button
            type="button"
            onClick={() => handleSelectService('/')}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
              isHome ? 'text-emerald-700' : 'text-zinc-500'
            }`}
          >
            <Home className="w-5 h-5" />
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectService('/search', { category: 'Packages' })}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
              isPackages ? 'text-emerald-700' : 'text-zinc-500'
            }`}
          >
            <Compass className="w-5 h-5" />
            <span>Packages</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectService('/tickets')}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
              isTickets ? 'text-emerald-700' : 'text-zinc-500'
            }`}
          >
            <Ticket className="w-5 h-5" />
            <span>Tickets</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectService('/hotels')}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
              isHotels ? 'text-emerald-700' : 'text-zinc-500'
            }`}
          >
            <Building2 className="w-5 h-5" />
            <span>Hotels</span>
          </button>
          <button
            type="button"
            onClick={() => setOtherMenuOpen((prev) => !prev)}
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
              isOther ? 'text-emerald-700' : 'text-zinc-500'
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

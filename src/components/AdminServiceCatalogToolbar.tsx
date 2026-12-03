import React from 'react';
import {
  Search,
  Filter,
  Plus,
  X,
  ArrowUpDown,
  Package as PackageIcon,
  Truck,
  Building2,
  Ticket as TicketIcon,
  SlidersHorizontal
} from 'lucide-react';

export interface ServiceFilterOption {
  value: string;
  label: string;
}

export interface ServiceFilterConfig {
  id: string;
  label: string;
  value: string;
  onChange: (val: string) => void;
  options: ServiceFilterOption[];
}

export interface CrossCatalogMatch {
  tabId: 'packages' | 'transport' | 'hotels' | 'attractions';
  label: string;
  count: number;
}

interface AdminServiceCatalogToolbarProps {
  activeServiceTab: 'packages' | 'transport' | 'hotels' | 'attractions';
  title: string;
  subtitle: string;
  totalCount: number;
  filteredCount: number;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchPlaceholder: string;
  filters: ServiceFilterConfig[];
  sortValue: string;
  onSortChange: (val: string) => void;
  sortOptions: ServiceFilterOption[];
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  addButtonLabel: string;
  onAddPrimary: () => void;
  onSwitchServiceTab: (tab: 'packages' | 'transport' | 'hotels' | 'attractions') => void;
  onQuickAddService: (tab: 'packages' | 'transport' | 'hotels' | 'attractions') => void;
  serviceCounts: {
    packages: number;
    transport: number;
    hotels: number;
    attractions: number;
  };
  crossMatches?: CrossCatalogMatch[];
}

const SERVICE_TABS: Array<{
  id: 'packages' | 'transport' | 'hotels' | 'attractions';
  label: string;
  addLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'packages', label: 'Packages', addLabel: '+ Package', icon: PackageIcon },
  { id: 'transport', label: 'Transport & Tours', addLabel: '+ Transport', icon: Truck },
  { id: 'attractions', label: 'Attractions & Tickets', addLabel: '+ Ticket', icon: TicketIcon },
  { id: 'hotels', label: 'Hotels', addLabel: '+ Hotel', icon: Building2 }
];

export default function AdminServiceCatalogToolbar({
  activeServiceTab,
  title,
  subtitle,
  totalCount,
  filteredCount,
  searchQuery,
  onSearchChange,
  searchPlaceholder,
  filters,
  sortValue,
  onSortChange,
  sortOptions,
  hasActiveFilters,
  onResetFilters,
  addButtonLabel,
  onAddPrimary,
  onSwitchServiceTab,
  onQuickAddService,
  serviceCounts,
  crossMatches = []
}: AdminServiceCatalogToolbarProps) {
  return (
    <div className="space-y-3">
      {/* Top Systematic Service Navigation & Primary Add Action */}
      <div className="bg-white rounded-3xl border border-zinc-200 p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-xl font-black text-zinc-950 tracking-tight">{title}</h2>
              <span className="px-2.5 py-0.5 rounded-lg bg-zinc-100 border border-zinc-200 text-zinc-700 text-xs font-extrabold tabular-nums">
                {filteredCount === totalCount
                  ? `${totalCount} total`
                  : `${filteredCount} of ${totalCount} shown`}
              </span>
            </div>
            <p className="text-xs font-medium text-zinc-500 mt-0.5">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onAddPrimary}
              className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{addButtonLabel}</span>
            </button>
          </div>
        </div>

        {/* Systematic 4-Service Switcher + Direct Quick-Add */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-zinc-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {SERVICE_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeServiceTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSwitchServiceTab(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors border ${
                    isActive
                      ? 'bg-zinc-950 text-white border-zinc-950'
                      : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  <span
                    className={`text-[10.5px] px-1.5 py-0.5 rounded-md tabular-nums ${
                      isActive ? 'bg-white/15 text-white' : 'bg-zinc-200/80 text-zinc-700'
                    }`}
                  >
                    {serviceCounts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-zinc-400 mr-0.5 hidden sm:inline">
              Quick Add:
            </span>
            {SERVICE_TABS.filter((t) => t.id !== activeServiceTab).map((tab) => (
              <button
                key={`quick-${tab.id}`}
                type="button"
                onClick={() => onQuickAddService(tab.id)}
                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-zinc-200 hover:border-emerald-300 text-zinc-700 hover:text-emerald-800 text-[11px] font-bold cursor-pointer transition-colors"
              >
                {tab.addLabel}
              </button>
            ))}
          </div>
        </div>

        {/* Search Engine Bar + Systematic Filters & Sorting */}
        <div className="space-y-2.5 pt-2">
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
            {/* Search Engine Input */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={`Search ${title}`}
                className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-zinc-50 border border-zinc-200 focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-xs sm:text-sm font-semibold text-zinc-900 placeholder:text-zinc-400 outline-none transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg bg-zinc-200/80 hover:bg-zinc-300 text-zinc-700 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Sort Selector */}
            <div className="flex items-center gap-1.5 shrink-0">
              <ArrowUpDown className="w-3.5 h-3.5 text-zinc-400 shrink-0 hidden sm:block" />
              <select
                value={sortValue}
                onChange={(e) => onSortChange(e.target.value)}
                aria-label="Sort services"
                className="px-3 py-2.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs font-bold text-zinc-800 outline-none focus:border-emerald-500 cursor-pointer"
              >
                {sortOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Filter Dropdowns Row */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-zinc-400 mr-1">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filters
            </span>
            {filters.map((f) => (
              <label key={f.id} className="inline-flex items-center gap-1.5">
                <span className="sr-only">{f.label}</span>
                <select
                  value={f.value}
                  onChange={(e) => f.onChange(e.target.value)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border outline-none cursor-pointer transition-colors ${
                    f.value !== 'all'
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  {f.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset Filters</span>
              </button>
            )}
          </div>

          {/* Cross-Catalog Search Engine Matches */}
          {searchQuery.trim().length >= 2 && crossMatches.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-xs">
              <span className="font-bold text-emerald-900 inline-flex items-center gap-1">
                <Filter className="w-3.5 h-3.5 text-emerald-700" />
                Also matches across catalog:
              </span>
              {crossMatches.map((m) => (
                <button
                  key={m.tabId}
                  type="button"
                  onClick={() => onSwitchServiceTab(m.tabId)}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-200 text-emerald-900 font-extrabold text-[11px] cursor-pointer transition-colors tabular-nums"
                >
                  {m.label} ({m.count}) →
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

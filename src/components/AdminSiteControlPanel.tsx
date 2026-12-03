import React, { useMemo, useState } from 'react';
import {
  Sparkles,
  Globe,
  Type,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Save,
  Search,
  Check,
  Plane,
  Sliders,
  Flame
} from 'lucide-react';
import {
  BookingLanguageOption,
  GfkLoaderConfig,
  GfkLoaderStyle,
  GlobalSettings,
  HeadingAnimationPreset,
  HeadingAnimationSpeed,
  HeadingAnimationsConfig,
  HeadingColorTheme,
  HeadingMotionStyle,
  HeadingPoseId,
  ServiceModuleSetting,
  SiteCopyOverrides
} from '../types';
import {
  DEFAULT_BOOKING_LANGUAGES,
  DEFAULT_LOADER_CONFIG,
  DEFAULT_SITE_COPY,
  SITE_COPY_GROUPS,
  getAllBookingLanguages,
  getMergedLoaderConfig,
  getSiteCopy
} from '../lib/siteConfig';
import {
  DEFAULT_HEADING_ANIMATIONS,
  DEFAULT_SERVICE_MODULES,
  HEADING_COLOR_THEMES,
  HEADING_MOTION_OPTIONS,
  HEADING_SECTION_META,
  applyHeadingPreset,
  getMergedHeadingAnimations,
  getMergedServiceModules
} from '../lib/serviceModules';
import GfkBrandLoader from './GfkBrandLoader';
import HeadingLivingCharacter from './HeadingLivingCharacter';

export type AdminSiteControlSubTab = 'loader' | 'languages' | 'copy' | 'headings' | 'services';

interface AdminSiteControlPanelProps {
  settings: GlobalSettings;
  onUpdateSettings: (next: GlobalSettings) => void;
  showToast: (msg: string) => void;
  initialSubTab?: AdminSiteControlSubTab;
}

const LOADER_STYLES: Array<{
  id: GfkLoaderStyle;
  label: string;
  desc: string;
}> = [
  {
    id: 'breathing_glow',
    label: 'Breathing Glow',
    desc: 'Smooth emerald-lit aura breathing gently behind the GFK logo.'
  },
  {
    id: 'ambient_pulse',
    label: 'Ambient Pulse',
    desc: 'Expanding concentric light rings pulsing softly outward.'
  },
  {
    id: 'orbit_halo',
    label: 'Orbit Halo',
    desc: 'Precision luminous arc orbiting cleanly around the emblem.'
  },
  {
    id: 'minimal_shimmer',
    label: 'Minimal Shimmer',
    desc: 'Subtle diagonal glass sheen across the GFK logo.'
  }
];

const GLOW_SWATCHES = [
  { hex: '#059669', name: 'GFK Emerald' },
  { hex: '#0284c7', name: 'Ocean Blue' },
  { hex: '#d97706', name: 'Sunset Amber' },
  { hex: '#7c3aed', name: 'Royal Violet' },
  { hex: '#e11d48', name: 'Hibiscus Rose' },
  { hex: '#0f172a', name: 'Obsidian Ink' }
];

export const AdminSiteControlPanel: React.FC<AdminSiteControlPanelProps> = ({
  settings,
  onUpdateSettings,
  showToast,
  initialSubTab = 'loader'
}) => {
  const [subTab, setSubTab] = useState<AdminSiteControlSubTab>(initialSubTab);

  // 1. GFK Branded Loader Config state
  const [loaderDraft, setLoaderDraft] = useState<GfkLoaderConfig>(() =>
    getMergedLoaderConfig(settings)
  );

  // 2. Booking Languages state
  const [languagesDraft, setLanguagesDraft] = useState<BookingLanguageOption[]>(() =>
    getAllBookingLanguages(settings)
  );
  const [newLangLabel, setNewLangLabel] = useState('');

  // 3. Site-Wide Copy state
  const [copyDraft, setCopyDraft] = useState<Required<SiteCopyOverrides>>(() =>
    getSiteCopy(settings)
  );
  const [copySearch, setCopySearch] = useState('');

  // 4. Living Heading Silhouettes & Scroll Landing Plane state
  const [headingsDraft, setHeadingsDraft] = useState<HeadingAnimationsConfig>(() =>
    getMergedHeadingAnimations(settings)
  );

  // 5. Two-Switch Service Visibility & Bookability Matrix + Custom Modules
  const [servicesDraft, setServicesDraft] = useState<ServiceModuleSetting[]>(() =>
    getMergedServiceModules(settings)
  );
  const [newCustomLabel, setNewCustomLabel] = useState('');
  const [newCustomSubtitle, setNewCustomSubtitle] = useState('');
  const [newCustomRoute, setNewCustomRoute] = useState('/search');

  const previewSettings = useMemo<GlobalSettings>(
    () => ({
      ...settings,
      loaderConfig: loaderDraft,
      bookingLanguages: languagesDraft,
      siteCopy: copyDraft,
      headingAnimations: headingsDraft,
      serviceModules: servicesDraft
    }),
    [settings, loaderDraft, languagesDraft, copyDraft, headingsDraft, servicesDraft]
  );

  const handleSaveAll = () => {
    const cleanedLanguages = languagesDraft
      .map((l) => ({
        id: l.id.trim() || l.label.trim(),
        label: l.label.trim(),
        enabled: l.enabled !== false
      }))
      .filter((l) => l.label.length > 0);

    const cleanedServices = servicesDraft.map((s) => ({
      ...s,
      label: s.label.trim() || s.key,
      visible: s.visible !== false,
      bookable: s.bookable !== false
    }));

    const nextSettings: GlobalSettings = {
      ...settings,
      loaderConfig: {
        enabled: loaderDraft.enabled !== false,
        style: loaderDraft.style || 'breathing_glow',
        glowColor: loaderDraft.glowColor || '#059669',
        tagline: loaderDraft.tagline?.trim() || DEFAULT_LOADER_CONFIG.tagline
      },
      bookingLanguages:
        cleanedLanguages.length > 0 ? cleanedLanguages : DEFAULT_BOOKING_LANGUAGES,
      siteCopy: { ...copyDraft },
      headingAnimations: {
        ...headingsDraft,
        bubblesClearedV2: true,
        desktopPlaneEnabledV2: true
      },
      serviceModules: cleanedServices
    };
    onUpdateSettings(nextSettings);
    showToast('Saved Site Copy, Living Headings, Service Switches & Loader settings!');
  };

  const handleAddCustomService = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newCustomLabel.trim();
    if (!label) return;
    const keySlug = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || `custom_${Date.now()}`;
    if (servicesDraft.some((s) => s.key === keySlug)) {
      showToast('A service with that key already exists.');
      return;
    }
    setServicesDraft((prev) => [
      ...prev,
      {
        key: keySlug,
        label,
        subtitle: newCustomSubtitle.trim() || 'Custom GFK travel service desk',
        route: newCustomRoute.trim() || '/search',
        visible: true,
        bookable: false,
        comingSoonNote: 'Submit an inquiry for custom rates and scheduling.',
        isCustom: true
      }
    ]);
    setNewCustomLabel('');
    setNewCustomSubtitle('');
    setNewCustomRoute('/search');
  };

  const handleAddLanguage = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newLangLabel.trim();
    if (!clean) return;
    if (languagesDraft.some((l) => l.label.toLowerCase() === clean.toLowerCase())) {
      showToast('That language is already in the list.');
      return;
    }
    setLanguagesDraft((prev) => [...prev, { id: clean, label: clean, enabled: true }]);
    setNewLangLabel('');
  };

  const moveLanguage = (idx: number, dir: -1 | 1) => {
    setLanguagesDraft((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const filteredCopyGroups = useMemo(() => {
    const q = copySearch.trim().toLowerCase();
    if (!q) return SITE_COPY_GROUPS;
    return SITE_COPY_GROUPS.map((g) => ({
      ...g,
      fields: g.fields.filter(
        (f) =>
          f.label.toLowerCase().includes(q) ||
          f.key.toLowerCase().includes(q) ||
          (copyDraft[f.key] || '').toLowerCase().includes(q)
      )
    })).filter((g) => g.fields.length > 0);
  }, [copySearch, copyDraft]);

  return (
    <div className="space-y-6 font-sans text-zinc-900">
      {/* Header Bar */}
      <div className="bg-white rounded-2xl border border-zinc-200 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-zinc-950 tracking-tight">
            Site Copy, Languages &amp; GFK Loader Studio
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Control the glowing GFK loading animation, supported booking languages, and site-wide headings &amp; button copy.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSaveAll}
          className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-2 shadow-xs cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>Save All Changes</span>
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'headings' as const, label: 'Living Headings & Plane', icon: Flame },
          { id: 'services' as const, label: `Service Switches (${servicesDraft.filter((s) => s.visible).length}/${servicesDraft.length})`, icon: Sliders },
          { id: 'loader' as const, label: 'GFK Loading Animation', icon: Sparkles },
          { id: 'languages' as const, label: `Booking Languages (${languagesDraft.filter((l) => l.enabled !== false).length})`, icon: Globe },
          { id: 'copy' as const, label: 'Site-Wide Text & Buttons', icon: Type }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-4 py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                active
                  ? 'bg-zinc-950 text-white'
                  : 'bg-white text-zinc-700 border border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: GFK BRANDED LOADER STUDIO */}
      {subTab === 'loader' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 bg-white rounded-2xl border border-zinc-200 p-5 space-y-5">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-zinc-100">
              <div>
                <h3 className="text-sm font-extrabold text-zinc-950">
                  Enable Branded GFK Glow Animation
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Shown on route loads, live availability sync, My Bookings, and Help Center.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={loaderDraft.enabled}
                  onChange={(e) =>
                    setLoaderDraft((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                  className="w-4 h-4 accent-emerald-700 cursor-pointer"
                />
                <span className="text-xs font-extrabold text-zinc-800">
                  {loaderDraft.enabled ? 'Enabled' : 'Disabled'}
                </span>
              </label>
            </div>

            <div className="space-y-2.5">
              <label className="block text-xs font-extrabold text-zinc-700">
                Animation Style
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {LOADER_STYLES.map((st) => {
                  const selected = loaderDraft.style === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setLoaderDraft((prev) => ({ ...prev, style: st.id }))}
                      className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-emerald-50/70 border-emerald-600'
                          : 'bg-zinc-50/70 border-zinc-200 hover:bg-zinc-100/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-zinc-950">{st.label}</span>
                        {selected && <Check className="w-4 h-4 text-emerald-700 shrink-0" />}
                      </div>
                      <p className="text-[11px] text-zinc-600 mt-1 leading-snug">{st.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5">
              <label className="block text-xs font-extrabold text-zinc-700">
                Glow Accent Color
              </label>
              <div className="flex flex-wrap items-center gap-2.5">
                {GLOW_SWATCHES.map((sw) => {
                  const active = loaderDraft.glowColor.toLowerCase() === sw.hex.toLowerCase();
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => setLoaderDraft((prev) => ({ ...prev, glowColor: sw.hex }))}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-2 cursor-pointer ${
                        active
                          ? 'border-zinc-950 bg-zinc-950 text-white'
                          : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/40 shrink-0"
                        style={{ backgroundColor: sw.hex }}
                      />
                      <span>{sw.name}</span>
                    </button>
                  );
                })}
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-bold text-zinc-700 cursor-pointer">
                  <span>Custom:</span>
                  <input
                    type="color"
                    value={loaderDraft.glowColor}
                    onChange={(e) =>
                      setLoaderDraft((prev) => ({ ...prev, glowColor: e.target.value }))
                    }
                    className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-extrabold text-zinc-700 mb-1.5">
                Loading Tagline Text
              </label>
              <input
                type="text"
                value={loaderDraft.tagline}
                onChange={(e) =>
                  setLoaderDraft((prev) => ({ ...prev, tagline: e.target.value }))
                }
                placeholder="Preparing your Malaysia experience..."
                className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>

            <div className="pt-2 flex justify-between items-center">
              <button
                type="button"
                onClick={() => setLoaderDraft({ ...DEFAULT_LOADER_CONFIG })}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-500 hover:text-zinc-900 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Loader Defaults</span>
              </button>
              <button
                type="button"
                onClick={handleSaveAll}
                className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-extrabold cursor-pointer"
              >
                Apply &amp; Save
              </button>
            </div>
          </div>

          {/* Live Interactive Preview */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-zinc-200 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
                Live Animation Preview
              </span>
              <span className="text-[11px] font-bold text-emerald-700 font-mono">
                {loaderDraft.style}
              </span>
            </div>
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 min-h-[280px] flex items-center justify-center overflow-hidden">
              <GfkBrandLoader settings={previewSettings} variant="section" />
            </div>
            <p className="text-[11px] text-zinc-500 text-center">
              Changes reflect immediately across the entire storefront once saved.
            </p>
          </div>
        </div>
      )}

      {/* TAB 2: BOOKING LANGUAGES MANAGER */}
      {subTab === 'languages' && (
        <div className="bg-white rounded-2xl border border-zinc-200 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-zinc-950">
                Supported Guide &amp; Voucher Languages
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Customers pick from active languages when checking availability on every tour, ticket, hotel &amp; transfer.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLanguagesDraft([...DEFAULT_BOOKING_LANGUAGES])}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-600 hover:text-zinc-950 border border-zinc-200 px-3 py-1.5 rounded-xl cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
          </div>

          <form onSubmit={handleAddLanguage} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={newLangLabel}
              onChange={(e) => setNewLangLabel(e.target.value)}
              placeholder="Add new language (e.g. Arabic, Japanese, Korean, French)"
              className="flex-1 px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Language</span>
            </button>
          </form>

          <div className="divide-y divide-zinc-100 border border-zinc-200 rounded-2xl overflow-hidden">
            {languagesDraft.map((lang, idx) => (
              <div
                key={`${lang.id}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white hover:bg-zinc-50/70"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    checked={lang.enabled !== false}
                    onChange={(e) =>
                      setLanguagesDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, enabled: e.target.checked } : item
                        )
                      )
                    }
                    className="w-4 h-4 accent-emerald-700 cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    value={lang.label}
                    onChange={(e) =>
                      setLanguagesDraft((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, label: e.target.value, id: e.target.value }
                            : item
                        )
                      )
                    }
                    className="flex-1 min-w-[140px] px-2.5 py-1.5 bg-transparent border border-transparent hover:border-zinc-200 focus:border-emerald-600 focus:bg-white rounded-lg text-sm font-bold text-zinc-950 outline-none"
                  />
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                      lang.enabled !== false
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-zinc-100 text-zinc-500'
                    }`}
                  >
                    {lang.enabled !== false ? 'Active' : 'Hidden'}
                  </span>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveLanguage(idx, -1)}
                    className="p-1.5 rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-100 disabled:opacity-30 cursor-pointer"
                    title="Move Up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === languagesDraft.length - 1}
                    onClick={() => moveLanguage(idx, 1)}
                    className="p-1.5 rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-100 disabled:opacity-30 cursor-pointer"
                    title="Move Down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLanguagesDraft((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                    title="Delete Language"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: SITE-WIDE COPY & HEADINGS */}
      {subTab === 'copy' && (
        <div className="bg-white rounded-2xl border border-zinc-200 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={copySearch}
                onChange={(e) => setCopySearch(e.target.value)}
                placeholder="Search any heading, button label, or message..."
                className="w-full pl-10 pr-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>
            <button
              type="button"
              onClick={() => setCopyDraft({ ...DEFAULT_SITE_COPY })}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-600 hover:text-zinc-950 border border-zinc-200 px-3.5 py-2.5 rounded-xl cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset All Copy Defaults</span>
            </button>
          </div>

          <div className="space-y-6">
            {filteredCopyGroups.map((group, groupIdx) => (
              <div key={group.title || `copy-group-${groupIdx}`} className="space-y-3">
                <div className="border-b border-zinc-100 pb-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                    {group.title}
                  </h3>
                  {group.description && (
                    <p className="text-[11px] text-zinc-500 mt-0.5">{group.description}</p>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {group.fields.map((field) => {
                    const currentVal = copyDraft[field.key] ?? '';
                    const isModified = currentVal !== DEFAULT_SITE_COPY[field.key];
                    return (
                      <div
                        key={field.key}
                        className={field.multiline ? 'md:col-span-2' : ''}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="text-xs font-bold text-zinc-700">
                            {field.label}
                          </label>
                          {isModified && (
                            <button
                              type="button"
                              onClick={() =>
                                setCopyDraft((prev) => ({
                                  ...prev,
                                  [field.key]: DEFAULT_SITE_COPY[field.key]
                                }))
                              }
                              className="text-[11px] font-bold text-zinc-400 hover:text-zinc-800 cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                        {field.multiline ? (
                          <textarea
                            rows={2}
                            value={currentVal}
                            onChange={(e) =>
                              setCopyDraft((prev) => ({
                                ...prev,
                                [field.key]: e.target.value
                              }))
                            }
                            className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
                          />
                        ) : (
                          <input
                            type="text"
                            value={currentVal}
                            onChange={(e) =>
                              setCopyDraft((prev) => ({
                                ...prev,
                                [field.key]: e.target.value
                              }))
                            }
                            className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: LIVING HEADINGS, BLACK CHARACTERS & SCROLL LANDING PLANE */}
      {subTab === 'headings' && (
        <div className="space-y-5">
          {/* Global Preset & Scroll Plane Card */}
          <div className="bg-white rounded-2xl border border-zinc-200 p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-100">
              <div>
                <h3 className="text-sm font-extrabold text-zinc-950">
                  Master Black Silhouette Characters &amp; Color Headings
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Control section heading characters, preset mood, animation speed, and the scroll-driven landing plane track.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={headingsDraft.enabled !== false}
                    onChange={(e) =>
                      setHeadingsDraft((prev) => ({ ...prev, enabled: e.target.checked }))
                    }
                    className="w-4 h-4 accent-zinc-950 cursor-pointer"
                  />
                  <span className="text-xs font-extrabold text-zinc-900">
                    {headingsDraft.enabled !== false ? 'Enabled' : 'Disabled'}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => setHeadingsDraft(DEFAULT_HEADING_ANIMATIONS)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-600 hover:text-zinc-950 border border-zinc-200 px-3 py-1.5 rounded-xl cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Defaults</span>
                </button>
              </div>
            </div>

            {/* Presets + Speed + Scroll Plane */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-extrabold text-zinc-700 mb-1.5">
                  Style Preset
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'energetic', label: 'Energetic' },
                      { id: 'minimal', label: 'Minimal' },
                      { id: 'festive', label: 'Festive Color' },
                      { id: 'static', label: 'Static Clean' }
                    ] as Array<{ id: HeadingAnimationPreset; label: string }>
                  ).map((p) => {
                    const active = headingsDraft.preset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setHeadingsDraft((prev) => applyHeadingPreset(p.id, prev))
                        }
                        className={`px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-zinc-950 text-white border-zinc-950'
                            : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-zinc-700 mb-1.5">
                  Motion Speed
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['gentle', 'normal', 'lively'] as HeadingAnimationSpeed[]).map((spd) => {
                    const active = headingsDraft.speed === spd;
                    return (
                      <button
                        key={spd}
                        type="button"
                        onClick={() =>
                          setHeadingsDraft((prev) => ({ ...prev, speed: spd }))
                        }
                        className={`px-2.5 py-2 rounded-xl text-xs font-bold capitalize border cursor-pointer ${
                          active
                            ? 'bg-zinc-950 text-white border-zinc-950'
                            : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                        }`}
                      >
                        {spd}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-zinc-900">
                    <Plane className="w-3.5 h-3.5" />
                    <span>Scroll Landing Plane</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={headingsDraft.scrollPlaneEnabled !== false}
                    onChange={(e) =>
                      setHeadingsDraft((prev) => ({
                        ...prev,
                        scrollPlaneEnabled: e.target.checked
                      }))
                    }
                    className="w-4 h-4 accent-zinc-950 cursor-pointer"
                  />
                </div>
                <select
                  value={headingsDraft.scrollPlaneScope || 'all_devices'}
                  onChange={(e) =>
                    setHeadingsDraft((prev) => ({
                      ...prev,
                      desktopPlaneEnabledV2: true,
                      scrollPlaneScope: e.target.value as
                        | 'mobile_only'
                        | 'all_devices'
                        | 'desktop_only'
                        | 'off'
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-bold text-zinc-800"
                >
                  <option value="all_devices">Desktop + Mobile (Recommended)</option>
                  <option value="mobile_only">Mobile View Only</option>
                  <option value="desktop_only">Desktop View Only</option>
                  <option value="off">Off</option>
                </select>
              </div>
            </div>
          </div>

          {/* Per-Section Pose & Bubble Controls with Live Preview */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {HEADING_SECTION_META.map((meta) => {
              const item = headingsDraft.sections[meta.id] || {
                enabled: true,
                pose: meta.allowedPoses[0].id
              };
              const updateItem = (patch: Partial<typeof item>) => {
                setHeadingsDraft((prev) => ({
                  ...prev,
                  sections: {
                    ...prev.sections,
                    [meta.id]: { ...item, ...patch }
                  }
                }));
              };

              return (
                <div
                  key={meta.id}
                  className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-extrabold text-zinc-950">{meta.label}</div>
                      <p className="text-[11px] text-zinc-500 mt-0.5">{meta.description}</p>
                    </div>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={item.enabled !== false}
                        onChange={(e) => updateItem({ enabled: e.target.checked })}
                        className="w-4 h-4 accent-zinc-950 cursor-pointer"
                      />
                      <span className="text-[11px] font-bold text-zinc-700">
                        {item.enabled !== false ? 'On' : 'Off'}
                      </span>
                    </label>
                  </div>

                  {/* Live Preview */}
                  <div className="rounded-xl border border-zinc-100 bg-white px-3.5 py-3 shadow-2xs">
                    <HeadingLivingCharacter
                      sectionId={meta.id}
                      title={meta.label}
                      settings={previewSettings}
                      overrideItemConfig={item}
                      titleClassName="text-sm font-extrabold text-[#0D1B3E]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10.5px] font-bold text-zinc-500 mb-1">
                        Character Pose
                      </label>
                      <select
                        value={item.pose}
                        onChange={(e) =>
                          updateItem({ pose: e.target.value as HeadingPoseId })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-bold text-zinc-900"
                      >
                        {meta.allowedPoses.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10.5px] font-bold text-zinc-500 mb-1">
                        Animation Motion Style
                      </label>
                      <select
                        value={item.motionStyle || 'auto'}
                        onChange={(e) =>
                          updateItem({ motionStyle: e.target.value as HeadingMotionStyle })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-bold text-zinc-900"
                      >
                        {HEADING_MOTION_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10.5px] font-bold text-zinc-500 mb-1">
                        Character Position
                      </label>
                      <select
                        value={item.characterPosition || 'front'}
                        onChange={(e) =>
                          updateItem({
                            characterPosition: e.target.value as 'front' | 'end'
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-bold text-zinc-900"
                      >
                        <option value="front">Immediate Left (In Front)</option>
                        <option value="end">Inline After Heading (Right)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10.5px] font-bold text-zinc-500 mb-1">
                        Micro Bubble Text (optional)
                      </label>
                      <input
                        type="text"
                        maxLength={18}
                        value={item.bubbleText || ''}
                        onChange={(e) => updateItem({ bubbleText: e.target.value })}
                        placeholder='Optional short tag (blank = clean character)'
                        className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-900"
                      />
                    </div>
                  </div>

                  {/* Admin-Controllable Heading Color Animation */}
                  <div className="pt-2.5 border-t border-zinc-100 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-zinc-800">
                        <input
                          type="checkbox"
                          checked={Boolean(
                            item.colorAnimation ||
                              item.pose === 'color_wave' ||
                              item.pose === 'fire_glow' ||
                              item.showFire
                          )}
                          onChange={(e) =>
                            updateItem({
                              colorAnimation: e.target.checked,
                              showFire: false
                            })
                          }
                          className="w-3.5 h-3.5 accent-[#0066FF] cursor-pointer"
                        />
                        <span>Text Color Animation</span>
                      </label>

                      {(item.colorAnimation ||
                        item.pose === 'color_wave' ||
                        item.pose === 'fire_glow' ||
                        item.showFire) && (
                        <select
                          value={item.colorTheme || 'ocean_cobalt'}
                          onChange={(e) =>
                            updateItem({
                              colorTheme: e.target.value as HeadingColorTheme
                            })
                          }
                          className="px-2.5 py-1 rounded-lg border border-zinc-200 bg-white text-[11px] font-bold text-zinc-900"
                        >
                          {HEADING_COLOR_THEMES.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {(item.colorAnimation ||
                      item.pose === 'color_wave' ||
                      item.pose === 'fire_glow' ||
                      item.showFire) &&
                      item.colorTheme === 'custom' && (
                        <div className="flex flex-wrap items-center gap-3 bg-zinc-50 rounded-lg px-3 py-2 border border-zinc-200/80">
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-zinc-700 cursor-pointer">
                            <span>Color 1</span>
                            <input
                              type="color"
                              value={item.customColorFrom || '#0D1B3E'}
                              onChange={(e) =>
                                updateItem({ customColorFrom: e.target.value })
                              }
                              className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                            />
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-zinc-700 cursor-pointer">
                            <span>Color 2</span>
                            <input
                              type="color"
                              value={item.customColorTo || '#0066FF'}
                              onChange={(e) =>
                                updateItem({ customColorTo: e.target.value })
                              }
                              className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                            />
                          </label>
                        </div>
                      )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 5: TWO-SWITCH SERVICE VISIBILITY & BOOKABILITY MATRIX */}
      {subTab === 'services' && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-zinc-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-zinc-950">
                  Service Visibility &amp; Online Booking Matrix
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Control two switches independently: <strong>Visible on Site</strong> shows/hides the section everywhere;{' '}
                  <strong>Bookable Online</strong> switches direct checkout vs. Opening Soon / Inquiry Desk mode.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setServicesDraft(DEFAULT_SERVICE_MODULES)}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-600 hover:text-zinc-950 border border-zinc-200 px-3 py-1.5 rounded-xl cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Service Defaults</span>
              </button>
            </div>

            <div className="divide-y divide-zinc-100 border border-zinc-200 rounded-2xl overflow-hidden">
              {servicesDraft.map((mod, idx) => (
                <div
                  key={mod.key}
                  className="p-4 bg-white hover:bg-zinc-50/70 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-extrabold text-zinc-950">
                          {mod.label}
                        </span>
                        <span className="font-mono text-[10.5px] text-zinc-400">
                          /{mod.key}
                        </span>
                        {mod.isCustom && (
                          <span className="px-2 py-0.5 rounded bg-violet-100 text-violet-800 text-[10px] font-bold">
                            Custom Module
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500 mt-0.5">{mod.subtitle}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 shrink-0">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={mod.visible !== false}
                          onChange={(e) =>
                            setServicesDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, visible: e.target.checked } : item
                              )
                            )
                          }
                          className="w-4 h-4 accent-emerald-700 cursor-pointer"
                        />
                        <span className="text-xs font-extrabold text-zinc-800">
                          Visible on Site
                        </span>
                      </label>

                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={mod.bookable !== false}
                          onChange={(e) =>
                            setServicesDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, bookable: e.target.checked } : item
                              )
                            )
                          }
                          className="w-4 h-4 accent-[#0066FF] cursor-pointer"
                        />
                        <span className="text-xs font-extrabold text-zinc-800">
                          Bookable Online
                        </span>
                      </label>

                      {mod.isCustom && (
                        <button
                          type="button"
                          onClick={() =>
                            setServicesDraft((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete Custom Module"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {!mod.bookable && (
                    <div>
                      <label className="block text-[10.5px] font-bold text-amber-800 mb-1">
                        Inquiry / Opening Soon Message (shown when Bookable Online is OFF)
                      </label>
                      <input
                        type="text"
                        value={mod.comingSoonNote || ''}
                        onChange={(e) =>
                          setServicesDraft((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, comingSoonNote: e.target.value } : item
                            )
                          )
                        }
                        placeholder="e.g. Direct online booking opens soon — send inquiry below."
                        className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-amber-50/50 text-xs font-medium text-zinc-900"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Add Future Custom Service Module */}
            <form
              onSubmit={handleAddCustomService}
              className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50/70 p-4 space-y-3"
            >
              <div className="text-xs font-extrabold text-zinc-900">
                Add Future Travel Service Module (appears on Website, Header &amp; Mobile Drawer)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={newCustomLabel}
                  onChange={(e) => setNewCustomLabel(e.target.value)}
                  placeholder="Service Title (e.g. Travel Insurance)"
                  className="px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs font-medium"
                />
                <input
                  type="text"
                  value={newCustomSubtitle}
                  onChange={(e) => setNewCustomSubtitle(e.target.value)}
                  placeholder="Short description..."
                  className="px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs font-medium"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCustomRoute}
                    onChange={(e) => setNewCustomRoute(e.target.value)}
                    placeholder="Route (e.g. /visa or /help)"
                    className="flex-1 px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs font-mono"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminSiteControlPanel;

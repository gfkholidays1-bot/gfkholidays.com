import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  Clock,
  Copy,
  MapPin,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users
} from 'lucide-react';
import { ServiceOption } from '../types';
import {
  AdminServiceKind,
  buildOptionPresetsForKind,
  computeDiscountPercent
} from '../lib/catalogOptions';

interface AdminOptionsBuilderProps {
  kind: AdminServiceKind;
  options: ServiceOption[];
  onChange: (nextOptions: ServiceOption[]) => void;
  defaultBasePrice?: number;
  defaultChildPrice?: number;
  defaultLocation?: string;
  defaultHours?: string;
  serviceTitle?: string;
}

export default function AdminOptionsBuilder({
  kind,
  options,
  onChange,
  defaultBasePrice = 0,
  defaultChildPrice,
  defaultLocation = '',
  defaultHours = '10:00 - 22:00',
  serviceTitle = 'this service'
}: AdminOptionsBuilderProps) {
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const safeSelectedIdx =
    options.length === 0 ? -1 : Math.min(Math.max(0, selectedIdx), options.length - 1);
  const activeOpt = safeSelectedIdx >= 0 ? options[safeSelectedIdx] : null;

  const updateOptionAt = (idx: number, patch: Partial<ServiceOption>) => {
    const next = options.map((opt, i) => (i === idx ? { ...opt, ...patch } : opt));
    onChange(next);
  };

  const handleAddBlank = () => {
    const fallbackAdult = Math.max(0, Number(defaultBasePrice) || 0);
    const fallbackChild =
      defaultChildPrice !== undefined && defaultChildPrice >= 0
        ? defaultChildPrice
        : Math.round(fallbackAdult * 0.75);
    const newOpt: ServiceOption = {
      id: `opt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${options.length + 1}`,
      name:
        kind === 'hotels'
          ? `Room Category ${options.length + 1}`
          : kind === 'transport'
          ? `Private Vehicle Option ${options.length + 1}`
          : `Option ${options.length + 1}`,
      price: fallbackAdult,
      childPrice: kind === 'transport' ? 0 : fallbackChild,
      originalPrice: fallbackAdult > 0 ? Math.round(fallbackAdult * 1.12) : undefined,
      durationLabel: kind === 'hotels' ? 'Check-in 15:00 · Check-out 12:00' : '2 hours',
      location: defaultLocation || 'Main Entrance / Meeting Point',
      operatingHours: defaultHours || '09:00 - 18:00',
      spotsLeft: 8,
      reservePolicy: 'Reserve now and pay later',
      cancellationPolicy: 'Cancel for free up to 24 hours before',
      description: '',
      ...(kind === 'hotels' ? { pax: 2 } : {})
    };
    const next = [...options, newOpt];
    onChange(next);
    setSelectedIdx(next.length - 1);
  };

  const handleDuplicate = (idx: number) => {
    const src = options[idx];
    if (!src) return;
    const dup: ServiceOption = {
      ...src,
      id: `opt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-copy`,
      name: `${src.name} (Copy)`
    };
    const next = [...options.slice(0, idx + 1), dup, ...options.slice(idx + 1)];
    onChange(next);
    setSelectedIdx(idx + 1);
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= options.length) return;
    const next = [...options];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    onChange(next);
    setSelectedIdx(target);
  };

  const handleRemove = (idx: number) => {
    const next = options.filter((_, i) => i !== idx);
    onChange(next);
    setSelectedIdx(Math.max(0, Math.min(idx, next.length - 1)));
  };

  const handleLoadPresets = () => {
    const presets = buildOptionPresetsForKind(
      kind,
      defaultBasePrice,
      defaultChildPrice,
      defaultLocation,
      defaultHours
    );
    const next = [...options, ...presets];
    onChange(next);
    setSelectedIdx(options.length);
  };

  const previewDiscountPct = activeOpt
    ? computeDiscountPercent(activeOpt.price, activeOpt.originalPrice)
    : 0;
  const previewChildPrice =
    activeOpt && activeOpt.childPrice !== undefined
      ? Number(activeOpt.childPrice) || 0
      : Math.round((Number(activeOpt?.price) || 0) * 0.75);

  return (
    <div className="space-y-5">
      {/* Header & Quick Add Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <h3 className="text-base font-bold text-slate-950">
            Bookable Options &amp; Pricing Tiers
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Create the exact options customers compare under &ldquo;Choose from {Math.max(1, options.length)} available options&rdquo; on the live website.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleLoadPresets}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-600" />
            <span>Add Quick Templates</span>
          </button>
          <button
            type="button"
            onClick={handleAddBlank}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0071EB] hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Option</span>
          </button>
        </div>
      </div>

      {options.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center space-y-3">
          <div className="text-sm font-bold text-slate-900">
            No custom options added yet for {serviceTitle}
          </div>
          <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
            Customers will see a single default standard option unless you add options here (for example: Malaysian vs. Non-Malaysian rates, morning/evening passes, room types, or vehicle sizes).
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleLoadPresets}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#0071EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Start with Recommended Templates</span>
            </button>
            <button
              type="button"
              onClick={handleAddBlank}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Custom Option</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left / Main Column: Option Tabs + Full Form Editor */}
          <div className="xl:col-span-8 space-y-4 min-w-0">
            {/* Option Selector Strip */}
            <div className="flex flex-wrap items-center gap-2">
              {options.map((opt, idx) => {
                const active = idx === safeSelectedIdx;
                return (
                  <button
                    key={opt.id || idx}
                    type="button"
                    onClick={() => setSelectedIdx(idx)}
                    className={`px-3 py-2 rounded-lg border text-left transition-all cursor-pointer max-w-[240px] ${
                      active
                        ? 'bg-blue-50 border-[#0071EB] text-slate-950 ring-1 ring-[#0071EB]/25'
                        : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold truncate">
                      {idx + 1}. {opt.name || 'Untitled Option'}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                      Adult RM {Number(opt.price) || 0}
                      {opt.childPrice !== undefined ? ` · Child RM ${opt.childPrice}` : ''}
                    </div>
                  </button>
                );
              })}
            </div>

            {activeOpt && safeSelectedIdx >= 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                {/* Option Header Bar + Arrange/Duplicate/Delete */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Editing Option {safeSelectedIdx + 1} of {options.length}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeSelectedIdx === 0}
                      onClick={() => handleMove(safeSelectedIdx, -1)}
                      className="p-1.5 rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-slate-700 cursor-pointer"
                      title="Move option earlier"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={safeSelectedIdx === options.length - 1}
                      onClick={() => handleMove(safeSelectedIdx, 1)}
                      className="p-1.5 rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-slate-700 cursor-pointer"
                      title="Move option later"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(safeSelectedIdx)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Duplicate</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(safeSelectedIdx)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-xs font-semibold text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>

                {/* Title */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Option Title (Shown to Customers)
                  </label>
                  <input
                    value={activeOpt.name}
                    onChange={(e) => updateOptionAt(safeSelectedIdx, { name: e.target.value })}
                    placeholder="e.g. The View at 118 admission tickets (Malaysian)"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 focus:border-[#0071EB] text-sm font-semibold text-slate-950 outline-none"
                  />
                </div>

                {/* Adult Price, Child Price, Original Price & Scarcity */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Adult Price (RM) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={activeOpt.price ?? 0}
                      onChange={(e) =>
                        updateOptionAt(safeSelectedIdx, {
                          price: Math.max(0, Number(e.target.value) || 0)
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-[#0071EB] text-sm font-bold text-slate-950 tabular-nums outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Child Price (RM)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={activeOpt.childPrice ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        updateOptionAt(safeSelectedIdx, {
                          childPrice: raw === '' ? undefined : Math.max(0, Number(raw) || 0)
                        });
                      }}
                      placeholder={`Auto RM ${Math.round((Number(activeOpt.price) || 0) * 0.75)}`}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-[#0071EB] text-sm font-bold text-slate-950 tabular-nums outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Original Price (Strike-through)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={activeOpt.originalPrice ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        updateOptionAt(safeSelectedIdx, {
                          originalPrice: raw === '' ? undefined : Math.max(0, Number(raw) || 0)
                        });
                      }}
                      placeholder="e.g. 95"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-[#0071EB] text-sm font-semibold text-slate-950 tabular-nums outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Spots Left Badge (Optional)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={activeOpt.spotsLeft ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        updateOptionAt(safeSelectedIdx, {
                          spotsLeft: raw === '' ? null : Math.max(0, Math.round(Number(raw) || 0))
                        });
                      }}
                      placeholder="e.g. 8"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-[#0071EB] text-sm font-semibold text-slate-950 tabular-nums outline-none"
                    />
                  </div>
                </div>

                {/* Duration, Location, Operating Hours */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Duration
                    </label>
                    <input
                      value={activeOpt.durationLabel || ''}
                      onChange={(e) =>
                        updateOptionAt(safeSelectedIdx, { durationLabel: e.target.value })
                      }
                      placeholder="e.g. 20 minutes or 2 hours"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-[#0071EB] text-xs font-semibold text-slate-950 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Location / Venue
                    </label>
                    <input
                      value={activeOpt.location || ''}
                      onChange={(e) =>
                        updateOptionAt(safeSelectedIdx, { location: e.target.value })
                      }
                      placeholder="e.g. 118 Mall"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-[#0071EB] text-xs font-semibold text-slate-950 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Operating Hours
                    </label>
                    <input
                      value={activeOpt.operatingHours || ''}
                      onChange={(e) =>
                        updateOptionAt(safeSelectedIdx, { operatingHours: e.target.value })
                      }
                      placeholder="e.g. 10:00 - 22:00"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-[#0071EB] text-xs font-semibold text-slate-950 outline-none"
                    />
                  </div>
                </div>

                {/* Reserve Policy & Cancellation Policy */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Reserve / Payment Policy Line
                    </label>
                    <input
                      value={activeOpt.reservePolicy || ''}
                      onChange={(e) =>
                        updateOptionAt(safeSelectedIdx, { reservePolicy: e.target.value })
                      }
                      placeholder="e.g. Reserve now and pay later"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-[#0071EB] text-xs font-semibold text-slate-950 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Cancellation Policy Line
                    </label>
                    <input
                      value={activeOpt.cancellationPolicy || ''}
                      onChange={(e) =>
                        updateOptionAt(safeSelectedIdx, { cancellationPolicy: e.target.value })
                      }
                      placeholder="e.g. Cancel for free up to 24 hours before"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-[#0071EB] text-xs font-semibold text-slate-950 outline-none"
                    />
                  </div>
                </div>

                {/* Hotel Max Pax or Transfer Vehicle Key */}
                {(kind === 'hotels' || kind === 'transport') && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-slate-500" />
                          <span>{kind === 'hotels' ? 'Max Room Guests (Pax)' : 'Max Vehicle Passengers'}</span>
                        </span>
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={45}
                        value={activeOpt.pax ?? 2}
                        onChange={(e) =>
                          updateOptionAt(safeSelectedIdx, {
                            pax: Math.max(1, Math.round(Number(e.target.value) || 2))
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-[#0071EB] text-xs font-bold text-slate-950 tabular-nums outline-none"
                      />
                    </div>
                    {kind === 'transport' && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Vehicle Tier Mapping
                        </label>
                        <select
                          value={activeOpt.vehicleKey || ''}
                          onChange={(e) =>
                            updateOptionAt(safeSelectedIdx, {
                              vehicleKey: (e.target.value || undefined) as any
                            })
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-[#0071EB] text-xs font-semibold text-slate-950 outline-none bg-white"
                        >
                          <option value="">Custom Option</option>
                          <option value="car">Sedan (1–3 Pax)</option>
                          <option value="mpv">MPV (4–5 Pax)</option>
                          <option value="van7">Van (6–7 Pax)</option>
                          <option value="van13">Group Van (8–13 Pax)</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {/* Option Description */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Option Description / Highlights (Shown inside option card)
                  </label>
                  <textarea
                    rows={2}
                    value={activeOpt.description || ''}
                    onChange={(e) =>
                      updateOptionAt(safeSelectedIdx, { description: e.target.value })
                    }
                    placeholder="e.g. Includes observation deck entry at Level 115–116 plus digital photo souvenir"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:border-[#0071EB] text-xs font-medium text-slate-900 outline-none resize-y"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Live Website Card Preview */}
          <div className="xl:col-span-4 space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Live Customer Card Preview
            </div>
            {activeOpt && (
              <div className="rounded-2xl border-2 border-[#FF5533] bg-white p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  {activeOpt.spotsLeft && activeOpt.spotsLeft > 0 ? (
                    <span className="inline-block px-2 py-0.5 rounded bg-rose-100 text-rose-900 text-[11px] font-bold tabular-nums">
                      Only {activeOpt.spotsLeft} {activeOpt.spotsLeft === 1 ? 'spot' : 'spots'} left
                    </span>
                  ) : (
                    <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[11px] font-bold">
                      Available
                    </span>
                  )}
                  <span className="w-5 h-5 rounded-full bg-[#FF5533] text-white flex items-center justify-center">
                    <Check className="w-3 h-3" />
                  </span>
                </div>

                <div className="text-sm font-extrabold text-slate-950 leading-snug break-words">
                  {activeOpt.name || 'Option Title'}
                </div>

                {activeOpt.description && (
                  <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                    {activeOpt.description}
                  </p>
                )}

                <div className="space-y-1.5 text-xs text-slate-700 pt-1">
                  <div className="flex items-start gap-2">
                    <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                    <span>Duration: {activeOpt.durationLabel || 'Flexible'}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                    <span className="underline decoration-slate-300">
                      {activeOpt.location || defaultLocation || 'Location'}
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{activeOpt.reservePolicy || 'Reserve now and pay later'}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                    <span>{activeOpt.cancellationPolicy || 'Free cancellation available'}</span>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-slate-100 text-xs">
                  <div className="font-bold text-slate-900">Operating hours:</div>
                  <div className="text-slate-600 mt-0.5 tabular-nums">
                    {activeOpt.operatingHours || defaultHours || 'Daily'}
                  </div>
                </div>

                <div className="pt-2.5 border-t border-slate-100 space-y-1">
                  <div className="flex items-baseline flex-wrap gap-2 tabular-nums">
                    <span className="text-lg font-extrabold text-slate-950">
                      RM {(Number(activeOpt.price) || 0).toFixed(2)}
                    </span>
                    {activeOpt.originalPrice &&
                      activeOpt.originalPrice > (Number(activeOpt.price) || 0) && (
                        <span className="text-xs text-slate-400 line-through">
                          RM {Number(activeOpt.originalPrice).toFixed(2)}
                        </span>
                      )}
                    {previewDiscountPct > 0 && (
                      <span className="text-xs font-bold text-rose-600">
                        -{previewDiscountPct}%
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-600 tabular-nums">
                    Adult × RM {(Number(activeOpt.price) || 0).toFixed(2)}
                    {kind !== 'transport'
                      ? ` · Child × RM ${previewChildPrice.toFixed(2)}`
                      : ''}
                  </div>
                  <div className="pt-2">
                    <div className="w-full py-2 rounded-full bg-[#FF5533] text-white text-xs font-bold text-center">
                      Continue
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

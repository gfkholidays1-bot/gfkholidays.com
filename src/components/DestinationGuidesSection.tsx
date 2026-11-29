import React, { useState } from 'react';
import {
  ArrowRight,
  Backpack,
  Calendar,
  Compass,
  FileCheck2,
  MapPin,
  UtensilsCrossed
} from 'lucide-react';
import { MALAYSIA_DESTINATION_GUIDES } from '../lib/editorialCopy';

interface DestinationGuidesSectionProps {
  imageMap: Record<string, string>;
  onExploreDestination: (filterKey: string) => void;
}

export default function DestinationGuidesSection({
  imageMap,
  onExploreDestination
}: DestinationGuidesSectionProps) {
  const [activeId, setActiveId] = useState<string>(MALAYSIA_DESTINATION_GUIDES[0].id);
  const guide =
    MALAYSIA_DESTINATION_GUIDES.find((g) => g.id === activeId) ||
    MALAYSIA_DESTINATION_GUIDES[0];

  const guideImage = imageMap[guide.imageKey] || imageMap.kl || '';

  return (
    <section
      id="destination-guides"
      className="scroll-mt-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 w-full"
    >
      {/* Editorial Section Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 mb-8 border-b border-zinc-200">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
            Travel Guides
          </p>
          <h2 className="text-2xl sm:text-3xl font-black text-zinc-950 tracking-tight leading-tight">
            Malaysia Destination Guides &amp; Travel Tips
          </h2>
          <p className="text-sm sm:text-[15px] text-zinc-600 leading-relaxed">
            Local travel notes from our Kuala Lumpur team—best seasons to visit, packing essentials, local food, and entry tips before you fly.
          </p>
        </div>

        {/* Interactive Destination Switcher Tabs */}
        <div
          role="tablist"
          aria-label="Select a Malaysia destination guide"
          className="flex items-center gap-1.5 p-1 bg-zinc-100 rounded-xl overflow-x-auto max-w-full shrink-0"
        >
          {MALAYSIA_DESTINATION_GUIDES.map((item) => {
            const active = item.id === guide.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveId(item.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-zinc-950 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                {item.filterKey}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Editorial 2-Column Guide Feature */}
      <article className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          {/* Photography Column */}
          <div className="lg:col-span-5 relative min-h-[260px] lg:min-h-[420px] bg-zinc-900 overflow-hidden">
            {guideImage ? (
              <img
                src={guideImage}
                alt={`${guide.name} destination guide`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover lg:absolute lg:inset-0"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-emerald-950 to-zinc-900 text-white">
                <Compass className="w-8 h-8 text-emerald-400 mb-2" />
                <span className="font-editorial text-xl font-bold">{guide.name}</span>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/85 via-zinc-950/25 to-transparent pointer-events-none" />
            <div className="absolute bottom-5 left-5 right-5 text-white">
              <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-300 mb-1.5">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>{guide.region}</span>
              </div>
              <p className="text-sm sm:text-base font-bold text-amber-200 leading-snug">
                {guide.accentTagline}
              </p>
            </div>
          </div>

          {/* Editorial Copy Column */}
          <div className="lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 font-semibold">
                <span className="text-emerald-700 font-bold">{guide.name}</span>
                <span aria-hidden="true">·</span>
                <span>2 min read</span>
                <span aria-hidden="true">·</span>
                <span>Updated for 2026 Travel</span>
              </div>

              <h3 className="text-xl sm:text-2xl font-black text-zinc-950 leading-tight tracking-tight">
                {guide.headline}
              </h3>

              <div className="space-y-3.5 text-[15px] text-zinc-700 prose-travel">
                <p>{guide.sensoryIntro}</p>
                <p className="text-zinc-600">{guide.localVibe}</p>
              </div>

              {/* Scannable Bulleted Highlights */}
              <div className="pt-2">
                <h4 className="text-xs font-bold text-zinc-900 mb-2.5">
                  Signature Experiences in {guide.filterKey}
                </h4>
                <ul className="space-y-2 text-sm text-zinc-700">
                  {guide.highlights.map((hl, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 leading-relaxed">
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full bg-emerald-600 mt-2 shrink-0"
                      />
                      <span>{hl}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="pt-4 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-zinc-500">
                Direct local ground handling · Verified hotels &amp; chauffeurs
              </span>
              <button
                type="button"
                onClick={() => onExploreDestination(guide.filterKey)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-950 hover:bg-emerald-800 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Explore {guide.filterKey} Packages</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Practical Traveler Tips Strip (Full-Width 4-Column Hairline Grid) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-t border-zinc-200 bg-zinc-50/70 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200">
          <div className="p-5 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-zinc-900">
              <Calendar className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Best Time to Visit</span>
            </div>
            <p className="text-xs sm:text-[13px] text-zinc-600 leading-relaxed">
              {guide.bestTimeToVisit}
            </p>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-zinc-900">
              <Backpack className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>What to Pack</span>
            </div>
            <p className="text-xs sm:text-[13px] text-zinc-600 leading-relaxed">
              {guide.packingTips}
            </p>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-zinc-900">
              <FileCheck2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Visa &amp; Entry Notes</span>
            </div>
            <p className="text-xs sm:text-[13px] text-zinc-600 leading-relaxed">
              {guide.visaAndEntry}
            </p>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-zinc-900">
              <UtensilsCrossed className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Local Food to Try</span>
            </div>
            <p className="text-xs sm:text-[13px] text-zinc-600 leading-relaxed">
              {guide.mustTryFood}
            </p>
          </div>
        </div>
      </article>
    </section>
  );
}

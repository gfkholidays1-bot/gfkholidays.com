import React from 'react';
import { ArrowRight, Camera, ExternalLink, MapPin, Share2 } from 'lucide-react';
import { GlobalSettings } from '../../types';
import { HOME_SECTIONS } from '../../lib/homeSections';
import { handleSmartPhotoError, resolveCatalogPhoto } from '../../lib/photoStorage';

interface DestinationsAndGallerySectionProps {
  settings: GlobalSettings;
  imageMap: Record<string, string>;
  onNavigate: (path: string, params?: any) => void;
}

const MALAYSIA_DESTINATIONS = [
  { name: 'Kuala Lumpur', subtitle: 'Petronas Towers, Batu Caves & Sky Dining', imageKey: 'kl' },
  { name: 'Langkawi', subtitle: 'Island Hopping, SkyCab & Beachfront Resorts', imageKey: 'langkawi' },
  { name: 'Genting Highlands', subtitle: 'SkyWorlds Theme Park & Cool Mountain Air', imageKey: 'genting' },
  { name: 'Penang', subtitle: 'George Town Heritage, Street Food & Hill Views', imageKey: 'penang' },
  { name: 'Sabah Borneo', subtitle: 'Kinabalu Park, Wildlife & Semporna Islands', imageKey: 'sabah' },
  { name: 'Cameron Highlands', subtitle: 'Tea Plantations, Mossy Forest & Strawberries', imageKey: 'cameron' }
];

export default function DestinationsAndGallerySection({
  settings,
  imageMap,
  onNavigate
}: DestinationsAndGallerySectionProps) {
  const posters = Array.isArray(settings.packagePosters) ? settings.packagePosters : [];
  const mediaItems = (Array.isArray(settings.customerMedia) ? settings.customerMedia : []).filter(
    (m) => m && m.url
  );
  const socialChannels = (Array.isArray(settings.socialChannels) ? settings.socialChannels : []).filter(
    (s) => s.enabled !== false
  );

  return (
    <div className="bg-white">
      {/* 1. PACKAGE POSTERS (ADMIN CMS CURATED CAMPAIGNS) */}
      {posters.length > 0 && (
        <section id={HOME_SECTIONS.posters} className="py-14 bg-zinc-50/70 border-b border-zinc-100">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="mb-8">
              <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-700 block mb-1">
                Featured Campaigns
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-zinc-950 tracking-tight">
                Curated Malaysia Getaway Highlights
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {posters.slice(0, 6).map((poster) => {
                const img = resolveCatalogPhoto(poster.imageUrl, imageMap, 'kl');
                return (
                  <button
                    key={poster.id}
                    type="button"
                    onClick={() => onNavigate('/search', { query: poster.destination || poster.title })}
                    className="group relative h-72 rounded-2xl overflow-hidden text-left shadow-sm hover:shadow-xl transition-all cursor-pointer"
                  >
                    <img
                      src={img}
                      alt={poster.title}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        handleSmartPhotoError(e.currentTarget, poster.imageUrl, imageMap.kl);
                      }}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
                    <div className="absolute inset-0 p-6 flex flex-col justify-between">
                      {poster.badge && (
                        <span className="self-start px-3 py-1 rounded-full bg-emerald-600/90 text-white text-[11px] font-extrabold">
                          {poster.badge}
                        </span>
                      )}
                      <div>
                        <h3 className="text-xl font-black text-white leading-snug">{poster.title}</h3>
                        <p className="text-xs text-zinc-200 mt-1 line-clamp-2">{poster.subtitle}</p>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300 mt-3">
                          Explore {poster.destination || 'Now'}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* 2. EXPLORE MALAYSIA BY DESTINATION */}
      <section id={HOME_SECTIONS.destinations} className="py-14 border-b border-zinc-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 mb-1">
                <MapPin className="w-3.5 h-3.5" />
                <span>Destination Explorer</span>
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-zinc-950 tracking-tight">
                Top Destinations Across Malaysia
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/search')}
              className="inline-flex items-center gap-1.5 text-sm font-extrabold text-emerald-700 hover:text-emerald-800 cursor-pointer"
            >
              <span>Browse All Regions</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {MALAYSIA_DESTINATIONS.map((dest) => (
              <button
                key={dest.name}
                type="button"
                onClick={() => onNavigate('/search', { query: dest.name })}
                className="group relative h-52 rounded-2xl overflow-hidden text-left cursor-pointer border border-zinc-200"
              >
                <img
                  src={imageMap[dest.imageKey] || imageMap.kl}
                  alt={dest.name}
                  referrerPolicy="no-referrer"
                  onError={(e) =>
                    handleSmartPhotoError(e.currentTarget, imageMap[dest.imageKey], imageMap.langkawi)
                  }
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
                <div className="absolute bottom-0 inset-x-0 p-5">
                  <h3 className="text-lg font-black text-white">{dest.name}</h3>
                  <p className="text-xs text-zinc-200 mt-0.5">{dest.subtitle}</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 3. TRAVELER MEMORIES & SOCIAL GALLERY */}
      {mediaItems.length > 0 && (
        <section id={HOME_SECTIONS.gallery} className="py-14 bg-zinc-50/70 border-b border-zinc-100">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 mb-1">
                  <Camera className="w-3.5 h-3.5" />
                  <span>Guest Moments</span>
                </span>
                <h2 className="text-2xl sm:text-3xl font-black text-zinc-950 tracking-tight">
                  Traveler Memories Across Malaysia
                </h2>
              </div>
              {socialChannels.length > 0 && (
                <div id={HOME_SECTIONS.social} className="flex flex-wrap items-center gap-2">
                  {socialChannels.map((soc) => (
                    <a
                      key={soc.id}
                      href={soc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-zinc-200 hover:border-emerald-300 text-xs font-bold text-zinc-800 hover:text-emerald-700 transition-colors"
                    >
                      <Share2 className="w-3.5 h-3.5 text-emerald-700" />
                      <span>{soc.platform}</span>
                      <ExternalLink className="w-3 h-3 opacity-60" />
                    </a>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {mediaItems.slice(0, 8).map((item, idx) => {
                const rawSrc = item.url || '';
                const imgSrc = resolveCatalogPhoto(rawSrc, imageMap, 'kl');
                return (
                  <div
                    key={item.id || `media-${idx}`}
                    className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-zinc-200 border border-zinc-200"
                  >
                    <img
                      src={imgSrc}
                      alt={item.caption || item.location || 'GFK Holidays Malaysia guest moment'}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        handleSmartPhotoError(e.currentTarget, rawSrc, imageMap.langkawi || imageMap.kl);
                      }}
                      className="w-full h-full object-cover"
                    />
                    {(item.caption || item.location) && (
                      <div className="absolute bottom-0 inset-x-0 p-3 bg-gradient-to-t from-black/80 to-transparent text-white">
                        {item.caption && (
                          <div className="text-xs font-bold line-clamp-1">{item.caption}</div>
                        )}
                        {item.location && (
                          <div className="text-[11px] text-zinc-300">{item.location}</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

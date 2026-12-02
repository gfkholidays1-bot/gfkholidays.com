import React, { useState, useRef } from 'react';
import {
  Upload,
  Plus,
  Trash2,
  Star,
  Image as ImageIcon,
  Loader2,
  X,
  ChevronLeft,
  ChevronRight,
  Images,
  Crop
} from 'lucide-react';
import {
  uploadCatalogPhoto,
  resolveCatalogPhoto,
  parsePhotoPosition,
  getOptimizedImageUrl
} from '../lib/photoStorage';
import PhotoCropPositionModal from './PhotoCropPositionModal';

interface CatalogPhotoManagerProps {
  coverImage: string;
  onChangeCover: (val: string) => void;
  galleryImages: string[];
  onChangeGallery: (urls: string[]) => void;
  scope: 'packages' | 'attractions' | 'tours' | 'hotels';
  imageMap: Record<string, string>;
  fallbackKey?: string;
  coverLabel?: string;
  galleryLabel?: string;
  onToast?: (msg: string) => void;
}

const PRESET_QUICK_KEYS: Array<{ key: string; label: string }> = [
  { key: 'kl', label: 'KL City' },
  { key: 'petronas', label: 'Petronas' },
  { key: 'langkawi', label: 'Langkawi' },
  { key: 'genting', label: 'Genting' },
  { key: 'sabah', label: 'Sabah' },
  { key: 'penang', label: 'Penang' },
  { key: 'transfer', label: 'Transfer' },
  { key: 'hotel', label: 'Hotel' }
];

type CropEditTarget =
  | { type: 'cover'; rawValue: string; resolvedUrl: string }
  | { type: 'gallery'; index: number; rawValue: string; resolvedUrl: string };

export default function CatalogPhotoManager({
  coverImage,
  onChangeCover,
  galleryImages,
  onChangeGallery,
  scope,
  imageMap,
  fallbackKey = 'kl',
  coverLabel = 'Main Cover Photo',
  galleryLabel = 'Additional Gallery Photos',
  onToast
}: CatalogPhotoManagerProps) {
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [newGalleryUrl, setNewGalleryUrl] = useState('');
  const [cropTarget, setCropTarget] = useState<CropEditTarget | null>(null);

  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const resolvedCover = resolveCatalogPhoto(coverImage, imageMap, fallbackKey);
  const coverParsed = parsePhotoPosition(resolvedCover);
  const coverThumbSrc = getOptimizedImageUrl(resolvedCover, 480, 76);
  const cleanGallery = Array.isArray(galleryImages) ? galleryImages.filter(Boolean) : [];
  const isUploading = uploadProgress !== null;

  const uploadBatchFiles = async (rawFiles: File[], mode: 'cover-first' | 'gallery-append') => {
    // Android camera & some gallery pickers return empty f.type for valid camera JPEGs
    const imageFiles = rawFiles.filter(
      (f) =>
        !f.type ||
        f.type.startsWith('image/') ||
        /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name || '')
    );
    if (imageFiles.length === 0) {
      onToast?.('Please select valid image files (JPG, PNG, or WebP).');
      return;
    }

    setUploadProgress({ current: 0, total: imageFiles.length });
    const uploadedUrls: string[] = [];

    try {
      for (let i = 0; i < imageFiles.length; i++) {
        setUploadProgress({ current: i + 1, total: imageFiles.length });
        const res = await uploadCatalogPhoto(imageFiles[i], scope);
        if (res.url) {
          uploadedUrls.push(res.url);
        }
      }

      if (uploadedUrls.length === 0) return;

      if (mode === 'cover-first') {
        const [first, ...rest] = uploadedUrls;
        const previousCover =
          coverImage && coverImage.trim() && coverImage !== first && !rest.includes(coverImage)
            ? [coverImage]
            : [];
        onChangeCover(first);
        if (rest.length > 0) {
          const nextGallery = Array.from(new Set([...cleanGallery, ...previousCover, ...rest]));
          onChangeGallery(nextGallery);
        }
        onToast?.(
          uploadedUrls.length > 1
            ? `Uploaded ${uploadedUrls.length} photos (1st set as Cover + ${uploadedUrls.length - 1} added to Gallery). Use Crop & Position to fine-tune framing!`
            : 'Cover photo uploaded! Click Crop & Position to adjust framing or Save to publish.'
        );
      } else {
        let nextGallery = Array.from(new Set([...cleanGallery, ...uploadedUrls]));
        if (!coverImage || !coverImage.trim()) {
          const [first, ...rest] = uploadedUrls;
          onChangeCover(first);
          nextGallery = Array.from(new Set([...cleanGallery, ...rest]));
        }
        onChangeGallery(nextGallery);
        onToast?.(
          `Uploaded ${uploadedUrls.length} ${
            uploadedUrls.length === 1 ? 'photo' : 'photos'
          }! Click Save to display live.`
        );
      }
    } catch (err: any) {
      onToast?.(err?.message || 'Failed to upload photos.');
    } finally {
      setUploadProgress(null);
    }
  };

  const handleCoverInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    await uploadBatchFiles(files, 'cover-first');
  };

  const handleGalleryInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    await uploadBatchFiles(files, 'gallery-append');
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files: File[] = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (files.length > 0) {
      await uploadBatchFiles(files, coverImage && coverImage.trim() ? 'gallery-append' : 'cover-first');
    }
  };

  const handleAddGalleryUrls = () => {
    const parsed = newGalleryUrl
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parsed.length === 0) return;

    const merged = Array.from(new Set([...cleanGallery, ...parsed]));
    onChangeGallery(merged);
    if (!coverImage || !coverImage.trim()) {
      onChangeCover(parsed[0]);
    }
    setNewGalleryUrl('');
  };

  const handleRemoveGalleryAt = (idx: number) => {
    onChangeGallery(cleanGallery.filter((_, i) => i !== idx));
  };

  const handleMoveGallery = (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= cleanGallery.length) return;
    const next = [...cleanGallery];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    onChangeGallery(next);
  };

  const handlePromoteToCover = (idx: number) => {
    const chosen = cleanGallery[idx];
    if (!chosen) return;
    const remaining = cleanGallery.filter((_, i) => i !== idx);
    if (coverImage && coverImage.trim() && coverImage !== chosen && !remaining.includes(coverImage)) {
      remaining.unshift(coverImage);
    }
    onChangeCover(chosen);
    onChangeGallery(remaining);
    onToast?.('Set as primary cover photo!');
  };

  const handleSaveCropOrPosition = (nextValue: string) => {
    if (!cropTarget) return;
    if (cropTarget.type === 'cover') {
      onChangeCover(nextValue);
      onToast?.('Cover photo framing saved! Click Save on this item to publish live.');
    } else {
      const next = [...cleanGallery];
      next[cropTarget.index] = nextValue;
      onChangeGallery(next);
      onToast?.(`Gallery photo #${cropTarget.index + 2} framing saved!`);
    }
    setCropTarget(null);
  };

  const totalPhotoCount = 1 + cleanGallery.length;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        setIsDragging(false);
      }}
      onDrop={handleDrop}
      className={`space-y-4 p-4 rounded-2xl border transition-colors ${
        isDragging ? 'border-emerald-500 bg-emerald-50/70' : 'border-zinc-200 bg-zinc-50/70'
      }`}
    >
      {/* Photo Summary Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-200/80">
        <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-zinc-900">
          <Images className="w-4 h-4 text-emerald-700" />
          <span>Multi-Photo Manager</span>
          <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[11px] font-bold tabular-nums">
            {totalPhotoCount} {totalPhotoCount === 1 ? 'photo' : 'photos'} live
          </span>
        </div>
        {uploadProgress ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 tabular-nums">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Uploading {uploadProgress.current} of {uploadProgress.total}...
          </span>
        ) : (
          <span className="text-[11px] text-zinc-500 font-medium">
            Auto-WebP optimized · Crop &amp; adjust focal position anytime
          </span>
        )}
      </div>

      {/* 1. Primary Cover Photo */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-2">
          <label className="block text-xs font-bold text-zinc-700">
            {coverLabel}
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setCropTarget({
                  type: 'cover',
                  rawValue: coverImage || fallbackKey,
                  resolvedUrl: resolvedCover
                })
              }
              className="text-[11px] font-extrabold text-emerald-700 hover:text-emerald-800 cursor-pointer inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-colors"
            >
              <Crop className="w-3 h-3" />
              <span>Crop &amp; Position</span>
            </button>
            {coverImage && (
              <button
                type="button"
                onClick={() => onChangeCover('')}
                className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 cursor-pointer inline-flex items-center gap-1"
              >
                <X className="w-3 h-3" />
                <span>Reset Cover</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-start">
          {/* Live Cover Preview (16:10 proportional preview) */}
          <button
            type="button"
            onClick={() =>
              setCropTarget({
                type: 'cover',
                rawValue: coverImage || fallbackKey,
                resolvedUrl: resolvedCover
              })
            }
            title="Click to crop or adjust focal position"
            className="group relative w-full sm:w-44 aspect-[16/10] rounded-xl overflow-hidden bg-zinc-900 border border-zinc-200 shrink-0 cursor-pointer text-left"
          >
            <img
              src={coverThumbSrc}
              alt="Cover preview"
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              style={{ objectPosition: coverParsed.objectPosition }}
              onError={(e) => {
                (e.target as HTMLImageElement).src = imageMap[fallbackKey] || imageMap.kl;
              }}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-zinc-950/0 group-hover:bg-zinc-950/35 transition-colors flex items-center justify-center">
              <span className="opacity-0 group-hover:opacity-100 transition-opacity px-2.5 py-1 rounded-lg bg-white text-zinc-950 text-[10.5px] font-extrabold inline-flex items-center gap-1 shadow">
                <Crop className="w-3 h-3" />
                Crop / Position
              </span>
            </div>
            <div className="absolute inset-x-0 bottom-0 bg-zinc-950/75 px-2 py-1 text-[10px] font-bold text-white flex items-center justify-between">
              <span>{coverImage ? 'Primary Cover (#1)' : 'Default Cover'}</span>
              {coverParsed.hasCustomPosition && (
                <span className="text-emerald-300 font-mono text-[9.5px]">
                  {coverParsed.x},{coverParsed.y}
                </span>
              )}
            </div>
          </button>

          {/* Upload Button + URL Input */}
          <div className="flex-1 w-full space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleCoverInputChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={isUploading}
                onClick={() => coverInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Uploading...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Cover / Multiple Photos</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  setCropTarget({
                    type: 'cover',
                    rawValue: coverImage || fallbackKey,
                    resolvedUrl: resolvedCover
                  })
                }
                className="px-3 py-2 rounded-xl bg-white hover:bg-emerald-50 border border-zinc-200 hover:border-emerald-300 text-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Crop className="w-3.5 h-3.5 text-emerald-700" />
                <span>Crop / Adjust Frame</span>
              </button>
            </div>

            <input
              type="text"
              value={coverImage}
              onChange={(e) => onChangeCover(e.target.value)}
              placeholder="https://... or preset key (e.g. kl, langkawi, petronas)"
              className="w-full px-3 py-2 bg-white border border-zinc-200 rounded-xl text-xs font-semibold text-zinc-900 outline-none focus:ring-2 focus:ring-emerald-500/30"
            />

            {/* Quick Preset Keys */}
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] font-semibold text-zinc-400 mr-1">Quick Stock:</span>
              {PRESET_QUICK_KEYS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => onChangeCover(p.key)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer transition-colors ${
                    parsePhotoPosition(coverImage).src === p.key
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-100'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 2. Multi-Photo Gallery */}
      <div className="pt-3 border-t border-zinc-200/80 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <label className="block text-xs font-bold text-zinc-700">
              {galleryLabel} ({cleanGallery.length} extra)
            </label>
            <p className="text-[11px] text-zinc-500">
              Slideable on homepage/catalog cards &amp; full-frame gallery on quick view and product page
            </p>
          </div>
          <div className="flex items-center gap-2">
            {cleanGallery.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeGallery([])}
                className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
              >
                Clear All
              </button>
            )}
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleGalleryInputChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={isUploading}
              onClick={() => galleryInputRef.current?.click()}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {isUploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Uploading...</span>
                </>
              ) : (
                <>
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>+ Add Multiple Photos</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Add One or Multiple Gallery URLs */}
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={newGalleryUrl}
            onChange={(e) => setNewGalleryUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddGalleryUrls();
              }
            }}
            placeholder="Paste 1 or multiple comma-separated photo URLs (https://a.jpg, https://b.jpg)"
            className="flex-1 px-3 py-2 bg-white border border-zinc-200 rounded-xl text-xs font-semibold text-zinc-900 outline-none focus:ring-2 focus:ring-emerald-500/30"
          />
          <button
            type="button"
            onClick={handleAddGalleryUrls}
            className="px-3 py-2 rounded-xl bg-zinc-200 hover:bg-zinc-300 text-zinc-800 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add URL(s)</span>
          </button>
        </div>

        {/* Visual Gallery Grid with Crop/Position & Touch-Friendly Controls */}
        {cleanGallery.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {cleanGallery.map((url, idx) => {
              const resolvedUrl = resolveCatalogPhoto(url, imageMap, fallbackKey);
              const parsed = parsePhotoPosition(resolvedUrl);
              const thumbSrc = getOptimizedImageUrl(resolvedUrl, 360, 72);
              return (
                <div
                  key={`${idx}-${url.slice(0, 24)}`}
                  className="rounded-xl overflow-hidden bg-white border border-zinc-200 shadow-2xs flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setCropTarget({
                        type: 'gallery',
                        index: idx,
                        rawValue: url,
                        resolvedUrl
                      })
                    }
                    title="Click to crop or adjust focal position"
                    className="group relative aspect-[4/3] bg-zinc-900 cursor-pointer overflow-hidden"
                  >
                    <img
                      src={thumbSrc}
                      alt={`Gallery ${idx + 1}`}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      style={{ objectPosition: parsed.objectPosition }}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-zinc-950/75 text-white text-[10px] font-bold tabular-nums">
                      #{idx + 2}
                    </span>
                    <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-zinc-950/75 text-white text-[10px] font-bold inline-flex items-center gap-1 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                      <Crop className="w-2.5 h-2.5 text-emerald-300" />
                      Crop
                    </span>
                  </button>
                  <div className="flex items-center justify-between gap-1 p-1.5 bg-zinc-50 border-t border-zinc-200">
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        title="Move earlier"
                        onClick={() => handleMoveGallery(idx, -1)}
                        className="p-1 rounded hover:bg-zinc-200 disabled:opacity-30 text-zinc-700 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === cleanGallery.length - 1}
                        title="Move later"
                        onClick={() => handleMoveGallery(idx, 1)}
                        className="p-1 rounded hover:bg-zinc-200 disabled:opacity-30 text-zinc-700 cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Crop or Adjust Focal Position"
                        onClick={() =>
                          setCropTarget({
                            type: 'gallery',
                            index: idx,
                            rawValue: url,
                            resolvedUrl
                          })
                        }
                        className="p-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                      >
                        <Crop className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Set as Main Cover Photo"
                        onClick={() => handlePromoteToCover(idx)}
                        className="px-1.5 py-1 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 text-[10px] font-extrabold inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        <Star className="w-3 h-3 fill-amber-500 text-amber-600" />
                        <span>Cover</span>
                      </button>
                      <button
                        type="button"
                        title="Remove Photo"
                        onClick={() => handleRemoveGalleryAt(idx)}
                        className="p-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <button
            type="button"
            disabled={isUploading}
            onClick={() => galleryInputRef.current?.click()}
            className="w-full py-5 px-4 border-2 border-dashed border-zinc-300 hover:border-emerald-500 rounded-xl bg-white/80 hover:bg-emerald-50/40 text-center transition-colors cursor-pointer"
          >
            <Images className="w-6 h-6 text-emerald-700 mx-auto mb-1.5" />
            <div className="text-xs font-extrabold text-zinc-800">
              Click or drag &amp; drop multiple photos here
            </div>
            <div className="text-[11px] text-zinc-500 mt-0.5">
              Select as many photos as you want (JPG, PNG, WebP) — all auto-optimized for fast loading
            </div>
          </button>
        )}
      </div>

      {/* Interactive Crop & Position Studio Modal */}
      {cropTarget && (
        <PhotoCropPositionModal
          photoValue={cropTarget.rawValue}
          resolvedUrl={cropTarget.resolvedUrl}
          scope={scope}
          label={
            cropTarget.type === 'cover'
              ? 'Crop & Position — Main Cover Photo'
              : `Crop & Position — Gallery Photo #${cropTarget.index + 2}`
          }
          onClose={() => setCropTarget(null)}
          onSave={handleSaveCropOrPosition}
        />
      )}
    </div>
  );
}

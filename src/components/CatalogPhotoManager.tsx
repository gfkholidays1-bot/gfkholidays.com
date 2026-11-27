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
  Images
} from 'lucide-react';
import { uploadCatalogPhoto, resolveCatalogPhoto } from '../lib/photoStorage';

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

  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const resolvedCover = resolveCatalogPhoto(coverImage, imageMap, fallbackKey);
  const cleanGallery = Array.isArray(galleryImages) ? galleryImages.filter(Boolean) : [];
  const isUploading = uploadProgress !== null;

  const uploadBatchFiles = async (rawFiles: File[], mode: 'cover-first' | 'gallery-append') => {
    const imageFiles = rawFiles.filter((f) => f.type.startsWith('image/'));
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
            ? `Uploaded ${uploadedUrls.length} photos (1st set as Cover + ${uploadedUrls.length - 1} added to Gallery). Click Save to publish!`
            : 'Cover photo uploaded! Click Save to publish it live.'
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
            Drag &amp; drop multiple photos or select batch files
          </span>
        )}
      </div>

      {/* 1. Primary Cover Photo */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-2">
          <label className="block text-xs font-bold text-zinc-700">
            {coverLabel}
          </label>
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

        <div className="flex flex-col sm:flex-row gap-3 items-start">
          {/* Live Cover Preview */}
          <div className="relative w-full sm:w-40 h-28 rounded-xl overflow-hidden bg-zinc-900 border border-zinc-200 shrink-0">
            <img
              src={resolvedCover}
              alt="Cover preview"
              referrerPolicy="no-referrer"
              onError={(e) => {
                (e.target as HTMLImageElement).src = imageMap[fallbackKey] || imageMap.kl;
              }}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 bg-zinc-950/75 px-2 py-1 text-[10px] font-bold text-white text-center">
              {coverImage ? 'Primary Cover (#1)' : 'Default Stock Cover'}
            </div>
          </div>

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
              <span className="text-[11px] text-zinc-500 font-medium">
                Select 1 or many at once
              </span>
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
                    coverImage === p.key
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
              Slideable on homepage/catalog cards &amp; full gallery on quick view and product page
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

        {/* Visual Gallery Grid with Touch-Friendly Controls */}
        {cleanGallery.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {cleanGallery.map((url, idx) => {
              const previewSrc = resolveCatalogPhoto(url, imageMap, fallbackKey);
              return (
                <div
                  key={`${idx}-${url.slice(0, 24)}`}
                  className="rounded-xl overflow-hidden bg-white border border-zinc-200 shadow-2xs flex flex-col"
                >
                  <div className="relative aspect-4/3 bg-zinc-900">
                    <img
                      src={previewSrc}
                      alt={`Gallery ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-zinc-950/75 text-white text-[10px] font-bold tabular-nums">
                      #{idx + 2}
                    </span>
                  </div>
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
    </div>
  );
}

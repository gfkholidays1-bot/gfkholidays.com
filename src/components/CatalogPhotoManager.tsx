import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  Upload,
  Plus,
  Trash2,
  Star,
  Loader2,
  X,
  ChevronLeft,
  ChevronRight,
  Images,
  Crop,
  Camera,
  GripVertical,
  CheckSquare,
  Square,
  Cloud,
  AlertTriangle,
  Info,
  CloudUpload,
  ImageOff
} from 'lucide-react';
import {
  uploadCatalogPhoto,
  migrateDataUrlPhotoToCloud,
  validatePhotoFileBeforeUpload,
  resolveCatalogPhoto,
  parsePhotoPosition,
  getOptimizedImageUrl,
  classifyPhotoStorage,
  deleteCatalogPhotoFromCloud,
  deleteMultipleCatalogPhotosFromCloud,
  MAX_RAW_PHOTO_MB,
  MAX_PHOTOS_PER_SERVICE
} from '../lib/photoStorage';
import PhotoCropPositionModal from './PhotoCropPositionModal';

interface CatalogPhotoManagerProps {
  serviceId?: string;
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
  serviceId,
  coverImage,
  onChangeCover,
  galleryImages,
  onChangeGallery,
  scope,
  imageMap,
  fallbackKey = 'kl',
  coverLabel = 'Service Photos (Ordered Board)',
  onToast
}: CatalogPhotoManagerProps) {
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [migratingEmbedded, setMigratingEmbedded] = useState(false);
  const [brokenPhotos, setBrokenPhotos] = useState<Record<string, boolean>>({});
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [newPhotoUrls, setNewPhotoUrls] = useState('');
  const [showUrlAndStock, setShowUrlAndStock] = useState(false);
  const [cropIndex, setCropIndex] = useState<number | null>(null);
  const [deletingIdx, setDeletingIdx] = useState<number | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  // Strict per-service isolation token so switching services or closing modal can never leak in-flight uploads
  const activeSessionRef = useRef<number>(0);
  useEffect(() => {
    activeSessionRef.current += 1;
    setUploadProgress(null);
    setUploadErrors([]);
    setBrokenPhotos({});
    setSelectMode(false);
    setSelectedIndices([]);
    setConfirmClearAll(false);
    setCropIndex(null);
    return () => {
      activeSessionRef.current += 1;
    };
  }, [serviceId, scope]);

  // Unified ordered photo list: Index 0 = Primary Cover (#1), Index 1..N = Gallery in exact order
  const unifiedPhotos = useMemo(() => {
    const out: string[] = [];
    const seenBase = new Set<string>();
    const pushUnique = (raw?: string) => {
      const trimmed = (raw || '').trim();
      if (!trimmed) return;
      const baseKey = parsePhotoPosition(trimmed).src;
      if (!baseKey || seenBase.has(baseKey)) return;
      seenBase.add(baseKey);
      out.push(trimmed);
    };
    pushUnique(coverImage);
    if (Array.isArray(galleryImages)) {
      for (const u of galleryImages) pushUnique(u);
    }
    return out;
  }, [coverImage, galleryImages]);

  const unifiedPhotosRef = useRef<string[]>(unifiedPhotos);
  unifiedPhotosRef.current = unifiedPhotos;

  const commitUnifiedPhotos = (nextList: string[]) => {
    const cleaned = nextList.map((s) => s.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      onChangeCover('');
      onChangeGallery([]);
    } else {
      onChangeCover(cleaned[0]);
      onChangeGallery(cleaned.slice(1));
    }
  };

  const isUploading = uploadProgress !== null;
  const firebaseHostedCount = useMemo(
    () =>
      unifiedPhotos.filter((u) => {
        const t = classifyPhotoStorage(u);
        return t === 'firebase-storage' || t === 'firestore-cms';
      }).length,
    [unifiedPhotos]
  );

  const legacyEmbeddedCount = useMemo(
    () => unifiedPhotos.filter((u) => classifyPhotoStorage(u) === 'data-url').length,
    [unifiedPhotos]
  );

  const handleMigrateEmbeddedToCloud = async () => {
    if (migratingEmbedded || legacyEmbeddedCount === 0) return;
    const sessionToken = activeSessionRef.current;
    setMigratingEmbedded(true);
    setUploadErrors([]);
    try {
      const current = [...unifiedPhotosRef.current];
      const next = [...current];
      let moved = 0;
      const failures: string[] = [];

      for (let i = 0; i < current.length; i++) {
        if (activeSessionRef.current !== sessionToken) return;
        if (classifyPhotoStorage(current[i]) !== 'data-url') continue;
        try {
          const cloudUrl = await migrateDataUrlPhotoToCloud(current[i], scope, serviceId);
          if (activeSessionRef.current !== sessionToken) return;
          next[i] = cloudUrl;
          moved += 1;
        } catch (err: any) {
          failures.push(`Photo #${i + 1}: ${err?.message || 'Could not migrate to cloud'}`);
        }
      }

      if (activeSessionRef.current !== sessionToken) return;
      if (moved > 0) {
        commitUnifiedPhotos(next);
        onToast?.(
          `Moved ${moved} embedded ${moved === 1 ? 'photo' : 'photos'} to Cloud Storage. Click Save to apply!`
        );
      }
      if (failures.length > 0) {
        setUploadErrors(failures);
      }
    } finally {
      if (activeSessionRef.current === sessionToken) {
        setMigratingEmbedded(false);
      }
    }
  };

  const uploadBatchFiles = async (rawFiles: File[]) => {
    const sessionToken = activeSessionRef.current;
    setUploadErrors([]);

    const currentPhotos = unifiedPhotosRef.current;
    const hasOnlyStockPreset =
      currentPhotos.length === 1 && classifyPhotoStorage(currentPhotos[0]) === 'stock-preset';
    const existingCount = hasOnlyStockPreset ? 0 : currentPhotos.length;
    const remainingSlots = Math.max(0, MAX_PHOTOS_PER_SERVICE - existingCount);

    if (remainingSlots <= 0) {
      const msg = `Maximum ${MAX_PHOTOS_PER_SERVICE} photos per service reached. Delete an existing photo before uploading more.`;
      setUploadErrors([msg]);
      onToast?.(msg);
      return;
    }

    const errors: string[] = [];
    const validFiles: File[] = [];
    for (const file of rawFiles) {
      const validation = validatePhotoFileBeforeUpload(file);
      if (!validation.ok) {
        errors.push(validation.error || 'Unsupported photo file.');
      } else {
        validFiles.push(file);
      }
    }

    if (validFiles.length > remainingSlots) {
      errors.push(
        `Only ${remainingSlots} photo slot${remainingSlots === 1 ? '' : 's'} remaining (limit ${MAX_PHOTOS_PER_SERVICE} per service). Extra files were skipped.`
      );
      validFiles.splice(remainingSlots);
    }

    if (validFiles.length === 0) {
      setUploadErrors(errors.length > 0 ? errors : ['Please select valid JPG, PNG, or WebP photos under 15 MB.']);
      onToast?.(errors[0] || 'No valid photos selected.');
      return;
    }

    setUploadProgress({ current: 0, total: validFiles.length });
    const uploadedUrls: string[] = [];

    try {
      for (let i = 0; i < validFiles.length; i++) {
        if (activeSessionRef.current !== sessionToken) return;
        setUploadProgress({ current: i + 1, total: validFiles.length });
        try {
          const res = await uploadCatalogPhoto(validFiles[i], scope, 1200, false, serviceId);
          if (activeSessionRef.current !== sessionToken) return;
          if (res.url) uploadedUrls.push(res.url);
        } catch (err: any) {
          errors.push(
            err?.message || `Failed to upload "${validFiles[i].name}". Try a smaller JPG/WebP image.`
          );
        }
      }

      if (activeSessionRef.current !== sessionToken) return;

      if (uploadedUrls.length > 0) {
        const latestPhotos = unifiedPhotosRef.current;
        const stillOnlyStock =
          latestPhotos.length === 1 && classifyPhotoStorage(latestPhotos[0]) === 'stock-preset';
        const next = stillOnlyStock ? [...uploadedUrls] : [...latestPhotos, ...uploadedUrls];
        commitUnifiedPhotos(next);
        onToast?.(
          `Uploaded ${uploadedUrls.length} ${
            uploadedUrls.length === 1 ? 'photo' : 'photos'
          } to Cloud Storage. Arrange order or delete anytime, then click Save.`
        );
      }
      if (errors.length > 0) {
        setUploadErrors(errors);
        if (uploadedUrls.length === 0) {
          onToast?.(errors[0]);
        }
      }
    } finally {
      if (activeSessionRef.current === sessionToken) {
        setUploadProgress(null);
      }
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length > 0) await uploadBatchFiles(files);
  };

  const handleFileDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFiles(false);
    if (draggedIdx !== null) return; // Internal card reorder drag, not file upload
    const files: File[] = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (files.length > 0) await uploadBatchFiles(files);
  };

  const handleAddUrls = () => {
    const parsed = newPhotoUrls
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parsed.length === 0) return;
    const remaining = Math.max(0, MAX_PHOTOS_PER_SERVICE - unifiedPhotos.length);
    if (remaining <= 0) {
      onToast?.(`Maximum ${MAX_PHOTOS_PER_SERVICE} photos per service reached.`);
      return;
    }
    const allowed = parsed.slice(0, remaining);
    commitUnifiedPhotos([...unifiedPhotos, ...allowed]);
    setNewPhotoUrls('');
    onToast?.(`Added ${allowed.length} photo URL${allowed.length === 1 ? '' : 's'}.`);
  };

  const handleMovePhoto = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || toIdx >= unifiedPhotos.length) return;
    const next = [...unifiedPhotos];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    commitUnifiedPhotos(next);
    if (toIdx === 0) {
      onToast?.('Updated #1 Main Cover photo. Click Save on this service to publish live.');
    }
  };

  const handleDeleteSinglePhoto = async (idx: number) => {
    const targetUrl = unifiedPhotos[idx];
    if (!targetUrl) return;
    setDeletingIdx(idx);
    try {
      const storageKind = classifyPhotoStorage(targetUrl);
      const next = unifiedPhotos.filter((_, i) => i !== idx);
      commitUnifiedPhotos(next);
      setSelectedIndices((prev) =>
        prev.filter((i) => i !== idx).map((i) => (i > idx ? i - 1 : i))
      );

      if (storageKind === 'firebase-storage' || storageKind === 'firestore-cms') {
        const result = await deleteCatalogPhotoFromCloud(targetUrl);
        if (result.deleted) {
          onToast?.(
            `Photo #${idx + 1} removed & permanently deleted from Firebase (${
              result.target === 'firebase-storage' ? 'Storage' : 'Firestore'
            }). Click Save to update service.`
          );
        } else {
          onToast?.(`Photo #${idx + 1} removed from service list. Click Save to publish.`);
        }
      } else {
        onToast?.(`Photo #${idx + 1} removed. Click Save to publish.`);
      }
    } finally {
      setDeletingIdx(null);
    }
  };

  const handleDeleteSelectedPhotos = async () => {
    if (selectedIndices.length === 0) return;
    setBulkDeleting(true);
    try {
      const toDeleteSet = new Set(selectedIndices);
      const removedUrls = unifiedPhotos.filter((_, i) => toDeleteSet.has(i));
      const remaining = unifiedPhotos.filter((_, i) => !toDeleteSet.has(i));
      commitUnifiedPhotos(remaining);
      setSelectedIndices([]);
      setSelectMode(false);

      const { deletedCount } = await deleteMultipleCatalogPhotosFromCloud(removedUrls);
      onToast?.(
        deletedCount > 0
          ? `Removed ${removedUrls.length} photos & permanently deleted ${deletedCount} from Firebase.`
          : `Removed ${removedUrls.length} photos.`
      );
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleClearAllPhotos = async () => {
    setBulkDeleting(true);
    setConfirmClearAll(false);
    try {
      const allRemoved = [...unifiedPhotos];
      commitUnifiedPhotos([]);
      setSelectedIndices([]);
      setSelectMode(false);

      const { deletedCount } = await deleteMultipleCatalogPhotosFromCloud(allRemoved);
      onToast?.(
        deletedCount > 0
          ? `Cleared all photos & permanently purged ${deletedCount} uploaded ${
              deletedCount === 1 ? 'file' : 'files'
            } from Firebase.`
          : 'Cleared all photos from this service.'
      );
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleSaveCropOrPosition = async (nextValue: string) => {
    if (cropIndex === null) return;
    const prevValue = unifiedPhotos[cropIndex];
    const next = [...unifiedPhotos];
    next[cropIndex] = nextValue;
    commitUnifiedPhotos(next);
    setCropIndex(null);

    // If user created a brand-new cropped WebP upload replacing an older Firebase upload, purge the old orphan
    const prevBase = parsePhotoPosition(prevValue).src;
    const nextBase = parsePhotoPosition(nextValue).src;
    if (prevBase && nextBase && prevBase !== nextBase) {
      const prevKind = classifyPhotoStorage(prevValue);
      if (prevKind === 'firebase-storage' || prevKind === 'firestore-cms') {
        await deleteCatalogPhotoFromCloud(prevValue).catch(() => {});
      }
    }
    onToast?.('Photo crop & framing saved! Click Save on this service to publish live.');
  };

  const toggleSelectIndex = (idx: number) => {
    setSelectedIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    );
  };

  const storageBadgeFor = (rawUrl: string) => {
    const kind = classifyPhotoStorage(rawUrl);
    if (kind === 'firebase-storage' || kind === 'firestore-cms') {
      return { label: 'Cloud', cls: 'bg-emerald-600/90 text-white' };
    }
    if (kind === 'data-url') {
      return { label: 'Embedded', cls: 'bg-amber-600/95 text-white' };
    }
    if (kind === 'stock-preset') {
      return { label: 'Stock', cls: 'bg-zinc-700/85 text-zinc-100' };
    }
    return { label: 'External', cls: 'bg-sky-700/90 text-white' };
  };

  return (
    <div
      onDragOver={(e) => {
        if (draggedIdx !== null) return;
        e.preventDefault();
        setIsDraggingFiles(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        setIsDraggingFiles(false);
      }}
      onDrop={handleFileDrop}
      className={`space-y-3.5 p-4 rounded-2xl border transition-colors ${
        isDraggingFiles ? 'border-emerald-500 bg-emerald-50/70' : 'border-zinc-200 bg-zinc-50/80'
      }`}
    >
      {/* Top Header & Firebase Sync Status */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-200/80">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-zinc-950">
            <Images className="w-4 h-4 text-emerald-700" />
            <span>{coverLabel}</span>
          </span>
          <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 text-[11px] font-bold tabular-nums">
            {unifiedPhotos.length} / {MAX_PHOTOS_PER_SERVICE}
          </span>
          {firebaseHostedCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-zinc-200 text-zinc-600 text-[10.5px] font-bold tabular-nums">
              <Cloud className="w-3 h-3 text-emerald-600" />
              {firebaseHostedCount} cloud-hosted
            </span>
          )}
        </div>

        {uploadProgress && (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 tabular-nums">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Compressing &amp; uploading {uploadProgress.current} of {uploadProgress.total}...
          </span>
        )}
      </div>

      {/* Upload Precautions Strip */}
      <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-white border border-zinc-200 text-[11px] text-zinc-600 leading-snug">
        <Info className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
        <div>
          <strong className="text-zinc-900">Upload Precautions:</strong> Use{' '}
          <strong className="text-zinc-800">JPG, PNG, or WebP</strong> under{' '}
          <strong className="text-zinc-800">{MAX_RAW_PHOTO_MB} MB</strong> each (avoid iPhone HEIC/RAW).
          Photos auto-compress to fast ≤420 KB cloud WebP isolated to this service (max {MAX_PHOTOS_PER_SERVICE}{' '}
          photos). Always click <strong className="text-zinc-800">Save</strong> below after arranging or deleting.
        </div>
      </div>

      {/* Legacy Embedded Base64 Warning & 1-Click Cloud Fix */}
      {legacyEmbeddedCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="leading-snug">
              <strong className="font-extrabold">
                {legacyEmbeddedCount} legacy embedded {legacyEmbeddedCount === 1 ? 'photo' : 'photos'} detected
              </strong>{' '}
              — moving them to cloud storage prevents slow loading and Firestore 1 MB sync failures.
            </div>
          </div>
          <button
            type="button"
            disabled={migratingEmbedded || isUploading}
            onClick={handleMigrateEmbeddedToCloud}
            className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            {migratingEmbedded ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CloudUpload className="w-3.5 h-3.5" />
            )}
            <span>{migratingEmbedded ? 'Moving to Cloud...' : 'Fix & Move to Cloud'}</span>
          </button>
        </div>
      )}

      {/* Upload / Validation Errors Alert */}
      {uploadErrors.length > 0 && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-extrabold inline-flex items-center gap-1.5 text-rose-800">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Photo Upload Warning</span>
            </span>
            <button
              type="button"
              onClick={() => setUploadErrors([])}
              className="p-0.5 rounded hover:bg-rose-200/70 text-rose-700 cursor-pointer"
              aria-label="Dismiss photo warning"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px] font-medium">
            {uploadErrors.map((err, idx) => (
              <li key={idx}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Systematic Action Bar: Upload / Camera / URL & Stock / Bulk Select / Clear All */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={uploadInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
            multiple
            onChange={handleFileInputChange}
            className="hidden"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            onChange={handleFileInputChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={isUploading || bulkDeleting || migratingEmbedded}
            onClick={() => uploadInputRef.current?.click()}
            className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {isUploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>Upload Photos</span>
          </button>

          <button
            type="button"
            disabled={isUploading || bulkDeleting || migratingEmbedded}
            onClick={() => cameraInputRef.current?.click()}
            className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Take Photo</span>
          </button>

          <button
            type="button"
            onClick={() => setShowUrlAndStock((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              showUrlAndStock
                ? 'bg-zinc-900 text-white border-zinc-900'
                : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>URL / Stock</span>
          </button>
        </div>

        {unifiedPhotos.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectMode((v) => !v);
                setSelectedIndices([]);
                setConfirmClearAll(false);
              }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                selectMode
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
              }`}
            >
              {selectMode ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
              <span>{selectMode ? 'Done Selecting' : 'Select'}</span>
            </button>

            {selectMode && selectedIndices.length > 0 && (
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={handleDeleteSelectedPhotos}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
              >
                {bulkDeleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Delete Selected ({selectedIndices.length})</span>
              </button>
            )}

            {!confirmClearAll ? (
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setConfirmClearAll(true)}
                className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear All</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-rose-50 border border-rose-300">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                <span className="text-[11px] font-bold text-rose-900">Purge all?</span>
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={handleClearAllPhotos}
                  className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold cursor-pointer"
                >
                  {bulkDeleting ? 'Deleting...' : 'Yes, Delete All'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="p-1 rounded-lg hover:bg-rose-200/70 text-rose-700 cursor-pointer"
                  aria-label="Cancel clear all"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Collapsible URL Paste & Quick Stock Drawer */}
      {showUrlAndStock && (
        <div className="p-3 rounded-xl bg-white border border-zinc-200 space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newPhotoUrls}
              onChange={(e) => setNewPhotoUrls(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddUrls();
                }
              }}
              placeholder="Paste 1 or comma-separated image URLs (https://a.jpg, https://b.jpg)"
              className="flex-1 px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-semibold text-zinc-900 outline-none focus:bg-white focus:border-emerald-500"
            />
            <button
              type="button"
              onClick={handleAddUrls}
              className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add URL(s)</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10.5px] font-bold text-zinc-400 mr-1">Add Stock Photo:</span>
            {PRESET_QUICK_KEYS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  commitUnifiedPhotos([...unifiedPhotos, p.key]);
                  onToast?.(`Added ${p.label} stock photo.`);
                }}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold border bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-900 cursor-pointer transition-colors"
              >
                + {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Unified Ordered Photo Board (#1 Cover + #2..N Gallery) */}
      {unifiedPhotos.length > 0 ? (
        <div className="space-y-2">
          <p className="text-[11px] text-zinc-500 font-medium">
            Photo <strong className="text-zinc-800">#1</strong> is the Main Cover. Drag cards, use{' '}
            <strong className="text-zinc-800">← / →</strong>, pick a <strong className="text-zinc-800">Pos #</strong>, or tap{' '}
            <strong className="text-zinc-800">Set #1</strong> to arrange. Tap the trash icon to permanently delete.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {unifiedPhotos.map((rawUrl, idx) => {
              const resolvedUrl = resolveCatalogPhoto(rawUrl, imageMap, fallbackKey);
              const parsed = parsePhotoPosition(resolvedUrl);
              const thumbSrc = getOptimizedImageUrl(resolvedUrl, 480, 74);
              const isCover = idx === 0;
              const isSelected = selectedIndices.includes(idx);
              const badge = storageBadgeFor(rawUrl);
              const isDeletingThis = deletingIdx === idx;
              const isBroken = Boolean(brokenPhotos[thumbSrc]);

              return (
                <div
                  key={`${serviceId || scope}-${parsed.src}-${idx}`}
                  draggable={!selectMode}
                  onDragStart={(e) => {
                    setDraggedIdx(idx);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    if (draggedIdx === null || draggedIdx === idx) return;
                    e.preventDefault();
                    setDragOverIdx(idx);
                  }}
                  onDragLeave={() => {
                    if (dragOverIdx === idx) setDragOverIdx(null);
                  }}
                  onDrop={(e) => {
                    if (draggedIdx === null) return;
                    e.preventDefault();
                    e.stopPropagation();
                    handleMovePhoto(draggedIdx, idx);
                    setDraggedIdx(null);
                    setDragOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDraggedIdx(null);
                    setDragOverIdx(null);
                  }}
                  className={`rounded-2xl overflow-hidden bg-white border-2 transition-all flex flex-col ${
                    dragOverIdx === idx
                      ? 'border-emerald-500 ring-2 ring-emerald-500/25 scale-[1.01]'
                      : isBroken
                      ? 'border-rose-400'
                      : isSelected
                      ? 'border-rose-500 ring-2 ring-rose-500/20'
                      : isCover
                      ? 'border-emerald-600 shadow-sm'
                      : 'border-zinc-200 hover:border-zinc-300'
                  }`}
                >
                  {/* 16:10 Proportional Photo Preview */}
                  <div
                    onClick={() => {
                      if (selectMode) toggleSelectIndex(idx);
                      else if (!isBroken) setCropIndex(idx);
                    }}
                    className="group relative aspect-[16/10] bg-zinc-900 overflow-hidden cursor-pointer"
                  >
                    {isBroken ? (
                      <div className="w-full h-full bg-rose-950/90 text-rose-100 flex flex-col items-center justify-center p-3 text-center gap-1">
                        <ImageOff className="w-6 h-6 text-rose-300" />
                        <span className="text-[11px] font-extrabold">Photo failed to load</span>
                        <span className="text-[10px] text-rose-200/80">
                          Delete this slot &amp; re-upload JPG/WebP
                        </span>
                      </div>
                    ) : (
                      <img
                        key={thumbSrc}
                        src={thumbSrc}
                        alt={isCover ? 'Main Cover Photo' : `Gallery Photo #${idx + 1}`}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        style={{ objectPosition: parsed.objectPosition }}
                        onError={() => {
                          setBrokenPhotos((prev) =>
                            prev[thumbSrc] ? prev : { ...prev, [thumbSrc]: true }
                          );
                        }}
                        className="w-full h-full object-cover"
                      />
                    )}

                    {/* Slot Order Badge */}
                    <div className="absolute top-2 left-2 flex items-center gap-1">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-extrabold tabular-nums inline-flex items-center gap-1 shadow-xs ${
                          isCover ? 'bg-emerald-600 text-white' : 'bg-zinc-950/80 text-white'
                        }`}
                      >
                        {!selectMode && <GripVertical className="w-3 h-3 opacity-80" />}
                        {isCover ? '#1 MAIN COVER' : `#${idx + 1}`}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>

                    {/* Selection Checkbox or Crop Hover Hint */}
                    {selectMode ? (
                      <div className="absolute top-2 right-2 w-6 h-6 rounded-lg bg-white/95 flex items-center justify-center shadow">
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-rose-600" />
                        ) : (
                          <Square className="w-4 h-4 text-zinc-400" />
                        )}
                      </div>
                    ) : (
                      !isBroken && (
                        <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-zinc-950/75 text-white text-[10px] font-bold inline-flex items-center gap-1 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                          <Crop className="w-3 h-3 text-emerald-300" />
                          <span>Crop / Frame</span>
                        </div>
                      )
                    )}

                    {parsed.hasCustomPosition && !isBroken && (
                      <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-zinc-950/75 text-emerald-300 font-mono text-[9.5px] font-bold">
                        {parsed.x}%,{parsed.y}%
                      </span>
                    )}
                  </div>

                  {/* Systematic Card Controls Row (Arrange + Set Cover + Crop + Delete) */}
                  <div className="flex items-center justify-between gap-1 p-2 bg-zinc-50 border-t border-zinc-200">
                    {/* Reorder Arrows + Direct Position Selector */}
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        title="Move earlier"
                        aria-label="Move photo earlier"
                        onClick={() => handleMovePhoto(idx, idx - 1)}
                        className="w-7 h-7 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-100 disabled:opacity-35 text-zinc-700 flex items-center justify-center cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === unifiedPhotos.length - 1}
                        title="Move later"
                        aria-label="Move photo later"
                        onClick={() => handleMovePhoto(idx, idx + 1)}
                        className="w-7 h-7 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-100 disabled:opacity-35 text-zinc-700 flex items-center justify-center cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                      {unifiedPhotos.length > 2 && (
                        <select
                          aria-label={`Position for photo ${idx + 1}`}
                          title="Jump to position"
                          value={idx}
                          onChange={(e) => handleMovePhoto(idx, Number(e.target.value))}
                          className="h-7 px-1 rounded-lg bg-white border border-zinc-200 text-[10.5px] font-extrabold text-zinc-700 outline-none cursor-pointer tabular-nums"
                        >
                          {unifiedPhotos.map((_, posIdx) => (
                            <option key={posIdx} value={posIdx}>
                              #{posIdx + 1}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {/* Set Cover / Crop / Delete */}
                    <div className="flex items-center gap-1">
                      {!isCover && (
                        <button
                          type="button"
                          title="Move to #1 Main Cover"
                          onClick={() => handleMovePhoto(idx, 0)}
                          className="px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 text-[10.5px] font-extrabold inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          <Star className="w-3 h-3 fill-amber-500 text-amber-600" />
                          <span>#1</span>
                        </button>
                      )}
                      {!isBroken && (
                        <button
                          type="button"
                          title="Crop & Adjust Focal Position"
                          onClick={() => setCropIndex(idx)}
                          className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Crop className="w-3 h-3" />
                          <span>Crop</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isDeletingThis}
                        title="Delete photo (also removes uploaded file from Firebase)"
                        aria-label={`Delete photo ${idx + 1}`}
                        onClick={() => handleDeleteSinglePhoto(idx)}
                        className="w-7 h-7 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-200 hover:border-rose-600 flex items-center justify-center cursor-pointer transition-colors"
                      >
                        {isDeletingThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={isUploading}
          onClick={() => uploadInputRef.current?.click()}
          className="w-full py-7 px-4 border-2 border-dashed border-zinc-300 hover:border-emerald-500 rounded-2xl bg-white hover:bg-emerald-50/40 text-center transition-colors cursor-pointer"
        >
          <Images className="w-7 h-7 text-emerald-700 mx-auto mb-2" />
          <div className="text-xs font-extrabold text-zinc-900">
            Click or drag &amp; drop service photos here
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5">
            JPG, PNG, or WebP · Max {MAX_RAW_PHOTO_MB} MB each · Photo #1 becomes Main Cover automatically
          </div>
        </button>
      )}

      {/* Interactive Crop & Position Studio Modal */}
      {cropIndex !== null && unifiedPhotos[cropIndex] && (
        <PhotoCropPositionModal
          photoValue={unifiedPhotos[cropIndex]}
          resolvedUrl={resolveCatalogPhoto(unifiedPhotos[cropIndex], imageMap, fallbackKey)}
          scope={scope}
          label={
            cropIndex === 0
              ? 'Crop & Position — #1 Main Cover Photo'
              : `Crop & Position — Gallery Photo #${cropIndex + 1}`
          }
          onClose={() => setCropIndex(null)}
          onSave={handleSaveCropOrPosition}
        />
      )}
    </div>
  );
}

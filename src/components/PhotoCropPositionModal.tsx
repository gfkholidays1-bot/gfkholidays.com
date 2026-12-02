import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Crop,
  Move,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Check,
  Loader2,
  RefreshCw,
  Crosshair
} from 'lucide-react';
import {
  attachPhotoPosition,
  parsePhotoPosition,
  uploadCatalogPhoto
} from '../lib/photoStorage';

interface PhotoCropPositionModalProps {
  /** Raw photo URL or key (may include `#pos=X,Y`) */
  photoValue: string;
  /** Resolved playable/display URL (without fallback failure) */
  resolvedUrl: string;
  scope: 'packages' | 'attractions' | 'tours' | 'hotels' | 'cms' | 'ota';
  label?: string;
  onClose: () => void;
  /** Called with updated photo value (either `#pos=X,Y` adjusted URL or newly uploaded cropped WebP URL) */
  onSave: (nextPhotoValue: string) => void;
}

type AspectPreset = {
  id: string;
  label: string;
  ratio: number; // width / height
};

const ASPECT_PRESETS: AspectPreset[] = [
  { id: '16:10', label: '16:10 Cover', ratio: 16 / 10 },
  { id: '4:3', label: '4:3 Card', ratio: 4 / 3 },
  { id: '3:2', label: '3:2 Travel', ratio: 3 / 2 },
  { id: '16:9', label: '16:9 Wide', ratio: 16 / 9 },
  { id: '1:1', label: '1:1 Square', ratio: 1 }
];

const QUICK_FOCAL_POINTS: Array<{ label: string; x: number; y: number }> = [
  { label: 'Top', x: 50, y: 18 },
  { label: 'Center', x: 50, y: 50 },
  { label: 'Bottom', x: 50, y: 82 },
  { label: 'Left', x: 22, y: 50 },
  { label: 'Right', x: 78, y: 50 }
];

export default function PhotoCropPositionModal({
  photoValue,
  resolvedUrl,
  scope,
  label = 'Adjust Photo Crop & Position',
  onClose,
  onSave
}: PhotoCropPositionModalProps) {
  const initialParsed = parsePhotoPosition(photoValue || resolvedUrl);
  const cleanDisplayUrl = parsePhotoPosition(resolvedUrl).src;

  const [mode, setMode] = useState<'position' | 'crop'>('position');

  // Mode 1: Instant Focal Position (non-destructive, works on every URL)
  const [focalX, setFocalX] = useState<number>(initialParsed.x);
  const [focalY, setFocalY] = useState<number>(initialParsed.y);
  const focalStageRef = useRef<HTMLDivElement | null>(null);
  const isDraggingFocal = useRef(false);

  // Mode 2: Real Canvas Crop & Zoom (exports crisp compressed WebP)
  const [aspectId, setAspectId] = useState<string>('16:10');
  const [zoom, setZoom] = useState<number>(1);
  const [offsetX, setOffsetX] = useState<number>(0); // -100 to 100 percentage of slack
  const [offsetY, setOffsetY] = useState<number>(0);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 1200, h: 800 });
  const [isSavingCrop, setIsSavingCrop] = useState(false);
  const [cropError, setCropError] = useState<string | null>(null);
  const cropStageRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ clientX: number; clientY: number; ox: number; oy: number } | null>(
    null
  );

  const selectedAspect =
    ASPECT_PRESETS.find((p) => p.id === aspectId) || ASPECT_PRESETS[0];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const updateFocalFromPointer = (clientX: number, clientY: number) => {
    const box = focalStageRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return;
    const x = Math.max(0, Math.min(100, Math.round(((clientX - box.left) / box.width) * 100)));
    const y = Math.max(0, Math.min(100, Math.round(((clientY - box.top) / box.height) * 100)));
    setFocalX(x);
    setFocalY(y);
  };

  const handleSavePosition = () => {
    const base = photoValue?.trim() ? photoValue : resolvedUrl;
    const updated = attachPhotoPosition(base, focalX, focalY);
    onSave(updated);
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      ox: offsetX,
      oy: offsetY
    };
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current || !cropStageRef.current) return;
    const rect = cropStageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dxPct = ((e.clientX - dragStartRef.current.clientX) / rect.width) * 100;
    const dyPct = ((e.clientY - dragStartRef.current.clientY) / rect.height) * 100;
    setOffsetX(Math.max(-50, Math.min(50, dragStartRef.current.ox + dxPct)));
    setOffsetY(Math.max(-50, Math.min(50, dragStartRef.current.oy + dyPct)));
  };

  const handleCropPointerUp = () => {
    dragStartRef.current = null;
  };

  const handleApplyCrop = async () => {
    setIsSavingCrop(true);
    setCropError(null);
    try {
      // Load image cleanly with crossOrigin="anonymous" so canvas export is untainted
      const loadedImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        if (!cleanDisplayUrl.startsWith('data:') && !cleanDisplayUrl.startsWith('blob:')) {
          img.crossOrigin = 'anonymous';
        }
        img.onload = () => resolve(img);
        img.onerror = () =>
          reject(
            new Error(
              'This external photo host blocks direct pixel cropping. Switch to the "Frame Position" tab to adjust its focal position instantly!'
            )
          );
        // Append cache-buster for CORS fetch if external http URL
        if (cleanDisplayUrl.startsWith('http://') || cleanDisplayUrl.startsWith('https://')) {
          const sep = cleanDisplayUrl.includes('?') ? '&' : '?';
          img.src = `${cleanDisplayUrl}${sep}crop_cors=1`;
        } else {
          img.src = cleanDisplayUrl;
        }
      });

      const targetW = 1200;
      const targetH = Math.round(targetW / selectedAspect.ratio);

      // Step 1: Normalize rotated source onto a temporary canvas if rotated
      const isQuarterTurn = rotation === 90 || rotation === 270;
      const srcW = isQuarterTurn ? loadedImg.naturalHeight : loadedImg.naturalWidth;
      const srcH = isQuarterTurn ? loadedImg.naturalWidth : loadedImg.naturalHeight;

      const rotCanvas = document.createElement('canvas');
      rotCanvas.width = Math.max(1, srcW);
      rotCanvas.height = Math.max(1, srcH);
      const rotCtx = rotCanvas.getContext('2d');
      if (!rotCtx) throw new Error('Canvas unavailable');
      rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
      rotCtx.rotate((rotation * Math.PI) / 180);
      rotCtx.drawImage(
        loadedImg,
        -loadedImg.naturalWidth / 2,
        -loadedImg.naturalHeight / 2
      );

      // Step 2: Compute cover-fit scale + user zoom + pan offset
      const outCanvas = document.createElement('canvas');
      outCanvas.width = targetW;
      outCanvas.height = targetH;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      const baseScale = Math.max(targetW / rotCanvas.width, targetH / rotCanvas.height);
      const finalScale = baseScale * zoom;
      const drawW = rotCanvas.width * finalScale;
      const drawH = rotCanvas.height * finalScale;

      const centerX = targetW / 2 + (offsetX / 100) * targetW;
      const centerY = targetH / 2 + (offsetY / 100) * targetH;

      ctx.fillStyle = '#09090b';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(rotCanvas, centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);

      const blob = await new Promise<Blob | null>((resolve) =>
        outCanvas.toBlob((b) => resolve(b), 'image/webp', 0.82)
      );
      if (!blob) throw new Error('Failed to encode cropped photo.');

      const croppedFile = new File([blob], `cropped_${Date.now()}.webp`, {
        type: 'image/webp'
      });
      const uploaded = await uploadCatalogPhoto(croppedFile, scope, 1200, false);
      onSave(uploaded.url);
    } catch (err: any) {
      setCropError(
        err?.message ||
          'Could not export cropped pixels for this image. Use the Frame Position tab to reframe it instantly.'
      );
    } finally {
      setIsSavingCrop(false);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={onClose}
      className="fixed inset-0 z-[210] bg-zinc-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-white rounded-3xl border border-zinc-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-3 bg-zinc-50 shrink-0">
          <div>
            <h3 className="text-base font-extrabold text-zinc-950">{label}</h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Adjust focal position instantly or crop &amp; save a fast WebP photo for cards and cover pages.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close editor"
            className="w-9 h-9 rounded-xl bg-zinc-200/80 hover:bg-zinc-300 text-zinc-800 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="px-5 pt-3 bg-white border-b border-zinc-200 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMode('position')}
            className={`px-4 py-2.5 text-xs font-extrabold border-b-2 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              mode === 'position'
                ? 'border-emerald-600 text-emerald-800'
                : 'border-transparent text-zinc-500 hover:text-zinc-800'
            }`}
          >
            <Move className="w-3.5 h-3.5" />
            <span>1. Frame Position (Instant)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCropError(null);
              setMode('crop');
            }}
            className={`px-4 py-2.5 text-xs font-extrabold border-b-2 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              mode === 'crop'
                ? 'border-emerald-600 text-emerald-800'
                : 'border-transparent text-zinc-500 hover:text-zinc-800'
            }`}
          >
            <Crop className="w-3.5 h-3.5" />
            <span>2. Crop &amp; Zoom (Save New Photo)</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {mode === 'position' ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
              {/* Interactive Focal Crosshair Picker */}
              <div className="md:col-span-7 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-zinc-700 inline-flex items-center gap-1.5">
                    <Crosshair className="w-3.5 h-3.5 text-emerald-600" />
                    Click or drag on photo to set focal point
                  </span>
                  <span className="font-mono text-[11px] font-bold text-zinc-500 tabular-nums">
                    X: {focalX}% · Y: {focalY}%
                  </span>
                </div>

                <div
                  ref={focalStageRef}
                  onPointerDown={(e) => {
                    isDraggingFocal.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    updateFocalFromPointer(e.clientX, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (!isDraggingFocal.current) return;
                    updateFocalFromPointer(e.clientX, e.clientY);
                  }}
                  onPointerUp={() => {
                    isDraggingFocal.current = false;
                  }}
                  className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden bg-zinc-950 border border-zinc-200 cursor-crosshair select-none touch-none"
                >
                  <img
                    src={cleanDisplayUrl}
                    alt="Focal point reference"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="w-full h-full object-contain pointer-events-none"
                  />

                  {/* Subtle Rule-of-Thirds Grid */}
                  <div className="absolute inset-0 pointer-events-none opacity-35">
                    <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/70" />
                    <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/70" />
                    <div className="absolute top-1/3 left-0 right-0 h-px bg-white/70" />
                    <div className="absolute top-2/3 left-0 right-0 h-px bg-white/70" />
                  </div>

                  {/* Interactive Crosshair Dot */}
                  <div
                    style={{ left: `${focalX}%`, top: `${focalY}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                  >
                    <div className="w-8 h-8 rounded-full border-2 border-white bg-emerald-500/35 shadow-lg flex items-center justify-center">
                      <div className="w-2.5 h-2.5 rounded-full bg-white shadow" />
                    </div>
                  </div>
                </div>

                {/* Quick Presets */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-zinc-500 mr-1">Quick align:</span>
                  {QUICK_FOCAL_POINTS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setFocalX(preset.x);
                        setFocalY(preset.y);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                        focalX === preset.x && focalY === preset.y
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Side-by-Side Storefront Previews */}
              <div className="md:col-span-5 space-y-3">
                <div className="text-xs font-extrabold text-zinc-700">
                  Live Storefront Previews
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-zinc-500">
                    16:10 Cover Page &amp; Quick View
                  </div>
                  <div className="w-full aspect-[16/10] rounded-xl overflow-hidden bg-zinc-900 border border-zinc-200">
                    <img
                      src={cleanDisplayUrl}
                      alt="Cover preview"
                      referrerPolicy="no-referrer"
                      style={{ objectPosition: `${focalX}% ${focalY}%` }}
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-zinc-500">
                    4:3 Catalog Card Thumbnail
                  </div>
                  <div className="w-full aspect-[4/3] rounded-xl overflow-hidden bg-zinc-900 border border-zinc-200 max-w-[220px]">
                    <img
                      src={cleanDisplayUrl}
                      alt="Card preview"
                      referrerPolicy="no-referrer"
                      style={{ objectPosition: `${focalX}% ${focalY}%` }}
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Aspect Ratio Presets */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {ASPECT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setAspectId(preset.id);
                        setOffsetX(0);
                        setOffsetY(0);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                        aspectId === preset.id
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Rotate</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(1);
                      setOffsetX(0);
                      setOffsetY(0);
                      setRotation(0);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              {/* Interactive Drag-to-Pan Crop Frame */}
              <div className="flex justify-center bg-zinc-950 rounded-2xl p-4 sm:p-6">
                <div
                  ref={cropStageRef}
                  onPointerDown={handleCropPointerDown}
                  onPointerMove={handleCropPointerMove}
                  onPointerUp={handleCropPointerUp}
                  style={{ aspectRatio: String(selectedAspect.ratio) }}
                  className="relative w-full max-w-[540px] max-h-[340px] overflow-hidden rounded-xl border-2 border-emerald-400 bg-zinc-900 cursor-grab active:cursor-grabbing select-none touch-none shadow-2xl"
                >
                  <img
                    src={cleanDisplayUrl}
                    alt="Crop preview"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onLoad={(e) => {
                      const el = e.currentTarget;
                      setNaturalSize({
                        w: el.naturalWidth || 1200,
                        h: el.naturalHeight || 800
                      });
                    }}
                    style={{
                      transform: `translate(${offsetX}%, ${offsetY}%) scale(${zoom}) rotate(${rotation}deg)`,
                      transformOrigin: 'center center'
                    }}
                    className="w-full h-full object-cover pointer-events-none transition-transform duration-75"
                  />

                  {/* Rule-of-Thirds Overlay */}
                  <div className="absolute inset-0 pointer-events-none opacity-45">
                    <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/80" />
                    <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/80" />
                    <div className="absolute top-1/3 left-0 right-0 h-px bg-white/80" />
                    <div className="absolute top-2/3 left-0 right-0 h-px bg-white/80" />
                  </div>

                  <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-zinc-950/75 text-white text-[10px] font-bold pointer-events-none">
                    Drag to pan · {naturalSize.w}×{naturalSize.h}
                  </span>
                </div>
              </div>

              {/* Zoom Slider */}
              <div className="flex items-center gap-3 px-1">
                <ZoomOut className="w-4 h-4 text-zinc-500 shrink-0" />
                <input
                  type="range"
                  min={1}
                  max={2.6}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(parseFloat(e.target.value))}
                  aria-label="Zoom level"
                  className="flex-1 accent-emerald-700 cursor-pointer"
                />
                <ZoomIn className="w-4 h-4 text-zinc-500 shrink-0" />
                <span className="text-xs font-extrabold text-zinc-700 w-11 text-right tabular-nums">
                  {zoom.toFixed(2)}x
                </span>
              </div>

              {cropError && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
                  {cropError}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-zinc-200 bg-zinc-50 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white border border-zinc-200 hover:bg-zinc-100 text-zinc-700 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          {mode === 'position' ? (
            <button
              type="button"
              onClick={handleSavePosition}
              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Save Frame Position</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isSavingCrop}
              onClick={handleApplyCrop}
              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {isSavingCrop ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Cropping &amp; Optimizing WebP...</span>
                </>
              ) : (
                <>
                  <Crop className="w-4 h-4" />
                  <span>Apply Crop &amp; Save WebP</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

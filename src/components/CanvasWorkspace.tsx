import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  ImagePlus,
  Layers,
  MapPin,
  Maximize2,
  Redo2,
  RotateCcw,
  ScanText,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  BoundingBox,
  OcrProgressState,
  RegionEdit,
  TextRegion,
} from '../types/editor';
import { isEditActive } from '../engine/renderer';

interface CanvasWorkspaceProps {
  originalCanvas: HTMLCanvasElement | null;
  renderedCanvas: HTMLCanvasElement | null;
  renderVersion: number;
  imageName: string;
  imageWidth: number;
  imageHeight: number;
  regions: TextRegion[];
  edits: Record<string, RegionEdit>;
  selectedRegionId: string | null;
  isManualDrawMode: boolean;
  ocrProgress: OcrProgressState;
  showMaskOverlay: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasAnyEdits: boolean;
  isLoadingSample: boolean;
  onUploadFile: (file: File) => void;
  onLoadGpsSample: () => void;
  onSelectRegion: (id: string | null) => void;
  onCreateManualRegion: (bbox: BoundingBox) => void;
  onUpdateRegionBox: (id: string, bbox: BoundingBox) => void;
  onToggleManualDraw: () => void;
  onRunOcr: () => void;
  onCancelOcr: () => void;
  onToggleMaskOverlay: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onResetImage: () => void;
}

export function CanvasWorkspace({
  originalCanvas,
  renderedCanvas,
  renderVersion,
  imageName,
  imageWidth,
  imageHeight,
  regions,
  edits,
  selectedRegionId,
  isManualDrawMode,
  ocrProgress,
  showMaskOverlay,
  canUndo,
  canRedo,
  hasAnyEdits,
  isLoadingSample,
  onUploadFile,
  onLoadGpsSample,
  onSelectRegion,
  onCreateManualRegion,
  onUpdateRegionBox,
  onToggleManualDraw,
  onRunOcr,
  onCancelOcr,
  onToggleMaskOverlay,
  onUndo,
  onRedo,
  onResetImage,
}: CanvasWorkspaceProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [zoom, setZoom] = useState(1);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [cleanPreview, setCleanPreview] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // Manual bounding box draw state (in native image pixel coords)
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [drawCurrent, setDrawCurrent] = useState<{ x: number; y: number } | null>(null);

  // Resize handle drag state for selected region
  const [resizing, setResizing] = useState<{
    regionId: string;
    corner: 'nw' | 'ne' | 'sw' | 'se';
    startImgX: number;
    startImgY: number;
    origBox: BoundingBox;
  } | null>(null);

  const hasImage = Boolean(originalCanvas && imageWidth > 0 && imageHeight > 0);

  // Fit image neatly into viewport whenever a new image loads
  const fitToViewport = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp || !imageWidth || !imageHeight) return;
    const availW = Math.max(200, vp.clientWidth - 48);
    const availH = Math.max(200, vp.clientHeight - 48);
    const fit = Math.min(availW / imageWidth, availH / imageHeight, 1.0);
    setZoom(Math.max(0.15, Math.round(fit * 100) / 100));
  }, [imageWidth, imageHeight]);

  useEffect(() => {
    if (hasImage) {
      fitToViewport();
    }
  }, [hasImage, imageWidth, imageHeight, fitToViewport]);

  // Paint either the non-destructive renderedCanvas or originalCanvas onto displayCanvas
  useEffect(() => {
    const dst = displayCanvasRef.current;
    const src = compareOriginal ? originalCanvas : renderedCanvas || originalCanvas;
    if (!dst || !src) return;
    if (dst.width !== src.width || dst.height !== src.height) {
      dst.width = src.width;
      dst.height = src.height;
    }
    const ctx = dst.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, dst.width, dst.height);
    ctx.drawImage(src, 0, 0);
  }, [originalCanvas, renderedCanvas, renderVersion, compareOriginal]);

  // Convert pointer event into native image coordinates
  const clientToImageCoords = (clientX: number, clientY: number) => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * imageWidth;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * imageHeight;
    return {
      x: Math.max(0, Math.min(imageWidth, x)),
      y: Math.max(0, Math.min(imageHeight, y)),
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasImage || !isManualDrawMode) return;
    if (e.button !== 0) return;
    e.preventDefault();
    const pt = clientToImageCoords(e.clientX, e.clientY);
    setDrawStart(pt);
    setDrawCurrent(pt);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (resizing) {
      const pt = clientToImageCoords(e.clientX, e.clientY);
      const dx = pt.x - resizing.startImgX;
      const dy = pt.y - resizing.startImgY;
      const b = resizing.origBox;
      let x0 = b.x;
      let y0 = b.y;
      let x1 = b.x + b.width;
      let y1 = b.y + b.height;

      if (resizing.corner.includes('w')) x0 = Math.min(x1 - 12, Math.max(0, b.x + dx));
      if (resizing.corner.includes('e')) x1 = Math.max(x0 + 12, Math.min(imageWidth, b.x + b.width + dx));
      if (resizing.corner.includes('n')) y0 = Math.min(y1 - 10, Math.max(0, b.y + dy));
      if (resizing.corner.includes('s')) y1 = Math.max(y0 + 10, Math.min(imageHeight, b.y + b.height + dy));

      onUpdateRegionBox(resizing.regionId, {
        x: Math.round(x0),
        y: Math.round(y0),
        width: Math.round(x1 - x0),
        height: Math.round(y1 - y0),
      });
      return;
    }

    if (drawStart) {
      setDrawCurrent(clientToImageCoords(e.clientX, e.clientY));
    }
  };

  const handleStagePointerUp = () => {
    if (resizing) {
      setResizing(null);
      return;
    }

    if (drawStart && drawCurrent) {
      const x = Math.round(Math.min(drawStart.x, drawCurrent.x));
      const y = Math.round(Math.min(drawStart.y, drawCurrent.y));
      const width = Math.round(Math.abs(drawCurrent.x - drawStart.x));
      const height = Math.round(Math.abs(drawCurrent.y - drawStart.y));
      setDrawStart(null);
      setDrawCurrent(null);

      if (width >= 14 && height >= 10) {
        onCreateManualRegion({ x, y, width, height });
      }
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      onUploadFile(file);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
      e.target.value = '';
    }
  };

  const displayW = Math.round(imageWidth * zoom);
  const displayH = Math.round(imageHeight * zoom);

  return (
    <section
      className="flex flex-col h-full min-w-0 bg-[#080D1A]"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/jpg,image/webp"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* Studio Canvas Toolbar */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-2 bg-[#0E1629] border-b border-slate-800/80 overflow-x-auto shrink-0">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title={hasImage ? 'Upload a different image' : 'Upload image'}
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded-md bg-[#16213B] text-slate-100 hover:bg-[#1E2C4D] transition-colors whitespace-nowrap shrink-0"
          >
            <ImagePlus className="w-3.5 h-3.5 text-[#14B8A6]" />
            <span>{hasImage ? 'Upload' : 'Upload Image'}</span>
          </button>

          {hasImage && (
            <>
              <button
                type="button"
                disabled={ocrProgress.active}
                onClick={onRunOcr}
                title="Re-run local OCR text detection"
                className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded-md bg-[#16213B] text-slate-200 hover:bg-[#1E2C4D] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <ScanText className="w-3.5 h-3.5 text-[#7C5CFF]" />
                <span>Detect</span>
              </button>

              <button
                type="button"
                disabled={ocrProgress.active}
                onClick={onToggleManualDraw}
                title="Draw a custom text selection box"
                className={`inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  isManualDrawMode
                    ? 'bg-[#7C5CFF] text-white'
                    : 'bg-transparent text-slate-300 hover:bg-[#16213B]'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>Select Box</span>
              </button>

              <div className="w-px h-4 bg-slate-800 mx-0.5" />

              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                title="Undo (Ctrl+Z)"
                className="p-1.5 rounded-md text-slate-300 hover:bg-[#16213B] hover:text-white disabled:opacity-30 transition-colors"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                title="Redo (Ctrl+Y)"
                className="p-1.5 rounded-md text-slate-300 hover:bg-[#16213B] hover:text-white disabled:opacity-30 transition-colors"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!hasAnyEdits}
                onClick={onResetImage}
                title="Reset all image edits"
                className="p-1.5 rounded-md text-slate-300 hover:bg-[#16213B] hover:text-white disabled:opacity-30 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>

        {/* Right Toolbar: Preview & Zoom Controls */}
        {hasImage && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setCleanPreview((v) => !v)}
              title="Hide selection outlines to preview clean result"
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                cleanPreview
                  ? 'bg-[#14B8A6]/20 text-[#2DD4BF]'
                  : 'text-slate-300 hover:bg-[#16213B]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>

            <button
              type="button"
              onClick={() => setCompareOriginal((v) => !v)}
              title="Compare against untouched original image"
              className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                compareOriginal
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'text-slate-300 hover:bg-[#16213B]'
              }`}
            >
              {compareOriginal ? 'Original On' : 'Original'}
            </button>

            <button
              type="button"
              onClick={onToggleMaskOverlay}
              title="Inspect pixel-accurate text removal masks"
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                showMaskOverlay
                  ? 'bg-[#14B8A6]/20 text-[#2DD4BF]'
                  : 'text-slate-400 hover:bg-[#16213B] hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Mask</span>
            </button>

            <div className="w-px h-4 bg-slate-800 mx-0.5" />

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.15, Math.round((z - 0.15) * 100) / 100))}
                title="Zoom Out"
                className="p-1.5 rounded-md text-slate-300 hover:bg-[#16213B]"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="w-10 text-center text-xs font-mono tabular-nums text-slate-300">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3.0, Math.round((z + 0.15) * 100) / 100))}
                title="Zoom In"
                className="p-1.5 rounded-md text-slate-300 hover:bg-[#16213B]"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={fitToViewport}
                title="Fit to viewport"
                className="p-1.5 rounded-md text-slate-300 hover:bg-[#16213B]"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Live OCR Progress Bar (cancellable) */}
      {ocrProgress.active && (
        <div className="px-4 py-2.5 bg-[#111B33] border-b border-slate-800 flex items-center gap-4 shrink-0">
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-slate-200 font-medium truncate">{ocrProgress.stage}</span>
              <span className="font-mono tabular-nums text-[#2DD4BF] ml-2">
                {ocrProgress.progress}%
              </span>
            </div>
            <div className="h-1.5 bg-[#080D1A] rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#7C5CFF] to-[#14B8A6] transition-all duration-150"
                style={{ width: `${Math.max(4, ocrProgress.progress)}%` }}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={onCancelOcr}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-700 text-slate-200 hover:bg-rose-500/15 hover:text-rose-300 hover:border-rose-500/40 transition-colors shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancel</span>
          </button>
        </div>
      )}

      {/* Main Viewport Stage */}
      <div
        ref={viewportRef}
        className={`relative flex-1 overflow-auto canvas-checkerboard flex items-center justify-center p-6 ${
          isDragOver ? 'ring-2 ring-inset ring-[#14B8A6]' : ''
        }`}
      >
        {!hasImage ? (
          <div className="max-w-xl w-full text-center space-y-6 p-8 rounded-2xl bg-[#0E1629]/95 border border-slate-800/90">
            <div className="space-y-2.5">
              <h1 className="text-2xl sm:text-3xl font-semibold text-white tracking-tight [text-wrap:balance]">
                Replace text inside any image while keeping the original look
              </h1>
              <p className="text-sm text-slate-400 leading-relaxed max-w-md mx-auto">
                100% free and open-source. Runs Tesseract.js OCR, glyph stroke masking, and background reconstruction locally in your browser. Your images never leave your device.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#7C5CFF] hover:bg-[#6D4AFF] text-white transition-colors whitespace-nowrap"
              >
                <ImagePlus className="w-4 h-4" />
                <span>Upload Image</span>
              </button>

              <button
                type="button"
                disabled={isLoadingSample}
                onClick={onLoadGpsSample}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-[#14203B] hover:bg-[#1B2B4F] border border-slate-700/80 text-slate-100 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <MapPin className="w-4 h-4 text-[#14B8A6]" />
                <span>
                  {isLoadingSample ? 'Preparing Sample...' : 'Load GPS Map Camera Sample'}
                </span>
              </button>
            </div>

            <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-slate-500">
              <span>Supports PNG, JPG, JPEG, WebP</span>
              <span aria-hidden="true">·</span>
              <span>Drag & drop anywhere</span>
              <span aria-hidden="true">·</span>
              <span>Full-resolution export</span>
            </div>
          </div>
        ) : (
          <div
            className="relative shrink-0 shadow-2xl shadow-black/60"
            style={{
              width: `${displayW}px`,
              height: `${displayH}px`,
              cursor: isManualDrawMode ? 'crosshair' : 'default',
            }}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
          >
            {/* Full-Resolution Rendered Canvas Scaled Smoothly via CSS */}
            <canvas
              ref={displayCanvasRef}
              className="block w-full h-full select-none"
              onClick={() => {
                if (!isManualDrawMode) onSelectRegion(null);
              }}
            />

            {/* Interactive Detected Text Region Overlays */}
            {!cleanPreview && !compareOriginal && (
              <div className="absolute inset-0 pointer-events-none">
                {regions.map((region) => {
                  const isSelected = region.id === selectedRegionId;
                  const edited = isEditActive(region, edits[region.id]);
                  const leftPct = (region.bbox.x / imageWidth) * 100;
                  const topPct = (region.bbox.y / imageHeight) * 100;
                  const widthPct = (region.bbox.width / imageWidth) * 100;
                  const heightPct = (region.bbox.height / imageHeight) * 100;

                  return (
                    <div
                      key={region.id}
                      style={{
                        left: `${leftPct}%`,
                        top: `${topPct}%`,
                        width: `${widthPct}%`,
                        height: `${heightPct}%`,
                      }}
                      onClick={(e) => {
                        if (isManualDrawMode) return;
                        e.stopPropagation();
                        onSelectRegion(region.id);
                      }}
                      title={`${region.correctedOriginalText} (${region.confidence}% confidence)`}
                      className={`absolute transition-colors ${
                        isManualDrawMode ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer'
                      } ${
                        isSelected
                          ? 'ring-2 ring-[#7C5CFF] bg-[#7C5CFF]/12 z-20'
                          : edited
                          ? 'ring-1 ring-[#14B8A6] bg-[#14B8A6]/8 hover:bg-[#14B8A6]/18 z-10'
                          : 'ring-1 ring-sky-300/45 hover:ring-[#14B8A6] hover:bg-[#14B8A6]/12 z-10'
                      }`}
                    >
                      {/* Corner resize handles on selected region for surgical box adjustment */}
                      {isSelected && !isManualDrawMode && (
                        <>
                          {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                            <div
                              key={corner}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                const pt = clientToImageCoords(e.clientX, e.clientY);
                                setResizing({
                                  regionId: region.id,
                                  corner,
                                  startImgX: pt.x,
                                  startImgY: pt.y,
                                  origBox: { ...region.bbox },
                                });
                              }}
                              className={`absolute w-2.5 h-2.5 bg-white border-2 border-[#7C5CFF] rounded-xs ${
                                corner === 'nw'
                                  ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                                  : corner === 'ne'
                                  ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                                  : corner === 'sw'
                                  ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                                  : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                              }`}
                            />
                          ))}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Live Rubber-Band Box While User Draws Manual Text Region */}
            {drawStart && drawCurrent && (
              <div
                className="absolute border-2 border-dashed border-[#14B8A6] bg-[#14B8A6]/15 pointer-events-none z-30"
                style={{
                  left: `${(Math.min(drawStart.x, drawCurrent.x) / imageWidth) * 100}%`,
                  top: `${(Math.min(drawStart.y, drawCurrent.y) / imageHeight) * 100}%`,
                  width: `${(Math.abs(drawCurrent.x - drawStart.x) / imageWidth) * 100}%`,
                  height: `${(Math.abs(drawCurrent.y - drawStart.y) / imageHeight) * 100}%`,
                }}
              />
            )}
          </div>
        )}
      </div>

      {/* Quiet Bottom Image Metadata Strip (only real image facts, no fake telemetry) */}
      {hasImage && (
        <div className="px-4 py-1.5 bg-[#0B1224] border-t border-slate-800/80 flex items-center justify-between gap-4 text-[11px] text-slate-400 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate text-slate-300 font-medium">{imageName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums whitespace-nowrap">
              {imageWidth} × {imageHeight} px
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-2 whitespace-nowrap text-slate-500">
            <span>
              {compareOriginal
                ? 'Viewing unmodified original image'
                : showMaskOverlay
                ? 'Teal overlay shows stroke removal mask'
                : isManualDrawMode
                ? 'Drag on the canvas to select any text region'
                : 'Click any detected text box to edit'}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

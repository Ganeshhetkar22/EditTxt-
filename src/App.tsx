import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, ImagePlus, Layers, SlidersHorizontal, Type } from 'lucide-react';
import {
  BoundingBox,
  FitDiagnostic,
  InpaintMethod,
  OcrProgressState,
  RegionEdit,
  RegionGranularity,
  TextRegion,
  TextStyle,
} from './types/editor';
import {
  cancelActiveOcr,
  recognizeManualRegion,
  runFullImageOcr,
} from './engine/ocrEngine';
import { analyzeTextRegionStyle } from './engine/styleAnalyzer';
import { ReconstructedPatch } from './engine/inpainting';
import { isEditActive, renderEditedCanvas } from './engine/renderer';
import { generateGpsMapCameraSampleFile } from './utils/sampleGpsImage';
import { BrandMark } from './components/BrandMark';
import { LeftRegionPanel } from './components/LeftRegionPanel';
import { CanvasWorkspace } from './components/CanvasWorkspace';
import { RightInspectorPanel } from './components/RightInspectorPanel';
import { ExportModal } from './components/ExportModal';
import { InfoModal, InfoModalTab } from './components/InfoModal';

interface HistorySnapshot {
  edits: Record<string, RegionEdit>;
  manualRegions: TextRegion[];
}

type MobileTab = 'canvas' | 'regions' | 'inspector';

function cloneSnapshot(snap: HistorySnapshot): HistorySnapshot {
  return {
    edits: Object.fromEntries(
      Object.entries(snap.edits).map(([k, v]) => [
        k,
        {
          ...v,
          styleOverrides: v.styleOverrides
            ? {
                ...v.styleOverrides,
                ...(v.styleOverrides.shadow ? { shadow: { ...v.styleOverrides.shadow } } : {}),
                ...(v.styleOverrides.outline ? { outline: { ...v.styleOverrides.outline } } : {}),
              }
            : {},
        },
      ])
    ),
    manualRegions: snap.manualRegions.map((r) => ({
      ...r,
      bbox: { ...r.bbox },
      originalStyle: {
        ...r.originalStyle,
        shadow: { ...r.originalStyle.shadow },
        outline: { ...r.originalStyle.outline },
      },
    })),
  };
}

function createDefaultEdit(region: TextRegion): RegionEdit {
  return {
    regionId: region.id,
    replacementText: region.correctedOriginalText,
    removeOnly: false,
    styleOverrides: {},
    offsetX: 0,
    offsetY: 0,
    maskExpansion: 2,
    inpaintMethod: 'telea',
    inpaintRadius: 5,
    updatedAt: Date.now(),
  };
}

export default function App() {
  const headerUploadInputRef = useRef<HTMLInputElement>(null);

  // Immutable original image canvas + working rendered canvas + cached clean patches
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const patchCacheRef = useRef<Map<string, ReconstructedPatch>>(new Map());
  const textEditDebounceTimerRef = useRef<number | null>(null);

  // Brief non-blocking brand boot splash
  const [showSplash, setShowSplash] = useState(true);

  // Image document metadata
  const [imageKey, setImageKey] = useState('');
  const [imageName, setImageName] = useState('');
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [isLoadingSample, setIsLoadingSample] = useState(false);

  // OCR & manual regions
  const [lineRegions, setLineRegions] = useState<TextRegion[]>([]);
  const [wordRegions, setWordRegions] = useState<TextRegion[]>([]);
  const [manualRegions, setManualRegions] = useState<TextRegion[]>([]);
  const [granularity, setGranularity] = useState<RegionGranularity>('line');
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(null);

  // Non-destructive edits map: strictly ONE edit record per region ID
  const [edits, setEdits] = useState<Record<string, RegionEdit>>({});
  const [diagnostics, setDiagnostics] = useState<Record<string, FitDiagnostic>>({});

  // History stack for Undo / Redo
  const [history, setHistory] = useState<HistorySnapshot[]>([{ edits: {}, manualRegions: [] }]);
  const [historyIndex, setHistoryIndex] = useState(0);

  // Workspace UI state
  const [isManualDrawMode, setIsManualDrawMode] = useState(false);
  const [showMaskOverlay, setShowMaskOverlay] = useState(false);
  const [renderVersion, setRenderVersion] = useState(0);
  const [ocrProgress, setOcrProgress] = useState<OcrProgressState>({
    active: false,
    stage: '',
    progress: 0,
  });
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [infoModal, setInfoModal] = useState<{ open: boolean; tab: InfoModalTab }>({
    open: false,
    tab: 'workflow',
  });
  const [mobileTab, setMobileTab] = useState<MobileTab>('canvas');

  useEffect(() => {
    const timer = window.setTimeout(() => setShowSplash(false), 280);
    return () => window.clearTimeout(timer);
  }, []);

  const hasImage = imageSize.width > 0 && imageSize.height > 0 && Boolean(originalCanvasRef.current);

  // Visible regions based on selected granularity (Lines vs Single Words) + manual boxes
  const visibleRegions = useMemo(
    () => (granularity === 'line' ? [...lineRegions, ...manualRegions] : [...wordRegions, ...manualRegions]),
    [granularity, lineRegions, wordRegions, manualRegions]
  );

  // All regions combined for non-destructive rendering (deduping word edits if parent line is edited)
  const renderableRegions = useMemo(() => {
    const editedLineIds = new Set(
      lineRegions
        .filter((lr) => isEditActive(lr, edits[lr.id]))
        .map((lr) => lr.id)
    );
    const activeWords = wordRegions.filter(
      (wr) => isEditActive(wr, edits[wr.id]) && (!wr.blockId || !editedLineIds.has(wr.blockId))
    );
    return [...lineRegions, ...activeWords, ...manualRegions];
  }, [lineRegions, wordRegions, manualRegions, edits]);

  const selectedRegion = useMemo(() => {
    if (!selectedRegionId) return null;
    return (
      visibleRegions.find((r) => r.id === selectedRegionId) ||
      lineRegions.find((r) => r.id === selectedRegionId) ||
      wordRegions.find((r) => r.id === selectedRegionId) ||
      manualRegions.find((r) => r.id === selectedRegionId) ||
      null
    );
  }, [selectedRegionId, visibleRegions, lineRegions, wordRegions, manualRegions]);

  const editedCount = useMemo(
    () => renderableRegions.filter((r) => isEditActive(r, edits[r.id])).length,
    [renderableRegions, edits]
  );

  // Push a new immutable history snapshot
  const commitHistory = useCallback(
    (nextEdits: Record<string, RegionEdit>, nextManual: TextRegion[]) => {
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        sliced.push(cloneSnapshot({ edits: nextEdits, manualRegions: nextManual }));
        const capped = sliced.length > 50 ? sliced.slice(sliced.length - 50) : sliced;
        setHistoryIndex(capped.length - 1);
        return capped;
      });
    },
    [historyIndex]
  );

  // Non-destructive render pass from immutable originalCanvasRef -> renderedCanvasRef
  useEffect(() => {
    const orig = originalCanvasRef.current;
    if (!orig || !imageKey) return;

    if (!renderedCanvasRef.current) {
      renderedCanvasRef.current = document.createElement('canvas');
    }

    const result = renderEditedCanvas(
      renderedCanvasRef.current,
      orig,
      imageKey,
      renderableRegions,
      edits,
      patchCacheRef.current,
      { showMaskOverlay }
    );
    setDiagnostics(result.diagnostics);
    setRenderVersion((v) => v + 1);
  }, [imageKey, renderableRegions, edits, showMaskOverlay]);

  // Re-render once fonts finish loading so matched open-source fonts render crisply on canvas
  useEffect(() => {
    if (!document.fonts) return;
    let active = true;
    document.fonts.ready.then(() => {
      if (!active || !originalCanvasRef.current || !imageKey) return;
      if (!renderedCanvasRef.current) {
        renderedCanvasRef.current = document.createElement('canvas');
      }
      renderEditedCanvas(
        renderedCanvasRef.current,
        originalCanvasRef.current,
        imageKey,
        renderableRegions,
        edits,
        patchCacheRef.current,
        { showMaskOverlay }
      );
      setRenderVersion((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, [imageKey, renderableRegions, edits, showMaskOverlay]);

  // Execute real Tesseract.js OCR on the currently loaded image
  const executeOcr = useCallback(async (canvas: HTMLCanvasElement) => {
    setErrorBanner(null);
    setOcrProgress({ active: true, stage: 'Starting local OCR scan...', progress: 2 });
    try {
      const { lineRegions: lines, wordRegions: words } = await runFullImageOcr(
        canvas,
        (stage, progress) => {
          setOcrProgress({ active: true, stage, progress });
        }
      );
      setLineRegions(lines);
      setWordRegions(words);
      if (lines.length > 0) {
        setSelectedRegionId(lines[0].id);
      }
      setOcrProgress({ active: false, stage: '', progress: 100 });
    } catch (err: any) {
      const msg = err?.message || 'OCR scan stopped';
      if (!msg.toLowerCase().includes('cancel')) {
        setErrorBanner(`OCR scan could not complete: ${msg}. You can retry or use Manual Select Region.`);
      }
      setOcrProgress({ active: false, stage: '', progress: 0 });
    }
  }, []);

  // Load any uploaded image file into immutable originalCanvasRef and auto-run OCR
  const handleUploadFile = useCallback(
    async (file: File) => {
      await cancelActiveOcr();
      setErrorBanner(null);
      setIsManualDrawMode(false);
      setShowMaskOverlay(false);

      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
          el.src = objectUrl;
        });

        // Create immutable native-resolution original canvas
        const origCanvas = document.createElement('canvas');
        origCanvas.width = img.naturalWidth;
        origCanvas.height = img.naturalHeight;
        const ctx = origCanvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0);

        const nextKey = `${file.name}-${Date.now()}-${img.naturalWidth}x${img.naturalHeight}`;
        originalCanvasRef.current = origCanvas;
        renderedCanvasRef.current = document.createElement('canvas');
        patchCacheRef.current.clear();

        setImageKey(nextKey);
        setImageName(file.name);
        setImageSize({ width: img.naturalWidth, height: img.naturalHeight });
        setLineRegions([]);
        setWordRegions([]);
        setManualRegions([]);
        setEdits({});
        setDiagnostics({});
        setSelectedRegionId(null);
        setHistory([{ edits: {}, manualRegions: [] }]);
        setHistoryIndex(0);
        setMobileTab('canvas');

        // Automatically run genuine Tesseract.js OCR
        void executeOcr(origCanvas);
      } catch (err: any) {
        setErrorBanner(err?.message || 'Failed to load image.');
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    },
    [executeOcr]
  );

  const handleLoadGpsSample = useCallback(async () => {
    setIsLoadingSample(true);
    try {
      const sampleFile = await generateGpsMapCameraSampleFile();
      await handleUploadFile(sampleFile);
    } catch {
      setErrorBanner('Could not generate the GPS Map Camera sample image.');
    } finally {
      setIsLoadingSample(false);
    }
  }, [handleUploadFile]);

  const handleCancelOcr = useCallback(async () => {
    await cancelActiveOcr();
    setOcrProgress({ active: false, stage: '', progress: 0 });
  }, []);

  // Create a manual selection region and run focused OCR + pixel style analysis on it
  const handleCreateManualRegion = useCallback(
    async (bbox: BoundingBox) => {
      const orig = originalCanvasRef.current;
      if (!orig) return;

      const regionId = `manual-${Date.now()}-${bbox.x}-${bbox.y}`;
      const initialStyle = analyzeTextRegionStyle(orig, bbox, '', [], visibleRegions.map((r) => r.bbox));
      const newRegion: TextRegion = {
        id: regionId,
        originalText: '',
        correctedOriginalText: '',
        bbox,
        confidence: 100,
        granularity: 'line',
        source: 'manual',
        words: [],
        originalStyle: initialStyle,
      };

      const nextManual = [...manualRegions, newRegion];
      setManualRegions(nextManual);
      setSelectedRegionId(regionId);
      setIsManualDrawMode(false);
      commitHistory(edits, nextManual);
      setMobileTab('inspector');

      // Run focused Tesseract OCR asynchronously on the drawn manual box
      try {
        const recognized = await recognizeManualRegion(orig, bbox);
        const refinedStyle = analyzeTextRegionStyle(
          orig,
          bbox,
          recognized.text,
          [],
          visibleRegions.map((r) => r.bbox)
        );
        setManualRegions((prev) =>
          prev.map((r) =>
            r.id === regionId
              ? {
                  ...r,
                  originalText: recognized.text,
                  correctedOriginalText: recognized.text,
                  confidence: recognized.confidence,
                  originalStyle: refinedStyle,
                }
              : r
          )
        );
      } catch {
        // User can still type replacement text freely even if focused OCR yields empty
      }
    },
    [manualRegions, visibleRegions, edits, commitHistory]
  );

  // Resize a region bounding box cleanly and re-analyze its style on the original canvas
  const handleUpdateRegionBox = useCallback((regionId: string, bbox: BoundingBox) => {
    const orig = originalCanvasRef.current;
    if (!orig) return;

    const updateList = (list: TextRegion[]) =>
      list.map((r) => {
        if (r.id !== regionId) return r;
        const refreshedStyle = analyzeTextRegionStyle(orig, bbox, r.correctedOriginalText, r.words);
        return { ...r, bbox, originalStyle: refreshedStyle };
      });

    setLineRegions((prev) => updateList(prev));
    setWordRegions((prev) => updateList(prev));
    setManualRegions((prev) => updateList(prev));
  }, []);

  const handleDeleteManualRegion = useCallback(
    (regionId: string) => {
      const nextManual = manualRegions.filter((r) => r.id !== regionId);
      const nextEdits = { ...edits };
      delete nextEdits[regionId];
      setManualRegions(nextManual);
      setEdits(nextEdits);
      if (selectedRegionId === regionId) setSelectedRegionId(null);
      commitHistory(nextEdits, nextManual);
    },
    [manualRegions, edits, selectedRegionId, commitHistory]
  );

  // Helper to update a single region's edit record (strictly 1 object per regionId!)
  const upsertRegionEdit = useCallback(
    (
      regionId: string,
      updater: (prev: RegionEdit, region: TextRegion) => RegionEdit,
      debounceHistory = false
    ) => {
      const region =
        lineRegions.find((r) => r.id === regionId) ||
        wordRegions.find((r) => r.id === regionId) ||
        manualRegions.find((r) => r.id === regionId);
      if (!region) return;

      setEdits((prevEdits) => {
        const current = prevEdits[regionId] || createDefaultEdit(region);
        const updated = updater(current, region);
        const nextEdits = {
          ...prevEdits,
          [regionId]: { ...updated, updatedAt: Date.now() },
        };

        if (debounceHistory) {
          if (textEditDebounceTimerRef.current) {
            window.clearTimeout(textEditDebounceTimerRef.current);
          }
          textEditDebounceTimerRef.current = window.setTimeout(() => {
            commitHistory(nextEdits, manualRegions);
          }, 420);
        } else {
          commitHistory(nextEdits, manualRegions);
        }

        return nextEdits;
      });
    },
    [lineRegions, wordRegions, manualRegions, commitHistory]
  );

  const handleChangeReplacement = useCallback(
    (regionId: string, text: string) => {
      upsertRegionEdit(
        regionId,
        (prev) => ({
          ...prev,
          replacementText: text,
          removeOnly: false,
        }),
        true
      );
    },
    [upsertRegionEdit]
  );

  const handleToggleRemoveOnly = useCallback(
    (regionId: string, removeOnly: boolean) => {
      upsertRegionEdit(regionId, (prev) => ({ ...prev, removeOnly }));
    },
    [upsertRegionEdit]
  );

  const handleCorrectOriginalText = useCallback((regionId: string, corrected: string) => {
    const patchList = (list: TextRegion[]) =>
      list.map((r) => (r.id === regionId ? { ...r, correctedOriginalText: corrected } : r));
    setLineRegions((prev) => patchList(prev));
    setWordRegions((prev) => patchList(prev));
    setManualRegions((prev) => patchList(prev));
  }, []);

  const handleUpdateStyleOverride = useCallback(
    (regionId: string, patch: Partial<TextStyle>) => {
      upsertRegionEdit(regionId, (prev) => ({
        ...prev,
        styleOverrides: {
          ...prev.styleOverrides,
          ...patch,
        },
      }));
    },
    [upsertRegionEdit]
  );

  const handleUpdatePositionOffset = useCallback(
    (regionId: string, offsetX: number, offsetY: number) => {
      upsertRegionEdit(regionId, (prev) => ({ ...prev, offsetX, offsetY }));
    },
    [upsertRegionEdit]
  );

  const handleUpdateRemovalSettings = useCallback(
    (
      regionId: string,
      patch: { inpaintMethod?: InpaintMethod; maskExpansion?: number; inpaintRadius?: number }
    ) => {
      upsertRegionEdit(regionId, (prev) => ({ ...prev, ...patch }));
    },
    [upsertRegionEdit]
  );

  const handleRestoreOriginalStyle = useCallback(
    (regionId: string) => {
      upsertRegionEdit(regionId, (prev) => ({
        ...prev,
        styleOverrides: {},
        offsetX: 0,
        offsetY: 0,
      }));
    },
    [upsertRegionEdit]
  );

  const handleResetSelectedRegion = useCallback(
    (regionId: string) => {
      setEdits((prev) => {
        const next = { ...prev };
        delete next[regionId];
        commitHistory(next, manualRegions);
        return next;
      });
    },
    [manualRegions, commitHistory]
  );

  const handleResetEntireImage = useCallback(() => {
    const nextEdits: Record<string, RegionEdit> = {};
    setEdits(nextEdits);
    commitHistory(nextEdits, manualRegions);
  }, [manualRegions, commitHistory]);

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  const handleUndo = useCallback(() => {
    if (historyIndex <= 0) return;
    const targetIdx = historyIndex - 1;
    const snap = cloneSnapshot(history[targetIdx]);
    setHistoryIndex(targetIdx);
    setEdits(snap.edits);
    setManualRegions(snap.manualRegions);
  }, [history, historyIndex]);

  const handleRedo = useCallback(() => {
    if (historyIndex >= history.length - 1) return;
    const targetIdx = historyIndex + 1;
    const snap = cloneSnapshot(history[targetIdx]);
    setHistoryIndex(targetIdx);
    setEdits(snap.edits);
    setManualRegions(snap.manualRegions);
  }, [history, historyIndex]);

  // Global keyboard shortcuts (Undo, Redo, Escape manual draw)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isManualDrawMode) {
        setIsManualDrawMode(false);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (isInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isManualDrawMode, handleUndo, handleRedo]);

  // Build guaranteed clean full-resolution export canvas (no mask overlays, no selection UI)
  const buildCleanExportCanvas = useCallback((): HTMLCanvasElement | null => {
    const orig = originalCanvasRef.current;
    if (!orig || !imageKey) return null;
    const exportCanvas = document.createElement('canvas');
    renderEditedCanvas(
      exportCanvas,
      orig,
      imageKey,
      renderableRegions,
      edits,
      patchCacheRef.current,
      { showMaskOverlay: false }
    );
    return exportCanvas;
  }, [imageKey, renderableRegions, edits]);

  const handleSelectRegion = useCallback((id: string | null) => {
    setSelectedRegionId(id);
    if (id && window.innerWidth < 1024) {
      setMobileTab('inspector');
    }
  }, []);

  return (
    <div className="h-dvh flex flex-col bg-[#080D1A] text-slate-100 overflow-hidden">
      {/* Lightweight Brand Splash Transition */}
      {showSplash && (
        <div className="fixed inset-0 z-50 bg-[#080D1A] flex flex-col items-center justify-center gap-3 transition-opacity duration-200">
          <BrandMark className="w-11 h-11" />
          <span className="text-lg font-semibold tracking-tight text-white">EditTxt AI</span>
        </div>
      )}

      {/* Hidden file input for Top Bar Upload CTA */}
      <input
        ref={headerUploadInputRef}
        type="file"
        accept="image/png,image/jpeg,image/jpg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            void handleUploadFile(f);
            e.target.value = '';
          }
        }}
      />

      {/* Top Bar — Strict 3-Zone Contract */}
      <header className="h-14 px-5 bg-[#0B1224] border-b border-slate-800/80 flex items-center justify-between gap-8 shrink-0">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => e.preventDefault()}
          className="inline-flex items-center gap-2.5 text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          <BrandMark className="w-7 h-7 shrink-0" />
          <span>EditTxt AI</span>
        </a>

        {/* Zone 2: Clean Single-Line Navigation Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
          <button
            type="button"
            onClick={() => setInfoModal({ open: false, tab: 'workflow' })}
            className="text-slate-100 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Workspace
          </button>
          <button
            type="button"
            onClick={() => setInfoModal({ open: true, tab: 'workflow' })}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => setInfoModal({ open: true, tab: 'opensource' })}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Open-Source
          </button>
          <button
            type="button"
            disabled={isLoadingSample}
            onClick={() => void handleLoadGpsSample()}
            className="hover:text-[#2DD4BF] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            GPS Sample
          </button>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          {hasImage ? (
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#7C5CFF] hover:bg-[#6D4AFF] text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Image</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => headerUploadInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#7C5CFF] hover:bg-[#6D4AFF] text-white transition-colors whitespace-nowrap shrink-0"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Upload Image</span>
            </button>
          )}
        </div>
      </header>

      {/* Non-intrusive Error Banner */}
      {errorBanner && (
        <div className="px-5 py-2 bg-rose-950/70 border-b border-rose-500/30 flex items-center justify-between gap-4 text-xs text-rose-200 shrink-0">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-rose-300 hover:text-white font-medium shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 3-Panel Studio Workspace (Desktop 1440px full presence, Mobile tabbed) */}
      <main className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[276px_minmax(0,1fr)_324px]">
        {/* Left Panel: Detected Text List */}
        <div
          className={`${
            mobileTab === 'regions' ? 'flex' : 'hidden'
          } lg:flex flex-col min-h-0 flex-1 lg:flex-none`}
        >
          <LeftRegionPanel
            hasImage={hasImage}
            regions={visibleRegions}
            edits={edits}
            selectedRegionId={selectedRegionId}
            granularity={granularity}
            isManualDrawMode={isManualDrawMode}
            isOcrRunning={ocrProgress.active}
            onSelectRegion={(id) => {
              handleSelectRegion(id);
            }}
            onChangeGranularity={setGranularity}
            onToggleManualDraw={() => {
              setIsManualDrawMode((v) => !v);
              setMobileTab('canvas');
            }}
            onRerunOcr={() => {
              if (originalCanvasRef.current) {
                void executeOcr(originalCanvasRef.current);
              }
            }}
            onDeleteManualRegion={handleDeleteManualRegion}
          />
        </div>

        {/* Center Panel: Interactive Canvas Viewport */}
        <div
          className={`${
            mobileTab === 'canvas' ? 'flex' : 'hidden'
          } lg:flex flex-col min-h-0 flex-1`}
        >
          <CanvasWorkspace
            originalCanvas={originalCanvasRef.current}
            renderedCanvas={renderedCanvasRef.current}
            renderVersion={renderVersion}
            imageName={imageName}
            imageWidth={imageSize.width}
            imageHeight={imageSize.height}
            regions={visibleRegions}
            edits={edits}
            selectedRegionId={selectedRegionId}
            isManualDrawMode={isManualDrawMode}
            ocrProgress={ocrProgress}
            showMaskOverlay={showMaskOverlay}
            canUndo={canUndo}
            canRedo={canRedo}
            hasAnyEdits={editedCount > 0}
            isLoadingSample={isLoadingSample}
            onUploadFile={(f) => void handleUploadFile(f)}
            onLoadGpsSample={() => void handleLoadGpsSample()}
            onSelectRegion={handleSelectRegion}
            onCreateManualRegion={(b) => void handleCreateManualRegion(b)}
            onUpdateRegionBox={handleUpdateRegionBox}
            onToggleManualDraw={() => setIsManualDrawMode((v) => !v)}
            onRunOcr={() => {
              if (originalCanvasRef.current) {
                void executeOcr(originalCanvasRef.current);
              }
            }}
            onCancelOcr={() => void handleCancelOcr()}
            onToggleMaskOverlay={() => setShowMaskOverlay((v) => !v)}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onResetImage={handleResetEntireImage}
          />
        </div>

        {/* Right Panel: Text Replacement & Original Style Inspector */}
        <div
          className={`${
            mobileTab === 'inspector' ? 'flex' : 'hidden'
          } lg:flex flex-col min-h-0 flex-1 lg:flex-none`}
        >
          <RightInspectorPanel
            region={selectedRegion}
            edit={selectedRegion ? edits[selectedRegion.id] : undefined}
            diagnostic={selectedRegion ? diagnostics[selectedRegion.id] : undefined}
            onChangeReplacement={handleChangeReplacement}
            onToggleRemoveOnly={handleToggleRemoveOnly}
            onCorrectOriginalText={handleCorrectOriginalText}
            onUpdateStyleOverride={handleUpdateStyleOverride}
            onUpdatePositionOffset={handleUpdatePositionOffset}
            onUpdateRemovalSettings={handleUpdateRemovalSettings}
            onRestoreOriginalStyle={handleRestoreOriginalStyle}
            onResetSelectedRegion={handleResetSelectedRegion}
          />
        </div>
      </main>

      {/* Mobile Compact Workspace Tab Bar (< 1024px) */}
      <nav
        aria-label="Workspace panels"
        className="lg:hidden h-12 bg-[#0B1224] border-t border-slate-800 grid grid-cols-3 shrink-0"
      >
        <button
          type="button"
          onClick={() => setMobileTab('regions')}
          className={`flex items-center justify-center gap-1.5 text-xs font-medium transition-colors ${
            mobileTab === 'regions' ? 'text-[#2DD4BF]' : 'text-slate-400'
          }`}
        >
          <Type className="w-3.5 h-3.5" />
          <span>Regions ({visibleRegions.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('canvas')}
          className={`flex items-center justify-center gap-1.5 text-xs font-medium transition-colors ${
            mobileTab === 'canvas' ? 'text-[#2DD4BF]' : 'text-slate-400'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Canvas</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('inspector')}
          className={`flex items-center justify-center gap-1.5 text-xs font-medium transition-colors ${
            mobileTab === 'inspector' ? 'text-[#2DD4BF]' : 'text-slate-400'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Replace</span>
        </button>
      </nav>

      {/* Quiet Desktop Footer */}
      <footer className="hidden lg:flex h-8 px-5 bg-[#070B16] border-t border-slate-800/70 items-center justify-between text-[11px] text-slate-500 shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-slate-400 font-medium">EditTxt AI</span>
          <span aria-hidden="true">·</span>
          <span>Free & open-source local browser image text editor</span>
        </div>
        <div className="flex items-center gap-3">
          <span>Zero uploads · 100% client-side processing</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => setInfoModal({ open: true, tab: 'opensource' })}
            className="text-slate-400 hover:text-slate-200 transition-colors"
          >
            Licenses & Limitations
          </button>
        </div>
      </footer>

      {/* Modals */}
      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        imageName={imageName}
        imageWidth={imageSize.width}
        imageHeight={imageSize.height}
        editedCount={editedCount}
        buildCleanExportCanvas={buildCleanExportCanvas}
      />

      <InfoModal
        open={infoModal.open}
        tab={infoModal.tab}
        onChangeTab={(tab) => setInfoModal((prev) => ({ ...prev, tab }))}
        onClose={() => setInfoModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}

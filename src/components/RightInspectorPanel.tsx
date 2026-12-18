import { useState } from 'react';
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  ChevronDown,
  ChevronRight,
  Eraser,
  Pencil,
  RotateCcw,
  SlidersHorizontal,
  Undo,
} from 'lucide-react';
import {
  FitDiagnostic,
  InpaintMethod,
  OPEN_SOURCE_FONTS,
  RegionEdit,
  TextAlignment,
  TextRegion,
  TextStyle,
  resolveRegionStyle,
} from '../types/editor';
import { isEditActive } from '../engine/renderer';

interface RightInspectorPanelProps {
  region: TextRegion | null;
  edit: RegionEdit | undefined;
  diagnostic: FitDiagnostic | undefined;
  onChangeReplacement: (regionId: string, text: string) => void;
  onToggleRemoveOnly: (regionId: string, removeOnly: boolean) => void;
  onCorrectOriginalText: (regionId: string, corrected: string) => void;
  onUpdateStyleOverride: (regionId: string, patch: Partial<TextStyle>) => void;
  onUpdatePositionOffset: (regionId: string, offsetX: number, offsetY: number) => void;
  onUpdateRemovalSettings: (
    regionId: string,
    patch: { inpaintMethod?: InpaintMethod; maskExpansion?: number; inpaintRadius?: number }
  ) => void;
  onRestoreOriginalStyle: (regionId: string) => void;
  onResetSelectedRegion: (regionId: string) => void;
}

export function RightInspectorPanel({
  region,
  edit,
  diagnostic,
  onChangeReplacement,
  onToggleRemoveOnly,
  onCorrectOriginalText,
  onUpdateStyleOverride,
  onUpdatePositionOffset,
  onUpdateRemovalSettings,
  onRestoreOriginalStyle,
  onResetSelectedRegion,
}: RightInspectorPanelProps) {
  const [editingOcr, setEditingOcr] = useState(false);
  const [ocrDraft, setOcrDraft] = useState('');
  const [openFormatting, setOpenFormatting] = useState(false);
  const [openTransform, setOpenTransform] = useState(false);
  const [openRemoval, setOpenRemoval] = useState(false);

  if (!region) {
    return (
      <aside className="flex flex-col h-full bg-[#0E1629] border-l border-slate-800/80 p-5">
        <h2 className="text-sm font-semibold text-slate-100 tracking-tight mb-4">
          Text Replacement
        </h2>
        <div className="flex-1 flex flex-col items-center justify-center text-center px-3 space-y-3">
          <SlidersHorizontal className="w-7 h-7 text-slate-600" />
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-300">Select a text region</p>
            <p className="text-xs text-slate-500 leading-relaxed">
              Click any detected text box on the canvas or in the left list to remove the original text and replace it while preserving its style.
            </p>
          </div>
        </div>
      </aside>
    );
  }

  const style = resolveRegionStyle(region, edit);
  const currentReplacement = edit ? edit.replacementText : region.correctedOriginalText;
  const removeOnly = edit?.removeOnly ?? false;
  const hasStyleOverrides =
    Boolean(edit?.styleOverrides && Object.keys(edit.styleOverrides).length > 0) ||
    (edit?.offsetX ?? 0) !== 0 ||
    (edit?.offsetY ?? 0) !== 0;
  const activeEdit = isEditActive(region, edit);

  const matchedFontName =
    OPEN_SOURCE_FONTS.find((f) => f.cssFamily === region.originalStyle.fontFamily)?.name ||
    region.originalStyle.fontFamily.replace(/["']/g, '').split(',')[0];

  const weightLabel = (w: number) => {
    if (w >= 700) return 'Bold';
    if (w >= 600) return 'SemiBold';
    if (w >= 500) return 'Medium';
    return 'Regular';
  };

  return (
    <aside className="flex flex-col h-full bg-[#0E1629] border-l border-slate-800/80 overflow-y-auto">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
        <h2 className="text-sm font-semibold text-slate-100 tracking-tight">
          Replace Text
        </h2>
        {activeEdit && (
          <button
            type="button"
            onClick={() => onResetSelectedRegion(region.id)}
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white transition-colors"
            title="Restore this text region to untouched original"
          >
            <Undo className="w-3.5 h-3.5" />
            <span>Reset Region</span>
          </button>
        )}
      </div>

      <div className="p-4 space-y-5">
        {/* 1. Original OCR Text (with manual correction) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-slate-400">
              Original Detected Text
            </label>
            {!editingOcr ? (
              <button
                type="button"
                onClick={() => {
                  setOcrDraft(region.correctedOriginalText);
                  setEditingOcr(true);
                }}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-[#2DD4BF] transition-colors"
              >
                <Pencil className="w-3 h-3" />
                <span>Fix OCR</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onCorrectOriginalText(region.id, ocrDraft.trim() || region.originalText);
                  setEditingOcr(false);
                }}
                className="inline-flex items-center gap-1 text-[11px] text-[#2DD4BF] font-medium"
              >
                <Check className="w-3 h-3" />
                <span>Save OCR</span>
              </button>
            )}
          </div>

          {editingOcr ? (
            <input
              type="text"
              value={ocrDraft}
              onChange={(e) => setOcrDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  onCorrectOriginalText(region.id, ocrDraft.trim() || region.originalText);
                  setEditingOcr(false);
                }
              }}
              className="w-full px-3 py-2 text-xs bg-[#080D1A] border border-[#14B8A6] rounded-lg text-slate-100 focus:outline-none"
              autoFocus
            />
          ) : (
            <p className="px-3 py-2 text-xs bg-[#080D1A]/80 border border-slate-800/80 rounded-lg text-slate-300 break-words">
              {region.correctedOriginalText || '(No text recognized — enter replacement below)'}
            </p>
          )}
        </div>

        {/* 2. Replacement Text Input (Single object per region, live non-destructive preview) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="replacement-text-input"
              className="text-xs font-semibold text-slate-100"
            >
              Replacement Text
            </label>
            <button
              type="button"
              onClick={() => onToggleRemoveOnly(region.id, !removeOnly)}
              className={`inline-flex items-center gap-1 text-[11px] font-medium transition-colors ${
                removeOnly ? 'text-[#2DD4BF]' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Eraser className="w-3 h-3" />
              <span>{removeOnly ? 'Erase Only Active' : 'Remove Text Only'}</span>
            </button>
          </div>

          <textarea
            id="replacement-text-input"
            rows={3}
            disabled={removeOnly}
            value={currentReplacement}
            onChange={(e) => onChangeReplacement(region.id, e.target.value)}
            placeholder="Type replacement text..."
            className="w-full px-3 py-2.5 text-sm bg-[#080D1A] border border-slate-700/90 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus:border-[#7C5CFF] focus:ring-1 focus:ring-[#7C5CFF] resize-y disabled:opacity-45"
          />

          <p className="text-[11px] text-slate-400 leading-relaxed">
            Original letters are masked and removed before your new text is rendered onto the reconstructed background.
          </p>

          {/* Intelligent Fitting Warning / Auto-scale Notice */}
          {diagnostic?.message && !removeOnly && (
            <div
              className={`p-2.5 rounded-lg border text-[11px] leading-relaxed flex items-start gap-2 ${
                diagnostic.overflows
                  ? 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                  : 'bg-[#14B8A6]/10 border-[#14B8A6]/30 text-teal-200'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{diagnostic.message}</span>
            </div>
          )}
        </div>

        {/* 3. Auto-Analyzed Original Style Summary */}
        <div className="pt-4 border-t border-slate-800/80 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-200">
              Original Style Match
            </h3>
            {hasStyleOverrides ? (
              <button
                type="button"
                onClick={() => onRestoreOriginalStyle(region.id)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2DD4BF] hover:text-teal-300 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restore Original Style</span>
              </button>
            ) : (
              <span className="text-[11px] text-[#2DD4BF]">Auto-preserved</span>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
            <div>
              <dt className="text-[11px] text-slate-500">Matched Font</dt>
              <dd className="text-slate-200 font-medium truncate" title={matchedFontName}>
                {matchedFontName}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-500">Size & Weight</dt>
              <dd className="text-slate-200 font-mono tabular-nums">
                {region.originalStyle.fontSize}px · {weightLabel(region.originalStyle.fontWeight)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-500">Ink Color</dt>
              <dd className="flex items-center gap-1.5 text-slate-200 font-mono tabular-nums">
                <span
                  className="w-3 h-3 rounded-xs border border-slate-600 inline-block shrink-0"
                  style={{ backgroundColor: region.originalStyle.color }}
                />
                <span>{region.originalStyle.color}</span>
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-500">Alignment & Shadow</dt>
              <dd className="text-slate-200 capitalize">
                {region.originalStyle.align} · {region.originalStyle.shadow.enabled ? 'Shadow' : 'Flat'}
              </dd>
            </div>
          </dl>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            Flattened images do not embed font files. EditTxt AI estimates the closest open-source visual match from pixel metrics.
          </p>
        </div>

        {/* 4. Optional Typography & Formatting Controls */}
        <div className="pt-3 border-t border-slate-800/80">
          <button
            type="button"
            onClick={() => setOpenFormatting((v) => !v)}
            className="w-full flex items-center justify-between py-1 text-xs font-semibold text-slate-200 hover:text-white"
          >
            <span>Optional Formatting</span>
            {openFormatting ? (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {openFormatting && (
            <div className="mt-3 space-y-3.5">
              {/* Font Family */}
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Open-Source Font Family</label>
                <select
                  value={style.fontFamily}
                  onChange={(e) =>
                    onUpdateStyleOverride(region.id, { fontFamily: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-[#080D1A] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-[#7C5CFF]"
                >
                  {OPEN_SOURCE_FONTS.map((f) => (
                    <option key={f.name} value={f.cssFamily}>
                      {f.name} ({f.category})
                    </option>
                  ))}
                </select>
              </div>

              {/* Font Size & Color */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Font Size</span>
                    <span className="font-mono tabular-nums text-slate-200">{style.fontSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={Math.max(96, Math.round(region.originalStyle.fontSize * 2.5))}
                    step={0.5}
                    value={style.fontSize}
                    onChange={(e) =>
                      onUpdateStyleOverride(region.id, { fontSize: parseFloat(e.target.value) })
                    }
                    className="w-full accent-[#7C5CFF]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400 block">Text Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={style.color}
                      onChange={(e) =>
                        onUpdateStyleOverride(region.id, { color: e.target.value.toUpperCase() })
                      }
                      className="w-8 h-7 rounded bg-transparent border border-slate-700 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={style.color}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (/^#[0-9A-Fa-f]{0,6}$/.test(val)) {
                          onUpdateStyleOverride(region.id, { color: val.toUpperCase() });
                        }
                      }}
                      className="w-full px-2 py-1 text-xs font-mono bg-[#080D1A] border border-slate-700 rounded text-slate-200"
                    />
                  </div>
                </div>
              </div>

              {/* Weight & Alignment */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400 block">Weight</label>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => onUpdateStyleOverride(region.id, { fontWeight: 400 })}
                      className={`py-1.5 text-xs rounded border transition-colors ${
                        style.fontWeight < 600
                          ? 'bg-[#7C5CFF] border-[#7C5CFF] text-white'
                          : 'bg-[#080D1A] border-slate-800 text-slate-300 hover:bg-[#131E38]'
                      }`}
                    >
                      Regular
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateStyleOverride(region.id, { fontWeight: 700 })}
                      className={`py-1.5 text-xs font-semibold rounded border transition-colors ${
                        style.fontWeight >= 600
                          ? 'bg-[#7C5CFF] border-[#7C5CFF] text-white'
                          : 'bg-[#080D1A] border-slate-800 text-slate-300 hover:bg-[#131E38]'
                      }`}
                    >
                      Bold
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400 block">Alignment</label>
                  <div className="grid grid-cols-3 gap-1">
                    {(['left', 'center', 'right'] as TextAlignment[]).map((al) => (
                      <button
                        key={al}
                        type="button"
                        onClick={() => onUpdateStyleOverride(region.id, { align: al })}
                        className={`py-1.5 flex items-center justify-center rounded border transition-colors ${
                          style.align === al
                            ? 'bg-[#7C5CFF] border-[#7C5CFF] text-white'
                            : 'bg-[#080D1A] border-slate-800 text-slate-300 hover:bg-[#131E38]'
                        }`}
                        title={`Align ${al}`}
                      >
                        {al === 'left' && <AlignLeft className="w-3.5 h-3.5" />}
                        {al === 'center' && <AlignCenter className="w-3.5 h-3.5" />}
                        {al === 'right' && <AlignRight className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Letter Spacing & Line Height */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Letter Spacing</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {style.letterSpacing.toFixed(1)}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-2}
                    max={8}
                    step={0.2}
                    value={style.letterSpacing}
                    onChange={(e) =>
                      onUpdateStyleOverride(region.id, { letterSpacing: parseFloat(e.target.value) })
                    }
                    className="w-full accent-[#7C5CFF]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Line Spacing</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {style.lineHeight.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.9}
                    max={2.0}
                    step={0.05}
                    value={style.lineHeight}
                    onChange={(e) =>
                      onUpdateStyleOverride(region.id, { lineHeight: parseFloat(e.target.value) })
                    }
                    className="w-full accent-[#7C5CFF]"
                  />
                </div>
              </div>

              {/* Opacity & Shadow */}
              <div className="grid grid-cols-2 gap-3 items-center">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Opacity</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {Math.round(style.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={1}
                    step={0.05}
                    value={style.opacity}
                    onChange={(e) =>
                      onUpdateStyleOverride(region.id, { opacity: parseFloat(e.target.value) })
                    }
                    className="w-full accent-[#7C5CFF]"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-3">
                  <input
                    type="checkbox"
                    checked={style.shadow.enabled}
                    onChange={(e) =>
                      onUpdateStyleOverride(region.id, {
                        shadow: { ...style.shadow, enabled: e.target.checked },
                      })
                    }
                    className="accent-[#14B8A6] rounded"
                  />
                  <span>Drop Shadow</span>
                </label>
              </div>
            </div>
          )}
        </div>

        {/* 5. Position & Rotation Controls */}
        <div className="pt-3 border-t border-slate-800/80">
          <button
            type="button"
            onClick={() => setOpenTransform((v) => !v)}
            className="w-full flex items-center justify-between py-1 text-xs font-semibold text-slate-200 hover:text-white"
          >
            <span>Position & Rotation</span>
            {openTransform ? (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {openTransform && (
            <div className="mt-3 space-y-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Rotation</span>
                  <span className="font-mono tabular-nums text-slate-200">{style.rotation}°</span>
                </div>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={0.5}
                  value={style.rotation}
                  onChange={(e) =>
                    onUpdateStyleOverride(region.id, { rotation: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[#7C5CFF]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Offset X</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {edit?.offsetX ?? 0}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-40}
                    max={40}
                    step={1}
                    value={edit?.offsetX ?? 0}
                    onChange={(e) =>
                      onUpdatePositionOffset(region.id, parseInt(e.target.value, 10), edit?.offsetY ?? 0)
                    }
                    className="w-full accent-[#14B8A6]"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Offset Y</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {edit?.offsetY ?? 0}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-40}
                    max={40}
                    step={1}
                    value={edit?.offsetY ?? 0}
                    onChange={(e) =>
                      onUpdatePositionOffset(region.id, edit?.offsetX ?? 0, parseInt(e.target.value, 10))
                    }
                    className="w-full accent-[#14B8A6]"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 6. Background Reconstruction & Masking Settings */}
        <div className="pt-3 border-t border-slate-800/80">
          <button
            type="button"
            onClick={() => setOpenRemoval((v) => !v)}
            className="w-full flex items-center justify-between py-1 text-xs font-semibold text-slate-200 hover:text-white"
          >
            <span>Background Reconstruction</span>
            {openRemoval ? (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {openRemoval && (
            <div className="mt-3 space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400">Inpainting Algorithm</label>
                <select
                  value={edit?.inpaintMethod ?? 'telea'}
                  onChange={(e) =>
                    onUpdateRemovalSettings(region.id, {
                      inpaintMethod: e.target.value as InpaintMethod,
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-[#080D1A] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-[#14B8A6]"
                >
                  <option value="telea">Telea Fast Marching (Best general)</option>
                  <option value="navier-stokes">Navier-Stokes Diffusion (Edges & photos)</option>
                  <option value="gradient">Smooth Gradient Plane (UI panels & cards)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Stroke Mask</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      +{edit?.maskExpansion ?? 2}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={5}
                    step={1}
                    value={edit?.maskExpansion ?? 2}
                    onChange={(e) =>
                      onUpdateRemovalSettings(region.id, {
                        maskExpansion: parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full accent-[#14B8A6]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Patch Radius</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {edit?.inpaintRadius ?? 5}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={9}
                    step={1}
                    value={edit?.inpaintRadius ?? 5}
                    onChange={(e) =>
                      onUpdateRemovalSettings(region.id, {
                        inpaintRadius: parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full accent-[#14B8A6]"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

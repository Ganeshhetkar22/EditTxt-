import { useMemo, useState } from 'react';
import {
  Crosshair,
  RefreshCw,
  Search,
  Trash2,
  Type,
} from 'lucide-react';
import { RegionEdit, RegionGranularity, TextRegion } from '../types/editor';
import { isEditActive } from '../engine/renderer';

interface LeftRegionPanelProps {
  hasImage: boolean;
  regions: TextRegion[];
  edits: Record<string, RegionEdit>;
  selectedRegionId: string | null;
  granularity: RegionGranularity;
  isManualDrawMode: boolean;
  isOcrRunning: boolean;
  onSelectRegion: (id: string) => void;
  onChangeGranularity: (mode: RegionGranularity) => void;
  onToggleManualDraw: () => void;
  onRerunOcr: () => void;
  onDeleteManualRegion: (id: string) => void;
}

export function LeftRegionPanel({
  hasImage,
  regions,
  edits,
  selectedRegionId,
  granularity,
  isManualDrawMode,
  isOcrRunning,
  onSelectRegion,
  onChangeGranularity,
  onToggleManualDraw,
  onRerunOcr,
  onDeleteManualRegion,
}: LeftRegionPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredRegions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return regions;
    return regions.filter((r) => {
      const edit = edits[r.id];
      return (
        r.correctedOriginalText.toLowerCase().includes(q) ||
        r.originalText.toLowerCase().includes(q) ||
        (edit?.replacementText || '').toLowerCase().includes(q)
      );
    });
  }, [regions, edits, searchQuery]);

  const editedCount = useMemo(
    () => regions.filter((r) => isEditActive(r, edits[r.id])).length,
    [regions, edits]
  );

  return (
    <aside className="flex flex-col h-full bg-[#0E1629] border-r border-slate-800/80 select-none">
      {/* Header & Granularity Switch */}
      <div className="p-4 border-b border-slate-800/80 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100 tracking-tight">
            Detected Text
          </h2>
          {hasImage && (
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {regions.length} {granularity === 'line' ? 'lines' : 'words'}
              {editedCount > 0 ? ` · ${editedCount} edited` : ''}
            </span>
          )}
        </div>

        {/* Segmented Lines / Words selector */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#080D1A] rounded-lg border border-slate-800/80">
          <button
            type="button"
            disabled={!hasImage}
            onClick={() => onChangeGranularity('line')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              granularity === 'line'
                ? 'bg-[#1A2542] text-white'
                : 'text-slate-400 hover:text-slate-200 disabled:opacity-40'
            }`}
          >
            Text Lines
          </button>
          <button
            type="button"
            disabled={!hasImage}
            onClick={() => onChangeGranularity('word')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              granularity === 'word'
                ? 'bg-[#1A2542] text-white'
                : 'text-slate-400 hover:text-slate-200 disabled:opacity-40'
            }`}
          >
            Single Words
          </button>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            disabled={!hasImage || regions.length === 0}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter detected text..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#080D1A] border border-slate-800 rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-[#7C5CFF] disabled:opacity-40"
          />
        </div>
      </div>

      {/* Region List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
        {!hasImage ? (
          <div className="p-6 text-center space-y-2">
            <Type className="w-7 h-7 text-slate-600 mx-auto" />
            <p className="text-xs font-medium text-slate-300">No image loaded</p>
            <p className="text-xs text-slate-500 leading-relaxed">
              Upload a photo, screenshot, or GPS Map Camera image to scan text locally in your browser.
            </p>
          </div>
        ) : isOcrRunning ? (
          <div className="p-4 space-y-3">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="space-y-1.5 py-2 animate-pulse">
                <div className="h-3.5 bg-slate-800 rounded w-4/5" />
                <div className="h-2.5 bg-slate-800/70 rounded w-1/2" />
              </div>
            ))}
          </div>
        ) : filteredRegions.length === 0 ? (
          <div className="p-6 text-center space-y-2">
            <p className="text-xs font-medium text-slate-300">
              {regions.length === 0 ? 'No text detected yet' : 'No matching regions'}
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              {regions.length === 0
                ? 'Run Detect Text or draw a manual box directly over any text area on the canvas.'
                : 'Try clearing your search filter.'}
            </p>
          </div>
        ) : (
          filteredRegions.map((region) => {
            const edit = edits[region.id];
            const activeEdit = isEditActive(region, edit);
            const isSelected = region.id === selectedRegionId;
            const displayText = edit?.removeOnly
              ? '[Removed]'
              : edit?.replacementText ?? region.correctedOriginalText;

            return (
              <div
                key={region.id}
                onClick={() => onSelectRegion(region.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectRegion(region.id);
                  }
                }}
                className={`group px-4 py-3 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[#192340] text-white'
                    : 'hover:bg-[#131D36] text-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[13px] font-medium leading-snug break-words line-clamp-2">
                    {displayText || '(Empty region)'}
                  </p>
                  {region.source === 'manual' && (
                    <button
                      type="button"
                      title="Delete manual region"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteManualRegion(region.id);
                      }}
                      className="p-1 text-slate-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {activeEdit && !edit?.removeOnly && edit?.replacementText !== region.correctedOriginalText && (
                  <p className="mt-1 text-[11px] text-slate-400 line-through truncate">
                    {region.correctedOriginalText}
                  </p>
                )}

                <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
                  <span>
                    {region.source === 'manual'
                      ? 'Manual'
                      : `${region.confidence}% conf`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{Math.round(region.originalStyle.fontSize)}px</span>
                  {activeEdit && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#14B8A6] font-sans font-medium">
                        {edit?.removeOnly ? 'Removed' : 'Replaced'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Panel Tools */}
      <div className="p-3 border-t border-slate-800/80 space-y-2 bg-[#0B1224]">
        <button
          type="button"
          disabled={!hasImage || isOcrRunning}
          onClick={onToggleManualDraw}
          className={`w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
            isManualDrawMode
              ? 'bg-[#7C5CFF] border-[#7C5CFF] text-white'
              : 'bg-[#121C34] border-slate-700/80 text-slate-200 hover:bg-[#1A2746] disabled:opacity-40'
          }`}
        >
          <Crosshair className="w-3.5 h-3.5 shrink-0" />
          <span>{isManualDrawMode ? 'Drawing Region (Esc to exit)' : 'Manual Select Region'}</span>
        </button>

        <button
          type="button"
          disabled={!hasImage || isOcrRunning}
          onClick={onRerunOcr}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg bg-transparent border border-slate-800 text-slate-300 hover:text-white hover:bg-[#131E38] transition-colors disabled:opacity-40 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isOcrRunning ? 'animate-spin' : ''}`} />
          <span>Re-scan Text (OCR)</span>
        </button>
      </div>
    </aside>
  );
}

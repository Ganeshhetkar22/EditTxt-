import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  imageName: string;
  imageWidth: number;
  imageHeight: number;
  editedCount: number;
  buildCleanExportCanvas: () => HTMLCanvasElement | null;
}

type ExportFormat = 'png' | 'jpg' | 'jpeg';

export function ExportModal({
  open,
  onClose,
  imageName,
  imageWidth,
  imageHeight,
  editedCount,
  buildCleanExportCanvas,
}: ExportModalProps) {
  const [format, setFormat] = useState<ExportFormat>('png');
  const [quality, setQuality] = useState(0.95);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [estimatedSizeKb, setEstimatedSizeKb] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const canvas = buildCleanExportCanvas();
    if (!canvas) return;
    const mime = format === 'png' ? 'image/png' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(mime, format === 'png' ? undefined : quality);
    setPreviewUrl(dataUrl);

    // Approximate byte size from base64 payload
    const base64Len = dataUrl.length - (dataUrl.indexOf(',') + 1);
    setEstimatedSizeKb(Math.round((base64Len * 3) / 4 / 1024));
  }, [open, format, quality, buildCleanExportCanvas]);

  if (!open) return null;

  const baseName = imageName.replace(/\.[^.]+$/, '') || 'edited-image';
  const downloadFileName = `${baseName}_EditTxtAI.${format}`;

  const handleDownload = () => {
    const canvas = buildCleanExportCanvas();
    if (!canvas) return;
    const mime = format === 'png' ? 'image/png' : 'image/jpeg';
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = downloadFileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        onClose();
      },
      mime,
      format === 'png' ? undefined : quality
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#0E1629] border border-slate-700/80 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <h2 id="export-modal-title" className="text-base font-semibold text-white">
            Export Full-Resolution Image
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label="Close export dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Clean Export Preview (zero selection overlays or handles) */}
          <div className="rounded-lg bg-[#080D1A] border border-slate-800 p-3 flex items-center justify-center max-h-60 overflow-hidden">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Clean full-resolution export preview"
                className="max-h-52 w-auto object-contain rounded"
              />
            ) : (
              <div className="h-36 flex items-center justify-center text-xs text-slate-500">
                Preparing full-resolution canvas...
              </div>
            )}
          </div>

          {/* Exact Resolution Readout */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 font-mono tabular-nums">
            <span className="text-slate-200">{imageWidth} × {imageHeight} px</span>
            <span aria-hidden="true">·</span>
            <span>Native 1:1 resolution</span>
            <span aria-hidden="true">·</span>
            <span>{editedCount} edited {editedCount === 1 ? 'region' : 'regions'}</span>
            {estimatedSizeKb !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>~{estimatedSizeKb >= 1024 ? `${(estimatedSizeKb / 1024).toFixed(2)} MB` : `${estimatedSizeKb} KB`}</span>
              </>
            )}
          </div>

          {/* Format Selection */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-300 block">File Format</label>
            <div className="grid grid-cols-3 gap-2">
              {(['png', 'jpg', 'jpeg'] as ExportFormat[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`py-2 text-xs font-semibold uppercase rounded-lg border transition-colors ${
                    format === fmt
                      ? 'bg-[#7C5CFF] border-[#7C5CFF] text-white'
                      : 'bg-[#080D1A] border-slate-800 text-slate-300 hover:bg-[#14203B]'
                  }`}
                >
                  .{fmt}
                </button>
              ))}
            </div>
          </div>

          {/* Quality slider for JPG/JPEG */}
          {format !== 'png' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">JPEG Quality</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {Math.round(quality * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1}
                step={0.01}
                value={quality}
                onChange={(e) => setQuality(parseFloat(e.target.value))}
                className="w-full accent-[#14B8A6]"
              />
            </div>
          )}

          <div className="space-y-1 text-xs text-slate-500">
            <p>
              Output file: <span className="font-mono text-slate-300 break-all">{downloadFileName}</span>
            </p>
            <p>
              Exports the exact edited canvas at original dimensions with no selection outlines, no handles, and no extra margins.
            </p>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-[#0B1224] border-t border-slate-800 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#14B8A6] hover:bg-[#0D9488] text-slate-950 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Download .{format.toUpperCase()}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

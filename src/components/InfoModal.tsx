import { X } from 'lucide-react';

export type InfoModalTab = 'workflow' | 'opensource';

interface InfoModalProps {
  open: boolean;
  tab: InfoModalTab;
  onChangeTab: (tab: InfoModalTab) => void;
  onClose: () => void;
}

const LIBRARIES = [
  { name: 'Tesseract.js (v7)', role: 'Local WebAssembly OCR engine (dual-pass)', license: 'Apache-2.0' },
  { name: 'HTML5 Canvas & TypedArrays', role: 'Stroke masking, Telea FMM & Navier-Stokes inpainting', license: 'Web Standard' },
  { name: 'React 19 & TypeScript', role: 'Non-destructive editor state & UI workspace', license: 'MIT / Apache-2.0' },
  { name: 'Vite & Tailwind CSS', role: 'Zero-backend static bundle & responsive layout', license: 'MIT' },
  { name: 'Lucide Icons', role: 'Crisp studio workspace iconography', license: 'ISC' },
  { name: 'Open-Source Font Catalog', role: 'Noto Sans, Open Sans, DM Sans, Lato, Lora, JetBrains Mono & more', license: 'SIL OFL 1.1' },
];

const WORKFLOW_STEPS = [
  { step: '01. Upload Locally', detail: 'Images open directly in browser memory—nothing is uploaded to external servers.' },
  { step: '02. Dual-Pass OCR', detail: 'Tesseract.js scans both dark-on-light text and light-on-dark overlays (like GPS Map Camera panels).' },
  { step: '03. Pixel Style Analysis', detail: 'Extracts pure ink color, stroke weight, cap-height font size, baseline, drop shadow, and closest open-source font.' },
  { step: '04. Glyph Stroke Masking', detail: 'Creates a surgical mask around letter strokes and anti-aliased fringes without erasing panel borders or nearby text.' },
  { step: '05. Background Reconstruction', detail: 'Telea Fast Marching, Navier-Stokes diffusion, or smooth gradient plane synthesis rebuilds the clean background first.' },
  { step: '06. Non-Destructive Replacement', detail: 'Each edit renders from the untouched original image and updates one edit record per region—never layering duplicate text.' },
];

export function InfoModal({ open, tab, onChangeTab, onClose }: InfoModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-[#0E1629] border border-slate-700/80 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-[#080D1A] rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => onChangeTab('workflow')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                tab === 'workflow'
                  ? 'bg-[#1A2542] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              How It Works
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('opensource')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                tab === 'opensource'
                  ? 'bg-[#1A2542] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Open-Source Stack & Limitations
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label="Close information dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-sm text-slate-300">
          {tab === 'workflow' ? (
            <div className="space-y-4">
              <p className="text-xs text-slate-400 leading-relaxed">
                EditTxt AI never draws new text over old letters. Every edit starts from the immutable original image, removes original strokes, reconstructs the background, and then renders replacement typography.
              </p>
              <div className="grid sm:grid-cols-2 gap-3.5">
                {WORKFLOW_STEPS.map((item) => (
                  <div
                    key={item.step}
                    className="p-3.5 rounded-lg bg-[#080D1A] border border-slate-800/80 space-y-1"
                  >
                    <h3 className="text-xs font-semibold text-white">{item.step}</h3>
                    <p className="text-xs text-slate-400 leading-relaxed">{item.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <h3 className="text-xs font-semibold text-white mb-2.5">
                  100% Free & Open-Source Dependencies (Zero Paid APIs)
                </h3>
                <div className="border border-slate-800 rounded-lg overflow-hidden divide-y divide-slate-800/80">
                  {LIBRARIES.map((lib) => (
                    <div
                      key={lib.name}
                      className="px-3.5 py-2.5 bg-[#080D1A]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                    >
                      <div>
                        <span className="font-medium text-slate-100">{lib.name}</span>
                        <span className="text-slate-400 ml-2">{lib.role}</span>
                      </div>
                      <span className="font-mono text-[11px] text-[#2DD4BF] shrink-0">
                        {lib.license}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-white">
                  Honest Technical Limitations of Local Browser Processing
                </h3>
                <ul className="space-y-2 text-xs text-slate-400 leading-relaxed list-disc pl-4">
                  <li>
                    <strong className="text-slate-200">Exact Font Identification:</strong> Flattened PNG/JPG images do not store original font files or vector metadata. EditTxt AI estimates font size, weight, tracking, color, and closest open-source visual match, and gives you manual overrides whenever a proprietary typeface was used.
                  </li>
                  <li>
                    <strong className="text-slate-200">Complex Photographic Textures:</strong> Telea Fast Marching and Navier-Stokes PDE inpainting reconstruct solid panels, gradients, UI cards, sky, asphalt, and moderate backgrounds cleanly. Very large bold text covering intricate faces, foliage, or repeating brick patterns may show slight smoothing compared to heavy server-side diffusion models.
                  </li>
                  <li>
                    <strong className="text-slate-200">Highly Perspective-Warped or Stylized Text:</strong> Standard Tesseract.js OCR performs best on horizontal or moderately rotated text. For strongly skewed signs or artistic logos, use the Manual Select Region tool to draw a box and adjust rotation manually.
                  </li>
                  <li>
                    <strong className="text-slate-200">Offline Caching:</strong> After the first OCR scan downloads and caches the free Tesseract English language model in IndexedDB, OCR and all editing work offline.
                  </li>
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

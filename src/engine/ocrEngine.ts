import { createWorker, PSM, Worker } from 'tesseract.js';
import { BoundingBox, TextRegion, WordBox } from '../types/editor';
import { analyzeTextRegionStyle } from './styleAnalyzer';

interface RawLineDetection {
  text: string;
  confidence: number;
  bbox: BoundingBox;
  words: WordBox[];
  pass: 'standard' | 'inverted';
}

let activeWorker: Worker | null = null;
let cancelRequested = false;

export async function cancelActiveOcr(): Promise<void> {
  cancelRequested = true;
  if (activeWorker) {
    try {
      await activeWorker.terminate();
    } catch {
      // Worker may already be terminating
    }
    activeWorker = null;
  }
}

/**
 * Prepares a contrast-normalized grayscale canvas (optionally inverted for
 * white-on-dark panels such as GPS Map Camera overlays) at optimal OCR scale.
 */
function buildOcrPreprocessedCanvas(
  sourceCanvas: HTMLCanvasElement,
  invert: boolean
): { canvas: HTMLCanvasElement; scale: number } {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;

  // Optimal OCR resolution: upscale smaller images for crisp glyphs, cap huge photos for speed
  let scale = 1.0;
  if (srcW < 1000) scale = Math.min(2.0, 1400 / Math.max(1, srcW));
  else if (srcW < 1500) scale = 1.35;
  else if (srcW > 2400) scale = 2000 / srcW;

  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  if (!invert) {
    // Pass 1: Standard contrast-boosted grayscale for dark text on light backgrounds
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const norm = lum / 255;
      const boosted =
        norm < 0.5
          ? 0.5 * Math.pow(2 * norm, 1.22)
          : 1 - 0.5 * Math.pow(2 * (1 - norm), 1.22);
      const v = Math.max(0, Math.min(255, Math.round(boosted * 255)));
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
  } else {
    // Pass 2: Fast O(N) integral-image local background subtraction targeting light text on dark/translucent panels
    // Turns white/light text on dark overlays into pure black-on-white while suppressing bright skies & photo clutter
    const lumBuf = new Float32Array(w * h);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      lumBuf[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }

    const stride = w + 1;
    const integral = new Float64Array(stride * (h + 1));
    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      const rowOff = (y + 1) * stride;
      const prevOff = y * stride;
      const lumOff = y * w;
      for (let x = 0; x < w; x++) {
        rowSum += lumBuf[lumOff + x];
        integral[rowOff + x + 1] = integral[prevOff + x + 1] + rowSum;
      }
    }

    // Window radius large enough to span bold 45px headline strokes cleanly
    const rad = Math.max(24, Math.min(48, Math.round(Math.min(w, h) * 0.032)));

    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - rad);
      const y1 = Math.min(h - 1, y + rad);
      const r0 = y0 * stride;
      const r1 = (y1 + 1) * stride;
      const lumRow = y * w;

      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - rad);
        const x1 = Math.min(w - 1, x + rad);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum =
          integral[r1 + x1 + 1] -
          integral[r0 + x1 + 1] -
          integral[r1 + x0] +
          integral[r0 + x0];
        const localMean = sum / area;
        const pix = lumBuf[lumRow + x];

        // Positive delta = pixel brighter than its local neighborhood (light-on-dark ink)
        const delta = pix - localMean;
        // Map strong positive delta (delta >= 26) smoothly to black ink (0), background to pure white (255)
        let outVal = 255;
        if (delta > 16 && localMean < 185) {
          outVal = Math.max(0, Math.min(255, Math.round(255 - (delta - 14) * 4.2)));
        }

        const idx = (lumRow + x) * 4;
        d[idx] = outVal;
        d[idx + 1] = outVal;
        d[idx + 2] = outVal;
        d[idx + 3] = 255;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return { canvas: out, scale };
}

function boxIoU(a: BoundingBox, b: BoundingBox): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.width, b.x + b.width);
  const y1 = Math.min(a.y + a.height, b.y + b.height);
  if (x1 <= x0 || y1 <= y0) return 0;
  const inter = (x1 - x0) * (y1 - y0);
  const areaA = Math.max(1, a.width * a.height);
  const areaB = Math.max(1, b.width * b.height);
  return inter / Math.max(1, areaA + areaB - inter);
}

function boxOverlapRatio(a: BoundingBox, b: BoundingBox): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.width, b.x + b.width);
  const y1 = Math.min(a.y + a.height, b.y + b.height);
  if (x1 <= x0 || y1 <= y0) return 0;
  const inter = (x1 - x0) * (y1 - y0);
  const minArea = Math.max(1, Math.min(a.width * a.height, b.width * b.height));
  return inter / minArea;
}

function cleanOcrText(raw: string): string {
  return raw
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isLikelyGarbage(text: string, confidence: number, bbox: BoundingBox): boolean {
  if (!text) return true;
  if (bbox.width < 8 || bbox.height < 7) return true;
  const alnumCount = (text.match(/[A-Za-z0-9]/g) || []).length;
  if (alnumCount === 0) return true;

  // Count suspicious noise symbols vs valid punctuation (.,:°+-/()&)
  const validChars = (text.match(/[A-Za-z0-9\s.,:°+\-/()&'#@%]/g) || []).length;
  const validRatio = validChars / Math.max(1, text.length);
  if (validRatio < 0.72) return true;

  const alnumRatio = alnumCount / Math.max(1, text.replace(/\s+/g, '').length);

  if (confidence < 52) return true;
  if (text.length <= 2 && (confidence < 84 || alnumRatio < 1)) return true;
  if (text.length <= 4 && (confidence < 68 || alnumRatio < 0.75)) return true;
  if (text.length <= 7 && confidence < 58 && alnumRatio < 0.7) return true;

  // Reject extreme sliver boxes that are photo lines misread as text
  const aspect = bbox.width / Math.max(1, bbox.height);
  if (aspect > 42 || aspect < 0.18) return true;
  return false;
}

/**
 * Normalizes a line's bounding box against vertical outlier word spikes
 * (e.g., an adjacent icon or vertical line merged into one word box).
 */
function sanitizeLineBoxFromWords(fallback: BoundingBox, words: WordBox[]): BoundingBox {
  if (words.length < 2) return fallback;
  const heights = words.map((w) => w.bbox.height).sort((a, b) => a - b);
  const medH = heights[Math.floor(heights.length / 2)];
  const normalWords = words.filter((w) => w.bbox.height <= medH * 1.65);
  if (normalWords.length === 0) return fallback;

  const x0 = Math.min(...words.map((w) => w.bbox.x));
  const x1 = Math.max(...words.map((w) => w.bbox.x + w.bbox.width));
  const y0 = Math.min(...normalWords.map((w) => w.bbox.y));
  const y1 = Math.max(...normalWords.map((w) => w.bbox.y + w.bbox.height));

  return {
    x: x0,
    y: y0,
    width: Math.max(1, x1 - x0),
    height: Math.max(1, y1 - y0),
  };
}

function extractLinesFromTesseractPage(
  page: any,
  scale: number,
  imgW: number,
  imgH: number,
  pass: 'standard' | 'inverted'
): RawLineDetection[] {
  const results: RawLineDetection[] = [];
  const blocks = page?.blocks || [];

  for (const block of blocks) {
    const paragraphs = block?.paragraphs || [];
    for (const para of paragraphs) {
      const lines = para?.lines || [];
      for (const line of lines) {
        const text = cleanOcrText(line.text || '');
        const b = line.bbox;
        if (!b) continue;

        const x0 = Math.max(0, Math.floor(b.x0 / scale));
        const y0 = Math.max(0, Math.floor(b.y0 / scale));
        const x1 = Math.min(imgW, Math.ceil(b.x1 / scale));
        const y1 = Math.min(imgH, Math.ceil(b.y1 / scale));
        const bbox: BoundingBox = {
          x: x0,
          y: y0,
          width: Math.max(1, x1 - x0),
          height: Math.max(1, y1 - y0),
        };

        const confidence = typeof line.confidence === 'number' ? line.confidence : 0;

        const words: WordBox[] = [];
        const rawWords = line.words || [];
        for (let wi = 0; wi < rawWords.length; wi++) {
          const w = rawWords[wi];
          const wt = cleanOcrText(w.text || '');
          if (!wt || !w.bbox) continue;
          const wx0 = Math.max(0, Math.floor(w.bbox.x0 / scale));
          const wy0 = Math.max(0, Math.floor(w.bbox.y0 / scale));
          const wx1 = Math.min(imgW, Math.ceil(w.bbox.x1 / scale));
          const wy1 = Math.min(imgH, Math.ceil(w.bbox.y1 / scale));
          const wbox: BoundingBox = {
            x: wx0,
            y: wy0,
            width: Math.max(1, wx1 - wx0),
            height: Math.max(1, wy1 - wy0),
          };
          if (wbox.width >= 3 && wbox.height >= 5) {
            words.push({
              id: `w-${pass}-${results.length}-${wi}-${wx0}-${wy0}`,
              text: wt,
              bbox: wbox,
              confidence: Math.round(w.confidence || confidence),
            });
          }
        }

        // Split wide single lines that actually span two far-apart columns (e.g., Title left + Badge right on GPS panel)
        if (words.length >= 2) {
          const segments: WordBox[][] = [[words[0]]];
          const avgHeight =
            words.reduce((acc, w) => acc + w.bbox.height, 0) / Math.max(1, words.length);
          const colGapThreshold = Math.max(avgHeight * 2.4, 38);

          for (let i = 1; i < words.length; i++) {
            const prev = words[i - 1];
            const curr = words[i];
            const horizGap = curr.bbox.x - (prev.bbox.x + prev.bbox.width);
            if (horizGap > colGapThreshold) {
              segments.push([curr]);
            } else {
              segments[segments.length - 1].push(curr);
            }
          }

          if (segments.length > 1) {
            for (const seg of segments) {
              const segText = seg.map((w) => w.text).join(' ').trim();
              const sx0 = Math.min(...seg.map((w) => w.bbox.x));
              const sy0 = Math.min(...seg.map((w) => w.bbox.y));
              const sx1 = Math.max(...seg.map((w) => w.bbox.x + w.bbox.width));
              const sy1 = Math.max(...seg.map((w) => w.bbox.y + w.bbox.height));
              const segConf =
                seg.reduce((a, w) => a + w.confidence, 0) / Math.max(1, seg.length);
              const segBox = sanitizeLineBoxFromWords(
                {
                  x: sx0,
                  y: sy0,
                  width: Math.max(1, sx1 - sx0),
                  height: Math.max(1, sy1 - sy0),
                },
                seg
              );
              if (!isLikelyGarbage(segText, segConf, segBox)) {
                results.push({
                  text: segText,
                  confidence: segConf,
                  bbox: segBox,
                  words: seg,
                  pass,
                });
              }
            }
            continue;
          }
        }

        const cleanBox = sanitizeLineBoxFromWords(bbox, words);
        if (!isLikelyGarbage(text, confidence, cleanBox)) {
          results.push({
            text,
            confidence,
            bbox: cleanBox,
            words,
            pass,
          });
        }
      }
    }
  }

  return results;
}

/**
 * Merges standard and inverted OCR passes using overlap/confidence scoring so both
 * dark-on-light text and light-on-dark panels (such as GPS Map Camera) are detected cleanly.
 */
function mergeDualPassDetections(
  standard: RawLineDetection[],
  inverted: RawLineDetection[]
): RawLineDetection[] {
  const all = [...standard, ...inverted];
  // Score candidates by confidence weighted with legible alphanumeric density
  const scoreOf = (d: RawLineDetection) => {
    const alnum = (d.text.match(/[A-Za-z0-9]/g) || []).length;
    const ratio = alnum / Math.max(1, d.text.length);
    return d.confidence * (0.65 + 0.35 * ratio) + Math.min(12, d.text.length * 0.25);
  };

  all.sort((a, b) => scoreOf(b) - scoreOf(a));

  const kept: RawLineDetection[] = [];
  for (const cand of all) {
    const dup = kept.some(
      (k) => boxIoU(k.bbox, cand.bbox) > 0.35 || boxOverlapRatio(k.bbox, cand.bbox) > 0.58
    );
    if (!dup) {
      kept.push(cand);
    }
  }

  // Sort reading order: top-to-bottom, then left-to-right
  kept.sort((a, b) => {
    const dy = a.bbox.y - b.bbox.y;
    if (Math.abs(dy) > Math.min(a.bbox.height, b.bbox.height) * 0.6) {
      return dy;
    }
    return a.bbox.x - b.bbox.x;
  });

  return kept;
}

export interface OcrRunResult {
  lineRegions: TextRegion[];
  wordRegions: TextRegion[];
}

/**
 * Runs genuine browser-based Tesseract.js dual-pass OCR on the full image
 * and computes pixel-accurate original style estimates for every detected region.
 */
export async function runFullImageOcr(
  originalCanvas: HTMLCanvasElement,
  onProgress: (stage: string, progress: number) => void
): Promise<OcrRunResult> {
  await cancelActiveOcr();
  cancelRequested = false;

  onProgress('Initializing Tesseract.js OCR engine', 4);

  let currentPhaseOffset = 8;
  let currentPhaseSpan = 42;

  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (cancelRequested) return;
      if (m.status === 'loading tesseract core') {
        onProgress('Loading WebAssembly OCR core', 6);
      } else if (m.status === 'loading language traineddata') {
        onProgress('Loading English OCR language model (cached locally)', 10);
      } else if (m.status === 'recognizing text') {
        const pct = Math.round(currentPhaseOffset + (m.progress || 0) * currentPhaseSpan);
        onProgress(
          currentPhaseOffset < 40
            ? 'Scanning image text (standard contrast pass)'
            : 'Scanning light-on-dark overlays (inverted pass)',
          Math.min(92, pct)
        );
      }
    },
  });

  if (cancelRequested) {
    await worker.terminate();
    throw new Error('OCR cancelled');
  }

  activeWorker = worker;

  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      preserve_interword_spaces: '1',
      user_defined_dpi: '300',
    });

    // Pass 1: Standard contrast grayscale
    currentPhaseOffset = 14;
    currentPhaseSpan = 38;
    const stdPrep = buildOcrPreprocessedCanvas(originalCanvas, false);
    const stdRes = await worker.recognize(stdPrep.canvas, {}, { blocks: true, text: true });
    if (cancelRequested) throw new Error('OCR cancelled');

    const stdLines = extractLinesFromTesseractPage(
      stdRes.data,
      stdPrep.scale,
      originalCanvas.width,
      originalCanvas.height,
      'standard'
    );

    // Pass 2: Inverted contrast grayscale with PSM.AUTO (excels on dark UI panels with bold titles + body lines)
    currentPhaseOffset = 54;
    currentPhaseSpan = 34;
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
      preserve_interword_spaces: '1',
      user_defined_dpi: '300',
    });
    const invPrep = buildOcrPreprocessedCanvas(originalCanvas, true);
    const invRes = await worker.recognize(invPrep.canvas, {}, { blocks: true, text: true });
    if (cancelRequested) throw new Error('OCR cancelled');

    const invLines = extractLinesFromTesseractPage(
      invRes.data,
      invPrep.scale,
      originalCanvas.width,
      originalCanvas.height,
      'inverted'
    );

    onProgress('Analyzing original typography, color, and baselines', 92);

    const mergedLines = mergeDualPassDetections(stdLines, invLines);
    const siblingBoxes = mergedLines.map((l) => l.bbox);

    const lineRegions: TextRegion[] = mergedLines.map((line, index) => {
      const style = analyzeTextRegionStyle(
        originalCanvas,
        line.bbox,
        line.text,
        line.words,
        siblingBoxes
      );
      return {
        id: `line-${index}-${line.bbox.x}-${line.bbox.y}`,
        originalText: line.text,
        correctedOriginalText: line.text,
        bbox: line.bbox,
        confidence: Math.round(line.confidence),
        granularity: 'line',
        source: 'ocr',
        words: line.words,
        originalStyle: style,
      };
    });

    const wordRegions: TextRegion[] = [];
    for (const lineRegion of lineRegions) {
      for (let wi = 0; wi < lineRegion.words.length; wi++) {
        const w = lineRegion.words[wi];
        const wStyle = analyzeTextRegionStyle(
          originalCanvas,
          w.bbox,
          w.text,
          [w],
          siblingBoxes
        );
        wordRegions.push({
          id: `word-${lineRegion.id}-${wi}`,
          originalText: w.text,
          correctedOriginalText: w.text,
          bbox: w.bbox,
          confidence: Math.round(w.confidence),
          granularity: 'word',
          source: 'ocr',
          words: [w],
          originalStyle: {
            ...wStyle,
            // Inherit stable line-level font family & size if word is very short (1-2 chars)
            fontFamily: w.text.length <= 2 ? lineRegion.originalStyle.fontFamily : wStyle.fontFamily,
            fontSize: w.text.length <= 2 ? lineRegion.originalStyle.fontSize : wStyle.fontSize,
            align: 'left',
          },
          blockId: lineRegion.id,
        });
      }
    }

    onProgress('Text detection complete', 100);
    return { lineRegions, wordRegions };
  } finally {
    if (activeWorker === worker) {
      activeWorker = null;
    }
    try {
      await worker.terminate();
    } catch {
      // ignore termination race
    }
  }
}

/**
 * Runs focused OCR on a single user-drawn manual bounding box, auto-detecting
 * whether text is light-on-dark or dark-on-light for best accuracy.
 */
export async function recognizeManualRegion(
  originalCanvas: HTMLCanvasElement,
  bbox: BoundingBox
): Promise<{ text: string; confidence: number }> {
  const pad = Math.max(6, Math.round(bbox.height * 0.25));
  const x0 = Math.max(0, Math.floor(bbox.x - pad));
  const y0 = Math.max(0, Math.floor(bbox.y - pad));
  const x1 = Math.min(originalCanvas.width, Math.ceil(bbox.x + bbox.width + pad));
  const y1 = Math.min(originalCanvas.height, Math.ceil(bbox.y + bbox.height + pad));
  const cw = Math.max(4, x1 - x0);
  const ch = Math.max(4, y1 - y0);

  const upscale = cw < 400 ? 2.5 : 1.5;
  const crop = document.createElement('canvas');
  crop.width = Math.round(cw * upscale);
  crop.height = Math.round(ch * upscale);
  const ctx = crop.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(originalCanvas, x0, y0, cw, ch, 0, 0, crop.width, crop.height);

  // Determine average perimeter luminance: if dark background, invert for Tesseract
  const data = ctx.getImageData(0, 0, crop.width, crop.height);
  const d = data.data;
  let borderLum = 0;
  let borderCount = 0;
  for (let x = 0; x < crop.width; x++) {
    const topIdx = x * 4;
    const botIdx = ((crop.height - 1) * crop.width + x) * 4;
    borderLum += 0.299 * d[topIdx] + 0.587 * d[topIdx + 1] + 0.114 * d[topIdx + 2];
    borderLum += 0.299 * d[botIdx] + 0.587 * d[botIdx + 1] + 0.114 * d[botIdx + 2];
    borderCount += 2;
  }
  const invert = borderLum / Math.max(1, borderCount) < 125;

  for (let i = 0; i < d.length; i += 4) {
    let lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (invert) lum = 255 - lum;
    const v = Math.max(0, Math.min(255, Math.round(lum)));
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);

  const worker = await createWorker('eng', 1);
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: bbox.height > bbox.width * 0.45 ? PSM.SINGLE_BLOCK : PSM.SINGLE_LINE,
      user_defined_dpi: '300',
    });
    const res = await worker.recognize(crop);
    return {
      text: cleanOcrText(res.data.text || ''),
      confidence: Math.round(res.data.confidence || 0),
    };
  } finally {
    await worker.terminate();
  }
}

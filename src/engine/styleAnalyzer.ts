import {
  BoundingBox,
  OPEN_SOURCE_FONTS,
  TextAlignment,
  TextStyle,
  WordBox,
} from '../types/editor';

interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface BackgroundPlane {
  ar: number;
  br: number;
  cr: number;
  ag: number;
  bg: number;
  cg: number;
  ab: number;
  bb: number;
  cb: number;
  mean: Rgb;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const rr = clamp(Math.round(r), 0, 255).toString(16).padStart(2, '0');
  const gg = clamp(Math.round(g), 0, 255).toString(16).padStart(2, '0');
  const bb = clamp(Math.round(b), 0, 255).toString(16).padStart(2, '0');
  return `#${rr}${gg}${bb}`.toUpperCase();
}

export function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return { r: 255, g: 255, b: 255 };
  return {
    r: parseInt(clean.slice(0, 2), 16) || 0,
    g: parseInt(clean.slice(2, 4), 16) || 0,
    b: parseInt(clean.slice(4, 6), 16) || 0,
  };
}

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  // Perceptually weighted RGB distance
  return Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db);
}

/**
 * Fits a robust linear color plane B(x, y) = a*x + b*y + c per channel
 * from the outer border ring around a text bounding box, trimming outlier pixels
 * (such as adjacent lines of text or sharp borders).
 */
export function estimateBackgroundPlane(
  data: Uint8ClampedArray,
  patchW: number,
  patchH: number,
  innerX: number,
  innerY: number,
  innerW: number,
  innerH: number
): BackgroundPlane {
  const samples: Array<{ x: number; y: number; r: number; g: number; b: number; lum: number }> = [];

  for (let y = 0; y < patchH; y++) {
    for (let x = 0; x < patchW; x++) {
      const inInner =
        x >= innerX && x < innerX + innerW && y >= innerY && y < innerY + innerH;
      if (inInner) continue;
      const idx = (y * patchW + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      samples.push({ x, y, r, g, b, lum: luminance(r, g, b) });
    }
  }

  if (samples.length === 0) {
    return {
      ar: 0, br: 0, cr: 128,
      ag: 0, bg: 0, cg: 128,
      ab: 0, bb: 0, cb: 128,
      mean: { r: 128, g: 128, b: 128 },
    };
  }

  // Median luminance + MAD outlier rejection (removes bleed from neighboring text lines)
  const lums = samples.map((s) => s.lum).sort((a, b) => a - b);
  const medLum = lums[Math.floor(lums.length / 2)];
  const devs = lums.map((l) => Math.abs(l - medLum)).sort((a, b) => a - b);
  const mad = Math.max(8, devs[Math.floor(devs.length / 2)] * 1.4826);

  const inliers = samples.filter((s) => Math.abs(s.lum - medLum) <= mad * 2.2);
  const pts = inliers.length >= 8 ? inliers : samples;

  // Solve 3x3 normal equations for plane a*x + b*y + c per RGB channel
  let sxx = 0, sxy = 0, sx = 0, syy = 0, sy = 0;
  let sr = 0, sxr = 0, syr = 0;
  let sg = 0, sxg = 0, syg = 0;
  let sb = 0, sxb = 0, syb = 0;
  const n = pts.length;

  for (let i = 0; i < n; i++) {
    const p = pts[i];
    sxx += p.x * p.x;
    sxy += p.x * p.y;
    sx += p.x;
    syy += p.y * p.y;
    sy += p.y;
    sr += p.r;
    sxr += p.x * p.r;
    syr += p.y * p.r;
    sg += p.g;
    sxg += p.x * p.g;
    syg += p.y * p.g;
    sb += p.b;
    sxb += p.x * p.b;
    syb += p.y * p.b;
  }

  const mean = { r: sr / n, g: sg / n, b: sb / n };

  const solve3x3 = (rhs0: number, rhs1: number, rhs2: number): [number, number, number] => {
    // Matrix M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]]
    const a00 = sxx + 1e-4, a01 = sxy, a02 = sx;
    const a10 = sxy, a11 = syy + 1e-4, a12 = sy;
    const a20 = sx, a21 = sy, a22 = n;

    const det =
      a00 * (a11 * a22 - a12 * a21) -
      a01 * (a10 * a22 - a12 * a20) +
      a02 * (a10 * a21 - a11 * a20);
    if (Math.abs(det) < 1e-6) {
      return [0, 0, rhs2 / Math.max(1, n)];
    }

    const x0 =
      (rhs0 * (a11 * a22 - a12 * a21) -
        a01 * (rhs1 * a22 - a12 * rhs2) +
        a02 * (rhs1 * a21 - a11 * rhs2)) /
      det;
    const x1 =
      (a00 * (rhs1 * a22 - a12 * rhs2) -
        rhs0 * (a10 * a22 - a12 * a20) +
        a02 * (a10 * rhs2 - rhs1 * a20)) /
      det;
    const x2 =
      (a00 * (a11 * rhs2 - rhs1 * a21) -
        a01 * (a10 * rhs2 - rhs1 * a20) +
        rhs0 * (a10 * a21 - a11 * a20)) /
      det;

    return [x0, x1, x2];
  };

  const [ar, br, cr] = solve3x3(sxr, syr, sr);
  const [ag, bg, cg] = solve3x3(sxg, syg, sg);
  const [ab, bb, cb] = solve3x3(sxb, syb, sb);

  return { ar, br, cr, ag, bg, cg, ab, bb, cb, mean };
}

export function evalPlane(plane: BackgroundPlane, x: number, y: number): Rgb {
  return {
    r: clamp(plane.ar * x + plane.br * y + plane.cr, 0, 255),
    g: clamp(plane.ag * x + plane.bg * y + plane.cg, 0, 255),
    b: clamp(plane.ab * x + plane.bb * y + plane.cb, 0, 255),
  };
}

/**
 * Otsu threshold over a Float32Array of nonnegative values mapped to 0..255
 */
export function computeOtsuThreshold(values: Float32Array, maxVal: number): number {
  const hist = new Uint32Array(256);
  const total = values.length;
  if (total === 0 || maxVal <= 0) return 24;

  const scale = 255 / maxVal;
  for (let i = 0; i < total; i++) {
    const bin = clamp(Math.round(values[i] * scale), 0, 255);
    hist[bin]++;
  }

  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let bestVar = -1;
  let bestT = 32;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;

    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > bestVar) {
      bestVar = between;
      bestT = t;
    }
  }

  return (bestT / 255) * maxVal;
}

let measureCanvas: HTMLCanvasElement | null = null;
function getMeasureContext(): CanvasRenderingContext2D {
  if (!measureCanvas) {
    measureCanvas = document.createElement('canvas');
    measureCanvas.width = 16;
    measureCanvas.height = 16;
  }
  return measureCanvas.getContext('2d')!;
}

/**
 * Estimates the closest visually matching open-source font by comparing rendered
 * aspect ratio & metric width against the observed ink bounding box in the image.
 */
function matchBestOpenSourceFont(
  text: string,
  fontSize: number,
  fontWeight: number,
  observedInkWidth: number,
  isSerifLikely: boolean,
  isMonoLikely: boolean,
  isCondensedLikely: boolean
): { fontFamily: string; category: TextStyle['estimatedCategory']; letterSpacing: number; matchConfidence: number } {
  const cleanText = text.trim();
  const ctx = getMeasureContext();

  let preferredCategory: TextStyle['estimatedCategory'] = 'sans-serif';
  if (isMonoLikely) preferredCategory = 'monospace';
  else if (isSerifLikely) preferredCategory = 'serif';
  else if (isCondensedLikely) preferredCategory = 'condensed';

  // Filter candidates by structural category, keeping sans-serif fallback pool
  const primaryPool = OPEN_SOURCE_FONTS.filter((f) => f.category === preferredCategory);
  const candidates =
    primaryPool.length > 0
      ? primaryPool
      : OPEN_SOURCE_FONTS.filter((f) => f.category === 'sans-serif');

  if (!cleanText || observedInkWidth <= 4) {
    return {
      fontFamily: candidates[0].cssFamily,
      category: preferredCategory,
      letterSpacing: 0,
      matchConfidence: 0.65,
    };
  }

  let bestFont = candidates[0];
  let bestError = Number.POSITIVE_INFINITY;
  let bestMeasuredWidth = observedInkWidth;

  for (const candidate of candidates) {
    ctx.font = `${fontWeight} ${fontSize}px ${candidate.cssFamily}`;
    const m = ctx.measureText(cleanText);
    const renderedW = m.width;
    const relErr = Math.abs(renderedW - observedInkWidth) / Math.max(10, observedInkWidth);
    if (relErr < bestError) {
      bestError = relErr;
      bestFont = candidate;
      bestMeasuredWidth = renderedW;
    }
  }

  // Compute subtle letter-spacing compensation to preserve original width rhythm
  const charGaps = Math.max(1, cleanText.length - 1);
  let letterSpacing = 0;
  if (cleanText.length >= 3 && bestMeasuredWidth > 0) {
    const rawDiff = (observedInkWidth - bestMeasuredWidth) / charGaps;
    // Only apply gentle tracking adjustment so glyphs remain crisp & readable
    if (Math.abs(rawDiff) > 0.15) {
      letterSpacing = Math.round(clamp(rawDiff, -1.2, 2.8) * 10) / 10;
    }
  }

  const confidence = clamp(0.92 - bestError * 0.85, 0.55, 0.94);

  return {
    fontFamily: bestFont.cssFamily,
    category: bestFont.category,
    letterSpacing,
    matchConfidence: Math.round(confidence * 100) / 100,
  };
}

/**
 * Estimates text alignment relative to neighboring regions in the same horizontal block.
 */
function inferAlignment(bbox: BoundingBox, siblingBoxes: BoundingBox[]): TextAlignment {
  const nearby = siblingBoxes.filter((b) => {
    if (b === bbox) return false;
    const verticalGap = Math.min(
      Math.abs(b.y - (bbox.y + bbox.height)),
      Math.abs(bbox.y - (b.y + b.height))
    );
    const horizOverlap =
      Math.min(b.x + b.width, bbox.x + bbox.width) - Math.max(b.x, bbox.x);
    return verticalGap < Math.max(bbox.height, b.height) * 4.5 && horizOverlap > 0;
  });

  if (nearby.length === 0) return 'left';

  let leftMatches = 0;
  let centerMatches = 0;
  let rightMatches = 0;
  const tol = Math.max(8, bbox.height * 0.45);
  const myCenter = bbox.x + bbox.width / 2;
  const myRight = bbox.x + bbox.width;

  for (const other of nearby) {
    if (Math.abs(other.x - bbox.x) <= tol) leftMatches++;
    if (Math.abs(other.x + other.width / 2 - myCenter) <= tol) centerMatches++;
    if (Math.abs(other.x + other.width - myRight) <= tol) rightMatches++;
  }

  if (leftMatches >= centerMatches && leftMatches >= rightMatches) return 'left';
  if (centerMatches >= rightMatches) return 'center';
  return 'right';
}

/**
 * Estimates baseline tilt angle from word bounding boxes if ≥2 words exist.
 */
function inferRotation(words: WordBox[]): number {
  if (words.length < 2) return 0;
  const pts = words.map((w) => ({
    x: w.bbox.x + w.bbox.width / 2,
    y: w.bbox.y + w.bbox.height,
  }));
  const n = pts.length;
  const mx = pts.reduce((a, p) => a + p.x, 0) / n;
  const my = pts.reduce((a, p) => a + p.y, 0) / n;
  let num = 0;
  let den = 0;
  for (const p of pts) {
    num += (p.x - mx) * (p.y - my);
    den += (p.x - mx) * (p.x - mx);
  }
  if (den < 25) return 0;
  const deg = (Math.atan2(num, den) * 180) / Math.PI;
  // Snap small OCR jitter to 0°
  return Math.abs(deg) < 2.2 ? 0 : Math.round(clamp(deg, -45, 45) * 10) / 10;
}

/**
 * Performs real pixel-level typography and color analysis of a text region
 * directly on the immutable original image canvas.
 */
export function analyzeTextRegionStyle(
  originalCanvas: HTMLCanvasElement,
  bbox: BoundingBox,
  text: string,
  words: WordBox[] = [],
  siblingBoxes: BoundingBox[] = []
): TextStyle {
  const ctx = originalCanvas.getContext('2d', { willReadFrequently: true });
  const fallbackStyle: TextStyle = {
    fontFamily: '"Noto Sans", sans-serif',
    fontSize: Math.max(12, Math.round(bbox.height * 0.85)),
    fontWeight: 500,
    fontStyle: 'normal',
    color: '#FFFFFF',
    backgroundColor: '#1E293B',
    align: 'left',
    letterSpacing: 0,
    lineHeight: 1.25,
    rotation: 0,
    opacity: 1,
    orientation: 'horizontal',
    baselineRatio: 0.82,
    inkOffsetX: 0,
    inkOffsetY: 0,
    shadow: { enabled: false, color: '#000000', blur: 3, offsetX: 0, offsetY: 1, opacity: 0.45 },
    outline: { enabled: false, color: '#000000', width: 1 },
    estimatedCategory: 'sans-serif',
    matchConfidence: 0.6,
  };

  if (!ctx || bbox.width < 2 || bbox.height < 2) {
    return fallbackStyle;
  }

  const imgW = originalCanvas.width;
  const imgH = originalCanvas.height;
  const pad = Math.max(4, Math.min(10, Math.round(bbox.height * 0.25)));

  const px0 = clamp(Math.floor(bbox.x - pad), 0, imgW - 1);
  const py0 = clamp(Math.floor(bbox.y - pad), 0, imgH - 1);
  const px1 = clamp(Math.ceil(bbox.x + bbox.width + pad), px0 + 1, imgW);
  const py1 = clamp(Math.ceil(bbox.y + bbox.height + pad), py0 + 1, imgH);
  const patchW = px1 - px0;
  const patchH = py1 - py0;

  const innerX = Math.max(0, Math.floor(bbox.x) - px0);
  const innerY = Math.max(0, Math.floor(bbox.y) - py0);
  const innerW = Math.min(patchW - innerX, Math.max(1, Math.ceil(bbox.width)));
  const innerH = Math.min(patchH - innerY, Math.max(1, Math.ceil(bbox.height)));

  const imgData = ctx.getImageData(px0, py0, patchW, patchH);
  const data = imgData.data;

  // 1. Fit local background plane around the text region
  const bgPlane = estimateBackgroundPlane(
    data,
    patchW,
    patchH,
    innerX,
    innerY,
    innerW,
    innerH
  );

  // 2. Measure pixel contrast from background inside the text region
  const dists = new Float32Array(innerW * innerH);
  let maxDist = 0;
  for (let y = 0; y < innerH; y++) {
    for (let x = 0; x < innerW; x++) {
      const lx = innerX + x;
      const ly = innerY + y;
      const idx = (ly * patchW + lx) * 4;
      const bg = evalPlane(bgPlane, lx, ly);
      const d = colorDist(data[idx], data[idx + 1], data[idx + 2], bg.r, bg.g, bg.b);
      dists[y * innerW + x] = d;
      if (d > maxDist) maxDist = d;
    }
  }

  const otsuT = computeOtsuThreshold(dists, maxDist);
  const fgThresh = Math.max(18, otsuT * 0.9);

  // Collect foreground stroke pixels + high-core pixels (top contrast to avoid AA fringes)
  const coreThresh = Math.max(fgThresh, maxDist * 0.58);
  const fgMask = new Uint8Array(innerW * innerH);
  const coreRs: number[] = [];
  const coreGs: number[] = [];
  const coreBs: number[] = [];
  const allRs: number[] = [];
  const allGs: number[] = [];
  const allBs: number[] = [];

  const rowCounts = new Uint32Array(innerH);
  const colCounts = new Uint32Array(innerW);

  let fgCount = 0;
  let minInkX = innerW;
  let maxInkX = 0;
  let minInkY = innerH;
  let maxInkY = 0;

  for (let y = 0; y < innerH; y++) {
    for (let x = 0; x < innerW; x++) {
      const d = dists[y * innerW + x];
      if (d >= fgThresh) {
        fgMask[y * innerW + x] = 1;
        fgCount++;
        rowCounts[y]++;
        colCounts[x]++;
        if (x < minInkX) minInkX = x;
        if (x > maxInkX) maxInkX = x;
        if (y < minInkY) minInkY = y;
        if (y > maxInkY) maxInkY = y;

        const idx = ((innerY + y) * patchW + (innerX + x)) * 4;
        allRs.push(data[idx]);
        allGs.push(data[idx + 1]);
        allBs.push(data[idx + 2]);

        if (d >= coreThresh) {
          coreRs.push(data[idx]);
          coreGs.push(data[idx + 1]);
          coreBs.push(data[idx + 2]);
        }
      }
    }
  }

  const median = (arr: number[], fb: number) => {
    if (arr.length === 0) return fb;
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  // Use core glyph pixels for exact pure ink color (prevents grey wash on anti-aliased white text)
  const useCore = coreRs.length >= 6;
  const fgR = median(useCore ? coreRs : allRs, bgPlane.mean.r > 128 ? 20 : 245);
  const fgG = median(useCore ? coreGs : allGs, bgPlane.mean.g > 128 ? 20 : 245);
  const fgB = median(useCore ? coreBs : allBs, bgPlane.mean.b > 128 ? 20 : 245);
  const textColor = rgbToHex(fgR, fgG, fgB);
  const bgColor = rgbToHex(bgPlane.mean.r, bgPlane.mean.g, bgPlane.mean.b);

  // 3. Measure ink tight dimensions & baseline (excluding sparse descender rows)
  const hasInk = fgCount >= 4 && maxInkY >= minInkY && maxInkX >= minInkX;
  const inkHeight = hasInk ? maxInkY - minInkY + 1 : innerH * 0.8;
  const inkWidth = hasInk ? maxInkX - minInkX + 1 : innerW * 0.92;

  // Estimate baseline by scanning upward from maxInkY to find where row density jumps past descender level
  let baselineLocalY = hasInk ? maxInkY : Math.round(innerH * 0.82);
  if (hasInk) {
    let peakRowCount = 0;
    for (let y = minInkY; y <= maxInkY; y++) {
      if (rowCounts[y] > peakRowCount) peakRowCount = rowCounts[y];
    }
    const hasDescenders = /[gjpqy,()]/.test(text);
    const baselineDensityFloor = hasDescenders ? peakRowCount * 0.34 : peakRowCount * 0.2;
    for (let y = maxInkY; y >= minInkY; y--) {
      if (rowCounts[y] >= baselineDensityFloor) {
        baselineLocalY = y;
        break;
      }
    }
  }

  const capHeightPx = hasInk ? Math.max(7, baselineLocalY - minInkY + 1) : Math.max(10, innerH * 0.72);
  const hasCapsOrTall = /[A-Z0-9bdfhklt]/.test(text) || text.trim().length === 0;
  // Standard cap-height is ~0.715 of CSS font-size; x-height is ~0.52 of CSS font-size
  const rawFontSize = hasCapsOrTall ? capHeightPx / 0.715 : capHeightPx / 0.53;
  const fontSize = Math.round(clamp(rawFontSize, 9, Math.max(16, innerH * 1.45)) * 2) / 2;

  // 4. Stroke width & weight estimation via Area / Perimeter
  let perimeter = 0;
  for (let y = 0; y < innerH; y++) {
    for (let x = 0; x < innerW; x++) {
      if (!fgMask[y * innerW + x]) continue;
      const up = y === 0 || !fgMask[(y - 1) * innerW + x];
      const dn = y === innerH - 1 || !fgMask[(y + 1) * innerW + x];
      const lt = x === 0 || !fgMask[y * innerW + (x - 1)];
      const rt = x === innerW - 1 || !fgMask[y * innerW + (x + 1)];
      if (up || dn || lt || rt) perimeter++;
    }
  }
  const strokeWidth = perimeter > 0 ? (2 * fgCount) / perimeter : capHeightPx * 0.12;
  const strokeRatio = strokeWidth / Math.max(8, capHeightPx);

  let fontWeight = 400;
  if (strokeRatio >= 0.22) fontWeight = 700;
  else if (strokeRatio >= 0.165) fontWeight = 600;
  else if (strokeRatio >= 0.13) fontWeight = 500;
  else fontWeight = 400;

  // 5. Structural font family cues (serif flaring, condensed ratio, monospace pitch)
  let topBandInk = 0;
  let midBandInk = 0;
  let botBandInk = 0;
  if (hasInk && capHeightPx >= 12) {
    const bandH = Math.max(1, Math.floor(capHeightPx * 0.16));
    for (let dy = 0; dy < bandH; dy++) {
      const ty = clamp(minInkY + dy, 0, innerH - 1);
      const my = clamp(Math.floor(minInkY + capHeightPx * 0.45) + dy, 0, innerH - 1);
      const by = clamp(baselineLocalY - dy, 0, innerH - 1);
      topBandInk += rowCounts[ty];
      midBandInk += rowCounts[my];
      botBandInk += rowCounts[by];
    }
  }
  const serifFlareRatio =
    midBandInk > 10 ? ((topBandInk + botBandInk) / 2) / midBandInk : 1.0;
  const isSerifLikely = capHeightPx >= 18 && serifFlareRatio > 1.38 && fontWeight <= 600;

  const avgCharW = text.trim().length > 0 ? inkWidth / text.trim().length : fontSize * 0.55;
  const charAspect = avgCharW / Math.max(8, fontSize);
  const isCondensedLikely = text.trim().length >= 5 && charAspect < 0.43;

  // Check monospace likelihood (e.g. coordinates/code with uniform column pitch & digits)
  const isMonoLikely =
    /^[\d\s.,:°+\-/NSEW]+$/.test(text.trim()) && charAspect >= 0.56 && charAspect <= 0.65;

  const fontMatch = matchBestOpenSourceFont(
    text,
    fontSize,
    fontWeight,
    inkWidth,
    isSerifLikely,
    isMonoLikely,
    isCondensedLikely
  );

  // 6. Drop shadow detection (check pixels +1..+2px down-right from foreground strokes)
  let shadowSamples = 0;
  let darkerShadowCount = 0;
  let shadowDarkDeltaSum = 0;
  const fgLum = luminance(fgR, fgG, fgB);
  const bgLum = luminance(bgPlane.mean.r, bgPlane.mean.g, bgPlane.mean.b);

  if (hasInk && fgLum > bgLum + 25) {
    for (let y = minInkY; y <= Math.min(innerH - 3, maxInkY); y++) {
      for (let x = minInkX; x <= Math.min(innerW - 3, maxInkX); x++) {
        if (!fgMask[y * innerW + x]) continue;
        const sx = x + 1;
        const sy = y + 2;
        if (fgMask[sy * innerW + sx]) continue;
        shadowSamples++;
        const idx = ((innerY + sy) * patchW + (innerX + sx)) * 4;
        const sLum = luminance(data[idx], data[idx + 1], data[idx + 2]);
        const bg = evalPlane(bgPlane, innerX + sx, innerY + sy);
        const localBgLum = luminance(bg.r, bg.g, bg.b);
        if (localBgLum - sLum > 16) {
          darkerShadowCount++;
          shadowDarkDeltaSum += localBgLum - sLum;
        }
      }
    }
  }

  const shadowFraction = shadowSamples > 12 ? darkerShadowCount / shadowSamples : 0;
  const hasShadow = shadowFraction > 0.32;
  const shadowOpacity = hasShadow
    ? Math.round(clamp((shadowDarkDeltaSum / Math.max(1, darkerShadowCount)) / 140, 0.25, 0.72) * 100) / 100
    : 0.45;

  // 7. Alignment, rotation, baseline ratio, ink anchor
  const align = inferAlignment(bbox, siblingBoxes);
  const rotation = inferRotation(words);
  const baselineRatio = clamp((baselineLocalY + 1) / Math.max(1, innerH), 0.55, 0.96);

  return {
    fontFamily: fontMatch.fontFamily,
    fontSize,
    fontWeight,
    fontStyle: 'normal',
    color: textColor,
    backgroundColor: bgColor,
    align,
    letterSpacing: fontMatch.letterSpacing,
    lineHeight: 1.24,
    rotation,
    opacity: 1,
    orientation: Math.abs(rotation) > 2.2 ? 'rotated' : innerH > innerW * 2.2 && text.length > 3 ? 'vertical' : 'horizontal',
    baselineRatio,
    inkOffsetX: hasInk ? minInkX : 0,
    inkOffsetY: hasInk ? minInkY : 0,
    shadow: {
      enabled: hasShadow,
      color: '#000000',
      blur: hasShadow ? Math.max(2, Math.round(fontSize * 0.14)) : 3,
      offsetX: 0,
      offsetY: hasShadow ? Math.max(1, Math.round(fontSize * 0.06)) : 1,
      opacity: shadowOpacity,
    },
    outline: {
      enabled: false,
      color: '#000000',
      width: 1,
    },
    estimatedCategory: fontMatch.category,
    matchConfidence: fontMatch.matchConfidence,
  };
}

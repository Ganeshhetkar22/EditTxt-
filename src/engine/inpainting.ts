import { BoundingBox, InpaintMethod, TextStyle } from '../types/editor';
import {
  BackgroundPlane,
  computeOtsuThreshold,
  estimateBackgroundPlane,
  evalPlane,
  hexToRgb,
} from './styleAnalyzer';

export interface ReconstructedPatch {
  patchX: number;
  patchY: number;
  patchW: number;
  patchH: number;
  cleanCanvas: HTMLCanvasElement;
  maskCanvas: HTMLCanvasElement;
  maskedPixelCount: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db);
}

/**
 * Builds a pixel-accurate glyph stroke removal mask inside the text bounding box.
 * Preserves surrounding background textures, panel corners, borders, and nearby text
 * instead of erasing the entire rectangular box.
 */
function buildTextStrokeMask(
  data: Uint8ClampedArray,
  patchW: number,
  patchH: number,
  innerX: number,
  innerY: number,
  innerW: number,
  innerH: number,
  bgPlane: BackgroundPlane,
  style: TextStyle,
  maskExpansion: number
): Uint8Array {
  const mask = new Uint8Array(patchW * patchH);
  const fgRgb = hexToRgb(style.color);

  // Measure distance from fitted local background plane inside the text region
  const dists = new Float32Array(innerW * innerH);
  let maxDist = 0;

  // Slightly expand scan window by 1px inside patch to capture tight OCR edges
  const scanX0 = Math.max(1, innerX - 1);
  const scanY0 = Math.max(1, innerY - 1);
  const scanX1 = Math.min(patchW - 2, innerX + innerW + 1);
  const scanY1 = Math.min(patchH - 2, innerY + innerH + 1);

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
  // Dual-threshold hysteresis: high seed threshold + lower fringe threshold to catch anti-aliased glyph halos
  const highThresh = Math.max(18, otsuT * 0.85);
  const lowThresh = Math.max(10, highThresh * 0.42);
  const fgBgContrast = colorDist(
    fgRgb.r,
    fgRgb.g,
    fgRgb.b,
    bgPlane.mean.r,
    bgPlane.mean.g,
    bgPlane.mean.b
  );

  // Seed mask with definite stroke pixels
  const seed = new Uint8Array(patchW * patchH);
  const queue = new Int32Array(patchW * patchH);
  let qHead = 0;
  let qTail = 0;

  for (let ly = scanY0; ly <= scanY1; ly++) {
    for (let lx = scanX0; lx <= scanX1; lx++) {
      const idx = (ly * patchW + lx) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const bg = evalPlane(bgPlane, lx, ly);
      const dBg = colorDist(r, g, b, bg.r, bg.g, bg.b);
      const dFg = colorDist(r, g, b, fgRgb.r, fgRgb.g, fgRgb.b);

      // Pixel belongs to text stroke if strongly different from local bg OR closer to ink than bg
      const isInkCore =
        dBg >= highThresh ||
        (fgBgContrast > 28 && dFg < dBg * 0.82 && dBg >= lowThresh);

      if (isInkCore) {
        const pos = ly * patchW + lx;
        seed[pos] = 1;
        mask[pos] = 1;
        queue[qTail++] = pos;
      }
    }
  }

  // Hysteresis region growing into connected anti-aliased fringes and drop shadows
  const dirs = [-1, 1, -patchW, patchW, -patchW - 1, -patchW + 1, patchW - 1, patchW + 1];
  const growX0 = Math.max(1, innerX - 2);
  const growY0 = Math.max(1, innerY - 2);
  const growX1 = Math.min(patchW - 2, innerX + innerW + 2);
  const growY1 = Math.min(patchH - 2, innerY + innerH + 2);

  while (qHead < qTail) {
    const pos = queue[qHead++];
    const px = pos % patchW;
    const py = (pos - px) / patchW;

    for (let k = 0; k < 8; k++) {
      const npos = pos + dirs[k];
      const nx = npos % patchW;
      const ny = (npos - nx) / patchW;
      if (nx < growX0 || nx > growX1 || ny < growY0 || ny > growY1) continue;
      if (mask[npos]) continue;

      const idx = npos * 4;
      const bg = evalPlane(bgPlane, nx, ny);
      const dBg = colorDist(data[idx], data[idx + 1], data[idx + 2], bg.r, bg.g, bg.b);
      if (dBg >= lowThresh) {
        mask[npos] = 1;
        queue[qTail++] = npos;
      }
    }
  }

  // Morphological circular dilation by `maskExpansion` px to erase sub-pixel AA halos & drop shadows
  // Stay safely inside the patch perimeter so known boundary pixels remain intact for inpainting
  const rad = clamp(Math.round(maskExpansion), 1, 6);
  const dilated = new Uint8Array(mask);
  const radSq = rad * rad + 0.5;
  const boundX0 = Math.max(2, innerX - rad);
  const boundY0 = Math.max(2, innerY - rad);
  const boundX1 = Math.min(patchW - 3, innerX + innerW + rad);
  const boundY1 = Math.min(patchH - 3, innerY + innerH + rad);

  // Include slight downward bias (+1px) if text has detected drop shadow
  const shadowExtraY = style.shadow.enabled ? 1 : 0;

  for (let y = boundY0; y <= boundY1; y++) {
    for (let x = boundX0; x <= boundX1; x++) {
      if (!mask[y * patchW + x]) continue;
      for (let dy = -rad; dy <= rad + shadowExtraY; dy++) {
        const ny = y + dy;
        if (ny < 2 || ny >= patchH - 2) continue;
        for (let dx = -rad; dx <= rad; dx++) {
          const nx = x + dx;
          if (nx < 2 || nx >= patchW - 2) continue;
          const effDy = dy > rad ? dy - shadowExtraY : dy;
          if (dx * dx + effDy * effDy <= radSq) {
            dilated[ny * patchW + nx] = 1;
          }
        }
      }
    }
  }

  // Safety fallback: if contrast was extremely subtle and almost no pixels were masked,
  // mask the inner box cleanly so original text is still guaranteed to be removed.
  let count = 0;
  for (let i = 0; i < dilated.length; i++) if (dilated[i]) count++;
  if (count < Math.max(8, innerW * innerH * 0.015)) {
    for (let y = Math.max(2, innerY); y < Math.min(patchH - 2, innerY + innerH); y++) {
      for (let x = Math.max(2, innerX); x < Math.min(patchW - 2, innerX + innerW); x++) {
        dilated[y * patchW + x] = 1;
      }
    }
  }

  return dilated;
}

/**
 * Min-Heap keyed by Float32 distance T for O(N log N) Fast Marching Method (Telea 2004).
 */
class FastMarchHeap {
  private indices: Int32Array;
  private dists: Float32Array;
  public size = 0;

  constructor(capacity: number) {
    this.indices = new Int32Array(Math.max(16, capacity));
    this.dists = new Float32Array(Math.max(16, capacity));
  }

  push(index: number, dist: number) {
    if (this.size >= this.indices.length) {
      const nextCap = this.indices.length * 2;
      const ni = new Int32Array(nextCap);
      const nd = new Float32Array(nextCap);
      ni.set(this.indices);
      nd.set(this.dists);
      this.indices = ni;
      this.dists = nd;
    }
    let i = this.size++;
    this.indices[i] = index;
    this.dists[i] = dist;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.dists[parent] <= this.dists[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const top = this.indices[0];
    this.size--;
    if (this.size > 0) {
      this.indices[0] = this.indices[this.size];
      this.dists[0] = this.dists[this.size];
      let i = 0;
      while (true) {
        const left = (i << 1) + 1;
        const right = left + 1;
        let smallest = i;
        if (left < this.size && this.dists[left] < this.dists[smallest]) smallest = left;
        if (right < this.size && this.dists[right] < this.dists[smallest]) smallest = right;
        if (smallest === i) break;
        this.swap(i, smallest);
        i = smallest;
      }
    }
    return top;
  }

  private swap(a: number, b: number) {
    const ti = this.indices[a];
    this.indices[a] = this.indices[b];
    this.indices[b] = ti;
    const td = this.dists[a];
    this.dists[a] = this.dists[b];
    this.dists[b] = td;
  }
}

const KNOWN = 0;
const BAND = 1;
const INSIDE = 2;

function solveEikonal(
  y1: number,
  x1: number,
  y2: number,
  x2: number,
  w: number,
  h: number,
  flag: Uint8Array,
  T: Float32Array
): number {
  const INF = 1e6;
  const f1 = y1 >= 0 && y1 < h && x1 >= 0 && x1 < w ? flag[y1 * w + x1] : INSIDE;
  const f2 = y2 >= 0 && y2 < h && x2 >= 0 && x2 < w ? flag[y2 * w + x2] : INSIDE;

  if (f1 === KNOWN) {
    const t1 = T[y1 * w + x1];
    if (f2 === KNOWN) {
      const t2 = T[y2 * w + x2];
      const r = Math.sqrt(Math.max(0, 2 - (t1 - t2) * (t1 - t2)));
      const s = (t1 + t2 + r) * 0.5;
      if (s >= t1 && s >= t2) return s;
      return Math.min(t1, t2) + 1;
    }
    return 1 + t1;
  }
  if (f2 === KNOWN) {
    return 1 + T[y2 * w + x2];
  }
  return INF;
}

/**
 * Alexandru Telea (2004) Fast Marching Method (FMM) Inpainting.
 * Reconstructs masked text pixels inward from the surrounding known background
 * using directional, geometric, and level-set weights plus gradient transport.
 */
function runTeleaInpainting(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  w: number,
  h: number,
  radius: number
): void {
  const n = w * h;
  const flag = new Uint8Array(n);
  const T = new Float32Array(n);
  const heap = new FastMarchHeap(Math.max(64, Math.floor(n * 0.25)));

  // Float RGB buffers for precision during propagation
  const bufR = new Float32Array(n);
  const bufG = new Float32Array(n);
  const bufB = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    bufR[i] = rgba[i * 4];
    bufG[i] = rgba[i * 4 + 1];
    bufB[i] = rgba[i * 4 + 2];
    if (mask[i]) {
      flag[i] = INSIDE;
      T[i] = 1e6;
    } else {
      flag[i] = KNOWN;
      T[i] = 0;
    }
  }

  // Initialize narrow BAND at masked pixels touching KNOWN pixels
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const pos = y * w + x;
      if (flag[pos] !== INSIDE) continue;
      if (
        flag[pos - 1] === KNOWN ||
        flag[pos + 1] === KNOWN ||
        flag[pos - w] === KNOWN ||
        flag[pos + w] === KNOWN
      ) {
        flag[pos] = BAND;
        T[pos] = 1.0;
        heap.push(pos, 1.0);
      }
    }
  }

  const R = clamp(Math.round(radius), 2, 10);
  const R2 = R * R;
  const eps = 1e-6;

  while (heap.size > 0) {
    const pos = heap.pop();
    if (flag[pos] === KNOWN) continue;
    flag[pos] = KNOWN;

    const px = pos % w;
    const py = (pos - px) / w;

    // Estimate distance gradient gradT at p
    const gxT =
      px > 0 && px < w - 1 && flag[pos - 1] !== INSIDE && flag[pos + 1] !== INSIDE
        ? (T[pos + 1] - T[pos - 1]) * 0.5
        : px > 0 && flag[pos - 1] !== INSIDE
        ? T[pos] - T[pos - 1]
        : px < w - 1 && flag[pos + 1] !== INSIDE
        ? T[pos + 1] - T[pos]
        : 0;

    const gyT =
      py > 0 && py < h - 1 && flag[pos - w] !== INSIDE && flag[pos + w] !== INSIDE
        ? (T[pos + w] - T[pos - w]) * 0.5
        : py > 0 && flag[pos - w] !== INSIDE
        ? T[pos] - T[pos - w]
        : py < h - 1 && flag[pos + w] !== INSIDE
        ? T[pos + w] - T[pos]
        : 0;

    // Telea weighted average over KNOWN neighborhood within radius R
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumW = 0;
    let minR = 255, maxR = 0;
    let minG = 255, maxG = 0;
    let minB = 255, maxB = 0;

    const yMin = Math.max(0, py - R);
    const yMax = Math.min(h - 1, py + R);
    const xMin = Math.max(0, px - R);
    const xMax = Math.min(w - 1, px + R);

    for (let qy = yMin; qy <= yMax; qy++) {
      const ry = py - qy;
      for (let qx = xMin; qx <= xMax; qx++) {
        const rx = px - qx;
        const distSq = rx * rx + ry * ry;
        if (distSq === 0 || distSq > R2) continue;

        const qPos = qy * w + qx;
        if (flag[qPos] !== KNOWN) continue;

        const dist = Math.sqrt(distSq);
        const dir = Math.abs(rx * gxT + ry * gyT) / dist;
        const dst = 1.0 / (distSq * dist);
        const lev = 1.0 / (1.0 + Math.abs(T[pos] - T[qPos]));
        const weight = Math.max(dir, 0.15) * dst * lev;

        // First-order local image gradient extrapolation at q (when neighbors of q are KNOWN)
        let gradRx = 0, gradRy = 0;
        let gradGx = 0, gradGy = 0;
        let gradBx = 0, gradBy = 0;

        if (qx > 0 && qx < w - 1 && flag[qPos - 1] === KNOWN && flag[qPos + 1] === KNOWN) {
          gradRx = (bufR[qPos + 1] - bufR[qPos - 1]) * 0.5;
          gradGx = (bufG[qPos + 1] - bufG[qPos - 1]) * 0.5;
          gradBx = (bufB[qPos + 1] - bufB[qPos - 1]) * 0.5;
        }
        if (qy > 0 && qy < h - 1 && flag[qPos - w] === KNOWN && flag[qPos + w] === KNOWN) {
          gradRy = (bufR[qPos + w] - bufR[qPos - w]) * 0.5;
          gradGy = (bufG[qPos + w] - bufG[qPos - w]) * 0.5;
          gradBy = (bufB[qPos + w] - bufB[qPos - w]) * 0.5;
        }

        // Damped gradient transport prevents overshoots on high-contrast photo edges
        const damp = 0.55;
        const qr = bufR[qPos];
        const qg = bufG[qPos];
        const qb = bufB[qPos];
        if (qr < minR) minR = qr;
        if (qr > maxR) maxR = qr;
        if (qg < minG) minG = qg;
        if (qg > maxG) maxG = qg;
        if (qb < minB) minB = qb;
        if (qb > maxB) maxB = qb;

        sumR += weight * (qr + damp * (gradRx * rx + gradRy * ry));
        sumG += weight * (qg + damp * (gradGx * rx + gradGy * ry));
        sumB += weight * (qb + damp * (gradBx * rx + gradBy * ry));
        sumW += weight;
      }
    }

    if (sumW > eps) {
      bufR[pos] = clamp(sumR / sumW, minR, maxR);
      bufG[pos] = clamp(sumG / sumW, minG, maxG);
      bufB[pos] = clamp(sumB / sumW, minB, maxB);
    }

    // Advance narrow band to 4-connected INSIDE neighbors
    const nbs: Array<[number, number]> = [
      [px - 1, py],
      [px + 1, py],
      [px, py - 1],
      [px, py + 1],
    ];
    for (let k = 0; k < 4; k++) {
      const nx = nbs[k][0];
      const ny = nbs[k][1];
      if (nx <= 0 || nx >= w - 1 || ny <= 0 || ny >= h - 1) continue;
      const nPos = ny * w + nx;
      if (flag[nPos] === KNOWN) continue;

      const t1 = solveEikonal(ny - 1, nx, ny, nx - 1, w, h, flag, T);
      const t2 = solveEikonal(ny + 1, nx, ny, nx - 1, w, h, flag, T);
      const t3 = solveEikonal(ny - 1, nx, ny, nx + 1, w, h, flag, T);
      const t4 = solveEikonal(ny + 1, nx, ny, nx + 1, w, h, flag, T);
      const bestT = Math.min(t1, t2, t3, t4);

      if (bestT < T[nPos]) {
        T[nPos] = bestT;
        flag[nPos] = BAND;
        heap.push(nPos, bestT);
      }
    }
  }

  // Write reconstructed pixels back into RGBA buffer (only masked pixels are modified!)
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    rgba[i * 4] = Math.round(clamp(bufR[i], 0, 255));
    rgba[i * 4 + 1] = Math.round(clamp(bufG[i], 0, 255));
    rgba[i * 4 + 2] = Math.round(clamp(bufB[i], 0, 255));
    rgba[i * 4 + 3] = 255;
  }
}

/**
 * Navier-Stokes / Isophote-Guided Harmonic Diffusion Inpainting.
 * Runs Telea initialization followed by anisotropic edge-preserving PDE relaxation
 * (SOR Gauss-Seidel) to smoothly transport image contours across strokes.
 */
function runNavierStokesDiffusion(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  w: number,
  h: number,
  radius: number
): void {
  // Warm-start with Telea FMM for fast global convergence
  runTeleaInpainting(rgba, mask, w, h, radius);

  const n = w * h;
  const r = new Float32Array(n);
  const g = new Float32Array(n);
  const b = new Float32Array(n);
  const maskedIndices: number[] = [];

  for (let i = 0; i < n; i++) {
    r[i] = rgba[i * 4];
    g[i] = rgba[i * 4 + 1];
    b[i] = rgba[i * 4 + 2];
    if (mask[i]) maskedIndices.push(i);
  }

  // Anisotropic isophote-weighted SOR diffusion passes
  const iterations = Math.min(55, 22 + radius * 4);
  const omega = 1.42;

  for (let iter = 0; iter < iterations; iter++) {
    for (let k = 0; k < maskedIndices.length; k++) {
      const i = maskedIndices[k];
      const x = i % w;
      const y = (i - x) / w;
      if (x <= 1 || x >= w - 2 || y <= 1 || y >= h - 2) continue;

      // Compute orthogonal smoothness weights to preserve horizontal/vertical lines
      const l = i - 1;
      const rt = i + 1;
      const u = i - w;
      const dn = i + w;

      const gradX =
        Math.abs(r[rt] - r[l]) + Math.abs(g[rt] - g[l]) + Math.abs(b[rt] - b[l]);
      const gradY =
        Math.abs(r[dn] - r[u]) + Math.abs(g[dn] - g[u]) + Math.abs(b[dn] - b[u]);

      // Diffuse strongly along the isophote (lower gradient direction)
      const wx = 1 / (1 + gradX * 0.04);
      const wy = 1 / (1 + gradY * 0.04);
      const wSum = 2 * wx + 2 * wy;

      const targetR = (wx * (r[l] + r[rt]) + wy * (r[u] + r[dn])) / wSum;
      const targetG = (wx * (g[l] + g[rt]) + wy * (g[u] + g[dn])) / wSum;
      const targetB = (wx * (b[l] + b[rt]) + wy * (b[u] + b[dn])) / wSum;

      r[i] = clamp(r[i] + omega * (targetR - r[i]), 0, 255);
      g[i] = clamp(g[i] + omega * (targetG - g[i]), 0, 255);
      b[i] = clamp(b[i] + omega * (targetB - b[i]), 0, 255);
    }
  }

  for (let k = 0; k < maskedIndices.length; k++) {
    const i = maskedIndices[k];
    rgba[i * 4] = Math.round(r[i]);
    rgba[i * 4 + 1] = Math.round(g[i]);
    rgba[i * 4 + 2] = Math.round(b[i]);
    rgba[i * 4 + 3] = 255;
  }
}

/**
 * Smooth Gradient Plane + Micro-Grain Reconstruction.
 * Ideal for solid or linear-gradient UI cards (such as GPS Map Camera panels),
 * blending fitted plane colors seamlessly into unmasked pixels with zero seams.
 */
function runGradientPlaneReconstruction(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  w: number,
  h: number,
  bgPlane: BackgroundPlane
): void {
  // Estimate natural background noise std-dev from unmasked pixels
  let varSum = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (mask[i]) continue;
      const p = evalPlane(bgPlane, x, y);
      const diff =
        (rgba[i * 4] - p.r + (rgba[i * 4 + 1] - p.g) + (rgba[i * 4 + 2] - p.b)) / 3;
      varSum += diff * diff;
      count++;
    }
  }
  const noiseStd = Math.min(4.5, Math.sqrt(varSum / Math.max(1, count)) * 0.45);

  // Deterministic lightweight hash for subtle natural grain matching
  const hashNoise = (x: number, y: number) => {
    const hVal = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return ((hVal - Math.floor(hVal)) * 2 - 1) * noiseStd;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const p = evalPlane(bgPlane, x, y);
      const n = hashNoise(x, y);
      rgba[i * 4] = Math.round(clamp(p.r + n, 0, 255));
      rgba[i * 4 + 1] = Math.round(clamp(p.g + n, 0, 255));
      rgba[i * 4 + 2] = Math.round(clamp(p.b + n, 0, 255));
      rgba[i * 4 + 3] = 255;
    }
  }
}

/**
 * Extracts a text stroke mask on the immutable original image and reconstructs
 * the clean background beneath the original text using open-source inpainting.
 */
export function reconstructRegionBackground(
  originalCanvas: HTMLCanvasElement,
  bbox: BoundingBox,
  style: TextStyle,
  method: InpaintMethod = 'telea',
  maskExpansion = 2,
  inpaintRadius = 5
): ReconstructedPatch {
  const imgW = originalCanvas.width;
  const imgH = originalCanvas.height;
  const ctx = originalCanvas.getContext('2d', { willReadFrequently: true })!;

  // Generous context margin around the bbox so inpainting samples clean surrounding background
  const pad = clamp(Math.round(Math.max(10, bbox.height * 0.42)), 8, 26);
  const patchX = clamp(Math.floor(bbox.x - pad), 0, imgW - 1);
  const patchY = clamp(Math.floor(bbox.y - pad), 0, imgH - 1);
  const patchX1 = clamp(Math.ceil(bbox.x + bbox.width + pad), patchX + 1, imgW);
  const patchY1 = clamp(Math.ceil(bbox.y + bbox.height + pad), patchY + 1, imgH);
  const patchW = patchX1 - patchX;
  const patchH = patchY1 - patchY;

  const innerX = Math.max(2, Math.floor(bbox.x) - patchX);
  const innerY = Math.max(2, Math.floor(bbox.y) - patchY);
  const innerW = Math.min(patchW - innerX - 2, Math.max(1, Math.ceil(bbox.width)));
  const innerH = Math.min(patchH - innerY - 2, Math.max(1, Math.ceil(bbox.height)));

  const imgData = ctx.getImageData(patchX, patchY, patchW, patchH);
  const rgba = new Uint8ClampedArray(imgData.data);

  // 1. Estimate local background plane around the region perimeter
  const bgPlane = estimateBackgroundPlane(
    rgba,
    patchW,
    patchH,
    innerX,
    innerY,
    innerW,
    innerH
  );

  // 2. Extract surgical glyph stroke removal mask (not a blind rectangle)
  const mask = buildTextStrokeMask(
    rgba,
    patchW,
    patchH,
    innerX,
    innerY,
    innerW,
    innerH,
    bgPlane,
    style,
    maskExpansion
  );

  // 3. Reconstruct background over the masked stroke pixels
  if (method === 'gradient') {
    runGradientPlaneReconstruction(rgba, mask, patchW, patchH, bgPlane);
  } else if (method === 'navier-stokes') {
    runNavierStokesDiffusion(rgba, mask, patchW, patchH, inpaintRadius);
  } else {
    runTeleaInpainting(rgba, mask, patchW, patchH, inpaintRadius);
  }

  // 4. Write clean reconstructed patch canvas
  const cleanCanvas = document.createElement('canvas');
  cleanCanvas.width = patchW;
  cleanCanvas.height = patchH;
  const cleanCtx = cleanCanvas.getContext('2d')!;
  const outImgData = new ImageData(rgba, patchW, patchH);
  cleanCtx.putImageData(outImgData, 0, 0);

  // 5. Build visual inspection mask canvas (teal translucent mask for user verification)
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = patchW;
  maskCanvas.height = patchH;
  const maskCtx = maskCanvas.getContext('2d')!;
  const maskImg = maskCtx.createImageData(patchW, patchH);
  let maskedPixelCount = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) {
      maskedPixelCount++;
      maskImg.data[i * 4] = 20; // Teal R
      maskImg.data[i * 4 + 1] = 184; // Teal G
      maskImg.data[i * 4 + 2] = 166; // Teal B
      maskImg.data[i * 4 + 3] = 165;
    }
  }
  maskCtx.putImageData(maskImg, 0, 0);

  return {
    patchX,
    patchY,
    patchW,
    patchH,
    cleanCanvas,
    maskCanvas,
    maskedPixelCount,
  };
}

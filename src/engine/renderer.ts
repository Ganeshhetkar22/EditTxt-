import {
  FitDiagnostic,
  RegionEdit,
  TextRegion,
  TextStyle,
  resolveRegionStyle,
} from '../types/editor';
import { ReconstructedPatch, reconstructRegionBackground } from './inpainting';
import { hexToRgb } from './styleAnalyzer';

export interface RenderOutput {
  diagnostics: Record<string, FitDiagnostic>;
  activeMaskPatches: ReconstructedPatch[];
}

export function buildPatchCacheKey(
  imageKey: string,
  region: TextRegion,
  edit: RegionEdit
): string {
  const b = region.bbox;
  return `${imageKey}|${region.id}|${b.x},${b.y},${b.width},${b.height}|${edit.inpaintMethod}|${edit.maskExpansion}|${edit.inpaintRadius}`;
}

export function isEditActive(region: TextRegion, edit?: RegionEdit): boolean {
  if (!edit) return false;
  if (edit.removeOnly) return true;
  if (edit.replacementText !== region.correctedOriginalText) return true;
  if (edit.offsetX !== 0 || edit.offsetY !== 0) return true;
  if (edit.styleOverrides && Object.keys(edit.styleOverrides).length > 0) return true;
  return false;
}

/**
 * Measures a line of text accurately including custom letterSpacing.
 */
function measureTrackedLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  letterSpacing: number
): number {
  if (!line) return 0;
  const base = ctx.measureText(line).width;
  if (!letterSpacing || line.length <= 1) return base;
  return Math.max(0, base + letterSpacing * (line.length - 1));
}

/**
 * Renders a line of text with exact letterSpacing support across all browsers.
 */
function drawTrackedLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  x: number,
  y: number,
  align: TextStyle['align'],
  letterSpacing: number,
  strokeOnly = false
): void {
  if (!line) return;

  if (!letterSpacing || Math.abs(letterSpacing) < 0.05) {
    ctx.textAlign = align;
    if (strokeOnly) ctx.strokeText(line, x, y);
    else ctx.fillText(line, x, y);
    return;
  }

  const totalW = measureTrackedLine(ctx, line, letterSpacing);
  let cursorX = x;
  if (align === 'center') cursorX = x - totalW / 2;
  else if (align === 'right') cursorX = x - totalW;

  ctx.textAlign = 'left';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (strokeOnly) ctx.strokeText(ch, cursorX, y);
    else ctx.fillText(ch, cursorX, y);
    cursorX += ctx.measureText(ch).width + letterSpacing;
  }
}

/**
 * Non-destructive full-resolution image renderer.
 * ALWAYS starts from a clean copy of the immutable original image, removes original text
 * via cached stroke-masked inpainting, and renders replacement text in the matched style.
 * Never overlays new text on top of original text and never accumulates duplicate text layers.
 */
export function renderEditedCanvas(
  targetCanvas: HTMLCanvasElement,
  originalCanvas: HTMLCanvasElement,
  imageKey: string,
  regions: TextRegion[],
  edits: Record<string, RegionEdit>,
  patchCache: Map<string, ReconstructedPatch>,
  options: { showMaskOverlay?: boolean } = {}
): RenderOutput {
  const imgW = originalCanvas.width;
  const imgH = originalCanvas.height;

  if (targetCanvas.width !== imgW || targetCanvas.height !== imgH) {
    targetCanvas.width = imgW;
    targetCanvas.height = imgH;
  }

  const ctx = targetCanvas.getContext('2d')!;
  ctx.clearRect(0, 0, imgW, imgH);

  // Step 1: Always draw the pristine, unmodified original image as the base layer
  ctx.drawImage(originalCanvas, 0, 0);

  const diagnostics: Record<string, FitDiagnostic> = {};
  const activeMaskPatches: ReconstructedPatch[] = [];

  // Step 2: Gather active edited regions (strictly 1 replacement object per region ID)
  const activePairs: Array<{ region: TextRegion; edit: RegionEdit; patch: ReconstructedPatch }> = [];

  for (const region of regions) {
    const edit = edits[region.id];
    if (!isEditActive(region, edit)) continue;

    const cacheKey = buildPatchCacheKey(imageKey, region, edit);
    let patch = patchCache.get(cacheKey);
    if (!patch) {
      patch = reconstructRegionBackground(
        originalCanvas,
        region.bbox,
        region.originalStyle,
        edit.inpaintMethod,
        edit.maskExpansion,
        edit.inpaintRadius
      );
      patchCache.set(cacheKey, patch);
    }

    activePairs.push({ region, edit, patch });
    activeMaskPatches.push(patch);
  }

  // Step 3: Remove ALL original text first by compositing clean reconstructed background patches
  for (const { patch } of activePairs) {
    ctx.drawImage(patch.cleanCanvas, patch.patchX, patch.patchY);
  }

  // Optional: draw mask overlay when user inspects removal masks
  if (options.showMaskOverlay) {
    for (const { patch } of activePairs) {
      ctx.drawImage(patch.maskCanvas, patch.patchX, patch.patchY);
    }
  }

  // Step 4: Render replacement text cleanly onto the reconstructed background
  for (const { region, edit } of activePairs) {
    if (edit.removeOnly) continue;
    const replacement = edit.replacementText;
    if (!replacement || replacement.trim().length === 0) continue;

    const style = resolveRegionStyle(region, edit);
    const lines = replacement.split(/\r?\n/);

    // Intelligent Text Fitting: compute safe horizontal allowance while preserving panel/image bounds
    const bbox = region.bbox;
    const marginGuard = 14;
    const roomRight = Math.max(bbox.width, imgW - (bbox.x + edit.offsetX) - marginGuard);
    const roomLeft = Math.max(bbox.width, bbox.x + bbox.width + edit.offsetX - marginGuard);

    let maxAllowedWidth = bbox.width * 1.18;
    if (style.align === 'left') {
      // Allow modest overflow into clean space to the right, bounded by image edge
      maxAllowedWidth = Math.min(roomRight, Math.max(bbox.width * 1.32, bbox.width + 64));
    } else if (style.align === 'right') {
      maxAllowedWidth = Math.min(roomLeft, Math.max(bbox.width * 1.32, bbox.width + 64));
    } else {
      const halfRoom = Math.min(
        bbox.x + bbox.width / 2 + edit.offsetX - marginGuard,
        imgW - (bbox.x + bbox.width / 2 + edit.offsetX) - marginGuard
      );
      maxAllowedWidth = Math.min(Math.max(bbox.width, halfRoom * 2), bbox.width * 1.32);
    }

    // Check whether user manually overrode fontSize — if not, auto-fit gently when replacement is longer
    const userSetFontSize = edit.styleOverrides && edit.styleOverrides.fontSize !== undefined;
    let effectiveFontSize = style.fontSize;
    let scaleFactor = 1.0;

    ctx.save();
    ctx.font = `${style.fontStyle} ${style.fontWeight} ${effectiveFontSize}px ${style.fontFamily}`;
    const widestNatural = Math.max(
      ...lines.map((ln) => measureTrackedLine(ctx, ln, style.letterSpacing))
    );

    let overflows = false;
    let fitMessage: string | null = null;

    if (widestNatural > maxAllowedWidth && widestNatural > 0) {
      if (!userSetFontSize) {
        const neededScale = maxAllowedWidth / widestNatural;
        const clampedScale = Math.max(0.68, neededScale);
        scaleFactor = Math.round(clampedScale * 100) / 100;
        effectiveFontSize = Math.max(8, Math.round(style.fontSize * clampedScale * 2) / 2);

        ctx.font = `${style.fontStyle} ${style.fontWeight} ${effectiveFontSize}px ${style.fontFamily}`;
        const scaledWidth = Math.max(
          ...lines.map((ln) => measureTrackedLine(ctx, ln, style.letterSpacing * clampedScale))
        );

        if (scaledWidth > maxAllowedWidth * 1.02) {
          overflows = true;
          fitMessage = `Text is significantly longer than the original region (${Math.round(
            (widestNatural / bbox.width) * 100
          )}% width). Auto-scaled to ${Math.round(scaleFactor * 100)}%, consider shortening text or splitting across lines.`;
        } else {
          fitMessage = `Auto-fitted font size to ${effectiveFontSize}px (${Math.round(
            scaleFactor * 100
          )}%) to prevent overlap with adjacent areas.`;
        }
      } else {
        overflows = true;
        fitMessage = `Manual font size (${effectiveFontSize}px) exceeds original region bounds. Adjust size or alignment if it touches nearby content.`;
      }
    }

    diagnostics[region.id] = {
      regionId: region.id,
      scaleFactor,
      overflows,
      message: fitMessage,
    };

    // Anchor placement matching original ink start & baseline
    let anchorX = bbox.x + style.inkOffsetX + edit.offsetX;
    if (style.align === 'center') {
      anchorX = bbox.x + bbox.width / 2 + edit.offsetX;
    } else if (style.align === 'right') {
      anchorX = bbox.x + bbox.width + edit.offsetX;
    }
    const anchorY = bbox.y + bbox.height * style.baselineRatio + edit.offsetY;

    ctx.globalAlpha = style.opacity;
    ctx.font = `${style.fontStyle} ${style.fontWeight} ${effectiveFontSize}px ${style.fontFamily}`;
    ctx.textBaseline = 'alphabetic';

    if (Math.abs(style.rotation) > 0.1) {
      const cx = bbox.x + bbox.width / 2 + edit.offsetX;
      const cy = bbox.y + bbox.height / 2 + edit.offsetY;
      ctx.translate(cx, cy);
      ctx.rotate((style.rotation * Math.PI) / 180);
      ctx.translate(-cx, -cy);
    }

    // Apply matched drop shadow if detected or enabled
    if (style.shadow.enabled) {
      const sRgb = hexToRgb(style.shadow.color);
      ctx.shadowColor = `rgba(${sRgb.r}, ${sRgb.g}, ${sRgb.b}, ${style.shadow.opacity})`;
      ctx.shadowBlur = style.shadow.blur;
      ctx.shadowOffsetX = style.shadow.offsetX;
      ctx.shadowOffsetY = style.shadow.offsetY;
    } else {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }

    const lineStep = effectiveFontSize * style.lineHeight;
    const effectiveTracking = style.letterSpacing * scaleFactor;

    for (let li = 0; li < lines.length; li++) {
      const ly = anchorY + li * lineStep;
      if (style.outline.enabled && style.outline.width > 0) {
        ctx.strokeStyle = style.outline.color;
        ctx.lineWidth = style.outline.width;
        ctx.lineJoin = 'round';
        drawTrackedLine(ctx, lines[li], anchorX, ly, style.align, effectiveTracking, true);
      }
      ctx.fillStyle = style.color;
      drawTrackedLine(ctx, lines[li], anchorX, ly, style.align, effectiveTracking, false);
    }

    ctx.restore();
  }

  return { diagnostics, activeMaskPatches };
}

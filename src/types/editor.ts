export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type TextAlignment = 'left' | 'center' | 'right';
export type TextOrientation = 'horizontal' | 'vertical' | 'rotated';
export type InpaintMethod = 'telea' | 'navier-stokes' | 'gradient';
export type RegionGranularity = 'line' | 'word';

export interface TextShadowStyle {
  enabled: boolean;
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
  opacity: number;
}

export interface TextOutlineStyle {
  enabled: boolean;
  color: string;
  width: number;
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  fontStyle: 'normal' | 'italic';
  color: string;
  backgroundColor: string;
  align: TextAlignment;
  letterSpacing: number;
  lineHeight: number;
  rotation: number;
  opacity: number;
  orientation: TextOrientation;
  baselineRatio: number; // Position of baseline within bbox height (0..1)
  inkOffsetX: number; // Fine horizontal offset from bbox.x
  inkOffsetY: number; // Fine vertical offset from bbox.y
  shadow: TextShadowStyle;
  outline: TextOutlineStyle;
  estimatedCategory: 'sans-serif' | 'condensed' | 'serif' | 'monospace';
  matchConfidence: number; // 0..1 visual estimation confidence
}

export interface WordBox {
  id: string;
  text: string;
  bbox: BoundingBox;
  confidence: number;
}

export interface TextRegion {
  id: string;
  originalText: string;
  correctedOriginalText: string;
  bbox: BoundingBox;
  confidence: number;
  granularity: RegionGranularity;
  source: 'ocr' | 'manual';
  words: WordBox[];
  originalStyle: TextStyle;
  blockId?: string;
}

export interface RegionEdit {
  regionId: string;
  replacementText: string;
  removeOnly: boolean;
  styleOverrides: Partial<TextStyle>;
  offsetX: number;
  offsetY: number;
  maskExpansion: number; // 1..6 px dilation for clean stroke + halo removal
  inpaintMethod: InpaintMethod;
  inpaintRadius: number; // 3..10 px Telea/diffusion patch radius
  updatedAt: number;
}

export interface FitDiagnostic {
  regionId: string;
  scaleFactor: number; // 1.0 = exact original size, < 1.0 = shrunk to fit
  overflows: boolean;
  message: string | null;
}

export interface EditorDocumentState {
  regions: TextRegion[];
  edits: Record<string, RegionEdit>;
  selectedRegionId: string | null;
}

export interface OcrProgressState {
  active: boolean;
  stage: string;
  progress: number; // 0..100
}

export interface FontOption {
  name: string;
  cssFamily: string;
  category: 'sans-serif' | 'condensed' | 'serif' | 'monospace';
  license: string;
}

export const OPEN_SOURCE_FONTS: FontOption[] = [
  { name: 'Noto Sans', cssFamily: '"Noto Sans", sans-serif', category: 'sans-serif', license: 'SIL OFL 1.1' },
  { name: 'Open Sans', cssFamily: '"Open Sans", sans-serif', category: 'sans-serif', license: 'SIL OFL 1.1' },
  { name: 'Plus Jakarta Sans', cssFamily: '"Plus Jakarta Sans", sans-serif', category: 'sans-serif', license: 'SIL OFL 1.1' },
  { name: 'DM Sans', cssFamily: '"DM Sans", sans-serif', category: 'sans-serif', license: 'SIL OFL 1.1' },
  { name: 'Lato', cssFamily: '"Lato", sans-serif', category: 'sans-serif', license: 'SIL OFL 1.1' },
  { name: 'Source Sans 3', cssFamily: '"Source Sans 3", sans-serif', category: 'sans-serif', license: 'SIL OFL 1.1' },
  { name: 'IBM Plex Sans', cssFamily: '"IBM Plex Sans", sans-serif', category: 'sans-serif', license: 'SIL OFL 1.1' },
  { name: 'Poppins', cssFamily: '"Poppins", sans-serif', category: 'sans-serif', license: 'SIL OFL 1.1' },
  { name: 'Barlow Condensed', cssFamily: '"Barlow Condensed", sans-serif', category: 'condensed', license: 'SIL OFL 1.1' },
  { name: 'Oswald', cssFamily: '"Oswald", sans-serif', category: 'condensed', license: 'SIL OFL 1.1' },
  { name: 'Merriweather', cssFamily: '"Merriweather", serif', category: 'serif', license: 'SIL OFL 1.1' },
  { name: 'Lora', cssFamily: '"Lora", serif', category: 'serif', license: 'SIL OFL 1.1' },
  { name: 'Playfair Display', cssFamily: '"Playfair Display", serif', category: 'serif', license: 'SIL OFL 1.1' },
  { name: 'JetBrains Mono', cssFamily: '"JetBrains Mono", monospace', category: 'monospace', license: 'SIL OFL 1.1' },
  { name: 'IBM Plex Mono', cssFamily: '"IBM Plex Mono", monospace', category: 'monospace', license: 'SIL OFL 1.1' },
];

export function resolveRegionStyle(region: TextRegion, edit?: RegionEdit): TextStyle {
  if (!edit || !edit.styleOverrides) {
    return region.originalStyle;
  }
  const overrides = edit.styleOverrides;
  return {
    ...region.originalStyle,
    ...overrides,
    shadow: {
      ...region.originalStyle.shadow,
      ...(overrides.shadow || {}),
    },
    outline: {
      ...region.originalStyle.outline,
      ...(overrides.outline || {}),
    },
  };
}

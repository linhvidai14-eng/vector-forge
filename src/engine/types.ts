export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface BrushStroke {
  radius: number;
  points: Point[];
}

export type PathSegment =
  | { type: 'L'; p1: Point }
  | { type: 'C'; cp1: Point; cp2: Point; p1: Point };

export interface VectorSubpath {
  start: Point;
  segments: PathSegment[];
  closed: boolean;
}

export interface VectorShape {
  id: number;
  color: RGB;
  hex: string;
  area: number;
  subpaths: VectorSubpath[];
}

export interface VectorResult {
  width: number;
  height: number;
  shapes: VectorShape[];
  stats: {
    pathCount: number;
    subpathCount: number;
    bezierCount: number;
    lineCount: number;
    totalSegments: number;
    bezierRatio: number;
    uniqueColors: number;
    protectedRegions: number;
    durationMs: number;
  };
}

export type DetailLevel = 'low' | 'medium' | 'high';
export type ColorMode = 'unlimited' | 'custom';
export type WizardMode = 'auto' | 'basic' | 'advanced';
export type ArtworkType = 'artwork' | 'illustration';

export interface BgSeed {
  x: number;
  y: number;
}

export interface TraceOptions {
  mode: WizardMode;
  artworkType: ArtworkType;
  detail: DetailLevel;
  colorMode: ColorMode;
  customPalette: RGB[];
  removeBackground: boolean;
  bgTolerance: number;
  bgSeeds: BgSeed[];
  // Designer-facing curve, text-protect & local smooth brush controls
  protectTextAndSharp: boolean; // Auto-detect text / rectilinear shapes to keep crisp & straight
  geometricFit: boolean; // Dedicated Logo/Geometric engine: straight lines, sub-pixel sharp corners & true circles/arcs!
  roundness: number; // 0-100 global curve roundness
  simplifyLevel: number; // 0-100 global anchor reduction
  smoothBrushStrokes: BrushStroke[]; // Local brush strokes where extra rounding + anchor reduction applies
  smoothBrushStrength: number; // 0-100 intensity of painted smooth brush areas
  // Advanced overrides
  regionDeltaE: number;
  minRegionArea: number;
  smoothIterations: number;
  cornerAngleDeg: number;
  curveError: number;
  defringeStrength: number;
  preDenoise: number;
  precision: number;
}

export interface SuggestedPalette {
  count: number;
  colors: RGB[];
}

export interface LocalEnhanceOptions {
  denoiseStrength: number;
  sharpenAmount: number;
  upscaleFactor: 1 | 2 | 4 | 8;
  cleanColors: boolean;
}

export interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ExtractedLayerData {
  id: string;
  name: string;
  kind: 'background' | 'text' | 'subject' | 'element' | 'custom';
  bounds: RectBox;
  /** Full canvas RGBA (width x height) with clean alpha transparency */
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  pixelCoverage: number;
}

export const DEFAULT_TRACE_OPTIONS: TraceOptions = {
  mode: 'basic',
  artworkType: 'illustration',
  detail: 'medium',
  colorMode: 'unlimited',
  customPalette: [],
  removeBackground: false,
  bgTolerance: 18,
  bgSeeds: [],
  protectTextAndSharp: true,
  geometricFit: false,
  roundness: 55,
  simplifyLevel: 45,
  smoothBrushStrokes: [],
  smoothBrushStrength: 85,
  regionDeltaE: 12,
  minRegionArea: 14,
  smoothIterations: 3,
  cornerAngleDeg: 108,
  curveError: 1.25,
  defringeStrength: 2,
  preDenoise: 24,
  precision: 2,
};

export function rgbToHex(c: RGB): string {
  const toH = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${toH(c.r)}${toH(c.g)}${toH(c.b)}`;
}

export function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

/**
 * Derive effective tracing parameters.
 * Automatically boosts speckle cleanup & anchor reduction at high custom palette counts (24-64)
 * so rich 64-color vectors remain smooth, clean, and lightweight!
 */
export function resolveEffectiveOptions(opts: TraceOptions): TraceOptions {
  const isHighPalette = opts.colorMode === 'custom' && opts.customPalette.length >= 24;
  const paletteScale = isHighPalette
    ? Math.min(1, (opts.customPalette.length - 20) / 44) // 0..1 across 20..64 colors
    : 0;

  if (opts.mode === 'advanced') {
    return opts;
  }

  const isArtwork = opts.artworkType === 'artwork';
  const detailMap: Record<DetailLevel, { deltaE: number; minArea: number; baseErr: number }> = {
    low: {
      deltaE: isArtwork ? 24 : 20,
      minArea: isArtwork ? 34 : 28,
      baseErr: 1.8,
    },
    medium: {
      deltaE: isArtwork ? 15 : 11,
      minArea: isArtwork ? 14 : 10,
      baseErr: 1.15,
    },
    high: {
      deltaE: isArtwork ? 9 : 6.5,
      minArea: isArtwork ? 3 : 4,
      baseErr: 0.72,
    },
  };

  const d = detailMap[opts.detail];
  // At 32-64 colors, auto-boost anchor reduction & speckle cleanup slightly so output stays lightweight & silky
  const effectiveSimplify = Math.min(100, opts.simplifyLevel + Math.round(paletteScale * 26));
  const effectiveRoundness = Math.min(100, opts.roundness + Math.round(paletteScale * 18));
  const effectiveMinArea = Math.round(d.minArea * (1 + paletteScale * 1.15));

  const simplifyFactor = 0.6 + (effectiveSimplify / 100) * 2.15;
  const smoothIters = Math.round(2 + (effectiveRoundness / 100) * 5);
  const autoPreDenoise =
    opts.preDenoise >= 0
      ? opts.preDenoise
      : isArtwork
        ? opts.detail === 'high'
          ? 0
          : 18
        : opts.detail === 'high'
          ? 24
          : 38;

  return {
    ...opts,
    geometricFit: isArtwork ? true : opts.geometricFit,
    roundness: effectiveRoundness,
    simplifyLevel: effectiveSimplify,
    regionDeltaE: d.deltaE,
    minRegionArea: effectiveMinArea,
    curveError: Number((d.baseErr * simplifyFactor).toFixed(2)),
    smoothIterations: smoothIters,
    cornerAngleDeg: isArtwork ? 114 : 102,
    defringeStrength: opts.colorMode === 'custom' ? 2 : 1,
    preDenoise: autoPreDenoise,
  };
}

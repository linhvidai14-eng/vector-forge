import { autoDecomposePosterLayers, extractLayerFromBox, inpaintBackground } from './layerSplit';
import { buildPlanarVectorResult } from './planarGraph';
import { bilateralFilter3x3, buildBackgroundMask, extractLab, runLocalEnhance } from './preprocess';
import { computeSinglePalette, computeSuggestedPalettes, segmentImage } from './segment';
import {
  resolveEffectiveOptions,
  type ExtractedLayerData,
  type LocalEnhanceOptions,
  type RectBox,
  type RGB,
  type SuggestedPalette,
  type TraceOptions,
  type VectorResult,
} from './types';

export function traceImageBuffer(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  rawOptions: TraceOptions
): VectorResult {
  const t0 = performance.now();
  const opts = resolveEffectiveOptions(rawOptions);

  // Edge-preserving bilateral pre-denoise calms JPEG mosquito noise & fine surface micro-textures
  // (like knitted fabric or photo grain) while keeping crisp letter & silhouette edges razor-sharp!
  let traceRgba = rgba;
  if (opts.preDenoise > 0) {
    const sigmaColor = 12 + (opts.preDenoise / 100) * 32;
    traceRgba = bilateralFilter3x3(rgba, width, height, sigmaColor);
    if (opts.preDenoise >= 45) {
      traceRgba = bilateralFilter3x3(traceRgba, width, height, sigmaColor * 0.9);
    }
  }

  const lab = extractLab(traceRgba, width, height);
  const bgMask = buildBackgroundMask(
    traceRgba,
    lab,
    width,
    height,
    opts.removeBackground,
    opts.bgTolerance,
    opts.bgSeeds
  );
  const seg = segmentImage(traceRgba, lab, bgMask, width, height, opts);
  return buildPlanarVectorResult(seg, opts, t0);
}

export function analyzePalettesBuffer(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  removeBackground: boolean,
  bgTolerance: number
): SuggestedPalette[] {
  const lab = extractLab(rgba, width, height);
  const bgMask = buildBackgroundMask(rgba, lab, width, height, removeBackground, bgTolerance, []);
  return computeSuggestedPalettes(rgba, lab, bgMask, width, height);
}

export function generateCustomKPaletteBuffer(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  removeBackground: boolean,
  bgTolerance: number,
  k: number
): RGB[] {
  const lab = extractLab(rgba, width, height);
  const bgMask = buildBackgroundMask(rgba, lab, width, height, removeBackground, bgTolerance, []);
  return computeSinglePalette(rgba, lab, bgMask, width, height, k);
}

export function enhanceLocalBuffer(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts: LocalEnhanceOptions
): { rgba: Uint8ClampedArray; width: number; height: number; actualScale: number } {
  return runLocalEnhance(rgba, width, height, opts);
}

export function decomposePosterBuffer(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bgTolerance: number
): ExtractedLayerData[] {
  return autoDecomposePosterLayers(rgba, width, height, bgTolerance);
}

export function extractBoxLayerBuffer(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  box: RectBox,
  tolerance: number,
  inpaintSource: boolean,
  name?: string
): { layer: ExtractedLayerData; inpaintedBg?: Uint8ClampedArray } {
  const { layer, mask } = extractLayerFromBox(rgba, width, height, box, tolerance, name);
  const inpaintedBg = inpaintSource ? inpaintBackground(rgba, mask, width, height) : undefined;
  return { layer, inpaintedBg };
}

export function inpaintMaskBuffer(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number
): Uint8ClampedArray {
  return inpaintBackground(rgba, mask, width, height);
}

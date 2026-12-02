import { autoDecomposePosterLayers, extractLayerFromBox, inpaintBackground } from './layerSplit';
import { buildPlanarVectorResult } from './planarGraph';
import { buildBackgroundMask, extractLab, runLocalEnhance } from './preprocess';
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
  const lab = extractLab(rgba, width, height);
  const bgMask = buildBackgroundMask(
    rgba,
    lab,
    width,
    height,
    opts.removeBackground,
    opts.bgTolerance,
    opts.bgSeeds
  );
  const seg = segmentImage(rgba, lab, bgMask, width, height, opts);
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

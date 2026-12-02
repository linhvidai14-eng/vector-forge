import { deltaESq, labToRgb, rgbToLabTuple } from './colorSpace';
import type { BrushStroke, RGB, SuggestedPalette, TraceOptions } from './types';

export interface SegmentedImage {
  width: number;
  height: number;
  labels: Int32Array;
  regionColors: RGB[];
  regionAreas: Int32Array;
  /** 1 if region is auto-detected as crisp text or rectilinear geometric shape */
  protectedRegions: Uint8Array;
  /** Pixel mask (1 = painted by Smooth Brush) */
  brushMask: Uint8Array;
}

const SUGGESTED_COUNTS = [2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48, 64];

/**
 * Rasterize user's Smooth Brush strokes onto a WxH byte mask (1 = inside smooth brush).
 */
export function buildSmoothBrushMask(
  strokes: BrushStroke[],
  width: number,
  height: number
): Uint8Array {
  const mask = new Uint8Array(width * height);
  if (!strokes || strokes.length === 0) return mask;

  const paintDisk = (cx: number, cy: number, r: number) => {
    const r2 = r * r;
    const minX = Math.max(0, Math.floor(cx - r));
    const maxX = Math.min(width - 1, Math.ceil(cx + r));
    const minY = Math.max(0, Math.floor(cy - r));
    const maxY = Math.min(height - 1, Math.ceil(cy + r));
    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      const dy2 = dy * dy;
      const row = y * width;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        if (dx * dx + dy2 <= r2) {
          mask[row + x] = 1;
        }
      }
    }
  };

  for (const stroke of strokes) {
    const r = Math.max(4, stroke.radius);
    const pts = stroke.points;
    if (pts.length === 0) continue;
    paintDisk(pts[0].x, pts[0].y, r);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const step = Math.max(2, r * 0.35);
      const steps = Math.max(1, Math.ceil(d / step));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        paintDisk(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, r);
      }
    }
  }
  return mask;
}

/**
 * Compute a single custom K-color salient palette (for any K in 2..64).
 */
export function computeSinglePalette(
  rgba: Uint8ClampedArray,
  lab: Float32Array,
  bgMask: Uint8Array,
  width: number,
  height: number,
  k: number
): RGB[] {
  const { sampleLabs, sampleChroma, numSamples } = collectPaletteSamples(lab, bgMask, width, height);
  if (numSamples === 0) return [{ r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 0 }];
  const clampedK = Math.max(2, Math.min(64, Math.round(k)));
  const iters = clampedK >= 32 ? 8 : 11;
  const centers = kMeansSalientLab(sampleLabs, sampleChroma, numSamples, clampedK, iters);
  return centers.map(([L, a, b]) => labToRgb(L, a, b));
}

/**
 * Compute Suggested Palettes up to 64 colors (2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48, 64)
 * with chroma-salient farthest-point seeding so small vivid accents (mouth, blush, logos) are preserved.
 */
export function computeSuggestedPalettes(
  rgba: Uint8ClampedArray,
  lab: Float32Array,
  bgMask: Uint8Array,
  width: number,
  height: number
): SuggestedPalette[] {
  const { sampleLabs, sampleChroma, numSamples } = collectPaletteSamples(lab, bgMask, width, height);
  if (numSamples === 0) {
    return [{ count: 2, colors: [{ r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 0 }] }];
  }

  const results: SuggestedPalette[] = [];
  for (const k of SUGGESTED_COUNTS) {
    const iters = k >= 48 ? 7 : k >= 24 ? 9 : 11;
    const centers = kMeansSalientLab(sampleLabs, sampleChroma, numSamples, k, iters);
    const colors = centers.map(([L, a, b]) => labToRgb(L, a, b));
    results.push({ count: k, colors });
  }
  return results;
}

function collectPaletteSamples(
  lab: Float32Array,
  bgMask: Uint8Array,
  width: number,
  height: number
): { sampleLabs: number[]; sampleChroma: number[]; numSamples: number } {
  const sampleLabs: number[] = [];
  const sampleChroma: number[] = [];
  const totalPixels = width * height;
  // ~9,000 base samples keeps computing 14 palettes (up to 64 colors) under ~260ms
  const stride = Math.max(1, Math.floor(Math.sqrt(totalPixels / 9000)));

  for (let y = 1; y < height - 1; y += stride) {
    for (let x = 1; x < width - 1; x += stride) {
      const idx = y * width + x;
      if (bgMask[idx] === 1) continue;

      const lo = idx * 3;
      const L = lab[lo], a = lab[lo + 1], b = lab[lo + 2];

      const rIdx = (idx + 1) * 3;
      const dIdx = (idx + width) * 3;
      const grad =
        deltaESq(L, a, b, lab[rIdx], lab[rIdx + 1], lab[rIdx + 2]) +
        deltaESq(L, a, b, lab[dIdx], lab[dIdx + 1], lab[dIdx + 2]);
      if (grad > 180) continue;

      sampleLabs.push(L, a, b);
      sampleChroma.push(Math.hypot(a, b));
    }
  }

  // Stratified high-chroma accent scan (captures tiny vivid red mouths, pink cheeks, bright icons)
  const accentStride = Math.max(1, Math.floor(stride * 0.6));
  let accentAdded = 0;
  for (let y = 1; y < height - 1 && accentAdded < 2500; y += accentStride) {
    for (let x = 1; x < width - 1 && accentAdded < 2500; x += accentStride) {
      const idx = y * width + x;
      if (bgMask[idx] === 1) continue;
      const lo = idx * 3;
      const a = lab[lo + 1], b = lab[lo + 2];
      const chroma = Math.hypot(a, b);
      if (chroma > 44) {
        sampleLabs.push(lab[lo], a, b);
        sampleChroma.push(chroma);
        accentAdded++;
      }
    }
  }

  if (sampleLabs.length < 60) {
    for (let i = 0; i < totalPixels; i += Math.max(1, Math.floor(totalPixels / 3500))) {
      if (bgMask[i] === 1) continue;
      const lo = i * 3;
      sampleLabs.push(lab[lo], lab[lo + 1], lab[lo + 2]);
      sampleChroma.push(Math.hypot(lab[lo + 1], lab[lo + 2]));
    }
  }

  return { sampleLabs, sampleChroma, numSamples: sampleLabs.length / 3 };
}

function kMeansSalientLab(
  samples: number[],
  chromas: number[],
  n: number,
  k: number,
  iterations: number
): [number, number, number][] {
  const actualK = Math.min(k, n);
  const centers: [number, number, number][] = [];

  let seed = 0x5f3759df ^ (k * 2654435761);
  const rand = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const first = Math.floor(rand() * n) * 3;
  centers.push([samples[first], samples[first + 1], samples[first + 2]]);

  const minDistSq = new Float32Array(n);
  minDistSq.fill(1e12);

  // Reserve ~25% of seeds for strict farthest-point chroma-salient picks when k >= 8
  const salientSlots = actualK >= 8 ? Math.max(2, Math.floor(actualK * 0.25)) : 0;
  const standardSlots = actualK - salientSlots;

  for (let c = 1; c < actualK; c++) {
    const [cL, cA, cB] = centers[c - 1];
    let total = 0;
    let bestFarthestIdx = 0;
    let bestFarthestScore = -1;

    for (let i = 0; i < n; i++) {
      const o = i * 3;
      const d = deltaESq(samples[o], samples[o + 1], samples[o + 2], cL, cA, cB);
      if (d < minDistSq[i]) minDistSq[i] = d;

      const chromaWeight = 1 + chromas[i] / 32;
      const weighted = minDistSq[i] * chromaWeight;
      total += weighted;

      if (weighted > bestFarthestScore) {
        bestFarthestScore = weighted;
        bestFarthestIdx = i;
      }
    }

    if (total <= 1e-6) break;

    if (c >= standardSlots) {
      const co = bestFarthestIdx * 3;
      centers.push([samples[co], samples[co + 1], samples[co + 2]]);
    } else {
      let target = rand() * total;
      let chosen = 0;
      for (let i = 0; i < n; i++) {
        target -= minDistSq[i] * (1 + chromas[i] / 32);
        if (target <= 0) {
          chosen = i;
          break;
        }
      }
      const co = chosen * 3;
      centers.push([samples[co], samples[co + 1], samples[co + 2]]);
    }
  }

  const m = centers.length;
  const sumL = new Float64Array(m);
  const sumA = new Float64Array(m);
  const sumB = new Float64Array(m);
  const counts = new Int32Array(m);

  for (let iter = 0; iter < iterations; iter++) {
    sumL.fill(0);
    sumA.fill(0);
    sumB.fill(0);
    counts.fill(0);

    for (let i = 0; i < n; i++) {
      const o = i * 3;
      const L = samples[o], a = samples[o + 1], b = samples[o + 2];
      let bestC = 0;
      let bestD = 1e12;
      for (let c = 0; c < m; c++) {
        const d = deltaESq(L, a, b, centers[c][0], centers[c][1], centers[c][2]);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      sumL[bestC] += L;
      sumA[bestC] += a;
      sumB[bestC] += b;
      counts[bestC]++;
    }

    for (let c = 0; c < m; c++) {
      if (counts[c] > 0) {
        centers[c] = [sumL[c] / counts[c], sumA[c] / counts[c], sumB[c] / counts[c]];
      }
    }
  }

  const order = Array.from({ length: m }, (_, i) => i).sort((a, b) => counts[b] - counts[a]);
  return order.map((i) => centers[i]);
}

/**
 * Detect crisp text characters & rectilinear geometric shapes automatically so
 * global curve rounding never melts thin typography or rectangular frames!
 *
 * Heuristic (fast O(W*H)):
 * - Text glyph signature: compact area (10 px .. 0.45% of image), thin stroke ratio
 *   (perimeter^2 / area >= 22), and strong Lab contrast against bordering neighbors (avg deltaE >= 28).
 * - Rectilinear box/bar signature: bounding-box fill ratio >= 0.86 (clean rectangles/stripes)
 *   and moderate+ contrast (avg deltaE >= 22).
 */
function detectProtectedTextAndSharpRegions(
  labels: Int32Array,
  regionColors: RGB[],
  regionAreas: Int32Array,
  width: number,
  height: number,
  enabled: boolean
): Uint8Array {
  const numRegions = regionColors.length;
  const protectedFlags = new Uint8Array(numRegions);
  if (!enabled || numRegions === 0) return protectedFlags;

  const regLab = regionColors.map((c) => rgbToLabTuple(c.r, c.g, c.b));
  const minX = new Int32Array(numRegions).fill(width);
  const maxX = new Int32Array(numRegions).fill(-1);
  const minY = new Int32Array(numRegions).fill(height);
  const maxY = new Int32Array(numRegions).fill(-1);
  const perimeter = new Int32Array(numRegions);
  const contrastSum = new Float64Array(numRegions);
  const contrastCount = new Int32Array(numRegions);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const r = labels[row + x];
      if (r < 0) continue;
      if (x < minX[r]) minX[r] = x;
      if (x > maxX[r]) maxX[r] = x;
      if (y < minY[r]) minY[r] = y;
      if (y > maxY[r]) maxY[r] = y;

      const checkNb = (nb: number) => {
        if (nb === r) return;
        perimeter[r]++;
        if (nb >= 0) {
          const d = Math.sqrt(
            deltaESq(
              regLab[r][0],
              regLab[r][1],
              regLab[r][2],
              regLab[nb][0],
              regLab[nb][1],
              regLab[nb][2]
            )
          );
          contrastSum[r] += d;
          contrastCount[r]++;
        }
      };

      checkNb(x > 0 ? labels[row + x - 1] : -1);
      checkNb(x < width - 1 ? labels[row + x + 1] : -1);
      checkNb(y > 0 ? labels[row + x - width] : -1);
      checkNb(y < height - 1 ? labels[row + x + width] : -1);
    }
  }

  const maxTextArea = Math.max(700, Math.min(2600, Math.floor(width * height * 0.0024)));
  const maxGlyphDim = Math.min(width, height) * 0.15;

  for (let r = 0; r < numRegions; r++) {
    const area = regionAreas[r];
    if (area < 3) continue;
    const bw = maxX[r] - minX[r] + 1;
    const bh = maxY[r] - minY[r] + 1;
    if (bw <= 0 || bh <= 0) continue;

    const p = perimeter[r];
    const avgContrast = contrastCount[r] > 0 ? contrastSum[r] / contrastCount[r] : 40;
    const compactness = (p * p) / area; // Circle = 12.6, Square = 16, Thin text glyphs = 25..180
    const rectFill = area / (bw * bh);

    // 1a. Tiny high-contrast micro-typography glyphs (6px-18px body text like posters/captions)
    const isMicroGlyph =
      area >= 3 &&
      area <= 75 &&
      avgContrast >= 35 &&
      bw <= 20 &&
      bh <= 20;

    // 1b. High-contrast compact text glyphs & fine small typography (excludes huge flowing curves & soft 3D shading!)
    const isTextLike =
      area >= 8 &&
      area <= maxTextArea &&
      avgContrast >= 32 &&
      compactness >= 24 &&
      bw <= maxGlyphDim &&
      bh <= maxGlyphDim;

    // 2. Crisp rectilinear rectangles / bars / rules / geometric frames
    const isRectilinear =
      area >= 48 &&
      avgContrast >= 26 &&
      rectFill >= 0.90 &&
      bw >= 6 &&
      bh >= 6;

    if (isMicroGlyph || isTextLike || isRectilinear) {
      protectedFlags[r] = 1;
    }
  }

  return protectedFlags;
}

/**
 * Segment image into clean, connected planar regions with:
 * - Automatic Text / Rectilinear Shape protection (never eroded by label smoothing!)
 * - Localized Smooth Brush boosting (extra 5x5 circular majority passes ONLY where user painted!)
 */
export function segmentImage(
  rgba: Uint8ClampedArray,
  lab: Float32Array,
  bgMask: Uint8Array,
  width: number,
  height: number,
  opts: TraceOptions
): SegmentedImage {
  const n = width * height;
  let labels: Int32Array = new Int32Array(n);
  labels.fill(-1);

  const brushMask = buildSmoothBrushMask(opts.smoothBrushStrokes, width, height);
  const hasBrush = opts.smoothBrushStrokes.length > 0;
  const globalSmoothPasses =
    opts.roundness >= 75 ? 3 : opts.roundness >= 40 ? 2 : opts.roundness >= 15 ? 1 : 0;
  const brushExtraPasses = hasBrush ? Math.max(2, Math.round((opts.smoothBrushStrength / 100) * 4)) : 0;

  if (opts.colorMode === 'custom' && opts.customPalette.length >= 2) {
    const palLab = opts.customPalette.map((c) => rgbToLabTuple(c.r, c.g, c.b));
    const paletteAssign = new Int16Array(n);
    paletteAssign.fill(-1);

    for (let i = 0; i < n; i++) {
      if (bgMask[i] === 1) continue;
      const lo = i * 3;
      const L = lab[lo], a = lab[lo + 1], b = lab[lo + 2];
      let bestIdx = 0;
      let bestD = 1e12;
      for (let p = 0; p < palLab.length; p++) {
        const d = deltaESq(L, a, b, palLab[p][0], palLab[p][1], palLab[p][2]);
        if (d < bestD) {
          bestD = d;
          bestIdx = p;
        }
      }
      paletteAssign[i] = bestIdx;
    }

    if (opts.defringeStrength > 0) {
      defringeAntiAliasedEdges(paletteAssign, lab, palLab, width, height, opts.defringeStrength);
      defringePaletteLabels(paletteAssign, width, height, opts.defringeStrength);
    }

    // Build initial components FIRST to identify protected crisp text/geometric regions
    const initialCC = buildConnectedComponentsFromClasses(paletteAssign, width, height);
    const initialMerged = mergeSmallRegionsAndColorize(
      initialCC.labels,
      initialCC.numRegions,
      rgba,
      lab,
      width,
      height,
      Math.max(2, Math.floor(opts.minRegionArea * 0.5)),
      opts.customPalette,
      paletteAssign
    );
    const protectedInit = detectProtectedTextAndSharpRegions(
      initialMerged.labels,
      initialMerged.regionColors,
      initialMerged.regionAreas,
      width,
      height,
      opts.protectTextAndSharp
    );

    // Build pixel protection mask (1 = protected text/sharp shape, unless user explicitly brushed over it)
    const pixelProtect = new Uint8Array(n);
    if (opts.protectTextAndSharp) {
      for (let i = 0; i < n; i++) {
        const r = initialMerged.labels[i];
        if (r >= 0 && protectedInit[r] === 1 && brushMask[i] === 0) {
          pixelProtect[i] = 1;
        }
      }
    }

    // Global transition smoothing (skips protected text pixels!)
    if (globalSmoothPasses > 0) {
      smoothPaletteTransitions(paletteAssign, width, height, globalSmoothPasses, pixelProtect, null);
    }
    // Extra strong local smoothing strictly inside Smooth Brush painted strokes!
    if (brushExtraPasses > 0) {
      smoothPaletteTransitions(paletteAssign, width, height, brushExtraPasses, null, brushMask);
      if (opts.smoothBrushStrength >= 50) {
        smoothPalette5x5(paletteAssign, width, height, brushMask);
      }
    }

    const cc = buildConnectedComponentsFromClasses(paletteAssign, width, height);
    const finalSeg = mergeSmallRegionsAndColorize(
      cc.labels,
      cc.numRegions,
      rgba,
      lab,
      width,
      height,
      opts.minRegionArea,
      opts.customPalette,
      paletteAssign
    );
    const protectedRegions = detectProtectedTextAndSharpRegions(
      finalSeg.labels,
      finalSeg.regionColors,
      finalSeg.regionAreas,
      width,
      height,
      opts.protectTextAndSharp
    );

    return { ...finalSeg, protectedRegions, brushMask };
  } else {
    // --- Mode B: Unlimited Colors Perceptual Region Growing ---
    const tolSq = opts.regionDeltaE * opts.regionDeltaE;
    const stepTolSq = opts.regionDeltaE * 0.88 * (opts.regionDeltaE * 0.88);
    const queue = new Int32Array(n);
    let nextRegionId = 0;

    for (let i = 0; i < n; i++) {
      if (bgMask[i] === 1 || labels[i] !== -1) continue;

      const rid = nextRegionId++;
      let head = 0;
      let tail = 0;
      labels[i] = rid;
      queue[tail++] = i;

      const sLo = i * 3;
      let sumL = lab[sLo];
      let sumA = lab[sLo + 1];
      let sumB = lab[sLo + 2];
      let count = 1;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % width;
        const cy = (cur - cx) / width;
        const cLo = cur * 3;
        const cL = lab[cLo], cA = lab[cLo + 1], cB = lab[cLo + 2];
        const meanL = sumL / count;
        const meanA = sumA / count;
        const meanB = sumB / count;

        const nbs = [
          cx > 0 ? cur - 1 : -1,
          cx < width - 1 ? cur + 1 : -1,
          cy > 0 ? cur - width : -1,
          cy < height - 1 ? cur + width : -1,
        ];

        for (let k = 0; k < 4; k++) {
          const nb = nbs[k];
          if (nb < 0 || bgMask[nb] === 1 || labels[nb] !== -1) continue;
          const nLo = nb * 3;
          const nL = lab[nLo], nA = lab[nLo + 1], nB = lab[nLo + 2];
          if (
            deltaESq(nL, nA, nB, meanL, meanA, meanB) <= tolSq &&
            deltaESq(nL, nA, nB, cL, cA, cB) <= stepTolSq
          ) {
            labels[nb] = rid;
            queue[tail++] = nb;
            sumL += nL;
            sumA += nA;
            sumB += nB;
            count++;
          }
        }
      }
    }

    const merged = mergeSmallRegionsAndColorize(
      labels,
      nextRegionId,
      rgba,
      lab,
      width,
      height,
      opts.minRegionArea,
      null,
      null
    );

    const protectedRegions = detectProtectedTextAndSharpRegions(
      merged.labels,
      merged.regionColors,
      merged.regionAreas,
      width,
      height,
      opts.protectTextAndSharp
    );

    const pixelProtect = new Uint8Array(n);
    if (opts.protectTextAndSharp) {
      for (let i = 0; i < n; i++) {
        const r = merged.labels[i];
        if (r >= 0 && protectedRegions[r] === 1 && brushMask[i] === 0) {
          pixelProtect[i] = 1;
        }
      }
    }

    if (globalSmoothPasses > 0) {
      smoothRegionLabelsInt32(merged.labels, width, height, Math.min(2, globalSmoothPasses), pixelProtect, null);
    }
    if (brushExtraPasses > 0) {
      smoothRegionLabelsInt32(merged.labels, width, height, brushExtraPasses, null, brushMask);
    }

    return { ...merged, protectedRegions, brushMask };
  }
}

function smoothPaletteTransitions(
  assign: Int16Array,
  width: number,
  height: number,
  passes: number,
  protectMask: Uint8Array | null,
  restrictMask: Uint8Array | null
): void {
  const copy = new Int16Array(assign.length);
  const nbs = new Int16Array(9);

  for (let p = 0; p < passes; p++) {
    copy.set(assign);
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (restrictMask && restrictMask[idx] === 0) continue;
        if (protectMask && protectMask[idx] === 1) continue;

        const center = copy[idx];
        if (center < 0) continue;
        if (
          copy[idx - 1] === center &&
          copy[idx + 1] === center &&
          copy[idx - width] === center &&
          copy[idx + width] === center
        ) {
          continue;
        }

        nbs[0] = copy[idx - width - 1];
        nbs[1] = copy[idx - width];
        nbs[2] = copy[idx - width + 1];
        nbs[3] = copy[idx - 1];
        nbs[4] = center;
        nbs[5] = copy[idx + 1];
        nbs[6] = copy[idx + width - 1];
        nbs[7] = copy[idx + width];
        nbs[8] = copy[idx + width + 1];

        let bestLabel = center;
        let bestCount = 0;
        let validCount = 0;
        for (let i = 0; i < 9; i++) {
          const cand = nbs[i];
          if (cand < 0) continue;
          validCount++;
          let cnt = 0;
          for (let j = 0; j < 9; j++) if (nbs[j] === cand) cnt++;
          if (cnt > bestCount) {
            bestCount = cnt;
            bestLabel = cand;
          }
        }
        if (bestLabel !== center && bestCount >= Math.max(5, Math.floor(validCount / 2) + 1)) {
          assign[idx] = bestLabel;
        }
      }
    }
  }
}

/**
 * 5x5 circular majority filter strictly inside Smooth Brush painted strokes:
 * turns jagged shading bands into wide, organic sweeping curves!
 */
function smoothPalette5x5(
  assign: Int16Array,
  width: number,
  height: number,
  brushMask: Uint8Array
): void {
  const copy = new Int16Array(assign.length);
  copy.set(assign);
  const offsets: [number, number][] = [];
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx * dx + dy * dy <= 5) offsets.push([dx, dy]); // 21-pixel circular disk
    }
  }
  const counts = new Map<number, number>();

  for (let y = 2; y < height - 2; y++) {
    const row = y * width;
    for (let x = 2; x < width - 2; x++) {
      const idx = row + x;
      if (brushMask[idx] === 0) continue;
      const center = copy[idx];
      if (center < 0) continue;
      if (
        copy[idx - 1] === center &&
        copy[idx + 1] === center &&
        copy[idx - width] === center &&
        copy[idx + width] === center
      ) {
        continue;
      }

      counts.clear();
      let valid = 0;
      for (let k = 0; k < offsets.length; k++) {
        const v = copy[idx + offsets[k][1] * width + offsets[k][0]];
        if (v < 0) continue;
        valid++;
        counts.set(v, (counts.get(v) || 0) + 1);
      }
      let best = center;
      let bestCnt = 0;
      for (const [lbl, cnt] of counts.entries()) {
        if (cnt > bestCnt) {
          bestCnt = cnt;
          best = lbl;
        }
      }
      if (best !== center && bestCnt > valid * 0.52) {
        assign[idx] = best;
      }
    }
  }
}

function smoothRegionLabelsInt32(
  labels: Int32Array,
  width: number,
  height: number,
  passes: number,
  protectMask: Uint8Array | null,
  restrictMask: Uint8Array | null
): void {
  const copy = new Int32Array(labels.length);
  const nbs = new Int32Array(9);

  for (let p = 0; p < passes; p++) {
    copy.set(labels);
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (restrictMask && restrictMask[idx] === 0) continue;
        if (protectMask && protectMask[idx] === 1) continue;

        const center = copy[idx];
        if (center < 0) continue;
        if (
          copy[idx - 1] === center &&
          copy[idx + 1] === center &&
          copy[idx - width] === center &&
          copy[idx + width] === center
        ) {
          continue;
        }

        nbs[0] = copy[idx - width - 1];
        nbs[1] = copy[idx - width];
        nbs[2] = copy[idx - width + 1];
        nbs[3] = copy[idx - 1];
        nbs[4] = center;
        nbs[5] = copy[idx + 1];
        nbs[6] = copy[idx + width - 1];
        nbs[7] = copy[idx + width];
        nbs[8] = copy[idx + width + 1];

        let bestLabel = center;
        let bestCount = 0;
        for (let i = 0; i < 9; i++) {
          const cand = nbs[i];
          if (cand < 0) continue;
          let cnt = 0;
          for (let j = 0; j < 9; j++) if (nbs[j] === cand) cnt++;
          if (cnt > bestCount) {
            bestCount = cnt;
            bestLabel = cand;
          }
        }
        if (bestLabel !== center && bestCount >= 5) {
          labels[idx] = bestLabel;
        }
      }
    }
  }
}

/**
 * Perceptual Anti-Aliasing Defringe:
 * Detects 1-2px JPEG/anti-aliasing halo pixels sitting between two DIFFERENT opposite-side colors A & B
 * whose palette color C lies perceptually on the CIELAB line segment A--B (e.g. gray halo between black
 * stroke and white background), and snaps them cleanly to whichever of A or B is closer to the pixel!
 * Because A and B must differ (A !== B), genuine thin strokes on uniform backgrounds are NEVER erased.
 */
function defringeAntiAliasedEdges(
  assign: Int16Array,
  lab: Float32Array,
  palLab: [number, number, number][],
  width: number,
  height: number,
  strength: number
): void {
  const numColors = palLab.length;
  if (numColors < 3) return;

  // Precompute which palette index C lies perceptually between pair (A, B) for O(1) pixel lookup!
  // Only practical when numColors <= 64 (max 64^3 = 262k tiny checks -> < 1ms!)
  const isBetween = new Uint8Array(numColors * numColors * numColors);
  for (let a = 0; a < numColors; a++) {
    const [La, Aa, Ba] = palLab[a];
    for (let b = a + 1; b < numColors; b++) {
      const [Lb, Ab, Bb] = palLab[b];
      const vL = Lb - La;
      const vA = Ab - Aa;
      const vB = Bb - Ba;
      const lenSq = vL * vL + vA * vA + vB * vB;
      if (lenSq < 225) continue; // DeltaE(A, B) must be >= 15 (a genuine color edge)
      const maxPerpSq = Math.max(100, lenSq * 0.068); // perp <= max(10, 0.26 * distAB)

      for (let c = 0; c < numColors; c++) {
        if (c === a || c === b) continue;
        const wL = palLab[c][0] - La;
        const wA = palLab[c][1] - Aa;
        const wB = palLab[c][2] - Ba;
        const t = (wL * vL + wA * vA + wB * vB) / lenSq;
        if (t <= 0.06 || t >= 0.94) continue;
        const pL = wL - t * vL;
        const pA = wA - t * vA;
        const pB = wB - t * vB;
        const perpSq = pL * pL + pA * pA + pB * pB;
        if (perpSq <= maxPerpSq) {
          isBetween[(a * numColors + b) * numColors + c] = 1;
          isBetween[(b * numColors + a) * numColors + c] = 1;
        }
      }
    }
  }

  const copy = new Int16Array(assign.length);
  const passes = Math.min(3, Math.max(1, strength));
  const pairs: [number, number, number, number][] = [
    [-1, 0, 1, 0],
    [0, -1, 0, 1],
    [-1, -1, 1, 1],
    [-1, 1, 1, -1],
    [-2, 0, 2, 0],
    [0, -2, 0, 2],
  ];

  for (let pass = 0; pass < passes; pass++) {
    copy.set(assign);
    for (let y = 2; y < height - 2; y++) {
      const row = y * width;
      for (let x = 2; x < width - 2; x++) {
        const idx = row + x;
        const c = copy[idx];
        if (c < 0) continue;

        let snapped = -1;
        for (let k = 0; k < pairs.length; k++) {
          const [dx1, dy1, dx2, dy2] = pairs[k];
          const a = copy[(y + dy1) * width + (x + dx1)];
          const b = copy[(y + dy2) * width + (x + dx2)];
          if (a < 0 || b < 0 || a === b || a === c || b === c) continue;
          if (isBetween[(a * numColors + b) * numColors + c] === 1) {
            const lo = idx * 3;
            const dA = deltaESq(lab[lo], lab[lo + 1], lab[lo + 2], palLab[a][0], palLab[a][1], palLab[a][2]);
            const dB = deltaESq(lab[lo], lab[lo + 1], lab[lo + 2], palLab[b][0], palLab[b][1], palLab[b][2]);
            snapped = dA <= dB ? a : b;
            break;
          }
        }
        if (snapped >= 0) {
          assign[idx] = snapped;
        }
      }
    }
  }
}

function defringePaletteLabels(
  assign: Int16Array,
  width: number,
  height: number,
  passes: number
): void {
  const copy = new Int16Array(assign.length);
  for (let p = 0; p < passes; p++) {
    copy.set(assign);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x;
        const c = copy[idx];
        if (c < 0) continue;

        const nbs = [copy[idx - 1], copy[idx + 1], copy[idx - width], copy[idx + width]];
        let sameAsC = 0;
        for (let k = 0; k < 4; k++) if (nbs[k] === c) sameAsC++;
        if (sameAsC <= 1) {
          let best = c;
          let bestCnt = 0;
          for (let i = 0; i < 4; i++) {
            const cand = nbs[i];
            if (cand < 0) continue;
            let cnt = 0;
            for (let j = 0; j < 4; j++) if (nbs[j] === cand) cnt++;
            if (cnt > bestCnt) {
              bestCnt = cnt;
              best = cand;
            }
          }
          if (bestCnt >= 2 && best !== c) {
            assign[idx] = best;
          }
        }
      }
    }
  }
}

function buildConnectedComponentsFromClasses(
  assign: Int16Array,
  width: number,
  height: number
): { labels: Int32Array; numRegions: number } {
  const n = width * height;
  const labels = new Int32Array(n);
  labels.fill(-1);
  const queue = new Int32Array(n);
  let nextId = 0;

  for (let i = 0; i < n; i++) {
    const cls = assign[i];
    if (cls < 0 || labels[i] !== -1) continue;
    const rid = nextId++;
    let head = 0;
    let tail = 0;
    labels[i] = rid;
    queue[tail++] = i;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % width;
      const cy = (cur - cx) / width;

      if (cx > 0 && assign[cur - 1] === cls && labels[cur - 1] === -1) {
        labels[cur - 1] = rid;
        queue[tail++] = cur - 1;
      }
      if (cx < width - 1 && assign[cur + 1] === cls && labels[cur + 1] === -1) {
        labels[cur + 1] = rid;
        queue[tail++] = cur + 1;
      }
      if (cy > 0 && assign[cur - width] === cls && labels[cur - width] === -1) {
        labels[cur - width] = rid;
        queue[tail++] = cur - width;
      }
      if (cy < height - 1 && assign[cur + width] === cls && labels[cur + width] === -1) {
        labels[cur + width] = rid;
        queue[tail++] = cur + width;
      }
    }
  }
  return { labels, numRegions: nextId };
}

function mergeSmallRegionsAndColorize(
  labels: Int32Array,
  numRegions: number,
  rgba: Uint8ClampedArray,
  lab: Float32Array,
  width: number,
  height: number,
  minArea: number,
  fixedPalette: RGB[] | null,
  paletteAssign: Int16Array | null
): {
  width: number;
  height: number;
  labels: Int32Array;
  regionColors: RGB[];
  regionAreas: Int32Array;
} {
  const n = width * height;
  const areas = new Int32Array(numRegions);
  const sumR = new Float64Array(numRegions);
  const sumG = new Float64Array(numRegions);
  const sumB = new Float64Array(numRegions);
  const sumL = new Float64Array(numRegions);
  const sumA = new Float64Array(numRegions);
  const sumLabB = new Float64Array(numRegions);
  const repClass = new Int16Array(numRegions);
  repClass.fill(-1);

  for (let i = 0; i < n; i++) {
    const r = labels[i];
    if (r < 0) continue;
    areas[r]++;
    const o = i * 4;
    sumR[r] += rgba[o];
    sumG[r] += rgba[o + 1];
    sumB[r] += rgba[o + 2];
    const lo = i * 3;
    sumL[r] += lab[lo];
    sumA[r] += lab[lo + 1];
    sumLabB[r] += lab[lo + 2];
    if (paletteAssign && repClass[r] === -1) {
      repClass[r] = paletteAssign[i];
    }
  }

  const parent = new Int32Array(numRegions);
  for (let i = 0; i < numRegions; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };

  if (minArea > 1) {
    const smallAdj = new Map<number, Map<number, number>>();
    const addAdj = (a: number, b: number) => {
      if (a === b || a < 0 || b < 0) return;
      if (areas[a] < minArea) {
        let m = smallAdj.get(a);
        if (!m) {
          m = new Map();
          smallAdj.set(a, m);
        }
        m.set(b, (m.get(b) || 0) + 1);
      }
      if (areas[b] < minArea) {
        let m = smallAdj.get(b);
        if (!m) {
          m = new Map();
          smallAdj.set(b, m);
        }
        m.set(a, (m.get(a) || 0) + 1);
      }
    };

    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const idx = row + x;
        const r = labels[idx];
        if (r < 0) continue;
        if (x + 1 < width) addAdj(r, labels[idx + 1]);
        if (y + 1 < height) addAdj(r, labels[idx + width]);
      }
    }

    const smallIds = Array.from(smallAdj.keys()).sort((a, b) => areas[a] - areas[b]);
    for (const rid of smallIds) {
      const root = find(rid);
      if (areas[root] >= minArea) continue;
      const adj = smallAdj.get(rid);
      if (!adj) continue;

      const rL = sumL[root] / areas[root];
      const rA = sumA[root] / areas[root];
      const rB = sumLabB[root] / areas[root];

      let bestTarget = -1;
      let bestScore = Infinity;

      for (const [nbRaw, borderLen] of adj.entries()) {
        const nb = find(nbRaw);
        if (nb === root) continue;
        const nL = sumL[nb] / areas[nb];
        const nA = sumA[nb] / areas[nb];
        const nB = sumLabB[nb] / areas[nb];
        const colorDist = Math.sqrt(deltaESq(rL, rA, rB, nL, nA, nB));
        const score = (colorDist + 4) / Math.sqrt(borderLen + 0.5);
        if (score < bestScore) {
          bestScore = score;
          bestTarget = nb;
        }
      }

      if (bestTarget >= 0) {
        parent[root] = bestTarget;
        areas[bestTarget] += areas[root];
        sumR[bestTarget] += sumR[root];
        sumG[bestTarget] += sumG[root];
        sumB[bestTarget] += sumB[root];
        sumL[bestTarget] += sumL[root];
        sumA[bestTarget] += sumA[root];
        sumLabB[bestTarget] += sumLabB[root];
      }
    }
  }

  const remap = new Int32Array(numRegions);
  remap.fill(-1);
  const regionColors: RGB[] = [];
  const compactAreas: number[] = [];

  for (let i = 0; i < n; i++) {
    const r = labels[i];
    if (r < 0) continue;
    const root = find(r);
    if (areas[root] < Math.max(2, Math.floor(minArea * 0.45))) {
      labels[i] = -1;
      continue;
    }
    let cid = remap[root];
    if (cid === -1) {
      cid = regionColors.length;
      remap[root] = cid;
      compactAreas.push(areas[root]);
      if (fixedPalette && repClass[root] >= 0) {
        regionColors.push({ ...fixedPalette[repClass[root]] });
      } else {
        const a = areas[root];
        regionColors.push({
          r: Math.round(sumR[root] / a),
          g: Math.round(sumG[root] / a),
          b: Math.round(sumB[root] / a),
        });
      }
    }
    labels[i] = cid;
  }

  return {
    width,
    height,
    labels,
    regionColors,
    regionAreas: Int32Array.from(compactAreas),
  };
}

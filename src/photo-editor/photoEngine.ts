/**
 * VectorForge Photo Studio — Pure Client-Side Pixel Processing Engine
 * Completely isolated from the Vectorizer / Layers / Upscale engines.
 *
 * Capabilities:
 *  - Non-destructive Lightroom-grade tone & color pipeline:
 *    Exposure, Brightness, Contrast, Highlights, Shadows, Whites, Blacks,
 *    Temperature, Tint, Saturation, Vibrance (skin-preserving), Hue,
 *    RGB Channel Balance (Red / Green / Blue), Sharpen (Unsharp Mask),
 *    Clarity (Local Contrast), Denoise, Gaussian Blur, Vignette.
 *  - Live 256-bin R/G/B/Luma Histogram + 1-click Auto Enhance.
 *  - Selection masks (Rect, Ellipse, Freehand Lasso, Brush) with Feather & Invert.
 *  - Regional tools: Selective Gaussian Blur, Mosaic/Pixelate, Transparent Erase,
 *    Fast Multi-Scale Patch Fill, and binary mask export for LaMa Neural AI Eraser.
 *  - Geometry transforms: Crop, Rotate 90°, Flip H/V, Straighten, Resize.
 */

export interface PhotoAdjustments {
  // Light
  exposure: number; // -100 .. 100
  brightness: number; // -100 .. 100
  contrast: number; // -100 .. 100
  highlights: number; // -100 .. 100
  shadows: number; // -100 .. 100
  whites: number; // -100 .. 100
  blacks: number; // -100 .. 100
  // Color
  temperature: number; // -100 .. 100
  tint: number; // -100 .. 100
  saturation: number; // -100 .. 100
  vibrance: number; // -100 .. 100
  hue: number; // -180 .. 180
  redGain: number; // -100 .. 100
  greenGain: number; // -100 .. 100
  blueGain: number; // -100 .. 100
  // Detail & Optics
  sharpen: number; // 0 .. 100
  clarity: number; // -100 .. 100
  denoise: number; // 0 .. 100
  blur: number; // 0 .. 40
  vignette: number; // -100 .. 100
}

export const DEFAULT_ADJUSTMENTS: PhotoAdjustments = {
  exposure: 0,
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  temperature: 0,
  tint: 0,
  saturation: 0,
  vibrance: 0,
  hue: 0,
  redGain: 0,
  greenGain: 0,
  blueGain: 0,
  sharpen: 0,
  clarity: 0,
  denoise: 0,
  blur: 0,
  vignette: 0,
};

export interface PhotoPreset {
  id: string;
  labelVi: string;
  labelEn: string;
  swatch: string;
  values: Partial<PhotoAdjustments>;
}

export const PHOTO_PRESETS: PhotoPreset[] = [
  {
    id: 'original',
    labelVi: 'Gốc',
    labelEn: 'Original',
    swatch: 'linear-gradient(135deg, #64748b, #cbd5e1)',
    values: {},
  },
  {
    id: 'clean',
    labelVi: 'Trong trẻo',
    labelEn: 'Clean Pop',
    swatch: 'linear-gradient(135deg, #38bdf8, #f8fafc)',
    values: { exposure: 8, contrast: 14, highlights: -14, shadows: 18, vibrance: 18, sharpen: 22, clarity: 12 },
  },
  {
    id: 'vivid',
    labelVi: 'Rực rỡ',
    labelEn: 'Vivid',
    swatch: 'linear-gradient(135deg, #f43f5e, #f59e0b, #10b981)',
    values: { contrast: 18, saturation: 24, vibrance: 28, clarity: 18, sharpen: 25 },
  },
  {
    id: 'cinema',
    labelVi: 'Điện ảnh',
    labelEn: 'Cinema',
    swatch: 'linear-gradient(135deg, #0f766e, #f59e0b)',
    values: { contrast: 22, highlights: -24, shadows: 14, blacks: -12, temperature: 12, tint: -6, saturation: -8, vibrance: 16, vignette: 28 },
  },
  {
    id: 'warmFilm',
    labelVi: 'Phim ấm',
    labelEn: 'Warm Film',
    swatch: 'linear-gradient(135deg, #d97706, #fde68a)',
    values: { exposure: 6, contrast: 10, blacks: 12, temperature: 28, tint: 6, redGain: 10, blueGain: -10, vignette: 18 },
  },
  {
    id: 'coolMatte',
    labelVi: 'Lạnh sâu',
    labelEn: 'Cool Matte',
    swatch: 'linear-gradient(135deg, #1d4ed8, #67e8f9)',
    values: { contrast: 12, highlights: -18, blacks: 16, temperature: -26, tint: 4, blueGain: 12, saturation: -10, vignette: 20 },
  },
  {
    id: 'bwPro',
    labelVi: 'Đen trắng',
    labelEn: 'B&W Pro',
    swatch: 'linear-gradient(135deg, #0f172a, #e2e8f0)',
    values: { saturation: -100, contrast: 26, highlights: -12, shadows: 12, clarity: 24, sharpen: 20, vignette: 22 },
  },
  {
    id: 'vintage',
    labelVi: 'Cổ điển',
    labelEn: 'Vintage',
    swatch: 'linear-gradient(135deg, #78350f, #d6b48c)',
    values: { contrast: -8, blacks: 18, temperature: 32, saturation: -34, redGain: 14, greenGain: 4, blueGain: -18, vignette: 32 },
  },
];

export interface HistogramData {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  maxCount: number;
}

export function isAdjustmentsNeutral(adj: PhotoAdjustments): boolean {
  for (const k of Object.keys(DEFAULT_ADJUSTMENTS) as (keyof PhotoAdjustments)[]) {
    if (Math.abs(adj[k]) > 0.01) return false;
  }
  return true;
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Fast O(N) separable 3-pass box blur approximating Gaussian blur */
export function fastGaussianBlurRgba(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number
): Uint8ClampedArray {
  const r = Math.max(1, Math.min(80, Math.round(radius)));
  let cur = new Uint8ClampedArray(src);
  let tmp = new Uint8ClampedArray(src.length);

  // 2 passes for large radii, 3 for crisp smaller radii
  const passes = r > 18 ? 2 : 3;
  const boxR = Math.max(1, Math.round(r * (passes === 3 ? 0.58 : 0.72)));
  const invSpan = 1 / (boxR * 2 + 1);

  for (let pass = 0; pass < passes; pass++) {
    // Horizontal
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;

      for (let k = -boxR; k <= boxR; k++) {
        const cx = k < 0 ? 0 : k >= width ? width - 1 : k;
        const idx = (rowOff + cx) * 4;
        sr += cur[idx];
        sg += cur[idx + 1];
        sb += cur[idx + 2];
        sa += cur[idx + 3];
      }

      for (let x = 0; x < width; x++) {
        const outIdx = (rowOff + x) * 4;
        tmp[outIdx] = sr * invSpan;
        tmp[outIdx + 1] = sg * invSpan;
        tmp[outIdx + 2] = sb * invSpan;
        tmp[outIdx + 3] = sa * invSpan;

        const addX = x + boxR + 1 < width ? x + boxR + 1 : width - 1;
        const remX = x - boxR > 0 ? x - boxR : 0;
        const aIdx = (rowOff + addX) * 4;
        const rIdx = (rowOff + remX) * 4;
        sr += cur[aIdx] - cur[rIdx];
        sg += cur[aIdx + 1] - cur[rIdx + 1];
        sb += cur[aIdx + 2] - cur[rIdx + 2];
        sa += cur[aIdx + 3] - cur[rIdx + 3];
      }
    }

    // Vertical
    for (let x = 0; x < width; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;

      for (let k = -boxR; k <= boxR; k++) {
        const cy = k < 0 ? 0 : k >= height ? height - 1 : k;
        const idx = (cy * width + x) * 4;
        sr += tmp[idx];
        sg += tmp[idx + 1];
        sb += tmp[idx + 2];
        sa += tmp[idx + 3];
      }

      for (let y = 0; y < height; y++) {
        const outIdx = (y * width + x) * 4;
        cur[outIdx] = sr * invSpan;
        cur[outIdx + 1] = sg * invSpan;
        cur[outIdx + 2] = sb * invSpan;
        cur[outIdx + 3] = sa * invSpan;

        const addY = y + boxR + 1 < height ? y + boxR + 1 : height - 1;
        const remY = y - boxR > 0 ? y - boxR : 0;
        const aIdx = (addY * width + x) * 4;
        const rIdx = (remY * width + x) * 4;
        sr += tmp[aIdx] - tmp[rIdx];
        sg += tmp[aIdx + 1] - tmp[rIdx + 1];
        sb += tmp[aIdx + 2] - tmp[rIdx + 2];
        sa += tmp[aIdx + 3] - tmp[rIdx + 3];
      }
    }
  }

  return cur;
}

/** Fast separable blur for a single-channel 0..255 alpha/selection mask */
export function featherMask(
  mask: Uint8Array,
  width: number,
  height: number,
  radius: number
): Uint8Array {
  const r = Math.max(0, Math.min(60, Math.round(radius)));
  if (r === 0) return new Uint8Array(mask);

  const cur = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i++) cur[i] = mask[i];
  const tmp = new Float32Array(mask.length);

  const boxR = Math.max(1, Math.round(r * 0.65));
  const invSpan = 1 / (boxR * 2 + 1);

  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      let sum = 0;
      for (let k = -boxR; k <= boxR; k++) {
        const cx = k < 0 ? 0 : k >= width ? width - 1 : k;
        sum += cur[rowOff + cx];
      }
      for (let x = 0; x < width; x++) {
        tmp[rowOff + x] = sum * invSpan;
        const addX = x + boxR + 1 < width ? x + boxR + 1 : width - 1;
        const remX = x - boxR > 0 ? x - boxR : 0;
        sum += cur[rowOff + addX] - cur[rowOff + remX];
      }
    }
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -boxR; k <= boxR; k++) {
        const cy = k < 0 ? 0 : k >= height ? height - 1 : k;
        sum += tmp[cy * width + x];
      }
      for (let y = 0; y < height; y++) {
        cur[y * width + x] = sum * invSpan;
        const addY = y + boxR + 1 < height ? y + boxR + 1 : height - 1;
        const remY = y - boxR > 0 ? y - boxR : 0;
        sum += tmp[addY * width + x] - tmp[remY * width + x];
      }
    }
  }

  const out = new Uint8Array(mask.length);
  for (let i = 0; i < out.length; i++) out[i] = clampByte(cur[i]);
  return out;
}

export function invertMask(mask: Uint8Array): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = 255 - mask[i];
  return out;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hue2rgb(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s <= 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2rgb(p, q, h + 1 / 3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1 / 3)];
}

/**
 * Full Lightroom-grade non-destructive adjustment pass.
 * Optionally restricted to a feathered selection mask (0..255).
 */
export function applyAdjustments(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  adj: PhotoAdjustments,
  mask?: Uint8Array | null
): Uint8ClampedArray {
  if (isAdjustmentsNeutral(adj)) {
    return new Uint8ClampedArray(srcRgba);
  }

  let working: Uint8ClampedArray = new Uint8ClampedArray(srcRgba);

  // 1. Optional Denoise (edge-preserving blend with mild blur)
  if (adj.denoise > 0) {
    const denoiseR = Math.max(1, Math.round((adj.denoise / 100) * 3.5));
    const smooth = fastGaussianBlurRgba(working, width, height, denoiseR);
    const strength = (adj.denoise / 100) * 0.85;
    const edgeThreshold = 34;
    for (let i = 0; i < working.length; i += 4) {
      const dr = Math.abs(working[i] - smooth[i]);
      const dg = Math.abs(working[i + 1] - smooth[i + 1]);
      const db = Math.abs(working[i + 2] - smooth[i + 2]);
      const diff = (dr + dg + db) * 0.333;
      // Preserve crisp edges while smoothing flat noisy regions
      const w = strength * Math.exp(-(diff * diff) / (2 * edgeThreshold * edgeThreshold));
      working[i] = clampByte(working[i] * (1 - w) + smooth[i] * w);
      working[i + 1] = clampByte(working[i + 1] * (1 - w) + smooth[i + 1] * w);
      working[i + 2] = clampByte(working[i + 2] * (1 - w) + smooth[i + 2] * w);
    }
  }

  // 2. Per-pixel Light + Tone + Color + RGB Balance + Vignette
  const expMul = Math.pow(2, adj.exposure / 55);
  const brightAdd = (adj.brightness / 100) * 0.42;
  const contrastFactor = adj.contrast >= 0 ? 1 + (adj.contrast / 100) * 1.15 : 1 + (adj.contrast / 100) * 0.78;
  const hiAmt = adj.highlights / 100;
  const shAmt = adj.shadows / 100;
  const whAmt = (adj.whites / 100) * 0.28;
  const blAmt = (adj.blacks / 100) * 0.28;

  const tempAmt = (adj.temperature / 100) * 0.24;
  const tintAmt = (adj.tint / 100) * 0.18;
  const rMul = 1 + (adj.redGain / 100) * 0.55;
  const gMul = 1 + (adj.greenGain / 100) * 0.55;
  const bMul = 1 + (adj.blueGain / 100) * 0.55;

  const satAmt = adj.saturation / 100;
  const vibAmt = adj.vibrance / 100;
  const hueShift = adj.hue / 360;
  const needsHsl = Math.abs(hueShift) > 0.001;
  const vigAmt = adj.vignette / 100;
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const invMaxR2 = 1 / Math.max(1, halfW * halfW + halfH * halfH);

  for (let y = 0; y < height; y++) {
    const dy = y - halfH;
    const dy2 = dy * dy;
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const idx = p * 4;
      const a = working[idx + 3];
      if (a === 0) continue;

      let r = working[idx] / 255;
      let g = working[idx + 1] / 255;
      let b = working[idx + 2] / 255;

      // Exposure & White Balance + RGB channel balance
      r = r * expMul * rMul + brightAdd + tempAmt + tintAmt * 0.35;
      g = g * expMul * gMul + brightAdd - tintAmt * 0.55;
      b = b * expMul * bMul + brightAdd - tempAmt + tintAmt * 0.35;

      // Blacks / Whites tone range
      if (blAmt !== 0 || whAmt !== 0) {
        const blackPt = -blAmt * 0.55;
        const whitePt = 1 - whAmt * 0.55;
        const span = Math.max(0.15, whitePt - blackPt);
        r = (r - blackPt) / span;
        g = (g - blackPt) / span;
        b = (b - blackPt) / span;
      }

      // Highlights & Shadows smooth tonal recovery
      if (hiAmt !== 0 || shAmt !== 0) {
        const luma = Math.max(0, Math.min(1, 0.2126 * r + 0.7152 * g + 0.0722 * b));
        const hiWeight = luma * luma;
        const shWeight = (1 - luma) * (1 - luma);
        const delta = hiAmt * 0.38 * hiWeight + shAmt * 0.42 * shWeight;
        r += delta;
        g += delta;
        b += delta;
      }

      // Contrast around mid-gray (0.5)
      if (adj.contrast !== 0) {
        r = (r - 0.5) * contrastFactor + 0.5;
        g = (g - 0.5) * contrastFactor + 0.5;
        b = (b - 0.5) * contrastFactor + 0.5;
      }

      r = r < 0 ? 0 : r > 1 ? 1 : r;
      g = g < 0 ? 0 : g > 1 ? 1 : g;
      b = b < 0 ? 0 : b > 1 ? 1 : b;

      // Hue shift (HSL)
      if (needsHsl) {
        const [h, s, l] = rgbToHsl(r, g, b);
        let nh = (h + hueShift) % 1;
        if (nh < 0) nh += 1;
        [r, g, b] = hslToRgb(nh, s, l);
      }

      // Saturation & Skin-preserving Vibrance
      if (satAmt !== 0 || vibAmt !== 0) {
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const curSat = maxC > 0 ? (maxC - minC) / maxC : 0;
        // Vibrance boosts muted colors more & protects warm orange skin tones
        const skinProtect = r > g && g > b ? 0.55 : 1.0;
        const effSat = Math.max(0, 1 + satAmt + vibAmt * (1 - curSat) * skinProtect);
        r = luma + (r - luma) * effSat;
        g = luma + (g - luma) * effSat;
        b = luma + (b - luma) * effSat;
      }

      // Vignette
      if (vigAmt !== 0) {
        const dx = x - halfW;
        const dist2 = (dx * dx + dy2) * invMaxR2;
        const falloff = Math.max(0, dist2 - 0.18) * 1.25;
        const vigMul = vigAmt > 0 ? Math.max(0.15, 1 - falloff * vigAmt * 0.92) : 1 + falloff * (-vigAmt) * 0.65;
        r *= vigMul;
        g *= vigMul;
        b *= vigMul;
      }

      working[idx] = clampByte(r * 255);
      working[idx + 1] = clampByte(g * 255);
      working[idx + 2] = clampByte(b * 255);
    }
  }

  // 3. Clarity (Midtone local contrast via wide-radius unsharp mask)
  if (Math.abs(adj.clarity) > 0.5) {
    const clarityR = Math.max(4, Math.min(24, Math.round(Math.min(width, height) * 0.018)));
    const lowFreq = fastGaussianBlurRgba(working, width, height, clarityR);
    const amount = (adj.clarity / 100) * 0.68;
    for (let i = 0; i < working.length; i += 4) {
      const luma = (0.2126 * working[i] + 0.7152 * working[i + 1] + 0.0722 * working[i + 2]) / 255;
      // Weight toward midtones so highlights/blacks don't clip harshly
      const midWeight = 4 * luma * (1 - luma);
      const w = amount * (0.35 + 0.65 * midWeight);
      working[i] = clampByte(working[i] + (working[i] - lowFreq[i]) * w);
      working[i + 1] = clampByte(working[i + 1] + (working[i + 1] - lowFreq[i + 1]) * w);
      working[i + 2] = clampByte(working[i + 2] + (working[i + 2] - lowFreq[i + 2]) * w);
    }
  }

  // 4. Sharpen (Crisp Unsharp Mask with micro-noise threshold)
  if (adj.sharpen > 0) {
    const blurred = fastGaussianBlurRgba(working, width, height, 1.6);
    const amount = (adj.sharpen / 100) * 1.85;
    const threshold = 3;
    for (let i = 0; i < working.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const diff = working[i + c] - blurred[i + c];
        if (Math.abs(diff) > threshold) {
          working[i + c] = clampByte(working[i + c] + diff * amount);
        }
      }
    }
  }

  // 5. Global Gaussian Blur
  if (adj.blur > 0.5) {
    working = fastGaussianBlurRgba(working, width, height, adj.blur);
  }

  // 6. Optional Selection Mask Blending
  if (mask && mask.length === width * height) {
    for (let p = 0; p < mask.length; p++) {
      const m = mask[p] / 255;
      if (m >= 0.999) continue;
      const idx = p * 4;
      if (m <= 0.001) {
        working[idx] = srcRgba[idx];
        working[idx + 1] = srcRgba[idx + 1];
        working[idx + 2] = srcRgba[idx + 2];
        working[idx + 3] = srcRgba[idx + 3];
      } else {
        const inv = 1 - m;
        working[idx] = clampByte(srcRgba[idx] * inv + working[idx] * m);
        working[idx + 1] = clampByte(srcRgba[idx + 1] * inv + working[idx + 1] * m);
        working[idx + 2] = clampByte(srcRgba[idx + 2] * inv + working[idx + 2] * m);
      }
    }
  }

  return working;
}

/** Live RGB & Luma 256-bin histogram */
export function computeHistogram(rgba: Uint8ClampedArray): HistogramData {
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const luma = new Uint32Array(256);
  // Sample stride for instant 60fps on 4K images
  const totalPx = rgba.length >> 2;
  const stride = totalPx > 300_000 ? 4 : 1;

  for (let p = 0; p < totalPx; p += stride) {
    const idx = p * 4;
    if (rgba[idx + 3] < 16) continue;
    const rv = rgba[idx];
    const gv = rgba[idx + 1];
    const bv = rgba[idx + 2];
    r[rv]++;
    g[gv]++;
    b[bv]++;
    const lv = Math.min(255, Math.round(0.2126 * rv + 0.7152 * gv + 0.0722 * bv));
    luma[lv]++;
  }

  let maxCount = 1;
  // Ignore extreme 0 / 255 clipping spikes for clean histogram scaling
  for (let i = 4; i < 252; i++) {
    if (r[i] > maxCount) maxCount = r[i];
    if (g[i] > maxCount) maxCount = g[i];
    if (b[i] > maxCount) maxCount = b[i];
    if (luma[i] > maxCount) maxCount = luma[i];
  }
  return { r, g, b, luma, maxCount };
}

/** 1-click Auto Enhance: smart percentile exposure/contrast + gray-world white balance */
export function computeAutoEnhance(rgba: Uint8ClampedArray): Partial<PhotoAdjustments> {
  const hist = computeHistogram(rgba);
  let total = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumL = 0;
  for (let i = 0; i < 256; i++) {
    total += hist.luma[i];
    sumR += hist.r[i] * i;
    sumG += hist.g[i] * i;
    sumB += hist.b[i] * i;
    sumL += hist.luma[i] * i;
  }
  if (total === 0) return {};

  // Find 2% low and 98% high luminance
  let acc = 0;
  let low = 0;
  let high = 255;
  for (let i = 0; i < 256; i++) {
    acc += hist.luma[i];
    if (acc >= total * 0.02) {
      low = i;
      break;
    }
  }
  acc = 0;
  for (let i = 255; i >= 0; i--) {
    acc += hist.luma[i];
    if (acc >= total * 0.02) {
      high = i;
      break;
    }
  }

  const meanL = sumL / total;
  const meanR = sumR / total;
  const meanG = sumG / total;
  const meanB = sumB / total;

  // Exposure correction toward balanced midtone (~128)
  const exposure = Math.max(-35, Math.min(40, Math.round(((126 - meanL) / 128) * 38)));
  const span = Math.max(40, high - low);
  const contrast = span < 185 ? Math.min(35, Math.round(((215 - span) / 215) * 44)) : 10;
  const shadows = low < 18 && meanL < 110 ? 22 : 8;
  const highlights = high > 242 ? -18 : -6;
  // Gentle white balance nudge (40% toward neutral gray so artistic warmth isn't killed)
  const tempRaw = ((meanB - meanR) / 255) * 75;
  const temperature = Math.max(-28, Math.min(28, Math.round(tempRaw)));
  const tintRaw = (((meanR + meanB) * 0.5 - meanG) / 255) * 40;
  const tint = Math.max(-18, Math.min(18, Math.round(tintRaw)));

  return {
    exposure,
    contrast,
    shadows,
    highlights,
    temperature,
    tint,
    vibrance: 16,
    sharpen: 18,
    clarity: 10,
  };
}

/** Selective Gaussian Blur inside feathered mask */
export function applyRegionBlur(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array,
  radius: number
): Uint8ClampedArray {
  const blurred = fastGaussianBlurRgba(rgba, width, height, Math.max(2, radius));
  const out = new Uint8ClampedArray(rgba);
  for (let p = 0; p < mask.length; p++) {
    const m = mask[p] / 255;
    if (m <= 0.001) continue;
    const idx = p * 4;
    const inv = 1 - m;
    out[idx] = clampByte(rgba[idx] * inv + blurred[idx] * m);
    out[idx + 1] = clampByte(rgba[idx + 1] * inv + blurred[idx + 1] * m);
    out[idx + 2] = clampByte(rgba[idx + 2] * inv + blurred[idx + 2] * m);
    out[idx + 3] = clampByte(rgba[idx + 3] * inv + blurred[idx + 3] * m);
  }
  return out;
}

/** Selective Mosaic / Pixelate inside feathered mask */
export function applyRegionMosaic(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array,
  blockSize: number
): Uint8ClampedArray {
  const bs = Math.max(4, Math.min(64, Math.round(blockSize)));
  const out = new Uint8ClampedArray(rgba);
  for (let by = 0; by < height; by += bs) {
    const yEnd = Math.min(height, by + bs);
    for (let bx = 0; bx < width; bx += bs) {
      const xEnd = Math.min(width, bx + bs);
      let hasSelected = false;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      let cnt = 0;
      for (let y = by; y < yEnd; y++) {
        for (let x = bx; x < xEnd; x++) {
          const p = y * width + x;
          if (mask[p] > 0) hasSelected = true;
          const idx = p * 4;
          sr += rgba[idx];
          sg += rgba[idx + 1];
          sb += rgba[idx + 2];
          sa += rgba[idx + 3];
          cnt++;
        }
      }
      if (!hasSelected || cnt === 0) continue;
      const ar = sr / cnt;
      const ag = sg / cnt;
      const ab = sb / cnt;
      const aa = sa / cnt;
      for (let y = by; y < yEnd; y++) {
        for (let x = bx; x < xEnd; x++) {
          const p = y * width + x;
          const m = mask[p] / 255;
          if (m <= 0.001) continue;
          const idx = p * 4;
          const inv = 1 - m;
          out[idx] = clampByte(rgba[idx] * inv + ar * m);
          out[idx + 1] = clampByte(rgba[idx + 1] * inv + ag * m);
          out[idx + 2] = clampByte(rgba[idx + 2] * inv + ab * m);
          out[idx + 3] = clampByte(rgba[idx + 3] * inv + aa * m);
        }
      }
    }
  }
  return out;
}

/** Selective Transparent Cut / Erase inside feathered mask */
export function applyRegionTransparentErase(
  rgba: Uint8ClampedArray,
  mask: Uint8Array
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  for (let p = 0; p < mask.length; p++) {
    const m = mask[p] / 255;
    if (m <= 0.001) continue;
    const idx = p * 4;
    out[idx + 3] = clampByte(out[idx + 3] * (1 - m));
  }
  return out;
}

/** Fast instant multi-scale boundary diffusion fill (0.1s patch erase without downloading AI) */
export function applyRegionFastPatchFill(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array
): Uint8ClampedArray {
  const n = width * height;
  const known = new Uint8Array(n);
  const rBuf = new Float32Array(n);
  const gBuf = new Float32Array(n);
  const bBuf = new Float32Array(n);
  let holeCount = 0;

  for (let p = 0; p < n; p++) {
    const idx = p * 4;
    if (mask[p] < 96) {
      known[p] = 1;
      rBuf[p] = rgba[idx];
      gBuf[p] = rgba[idx + 1];
      bBuf[p] = rgba[idx + 2];
    } else {
      holeCount++;
    }
  }
  if (holeCount === 0) return new Uint8ClampedArray(rgba);

  // Iterative inward frontier propagation (inward ring-by-ring)
  const dirs = [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1];
  const nextKnown = new Uint8Array(known);
  const maxRings = Math.min(260, Math.max(width, height));
  for (let ring = 0; ring < maxRings && holeCount > 0; ring++) {
    let filledThisRing = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        if (known[p]) continue;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let sw = 0;
        for (let d = 0; d < dirs.length; d++) {
          const np = p + dirs[d];
          const nx = np % width;
          if (np < 0 || np >= n || Math.abs(nx - x) > 1) continue;
          if (known[np]) {
            const w = d < 4 ? 1.5 : 0.7;
            sr += rBuf[np] * w;
            sg += gBuf[np] * w;
            sb += bBuf[np] * w;
            sw += w;
          }
        }
        if (sw > 0) {
          rBuf[p] = sr / sw;
          gBuf[p] = sg / sw;
          bBuf[p] = sb / sw;
          nextKnown[p] = 1;
          filledThisRing++;
          holeCount--;
        }
      }
    }
    if (filledThisRing === 0) break;
    known.set(nextKnown);
  }

  // Smooth diffusion relaxation inside the filled hole (10 Jacobi sweeps)
  for (let iter = 0; iter < 12; iter++) {
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const p = y * width + x;
        if (mask[p] < 96) continue;
        rBuf[p] = (rBuf[p - 1] + rBuf[p + 1] + rBuf[p - width] + rBuf[p + width]) * 0.25;
        gBuf[p] = (gBuf[p - 1] + gBuf[p + 1] + gBuf[p - width] + gBuf[p + width]) * 0.25;
        bBuf[p] = (bBuf[p - 1] + bBuf[p + 1] + bBuf[p - width] + bBuf[p + width]) * 0.25;
      }
    }
  }

  const out = new Uint8ClampedArray(rgba);
  for (let p = 0; p < n; p++) {
    const m = mask[p] / 255;
    if (m <= 0.001) continue;
    const idx = p * 4;
    const inv = 1 - m;
    out[idx] = clampByte(rgba[idx] * inv + rBuf[p] * m);
    out[idx + 1] = clampByte(rgba[idx + 1] * inv + gBuf[p] * m);
    out[idx + 2] = clampByte(rgba[idx + 2] * inv + bBuf[p] * m);
    out[idx + 3] = 255;
  }
  return out;
}

/** Geometry transforms using offscreen Canvas 2D */
export function rgbaToCanvas(rgba: Uint8ClampedArray, width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  const copy = new Uint8ClampedArray(rgba);
  ctx.putImageData(new ImageData(copy, width, height), 0, 0);
  return c;
}

export function cropRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  w: number,
  h: number
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const cx = Math.max(0, Math.min(width - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(height - 1, Math.round(y)));
  const cw = Math.max(1, Math.min(width - cx, Math.round(w)));
  const ch = Math.max(1, Math.min(height - cy, Math.round(h)));
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let row = 0; row < ch; row++) {
    const srcOff = ((cy + row) * width + cx) * 4;
    const dstOff = row * cw * 4;
    out.set(rgba.subarray(srcOff, srcOff + cw * 4), dstOff);
  }
  return { rgba: out, width: cw, height: ch };
}

export function rotate90Rgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  clockwise: boolean
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const newW = height;
  const newH = width;
  const out = new Uint8ClampedArray(newW * newH * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const srcIdx = (y * width + x) * 4;
      const nx = clockwise ? height - 1 - y : y;
      const ny = clockwise ? x : width - 1 - x;
      const dstIdx = (ny * newW + nx) * 4;
      out[dstIdx] = rgba[srcIdx];
      out[dstIdx + 1] = rgba[srcIdx + 1];
      out[dstIdx + 2] = rgba[srcIdx + 2];
      out[dstIdx + 3] = rgba[srcIdx + 3];
    }
  }
  return { rgba: out, width: newW, height: newH };
}

export function flipRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  horizontal: boolean
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const nx = horizontal ? width - 1 - x : x;
      const ny = horizontal ? y : height - 1 - y;
      const s = (y * width + x) * 4;
      const d = (ny * width + nx) * 4;
      out[d] = rgba[s];
      out[d + 1] = rgba[s + 1];
      out[d + 2] = rgba[s + 2];
      out[d + 3] = rgba[s + 3];
    }
  }
  return out;
}

export function resizeRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  newW: number,
  newH: number
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const w = Math.max(1, Math.min(8192, Math.round(newW)));
  const h = Math.max(1, Math.min(8192, Math.round(newH)));
  const srcCanvas = rgbaToCanvas(rgba, width, height);
  const dst = document.createElement('canvas');
  dst.width = w;
  dst.height = h;
  const ctx = dst.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, 0, 0, w, h);
  return { rgba: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
}

export function straightenRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  angleDeg: number
): Uint8ClampedArray {
  if (Math.abs(angleDeg) < 0.05) return new Uint8ClampedArray(rgba);
  const rad = (angleDeg * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));
  // Auto-zoom to avoid black corner triangles
  const scale = Math.max(absCos + (height / width) * absSin, absCos + (width / height) * absSin);

  const srcCanvas = rgbaToCanvas(rgba, width, height);
  const dst = document.createElement('canvas');
  dst.width = width;
  dst.height = height;
  const ctx = dst.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(width / 2, height / 2);
  ctx.rotate(rad);
  ctx.scale(scale, scale);
  ctx.drawImage(srcCanvas, -width / 2, -height / 2);
  return ctx.getImageData(0, 0, width, height).data;
}

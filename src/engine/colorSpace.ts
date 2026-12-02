import type { RGB } from './types';

// Precomputed sRGB -> Linear LUT (256 entries) for fast CIELAB conversion
const SRGB_TO_LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  SRGB_TO_LIN[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

const D65_XN = 0.95047;
const D65_YN = 1.0;
const D65_ZN = 1.08883;
const EPS = 216 / 24389;
const KAPPA = 24389 / 27;

function fLab(t: number): number {
  return t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116;
}

export function rgbToLabTuple(r: number, g: number, b: number): [number, number, number] {
  const rl = SRGB_TO_LIN[r & 255];
  const gl = SRGB_TO_LIN[g & 255];
  const bl = SRGB_TO_LIN[b & 255];

  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / D65_XN;
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175) / D65_YN;
  const z = (rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041) / D65_ZN;

  const fx = fLab(x);
  const fy = fLab(y);
  const fz = fLab(z);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labToRgb(L: number, a: number, b: number): RGB {
  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const fx3 = fx * fx * fx;
  const fz3 = fz * fz * fz;

  const xr = fx3 > EPS ? fx3 : (116 * fx - 16) / KAPPA;
  const yr = L > KAPPA * EPS ? fy * fy * fy : L / KAPPA;
  const zr = fz3 > EPS ? fz3 : (116 * fz - 16) / KAPPA;

  const x = xr * D65_XN;
  const y = yr * D65_YN;
  const z = zr * D65_ZN;

  const rl = x * 3.2404542 - y * 1.5371385 - z * 0.4985314;
  const gl = -x * 0.969266 + y * 1.8760108 + z * 0.041556;
  const bl = x * 0.0556434 - y * 0.2040259 + z * 1.0572252;

  const toSrgb = (v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    const s = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(255, s * 255)));
  };

  return { r: toSrgb(rl), g: toSrgb(gl), b: toSrgb(bl) };
}

/**
 * Convert an entire RGBA pixel buffer to tightly packed Float32Array [L0, a0, b0, L1, a1, b1, ...].
 */
export function imageToLabBuffer(rgba: Uint8ClampedArray, pixelCount: number): Float32Array {
  const lab = new Float32Array(pixelCount * 3);
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    const rl = SRGB_TO_LIN[rgba[o]];
    const gl = SRGB_TO_LIN[rgba[o + 1]];
    const bl = SRGB_TO_LIN[rgba[o + 2]];

    const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / D65_XN;
    const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175) / D65_YN;
    const z = (rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041) / D65_ZN;

    const fx = fLab(x);
    const fy = fLab(y);
    const fz = fLab(z);

    const lo = i * 3;
    lab[lo] = 116 * fy - 16;
    lab[lo + 1] = 500 * (fx - fy);
    lab[lo + 2] = 200 * (fy - fz);
  }
  return lab;
}

export function deltaESq(L1: number, a1: number, b1: number, L2: number, a2: number, b2: number): number {
  const dL = L1 - L2;
  const da = a1 - a2;
  const db = b1 - b2;
  return dL * dL + da * da + db * db;
}

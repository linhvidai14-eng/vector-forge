import { deltaESq, imageToLabBuffer } from './colorSpace';
import type { BgSeed, LocalEnhanceOptions } from './types';

/**
 * Fast edge-preserving bilateral filter + progressive 2x / 4x / 8x Catmull-Rom upscale
 * + adaptive unsharp mask. Runs cleanly inside a Web Worker with safe memory caps.
 */
export function runLocalEnhance(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts: LocalEnhanceOptions
): { rgba: Uint8ClampedArray; width: number; height: number; actualScale: number } {
  let cur: Uint8ClampedArray = new Uint8ClampedArray(rgba);
  let w = width;
  let h = height;

  // 1. Pre-denoise before upscaling so JPEG artifacts don't get magnified
  if (opts.denoiseStrength > 0) {
    const sigmaColor = 14 + (opts.denoiseStrength / 100) * 44;
    const passes = opts.denoiseStrength > 65 ? 2 : 1;
    for (let p = 0; p < passes; p++) {
      cur = bilateralFilter3x3(cur, w, h, sigmaColor);
    }
  }

  // 2. Progressive 2x -> 4x -> 8x upscale (each stage does 2x Catmull-Rom + mild edge sharpen!)
  // Capped safely at 4096px long edge so browser memory stays rock-solid.
  const MAX_UPSCALE_EDGE = 4096;
  const targetFactor = opts.upscaleFactor || 1;
  const targetW = Math.min(MAX_UPSCALE_EDGE, Math.round(width * targetFactor));
  const targetH = Math.min(MAX_UPSCALE_EDGE, Math.round(height * targetFactor));
  const scaleCap = Math.min(targetW / width, targetH / height);
  const finalW = Math.max(width, Math.round(width * scaleCap));
  const finalH = Math.max(height, Math.round(height * scaleCap));

  if (finalW > w || finalH > h) {
    while (w * 2 <= finalW && h * 2 <= finalH) {
      const nw = w * 2;
      const nh = h * 2;
      cur = upscaleBicubic2x(cur, w, h, nw, nh);
      w = nw;
      h = nh;
      // Edge-directed micro-sharpen between progressive 2x stages keeps 4x/8x super crisp
      cur = unsharpMask(cur, w, h, 0.45);
    }
    if (w < finalW || h < finalH) {
      cur = upscaleBicubic2x(cur, w, h, finalW, finalH);
      w = finalW;
      h = finalH;
    }
  }

  // 3. Optional color flattening for logos
  if (opts.cleanColors) {
    cur = bilateralFilter3x3(cur, w, h, 36);
  }

  // 4. Final crisp unsharp mask
  if (opts.sharpenAmount > 0) {
    const amount = (opts.sharpenAmount / 100) * 1.45;
    cur = unsharpMask(cur, w, h, amount);
  }

  return {
    rgba: cur,
    width: w,
    height: h,
    actualScale: Number((w / width).toFixed(2)),
  };
}

export function bilateralFilter3x3(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  sigmaColor: number
): Uint8ClampedArray {
  const dst = new Uint8ClampedArray(src.length);
  const inv2SigmaC2 = 1 / (2 * sigmaColor * sigmaColor);
  // 3x3 spatial weights: center=1, cardinal=0.75, diagonal=0.5
  const sw = [0.5, 0.75, 0.5, 0.75, 1.0, 0.75, 0.5, 0.75, 0.5];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const cr = src[idx];
      const cg = src[idx + 1];
      const cb = src[idx + 2];
      const ca = src[idx + 3];
      if (ca < 10) {
        dst[idx] = cr;
        dst[idx + 1] = cg;
        dst[idx + 2] = cb;
        dst[idx + 3] = ca;
        continue;
      }

      let sr = 0;
      let sg = 0;
      let sb = 0;
      let wSum = 0;
      let k = 0;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy < 0 ? 0 : y + dy >= h ? h - 1 : y + dy;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx < 0 ? 0 : x + dx >= w ? w - 1 : x + dx;
          const nIdx = (ny * w + nx) * 4;
          const na = src[nIdx + 3];
          if (na < 10) {
            k++;
            continue;
          }
          const nr = src[nIdx];
          const ng = src[nIdx + 1];
          const nb = src[nIdx + 2];
          const dr = nr - cr;
          const dg = ng - cg;
          const db = nb - cb;
          const dist2 = dr * dr + dg * dg + db * db;
          const weight = sw[k++] * Math.exp(-dist2 * inv2SigmaC2);
          sr += nr * weight;
          sg += ng * weight;
          sb += nb * weight;
          wSum += weight;
        }
      }

      if (wSum > 0) {
        dst[idx] = Math.round(sr / wSum);
        dst[idx + 1] = Math.round(sg / wSum);
        dst[idx + 2] = Math.round(sb / wSum);
      } else {
        dst[idx] = cr;
        dst[idx + 1] = cg;
        dst[idx + 2] = cb;
      }
      dst[idx + 3] = ca;
    }
  }
  return dst;
}

function unsharpMask(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  amount: number
): Uint8ClampedArray {
  const dst = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : w - 1;
      const idx = (y * w + x) * 4;
      const a = src[idx + 3];
      dst[idx + 3] = a;
      if (a < 10) {
        dst[idx] = src[idx];
        dst[idx + 1] = src[idx + 1];
        dst[idx + 2] = src[idx + 2];
        continue;
      }

      const iL = (y * w + xm) * 4;
      const iR = (y * w + xp) * 4;
      const iU = (ym * w + x) * 4;
      const iD = (yp * w + x) * 4;

      for (let c = 0; c < 3; c++) {
        const orig = src[idx + c];
        const blur = (orig * 4 + src[iL + c] + src[iR + c] + src[iU + c] + src[iD + c]) / 8;
        const diff = orig - blur;
        // Small threshold avoids amplifying flat-area grain
        const sharp = Math.abs(diff) > 2 ? orig + diff * amount : orig;
        dst[idx + c] = sharp < 0 ? 0 : sharp > 255 ? 255 : Math.round(sharp);
      }
    }
  }
  return dst;
}

function cubicWeight(t: number): number {
  const a = -0.5; // Catmull-Rom spline for crisp edges
  const at = Math.abs(t);
  if (at <= 1) return (a + 2) * at * at * at - (a + 3) * at * at + 1;
  if (at < 2) return a * at * at * at - 5 * a * at * at + 8 * a * at - 4 * a;
  return 0;
}

function upscaleBicubic2x(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Uint8ClampedArray {
  const dst = new Uint8ClampedArray(dw * dh * 4);
  const scaleX = sw / dw;
  const scaleY = sh / dh;

  for (let y = 0; y < dh; y++) {
    const gy = (y + 0.5) * scaleY - 0.5;
    const iy = Math.floor(gy);
    const fy = gy - iy;
    const wy0 = cubicWeight(fy + 1);
    const wy1 = cubicWeight(fy);
    const wy2 = cubicWeight(fy - 1);
    const wy3 = cubicWeight(fy - 2);
    const wys = [wy0, wy1, wy2, wy3];

    for (let x = 0; x < dw; x++) {
      const gx = (x + 0.5) * scaleX - 0.5;
      const ix = Math.floor(gx);
      const fx = gx - ix;
      const wx0 = cubicWeight(fx + 1);
      const wx1 = cubicWeight(fx);
      const wx2 = cubicWeight(fx - 1);
      const wx3 = cubicWeight(fx - 2);
      const wxs = [wx0, wx1, wx2, wx3];

      let r = 0, g = 0, b = 0, a = 0;
      for (let m = -1; m <= 2; m++) {
        const sy = iy + m < 0 ? 0 : iy + m >= sh ? sh - 1 : iy + m;
        const wy = wys[m + 1];
        for (let n = -1; n <= 2; n++) {
          const sx = ix + n < 0 ? 0 : ix + n >= sw ? sw - 1 : ix + n;
          const w = wy * wxs[n + 1];
          const si = (sy * sw + sx) * 4;
          r += src[si] * w;
          g += src[si + 1] * w;
          b += src[si + 2] * w;
          a += src[si + 3] * w;
        }
      }
      const di = (y * dw + x) * 4;
      dst[di] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
      dst[di + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
      dst[di + 2] = b < 0 ? 0 : b > 255 ? 255 : Math.round(b);
      dst[di + 3] = a < 0 ? 0 : a > 255 ? 255 : Math.round(a);
    }
  }
  return dst;
}

/**
 * Compute transparency mask (1 = transparent/background, 0 = foreground).
 * Always marks alpha < 128 pixels transparent.
 * When removeBackground is true, flood-fills from image border pixels matching the dominant border
 * color plus any explicit user-clicked seed points in CIELAB space.
 */
export function buildBackgroundMask(
  rgba: Uint8ClampedArray,
  lab: Float32Array,
  width: number,
  height: number,
  removeBackground: boolean,
  toleranceDeltaE: number,
  extraSeeds: BgSeed[]
): Uint8Array {
  const n = width * height;
  const mask = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    if (rgba[i * 4 + 3] < 128) {
      mask[i] = 1;
    }
  }

  if (!removeBackground && extraSeeds.length === 0) {
    return mask;
  }

  const tolSq = toleranceDeltaE * toleranceDeltaE;
  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);

  const floodFromSeed = (seedX: number, seedY: number, refL: number, refA: number, refB: number) => {
    const startIdx = seedY * width + seedX;
    if (visited[startIdx] || mask[startIdx] === 1) return;
    let head = 0;
    let tail = 0;
    visited[startIdx] = 1;
    mask[startIdx] = 1;
    queue[tail++] = startIdx;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % width;
      const cy = (cur - cx) / width;

      // 4-connected neighbors
      const neighbors = [
        cx > 0 ? cur - 1 : -1,
        cx < width - 1 ? cur + 1 : -1,
        cy > 0 ? cur - width : -1,
        cy < height - 1 ? cur + width : -1,
      ];

      for (let k = 0; k < 4; k++) {
        const nb = neighbors[k];
        if (nb < 0 || visited[nb] || mask[nb] === 1) continue;
        const lo = nb * 3;
        const dSq = deltaESq(lab[lo], lab[lo + 1], lab[lo + 2], refL, refA, refB);
        if (dSq <= tolSq) {
          visited[nb] = 1;
          mask[nb] = 1;
          queue[tail++] = nb;
        }
      }
    }
  };

  if (removeBackground) {
    // Estimate dominant border background color from 4 corners + edge midpoints
    const borderSamples: number[] = [];
    const stepX = Math.max(1, Math.floor(width / 24));
    const stepY = Math.max(1, Math.floor(height / 24));
    for (let x = 0; x < width; x += stepX) {
      borderSamples.push(x);
      borderSamples.push((height - 1) * width + x);
    }
    for (let y = 0; y < height; y += stepY) {
      borderSamples.push(y * width);
      borderSamples.push(y * width + (width - 1));
    }

    // Pick the medoid-like border pixel (most neighbors within tolerance)
    let bestIdx = borderSamples[0];
    let bestCount = -1;
    for (let i = 0; i < borderSamples.length; i++) {
      const idx = borderSamples[i];
      if (mask[idx] === 1) continue;
      const lo = idx * 3;
      const L1 = lab[lo], a1 = lab[lo + 1], b1 = lab[lo + 2];
      let cnt = 0;
      for (let j = 0; j < borderSamples.length; j++) {
        const jdx = borderSamples[j];
        if (mask[jdx] === 1) continue;
        const jlo = jdx * 3;
        if (deltaESq(L1, a1, b1, lab[jlo], lab[jlo + 1], lab[jlo + 2]) <= tolSq) cnt++;
      }
      if (cnt > bestCount) {
        bestCount = cnt;
        bestIdx = idx;
      }
    }

    if (bestCount > 0) {
      const blo = bestIdx * 3;
      const bgL = lab[blo], bgA = lab[blo + 1], bgB = lab[blo + 2];

      // Seed flood-fill from every border pixel matching dominant background
      for (let x = 0; x < width; x++) {
        const top = x;
        const bot = (height - 1) * width + x;
        if (!visited[top] && mask[top] === 0 && deltaESq(lab[top * 3], lab[top * 3 + 1], lab[top * 3 + 2], bgL, bgA, bgB) <= tolSq) {
          floodFromSeed(x, 0, bgL, bgA, bgB);
        }
        if (!visited[bot] && mask[bot] === 0 && deltaESq(lab[bot * 3], lab[bot * 3 + 1], lab[bot * 3 + 2], bgL, bgA, bgB) <= tolSq) {
          floodFromSeed(x, height - 1, bgL, bgA, bgB);
        }
      }
      for (let y = 0; y < height; y++) {
        const left = y * width;
        const right = y * width + (width - 1);
        if (!visited[left] && mask[left] === 0 && deltaESq(lab[left * 3], lab[left * 3 + 1], lab[left * 3 + 2], bgL, bgA, bgB) <= tolSq) {
          floodFromSeed(0, y, bgL, bgA, bgB);
        }
        if (!visited[right] && mask[right] === 0 && deltaESq(lab[right * 3], lab[right * 3 + 1], lab[right * 3 + 2], bgL, bgA, bgB) <= tolSq) {
          floodFromSeed(width - 1, y, bgL, bgA, bgB);
        }
      }
    }
  }

  // Flood-fill any explicit user-clicked background seed points (great for enclosed holes like between legs/arms!)
  for (const seed of extraSeeds) {
    const sx = Math.max(0, Math.min(width - 1, Math.round(seed.x)));
    const sy = Math.max(0, Math.min(height - 1, Math.round(seed.y)));
    const sIdx = sy * width + sx;
    if (mask[sIdx] === 1) continue;
    const slo = sIdx * 3;
    floodFromSeed(sx, sy, lab[slo], lab[slo + 1], lab[slo + 2]);
  }

  return mask;
}

export function extractLab(rgba: Uint8ClampedArray, width: number, height: number): Float32Array {
  return imageToLabBuffer(rgba, width * height);
}

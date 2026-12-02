import { deltaESq, imageToLabBuffer } from './colorSpace';
import type { ExtractedLayerData, RectBox } from './types';

/**
 * Fast harmonic / diffusion inpainting to reconstruct clean background behind extracted objects.
 * Fills masked pixels (mask[i] === 1) smoothly from surrounding unmasked background pixels.
 */
export function inpaintBackground(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const n = width * height;
  const known = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;

  // Seed BFS frontier with boundary pixels just inside the masked region
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      if (mask[idx] === 0) {
        known[idx] = 1;
      } else {
        // Check if adjacent to a known pixel
        const touchesKnown =
          (x > 0 && mask[idx - 1] === 0) ||
          (x < width - 1 && mask[idx + 1] === 0) ||
          (y > 0 && mask[idx - width] === 0) ||
          (y < height - 1 && mask[idx + width] === 0);
        if (touchesKnown) {
          queue[tail++] = idx;
          known[idx] = 2; // queued
        }
      }
    }
  }

  // 1. Onion-peel inward propagation (gives fast solid initial fill even for large holes)
  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % width;
    const cy = (cur - cx) / width;
    let sr = 0, sg = 0, sb = 0, cnt = 0;

    for (let dy = -1; dy <= 1; dy++) {
      const ny = cy + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx;
        if (nx < 0 || nx >= width || (dx === 0 && dy === 0)) continue;
        const ni = ny * width + nx;
        if (known[ni] === 1) {
          const o = ni * 4;
          sr += out[o];
          sg += out[o + 1];
          sb += out[o + 2];
          cnt++;
        } else if (known[ni] === 0 && mask[ni] === 1) {
          known[ni] = 2;
          queue[tail++] = ni;
        }
      }
    }

    if (cnt > 0) {
      const o = cur * 4;
      out[o] = Math.round(sr / cnt);
      out[o + 1] = Math.round(sg / cnt);
      out[o + 2] = Math.round(sb / cnt);
      out[o + 3] = 255;
    }
    known[cur] = 1;
  }

  // 2. 6 relaxation smoothing passes strictly inside the inpainted mask for seamless gradient blending
  const tmp = new Uint8ClampedArray(out.length);
  for (let pass = 0; pass < 6; pass++) {
    tmp.set(out);
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (mask[idx] === 0) continue;
        const o = idx * 4;
        const oL = (idx - 1) * 4;
        const oR = (idx + 1) * 4;
        const oU = (idx - width) * 4;
        const oD = (idx + width) * 4;
        out[o] = (tmp[oL] + tmp[oR] + tmp[oU] + tmp[oD]) >> 2;
        out[o + 1] = (tmp[oL + 1] + tmp[oR + 1] + tmp[oU + 1] + tmp[oD + 1]) >> 2;
        out[o + 2] = (tmp[oL + 2] + tmp[oR + 2] + tmp[oU + 2] + tmp[oD + 2]) >> 2;
      }
    }
  }

  return out;
}

/**
 * Interactive Smart Box Cutout:
 * Given a user-drawn bounding box (e.g. around a logo, text block, lotus flower, or flag),
 * automatically removes the local background inside that box via border-seeded CIELAB flood-fill
 * with smooth edge alpha feathering, returning a crisp transparent RGBA layer!
 */
export function extractLayerFromBox(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  box: RectBox,
  toleranceDeltaE: number,
  layerName?: string
): { layer: ExtractedLayerData; mask: Uint8Array } {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(width - 1, Math.ceil(box.x + box.w));
  const y1 = Math.min(height - 1, Math.ceil(box.y + box.h));
  const bw = Math.max(1, x1 - x0 + 1);
  const bh = Math.max(1, y1 - y0 + 1);

  const lab = imageToLabBuffer(rgba, width * height);
  const tolSq = toleranceDeltaE * toleranceDeltaE;

  // Estimate local background color from the perimeter of the drawn box
  const borderPixels: number[] = [];
  for (let x = x0; x <= x1; x++) {
    borderPixels.push(y0 * width + x);
    borderPixels.push(y1 * width + x);
  }
  for (let y = y0; y <= y1; y++) {
    borderPixels.push(y * width + x0);
    borderPixels.push(y * width + x1);
  }

  // Pick dominant border medoid color
  const sampleStep = Math.max(1, Math.floor(borderPixels.length / 80));
  let bestIdx = borderPixels[0];
  let bestCount = -1;
  for (let i = 0; i < borderPixels.length; i += sampleStep) {
    const idx = borderPixels[i];
    if (rgba[idx * 4 + 3] < 64) continue;
    const lo = idx * 3;
    const L1 = lab[lo], a1 = lab[lo + 1], b1 = lab[lo + 2];
    let cnt = 0;
    for (let j = 0; j < borderPixels.length; j += sampleStep) {
      const jdx = borderPixels[j];
      const jlo = jdx * 3;
      if (deltaESq(L1, a1, b1, lab[jlo], lab[jlo + 1], lab[jlo + 2]) <= tolSq) cnt++;
    }
    if (cnt > bestCount) {
      bestCount = cnt;
      bestIdx = idx;
    }
  }

  const bgL = lab[bestIdx * 3];
  const bgA = lab[bestIdx * 3 + 1];
  const bgB = lab[bestIdx * 3 + 2];

  // Flood-fill local background from all matching pixels on the box perimeter
  const localBg = new Uint8Array(bw * bh);
  const queue = new Int32Array(bw * bh);
  let head = 0;
  let tail = 0;

  const trySeed = (lx: number, ly: number) => {
    const li = ly * bw + lx;
    if (localBg[li]) return;
    const gi = (y0 + ly) * width + (x0 + lx);
    if (rgba[gi * 4 + 3] < 64) {
      localBg[li] = 1;
      queue[tail++] = li;
      return;
    }
    const lo = gi * 3;
    if (deltaESq(lab[lo], lab[lo + 1], lab[lo + 2], bgL, bgA, bgB) <= tolSq) {
      localBg[li] = 1;
      queue[tail++] = li;
    }
  };

  for (let lx = 0; lx < bw; lx++) {
    trySeed(lx, 0);
    trySeed(lx, bh - 1);
  }
  for (let ly = 0; ly < bh; ly++) {
    trySeed(0, ly);
    trySeed(bw - 1, ly);
  }

  // Also flood interior holes matching the exact background color (e.g. inside letters 'O', 'A', 'P')
  while (head < tail) {
    const cur = queue[head++];
    const lx = cur % bw;
    const ly = (cur - lx) / bw;
    const nbs = [
      lx > 0 ? cur - 1 : -1,
      lx < bw - 1 ? cur + 1 : -1,
      ly > 0 ? cur - bw : -1,
      ly < bh - 1 ? cur + bw : -1,
    ];
    for (let k = 0; k < 4; k++) {
      const nb = nbs[k];
      if (nb < 0 || localBg[nb]) continue;
      const nlx = nb % bw;
      const nly = (nb - nlx) / bw;
      const gi = (y0 + nly) * width + (x0 + nlx);
      const lo = gi * 3;
      if (
        rgba[gi * 4 + 3] < 64 ||
        deltaESq(lab[lo], lab[lo + 1], lab[lo + 2], bgL, bgA, bgB) <= tolSq
      ) {
        localBg[nb] = 1;
        queue[tail++] = nb;
      }
    }
  }

  // Also clear interior enclosed pure background holes (e.g. inside Vietnamese letters O, Ă, Đ, 0)
  const strictHoleTolSq = (toleranceDeltaE * 0.72) * (toleranceDeltaE * 0.72);
  for (let ly = 0; ly < bh; ly++) {
    for (let lx = 0; lx < bw; lx++) {
      const li = ly * bw + lx;
      if (localBg[li]) continue;
      const gi = (y0 + ly) * width + (x0 + lx);
      const lo = gi * 3;
      if (deltaESq(lab[lo], lab[lo + 1], lab[lo + 2], bgL, bgA, bgB) <= strictHoleTolSq) {
        localBg[li] = 1;
      }
    }
  }

  const outRgba = new Uint8ClampedArray(width * height * 4);
  const fullMask = new Uint8Array(width * height);
  let fgPixels = 0;
  let minX = width, minY = height, maxX = 0, maxY = 0;

  for (let ly = 0; ly < bh; ly++) {
    for (let lx = 0; lx < bw; lx++) {
      const li = ly * bw + lx;
      if (localBg[li]) continue;
      const gx = x0 + lx;
      const gy = y0 + ly;
      const gi = gy * width + gx;
      const o = gi * 4;

      // Soft anti-aliased alpha along foreground pixels touching localBg
      let bgTouch = 0;
      if (lx > 0 && localBg[li - 1]) bgTouch++;
      if (lx < bw - 1 && localBg[li + 1]) bgTouch++;
      if (ly > 0 && localBg[li - bw]) bgTouch++;
      if (ly < bh - 1 && localBg[li + bw]) bgTouch++;

      outRgba[o] = rgba[o];
      outRgba[o + 1] = rgba[o + 1];
      outRgba[o + 2] = rgba[o + 2];
      if (bgTouch > 0) {
        const d = Math.sqrt(deltaESq(lab[gi * 3], lab[gi * 3 + 1], lab[gi * 3 + 2], bgL, bgA, bgB));
        const soft = Math.max(0.25, Math.min(1, (d - toleranceDeltaE * 0.5) / (toleranceDeltaE * 1.2)));
        outRgba[o + 3] = Math.round(rgba[o + 3] * soft);
      } else {
        outRgba[o + 3] = rgba[o + 3];
      }

      fullMask[gi] = 1;
      fgPixels++;
      if (gx < minX) minX = gx;
      if (gx > maxX) maxX = gx;
      if (gy < minY) minY = gy;
      if (gy > maxY) maxY = gy;
    }
  }

  const bounds: RectBox =
    fgPixels > 0
      ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
      : { x: x0, y: y0, w: bw, h: bh };

  const layer: ExtractedLayerData = {
    id: `layer-box-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: layerName || `Vùng cắt (${Math.round(bounds.w)}×${Math.round(bounds.h)})`,
    kind: 'custom',
    bounds,
    rgba: outRgba,
    width,
    height,
    pixelCoverage: fgPixels / (width * height),
  };

  return { layer, mask: fullMask };
}

/**
 * Automatic Client-Side Poster/Image Layer Decomposition (Free, runs in Web Worker < 0.6s!):
 * Separates a graphic/poster into semantic transparent PNG layers:
 * 1. Clean Background layer (with foreground objects smoothly inpainted!)
 * 2. Top Logo / Header / Text cluster layers (grouped spatially by proximity!)
 * 3. Distinct visual Subject / Graphic element layers (e.g. main character, flag, foreground flowers)
 */
export function autoDecomposePosterLayers(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bgTolerance = 18
): ExtractedLayerData[] {
  const n = width * height;
  const lab = imageToLabBuffer(rgba, width * height);
  const tolSq = bgTolerance * bgTolerance;

  // 1. Estimate dominant poster canvas/background color (sample image border + interior light/low-gradient pixels)
  const samples: number[] = [];
  const step = Math.max(2, Math.floor(Math.sqrt(n / 2500)));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const idx = y * width + x;
      if (rgba[idx * 4 + 3] < 64) continue;
      // Check low local gradient (flat background areas)
      if (x + 1 < width && y + 1 < height) {
        const lo = idx * 3;
        const rlo = (idx + 1) * 3;
        const dlo = (idx + width) * 3;
        const g =
          deltaESq(lab[lo], lab[lo + 1], lab[lo + 2], lab[rlo], lab[rlo + 1], lab[rlo + 2]) +
          deltaESq(lab[lo], lab[lo + 1], lab[lo + 2], lab[dlo], lab[dlo + 1], lab[dlo + 2]);
        if (g < 35) samples.push(idx);
      }
    }
  }

  let bgIdx = 0;
  let bestCnt = -1;
  const checkStep = Math.max(1, Math.floor(samples.length / 180));
  for (let i = 0; i < samples.length; i += checkStep) {
    const idx = samples[i];
    const lo = idx * 3;
    const L1 = lab[lo], a1 = lab[lo + 1], b1 = lab[lo + 2];
    let cnt = 0;
    for (let j = 0; j < samples.length; j += checkStep) {
      const jlo = samples[j] * 3;
      if (deltaESq(L1, a1, b1, lab[jlo], lab[jlo + 1], lab[jlo + 2]) <= tolSq) cnt++;
    }
    if (cnt > bestCnt) {
      bestCnt = cnt;
      bgIdx = idx;
    }
  }

  const bgL = lab[bgIdx * 3];
  const bgA = lab[bgIdx * 3 + 1];
  const bgB = lab[bgIdx * 3 + 2];

  // 2. Build foreground mask (pixels significantly distinct from dominant background)
  const fgMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (rgba[i * 4 + 3] < 64) continue;
    const lo = i * 3;
    if (deltaESq(lab[lo], lab[lo + 1], lab[lo + 2], bgL, bgA, bgB) > tolSq) {
      fgMask[i] = 1;
    }
  }

  // 3. Connected components on dilated grid (downsampled 4x for fast spatial clustering of nearby text letters & icons!)
  const ds = Math.max(2, Math.round(Math.max(width, height) / 260));
  const dw = Math.ceil(width / ds);
  const dh = Math.ceil(height / ds);
  const grid = new Uint8Array(dw * dh);

  for (let y = 0; y < height; y++) {
    const gy = Math.floor(y / ds);
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (fgMask[row + x]) {
        grid[gy * dw + Math.floor(x / ds)] = 1;
      }
    }
  }

  // Morphological dilation: gentle radius 1 first so separate large illustration subjects don't fuse prematurely!
  const dilated = new Uint8Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      if (!grid[y * dw + x]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= dh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= dw) continue;
          dilated[ny * dw + nx] = 1;
        }
      }
    }
  }

  // Connected components on dilated grid
  const compIds = new Int32Array(dw * dh).fill(-1);
  const q = new Int32Array(dw * dh);
  interface CompStats {
    id: number;
    cells: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }
  const comps: CompStats[] = [];

  for (let i = 0; i < dw * dh; i++) {
    if (!dilated[i] || compIds[i] !== -1) continue;
    const cid = comps.length;
    let head = 0, tail = 0;
    compIds[i] = cid;
    q[tail++] = i;
    let minX = dw, maxX = 0, minY = dh, maxY = 0, cells = 0;

    while (head < tail) {
      const cur = q[head++];
      const cx = cur % dw;
      const cy = (cur - cx) / dw;
      cells++;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

      const nbs = [
        cx > 0 ? cur - 1 : -1,
        cx < dw - 1 ? cur + 1 : -1,
        cy > 0 ? cur - dw : -1,
        cy < dh - 1 ? cur + dw : -1,
      ];
      for (let k = 0; k < 4; k++) {
        const nb = nbs[k];
        if (nb >= 0 && dilated[nb] && compIds[nb] === -1) {
          compIds[nb] = cid;
          q[tail++] = nb;
        }
      }
    }
    comps.push({ id: cid, cells, minX, maxX, minY, maxY });
  }

  // Group nearby words/letters/lines into coherent typography/header blocks via union-find on bounding boxes
  // (merges horizontally adjacent words on the same line, or tightly stacked thin text lines, while keeping big subjects separate!)
  const parent = new Int32Array(comps.length);
  for (let i = 0; i < comps.length; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const mergedStats = comps.map((c) => ({ ...c }));

  const isSmallOrText = (c: CompStats) => {
    const bw = c.maxX - c.minX + 1;
    const bh = c.maxY - c.minY + 1;
    const areaFrac = c.cells / (dw * dh);
    const fill = c.cells / Math.max(1, bw * bh);
    return areaFrac < 0.065 && (bh < dh * 0.22 || fill < 0.52);
  };

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < comps.length; i++) {
      const ri = find(i);
      const a = mergedStats[ri];
      if (!isSmallOrText(a)) continue;
      const ah = a.maxY - a.minY + 1;
      const aw = a.maxX - a.minX + 1;

      for (let j = i + 1; j < comps.length; j++) {
        const rj = find(j);
        if (ri === rj) continue;
        const b = mergedStats[rj];
        if (!isSmallOrText(b)) continue;
        const bh = b.maxY - b.minY + 1;
        const bw = b.maxX - b.minX + 1;

        const gapX = Math.max(0, Math.max(a.minX - b.maxX, b.minX - a.maxX));
        const gapY = Math.max(0, Math.max(a.minY - b.maxY, b.minY - a.maxY));
        const overlapX = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) + 1);
        const overlapY = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) + 1);

        const sameLine =
          gapX <= Math.max(6, Math.min(20, Math.max(ah, bh) * 1.15)) &&
          overlapY >= Math.min(ah, bh) * 0.35;
        const stackedParagraph =
          gapY <= Math.max(4, Math.min(10, Math.max(ah, bh) * 0.65)) &&
          overlapX >= Math.min(aw, bw) * 0.28 &&
          Math.max(ah, bh) < dh * 0.16;

        if (sameLine || stackedParagraph) {
          parent[rj] = ri;
          a.cells += b.cells;
          if (b.minX < a.minX) a.minX = b.minX;
          if (b.maxX > a.maxX) a.maxX = b.maxX;
          if (b.minY < a.minY) a.minY = b.minY;
          if (b.maxY > a.maxY) a.maxY = b.maxY;
        }
      }
    }
  }

  const rootCompsMap = new Map<number, CompStats>();
  for (let i = 0; i < comps.length; i++) {
    const r = find(i);
    if (!rootCompsMap.has(r)) rootCompsMap.set(r, mergedStats[r]);
  }
  const rootComps = Array.from(rootCompsMap.values());

  // Keep meaningful clusters (skip tiny 0.1% isolated dot specks, cap at 7 clean foreground layers)
  const minCells = Math.max(24, Math.floor(dw * dh * 0.0032));
  const significant = rootComps
    .filter((c) => c.cells >= minCells)
    .sort((a, b) => b.cells - a.cells)
    .slice(0, 7);

  const keptMap = new Map<number, number>();
  significant.forEach((c, idx) => keptMap.set(find(c.id), idx));

  const layerBuffers = significant.map(() => new Uint8ClampedArray(n * 4));
  const layerCounts = new Int32Array(significant.length);
  const layerBounds = significant.map(() => ({
    minX: width,
    minY: height,
    maxX: 0,
    maxY: 0,
  }));
  const allExtractedMask = new Uint8Array(n);

  for (let y = 0; y < height; y++) {
    const gy = Math.min(dh - 1, Math.floor(y / ds));
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      if (!fgMask[idx]) continue;
      const gx = Math.min(dw - 1, Math.floor(x / ds));
      const rawCid = compIds[gy * dw + gx];
      if (rawCid < 0) continue;
      const slot = keptMap.get(find(rawCid));
      if (slot === undefined) continue;

      const o = idx * 4;
      const dst = layerBuffers[slot];
      dst[o] = rgba[o];
      dst[o + 1] = rgba[o + 1];
      dst[o + 2] = rgba[o + 2];
      dst[o + 3] = rgba[o + 3];
      layerCounts[slot]++;
      allExtractedMask[idx] = 1;

      const b = layerBounds[slot];
      if (x < b.minX) b.minX = x;
      if (x > b.maxX) b.maxX = x;
      if (y < b.minY) b.minY = y;
      if (y > b.maxY) b.maxY = y;
    }
  }

  const results: ExtractedLayerData[] = [];

  // Build smart Vietnamese semantic names based on bounding box location & density
  for (let i = 0; i < significant.length; i++) {
    if (layerCounts[i] < 40) continue;
    const b = layerBounds[i];
    const bw = b.maxX - b.minX + 1;
    const bh = b.maxY - b.minY + 1;
    const fillDensity = layerCounts[i] / (bw * bh);
    const centerY = (b.minY + b.maxY) / 2 / height;
    const centerX = (b.minX + b.maxX) / 2 / width;

    let kind: ExtractedLayerData['kind'] = 'element';
    let label = `Thành phần ${i + 1}`;

    if (centerY < 0.22 && bw < width * 0.7) {
      kind = 'text';
      label = 'Logo / Tiêu đề đầu trang';
    } else if (fillDensity < 0.42 && bh < height * 0.65) {
      kind = 'text';
      label = centerX > 0.48 ? 'Cụm chữ (Bên phải)' : 'Cụm chữ / Nét mảnh';
    } else if (i === 0 && layerCounts[i] > n * 0.08) {
      kind = 'subject';
      label = 'Chủ thể chính';
    } else if (centerY > 0.65) {
      kind = 'element';
      label = 'Tiền cảnh chân trang';
    } else if (centerX < 0.35) {
      label = 'Chi tiết bên trái';
    } else if (centerX > 0.65) {
      label = 'Chi tiết bên phải';
    }

    results.push({
      id: `layer-auto-${i}-${Date.now()}`,
      name: label,
      kind,
      bounds: { x: b.minX, y: b.minY, w: bw, h: bh },
      rgba: layerBuffers[i],
      width,
      height,
      pixelCoverage: layerCounts[i] / n,
    });
  }

  // Create clean inpainted background layer at the bottom of the stack!
  const cleanBgRgba = inpaintBackground(rgba, allExtractedMask, width, height);
  results.push({
    id: `layer-bg-${Date.now()}`,
    name: 'Nền hậu kỳ (Đã vá sạch)',
    kind: 'background',
    bounds: { x: 0, y: 0, w: width, h: height },
    rgba: cleanBgRgba,
    width,
    height,
    pixelCoverage: 1,
  });

  return results;
}

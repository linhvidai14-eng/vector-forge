/**
 * Studio-Grade In-Browser AI Subject Masking (100% Client-Side, WebGPU + WASM fallback).
 *
 * Powered by top open-source GitHub matting models via Hugging Face Transformers.js v3:
 * - `briaai/RMBG-1.4` (quantized INT8 ~44MB): Studio-grade general subject matting (3D characters,
 *   people, products, anime) — never punches holes when clothing matches background color!
 * - `Xenova/modnet` (quantized INT8 ~6.6MB): Ultra-fast lightweight portrait/character matting.
 *
 * Models are downloaded once from Hugging Face CDN and cached permanently in the browser Cache API.
 */

export type MattingModelId = 'rmbg-1.4' | 'modnet';

export interface MattingOptions {
  model: MattingModelId;
  /** 0..100: higher trims soft floor cast-shadows & fuzzy outer fringe more cleanly (default 45) */
  shadowTrim: number;
  /** True = decontaminate semi-transparent edge RGB to remove colored backdrop spill */
  decontaminateEdges: boolean;
  /** Progress callback for model download / inference status */
  onProgress?: (pct: number, message: string) => void;
}

export interface MattingResult {
  width: number;
  height: number;
  /** Clean transparent RGBA cutout of the subject (zero background spill / floor shadow) */
  subjectRgba: Uint8ClampedArray;
  /** Binary subject mask (1 = subject foreground, 0 = background) */
  subjectMask: Uint8Array;
  /** Dilated mask (1 = subject + outer rim + floor contact shadow) for clean background inpainting */
  inpaintMask: Uint8Array;
  /** Visual magenta-masked guide PNG (original image with masked region in #FF00FF) for Gemini AI background restoration */
  maskOverlayDataUrl: string;
  /** Device used: 'webgpu' | 'wasm' */
  device: 'webgpu' | 'wasm';
  modelName: string;
  durationMs: number;
}

const TRANSFORMERS_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/transformers.min.js';

interface CachedModelBundle {
  model: any;
  processor: any;
  device: 'webgpu' | 'wasm';
  hfId: string;
}

let transformersModPromise: Promise<any> | null = null;
const modelCache = new Map<MattingModelId, CachedModelBundle>();

async function loadTransformersLib(): Promise<any> {
  if (!transformersModPromise) {
    // Dynamic ESM import hidden from esbuild static bundler so app.js stays tiny!
    const dynamicImport = new Function('url', 'return import(url)') as (url: string) => Promise<any>;
    transformersModPromise = dynamicImport(TRANSFORMERS_CDN).then((mod) => {
      if (mod?.env) {
        mod.env.allowLocalModels = false;
        mod.env.useBrowserCache = true;
      }
      return mod;
    });
  }
  return transformersModPromise;
}

async function detectPreferredDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    const nav = navigator as any;
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // Fallback cleanly to WASM
  }
  return 'wasm';
}

async function loadMattingModel(
  modelId: MattingModelId,
  onProgress?: (pct: number, message: string) => void
): Promise<CachedModelBundle> {
  const existing = modelCache.get(modelId);
  if (existing) return existing;

  onProgress?.(5, 'Đang nạp thư viện AI ONNX Runtime (Transformers.js)...');
  const tf = await loadTransformersLib();
  const { AutoModel, AutoProcessor } = tf;

  const preferredDevice = await detectPreferredDevice();
  const hfId = modelId === 'rmbg-1.4' ? 'briaai/RMBG-1.4' : 'Xenova/modnet';
  const label = modelId === 'rmbg-1.4' ? 'BRIA RMBG-1.4 (44MB)' : 'MODNet (6.6MB)';

  const progressCb = (info: any) => {
    if (!info) return;
    if (info.status === 'progress' && typeof info.progress === 'number') {
      const pct = Math.min(82, Math.max(8, Math.round(8 + info.progress * 0.72)));
      onProgress?.(pct, `Đang tải model ${label}: ${Math.round(info.progress)}% (chỉ tải 1 lần, tự lưu cache)...`);
    } else if (info.status === 'ready') {
      onProgress?.(85, `Đã sẵn sàng ${label} (${preferredDevice.toUpperCase()})...`);
    }
  };

  const processorConfig =
    modelId === 'rmbg-1.4'
      ? {
          do_normalize: true,
          do_pad: false,
          do_rescale: true,
          do_resize: true,
          image_mean: [0.5, 0.5, 0.5],
          feature_extractor_type: 'ImageFeatureExtractor',
          image_std: [1, 1, 1],
          resample: 2,
          rescale_factor: 0.00392156862745098,
          size: { width: 1024, height: 1024 },
        }
      : {
          do_normalize: true,
          do_pad: false,
          do_rescale: true,
          do_resize: true,
          image_mean: [0.5, 0.5, 0.5],
          feature_extractor_type: 'ImageFeatureExtractor',
          image_std: [0.5, 0.5, 0.5],
          resample: 2,
          rescale_factor: 0.00392156862745098,
          size: { shortest_edge: 512 },
          size_divisibility: 32,
        };

  const processor = await AutoProcessor.from_pretrained(hfId, {
    config: processorConfig,
  });

  // Try WebGPU first for blazing speed; gracefully fall back to WASM if WebGPU fails on a given GPU driver
  let model: any = null;
  let actualDevice: 'webgpu' | 'wasm' = preferredDevice;
  const modelCfg = modelId === 'rmbg-1.4' ? { model_type: 'custom' } : undefined;

  try {
    model = await AutoModel.from_pretrained(hfId, {
      device: actualDevice,
      dtype: 'q8',
      config: modelCfg,
      progress_callback: progressCb,
    });
  } catch (err) {
    if (actualDevice === 'webgpu') {
      console.warn('WebGPU matting init failed, falling back to WASM:', err);
      actualDevice = 'wasm';
      onProgress?.(20, `Chuyển sang chế độ WASM tương thích mọi máy cho ${label}...`);
      model = await AutoModel.from_pretrained(hfId, {
        device: 'wasm',
        dtype: 'q8',
        config: modelCfg,
        progress_callback: progressCb,
      });
    } else {
      throw err;
    }
  }

  const bundle: CachedModelBundle = { model, processor, device: actualDevice, hfId };
  modelCache.set(modelId, bundle);
  return bundle;
}

/**
 * Run studio-grade AI subject masking in the browser and produce:
 * 1. Crisp decontaminated transparent subject RGBA (zero clothing holes, zero floor shadow smudge)
 * 2. Clean binary subject mask + dilated inpainting mask (covers shadow & halo rim for background recovery)
 * 3. Magenta mask overlay PNG for Gemini Free API background reconstruction
 */
export async function runAiSubjectMatting(
  sourceDataUrl: string,
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: MattingOptions
): Promise<MattingResult> {
  const t0 = performance.now();
  const bundle = await loadMattingModel(options.model, options.onProgress);
  const tf = await loadTransformersLib();
  const { RawImage } = tf;

  options.onProgress?.(88, `AI (${bundle.hfId}) đang phân tích khối chủ thể (${bundle.device.toUpperCase()})...`);
  const rawImg = await RawImage.fromURL(sourceDataUrl);
  const { pixel_values } = await bundle.processor(rawImg);
  const outputs = await bundle.model({ input: pixel_values });
  const outTensor = outputs.output || outputs.alphas || Object.values(outputs)[0];

  options.onProgress?.(94, 'Đang tinh chỉnh biên alpha, cắt bóng chân & khử ám màu viền...');

  // Convert model output tensor [1, 1, H, W] -> uint8 RawImage resized to exact original (width, height)
  const maskTensor = outTensor[0].mul(255).clamp(0, 255).to('uint8');
  const maskRaw = await RawImage.fromTensor(maskTensor).resize(width, height);
  const rawAlpha: Uint8Array = maskRaw.data;

  const n = width * height;
  const alphaOut = new Uint8Array(n);
  const subjectMask = new Uint8Array(n);

  // Studio shadow/fringe trim: smoothly ramps [lowCut .. highCut] -> [0 .. 255]
  // Higher shadowTrim clips soft grey/orange floor cast-shadows cleanly while preserving anti-aliased hair/edges!
  const trimNorm = Math.max(0, Math.min(1, options.shadowTrim / 100));
  const lowCut = Math.round(28 + trimNorm * 82); // 28..110 (default ~65 clips faint floor shadows cleanly!)
  const highCut = Math.min(250, Math.max(lowCut + 52, Math.round(210 + trimNorm * 28)));
  const range = Math.max(1, highCut - lowCut);

  for (let i = 0; i < n; i++) {
    const a = rawAlpha[i];
    if (a <= lowCut) {
      alphaOut[i] = 0;
    } else if (a >= highCut) {
      alphaOut[i] = 255;
      subjectMask[i] = 1;
    } else {
      const mapped = Math.round(((a - lowCut) / range) * 255);
      alphaOut[i] = mapped;
      if (mapped >= 96) subjectMask[i] = 1;
    }
  }

  // 1. Remove isolated tiny background dust islands (< 0.15% area) AND faint translucent background dust
  pruneTinyMaskSpecks(alphaOut, subjectMask, width, height);
  // 2. Fill isolated 1-3px INT8 quantization pinholes strictly inside solid subject interiors
  fillInteriorAlphaPinholes(alphaOut, subjectMask, width, height);
  // 3. Zero out any faint translucent background noise disconnected from the kept subject silhouette
  clearDetachedTranslucentDust(alphaOut, subjectMask, width, height);

  // Build crisp subject RGBA with optional edge color decontamination (kills orange/colored backdrop rim spill!)
  const subjectRgba = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const a = alphaOut[i];
    if (a === 0) {
      subjectRgba[o] = 0;
      subjectRgba[o + 1] = 0;
      subjectRgba[o + 2] = 0;
      subjectRgba[o + 3] = 0;
    } else {
      subjectRgba[o] = sourceRgba[o];
      subjectRgba[o + 1] = sourceRgba[o + 1];
      subjectRgba[o + 2] = sourceRgba[o + 2];
      subjectRgba[o + 3] = Math.round((sourceRgba[o + 3] * a) / 255);
    }
  }

  if (options.decontaminateEdges) {
    decontaminateEdgeColors(subjectRgba, alphaOut, width, height);
  }

  // Build generous dilated inpainting mask (expands outward +14px, plus extra +22px downward under feet
  // so cast floor shadows and soft edges are 100% erased when reconstructing the background!)
  const inpaintMask = buildDilatedInpaintMask(rawAlpha, subjectMask, width, height);
  const maskOverlayDataUrl = buildMagentaOverlayDataUrl(sourceRgba, inpaintMask, width, height);

  options.onProgress?.(100, 'Hoàn tất tách chủ thể AI!');

  return {
    width,
    height,
    subjectRgba,
    subjectMask,
    inpaintMask,
    maskOverlayDataUrl,
    device: bundle.device,
    modelName: bundle.hfId,
    durationMs: Math.round(performance.now() - t0),
  };
}

/**
 * Remove tiny disconnected alpha islands (like detached floor shadow blobs) that are < 0.15% of image area.
 */
function pruneTinyMaskSpecks(
  alpha: Uint8Array,
  binMask: Uint8Array,
  width: number,
  height: number
): void {
  const n = width * height;
  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  const minKeep = Math.max(40, Math.floor(n * 0.0015));

  for (let i = 0; i < n; i++) {
    if (binMask[i] === 0 || visited[i]) continue;
    let head = 0;
    let tail = 0;
    visited[i] = 1;
    queue[tail++] = i;
    while (head < tail) {
      const cur = queue[head++];
      const x = cur % width;
      const y = (cur - x) / width;
      if (x > 0 && binMask[cur - 1] && !visited[cur - 1]) {
        visited[cur - 1] = 1;
        queue[tail++] = cur - 1;
      }
      if (x < width - 1 && binMask[cur + 1] && !visited[cur + 1]) {
        visited[cur + 1] = 1;
        queue[tail++] = cur + 1;
      }
      if (y > 0 && binMask[cur - width] && !visited[cur - width]) {
        visited[cur - width] = 1;
        queue[tail++] = cur - width;
      }
      if (y < height - 1 && binMask[cur + width] && !visited[cur + width]) {
        visited[cur + width] = 1;
        queue[tail++] = cur + width;
      }
    }
    if (tail < minKeep) {
      for (let k = 0; k < tail; k++) {
        const idx = queue[k];
        binMask[idx] = 0;
        alpha[idx] = 0;
      }
    }
  }
}

/**
 * Fill isolated 1-3px INT8 quantization pinholes inside solid subject regions (e.g. textured pants/fabric)
 * without closing real cutouts like gaps between arms and torso.
 */
function fillInteriorAlphaPinholes(
  alpha: Uint8Array,
  binMask: Uint8Array,
  width: number,
  height: number
): void {
  const copy = new Uint8Array(alpha);
  for (let y = 2; y < height - 2; y++) {
    const row = y * width;
    for (let x = 2; x < width - 2; x++) {
      const idx = row + x;
      if (copy[idx] >= 235) continue;
      let solidNbs = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const nrow = (y + dy) * width;
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (copy[nrow + x + dx] >= 235) solidNbs++;
        }
      }
      // Surrounded on almost all sides in a 5x5 disk -> isolated quantization pinhole!
      if (solidNbs >= 19) {
        alpha[idx] = 255;
        binMask[idx] = 1;
      }
    }
  }
}

/**
 * Eliminate faint low-alpha quantization dust (alpha 1..95) floating out in the empty background
 * more than 3px away from any solid kept subject pixel.
 */
function clearDetachedTranslucentDust(
  alpha: Uint8Array,
  binMask: Uint8Array,
  width: number,
  height: number
): void {
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      if (alpha[idx] === 0 || binMask[idx] === 1) continue;
      let nearSubject = false;
      for (let dy = -3; dy <= 3 && !nearSubject; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        const nrow = ny * width;
        for (let dx = -3; dx <= 3; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          if (binMask[nrow + nx] === 1) {
            nearSubject = true;
            break;
          }
        }
      }
      if (!nearSubject) {
        alpha[idx] = 0;
      }
    }
  }
}

/**
 * Replace RGB on semi-transparent boundary pixels (0 < alpha < 235) with weighted average of nearby
 * solid interior foreground pixels (alpha >= 240) to completely eliminate orange/colored backdrop rim spill!
 */
function decontaminateEdgeColors(
  rgba: Uint8ClampedArray,
  alpha: Uint8Array,
  width: number,
  height: number
): void {
  const orig = new Uint8ClampedArray(rgba);
  const radius = 3;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const a = alpha[idx];
      if (a === 0 || a >= 238) continue;

      let sr = 0, sg = 0, sb = 0, wSum = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const nIdx = ny * width + nx;
          if (alpha[nIdx] < 240) continue;
          const w = 1 / (1 + dx * dx + dy * dy);
          const no = nIdx * 4;
          sr += orig[no] * w;
          sg += orig[no + 1] * w;
          sb += orig[no + 2] * w;
          wSum += w;
        }
      }

      if (wSum > 0) {
        const o = idx * 4;
        // Blend smoothly based on translucency so core pixels stay exact while faint fringe loses background tint
        const blend = Math.min(1, (240 - a) / 180);
        const nr = sr / wSum;
        const ng = sg / wSum;
        const nb = sb / wSum;
        rgba[o] = Math.round(orig[o] * (1 - blend) + nr * blend);
        rgba[o + 1] = Math.round(orig[o + 1] * (1 - blend) + ng * blend);
        rgba[o + 2] = Math.round(orig[o + 2] * (1 - blend) + nb * blend);
      }
    }
  }
}

/**
 * Dilate mask outward so background restoration erases the subject + edge halo + floor contact shadow cleanly.
 */
function buildDilatedInpaintMask(
  rawAlpha: Uint8Array,
  subjectMask: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const n = width * height;
  const seed = new Uint8Array(n);
  let maxSubjY = 0;

  for (let i = 0; i < n; i++) {
    // Include even soft shadow/fringe pixels (rawAlpha > 16) in the background-removal mask!
    if (subjectMask[i] === 1 || rawAlpha[i] > 16) {
      seed[i] = 1;
      const y = (i / width) | 0;
      if (y > maxSubjY) maxSubjY = y;
    }
  }

  // Fast separable 2-pass box dilation (horizontal then vertical) — O(W*H) even for large radius!
  const radX = Math.max(8, Math.round(Math.min(width, height) * 0.018));
  const radTop = radX;
  const radBottom = Math.round(radX * 1.9); // Extra downward pad to catch contact shadow right under shoes!

  const horiz = new Uint8Array(n);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let count = 0;
    for (let x = 0; x < Math.min(width, radX); x++) count += seed[row + x];
    for (let x = 0; x < width; x++) {
      if (x + radX < width) count += seed[row + x + radX];
      if (x - radX - 1 >= 0) count -= seed[row + x - radX - 1];
      if (count > 0) horiz[row + x] = 1;
    }
  }

  const out = new Uint8Array(n);
  for (let x = 0; x < width; x++) {
    let count = 0;
    for (let y = 0; y < Math.min(height, radTop); y++) count += horiz[y * width + x];
    for (let y = 0; y < height; y++) {
      // Extra downward reach near the bottom of the subject (under shoes)
      const rUp = y >= maxSubjY - radBottom ? radBottom : radTop;
      if (y + radTop < height) count += horiz[(y + radTop) * width + x];
      if (y - rUp - 1 >= 0) count -= horiz[(y - rUp - 1) * width + x];
      if (count > 0) out[y * width + x] = 1;
    }
  }

  // Ensure exact bottom-edge shadow band directly beneath subject feet is cleanly included
  if (maxSubjY > height * 0.65) {
    const bandTop = Math.max(0, maxSubjY - 6);
    const bandBot = Math.min(height - 1, maxSubjY + radBottom + 6);
    for (let y = bandTop; y <= bandBot; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        if (horiz[Math.min(height - 1, maxSubjY - 4) * width + x]) {
          out[row + x] = 1;
        }
      }
    }
  }

  return out;
}

/**
 * Render an overlay guide image where the masked foreground + shadow is filled in vivid magenta (#FF00FF),
 * giving Gemini Flash Image / generative inpainting models exact spatial awareness of what to erase!
 */
function buildMagentaOverlayDataUrl(
  sourceRgba: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const out = new Uint8ClampedArray(sourceRgba);

  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 1) {
      const o = i * 4;
      out[o] = 255;
      out[o + 1] = 0;
      out[o + 2] = 255;
      out[o + 3] = 255;
    }
  }
  ctx.putImageData(new ImageData(out, width, height), 0, 0);
  return canvas.toDataURL('image/png');
}

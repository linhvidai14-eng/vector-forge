/**
 * True Neural AI Super-Resolution 100% In-Browser (Real-ESRGAN x4plus via ONNX Runtime Web — WebGPU + WASM).
 *
 * Uses official Real-ESRGAN x4plus (RRDBNet 23 blocks, BSD-3-Clause, `othytenk/realesrgan-x4plus`):
 * - Fixed-shape 152x152 tiled inference (128px core + 12px edge-clamped margin on all 4 sides)
 *   so WebGPU compiles shaders ONLY ONCE and eliminates tile seams & GPU OOM completely!
 * - Auto-selects `realesrgan_x4plus_fp16.onnx` (34MB) on WebGPU with `shader-f16` or WASM,
 *   and `realesrgan_x4plus.onnx` (67MB) on WebGPU adapters without `shader-f16`.
 * - Cached permanently in browser Cache API after 1st download (zero API keys, free forever!).
 */

export interface NeuralUpscaleResult {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  actualScale: number;
  modelName: string;
  device: 'webgpu' | 'wasm';
  durationMs: number;
}

const ORT_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/ort.all.min.mjs';
const ORT_WASM_DIR = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/';
const MODEL_CACHE_NAME = 'vectorforge-onnx-upscale-v1';

const URL_FP16 =
  'https://huggingface.co/othytenk/realesrgan-x4plus/resolve/main/realesrgan_x4plus_fp16.onnx';
const URL_FP32 =
  'https://huggingface.co/othytenk/realesrgan-x4plus/resolve/main/realesrgan_x4plus.onnx';

let ortPromise: Promise<any> | null = null;
let cachedSession: {
  session: any;
  device: 'webgpu' | 'wasm';
  modelName: string;
} | null = null;

async function loadOrt(): Promise<any> {
  if (!ortPromise) {
    const dynamicImport = new Function('u', 'return import(u)') as (u: string) => Promise<any>;
    ortPromise = dynamicImport(ORT_CDN).then((ort) => {
      const mod = ort?.default?.InferenceSession ? ort.default : ort;
      if (mod?.env?.wasm) {
        mod.env.wasm.wasmPaths = ORT_WASM_DIR;
        mod.env.wasm.numThreads =
          typeof self !== 'undefined' && (self as any).crossOriginIsolated
            ? Math.min(4, navigator.hardwareConcurrency || 2)
            : 1;
      }
      return mod;
    });
  }
  return ortPromise;
}

async function fetchModelWithCacheAndProgress(
  url: string,
  label: string,
  onProgress?: (pct: number, msg: string) => void
): Promise<Uint8Array> {
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(MODEL_CACHE_NAME);
      const cached = await cache.match(url);
      if (cached) {
        onProgress?.(40, `Đã nạp ${label} từ bộ nhớ đệm trình duyệt...`);
        const buf = await cached.arrayBuffer();
        return new Uint8Array(buf);
      }
    }
  } catch {
    // Proceed with direct fetch
  }

  onProgress?.(5, `Đang tải ${label} từ Hugging Face (chỉ tải 1 lần, tự lưu cache)...`);
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Không tải được model ${label} (HTTP ${resp.status}).`);
  }

  const total = Number(resp.headers.get('content-length') || 0);
  const reader = resp.body?.getReader();
  let bytes: Uint8Array;

  if (reader) {
    const chunks: Uint8Array[] = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.length;
        if (total > 0) {
          const pct = Math.min(42, Math.max(6, Math.round(6 + (received / total) * 36)));
          onProgress?.(
            pct,
            `Đang tải ${label}: ${(received / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB...`
          );
        }
      }
    }
    bytes = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c, offset);
      offset += c.length;
    }
  } else {
    bytes = new Uint8Array(await resp.arrayBuffer());
  }

  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(MODEL_CACHE_NAME);
      await cache.put(
        url,
        new Response(bytes.buffer as ArrayBuffer, {
          headers: { 'Content-Type': 'application/octet-stream' },
        })
      );
    }
  } catch {
    // Ignore storage quota errors
  }

  return bytes;
}

async function getRealEsrganSession(
  onProgress?: (pct: number, msg: string) => void
): Promise<{ session: any; device: 'webgpu' | 'wasm'; modelName: string; ort: any }> {
  const ort = await loadOrt();
  if (cachedSession) return { ...cachedSession, ort };

  let hasWebGpu = false;
  let hasShaderF16 = false;
  try {
    const nav = navigator as any;
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        hasWebGpu = true;
        hasShaderF16 = Boolean(adapter.features?.has?.('shader-f16'));
      }
    }
  } catch {
    hasWebGpu = false;
  }

  // Pick optimal variant: FP16 (34MB) when WebGPU supports shader-f16 or CPU/WASM; FP32 (67MB) on non-f16 WebGPU
  const useFp16 = !hasWebGpu || hasShaderF16;
  const url = useFp16 ? URL_FP16 : URL_FP32;
  const label = useFp16 ? 'Real-ESRGAN x4plus FP16 (34MB)' : 'Real-ESRGAN x4plus FP32 (67MB)';

  const modelBytes = await fetchModelWithCacheAndProgress(url, label, onProgress);
  onProgress?.(46, `Đang biên dịch mạng Neural ${label}...`);

  let session: any = null;
  let device: 'webgpu' | 'wasm' = hasWebGpu ? 'webgpu' : 'wasm';

  if (device === 'webgpu') {
    try {
      session = await ort.InferenceSession.create(modelBytes, {
        executionProviders: ['webgpu'],
        graphOptimizationLevel: 'all',
      });
    } catch (err) {
      console.warn('Real-ESRGAN WebGPU failed, falling back to WASM:', err);
      device = 'wasm';
    }
  }

  if (!session) {
    session = await ort.InferenceSession.create(modelBytes, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
  }

  cachedSession = { session, device, modelName: label };
  return { ...cachedSession, ort };
}

function resizeRgbaHighQuality(
  rgba: Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Uint8ClampedArray {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = sw;
  srcCanvas.height = sh;
  const sctx = srcCanvas.getContext('2d')!;
  sctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), sw, sh), 0, 0);

  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = dw;
  dstCanvas.height = dh;
  const dctx = dstCanvas.getContext('2d')!;
  dctx.imageSmoothingEnabled = true;
  dctx.imageSmoothingQuality = 'high';
  dctx.drawImage(srcCanvas, 0, 0, dw, dh);
  return dctx.getImageData(0, 0, dw, dh).data;
}

/**
 * Run genuine Neural AI Super-Resolution (Real-ESRGAN x4plus) in-browser with fixed 152x152 tiles!
 * Supports targetFactor = 2 (4x super-sampled to 2x), 4 (native 4x), or 8 (4x AI + crisp 2x stage).
 */
export async function runNeuralRealEsrganUpscale(
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  targetFactor: 1 | 2 | 4 | 8,
  onProgress?: (pct: number, msg: string) => void
): Promise<NeuralUpscaleResult> {
  const t0 = performance.now();
  const { session, device, modelName, ort } = await getRealEsrganSession(onProgress);

  // Safely cap input before 4x neural pass so final output stays <= 3840px and finishes smoothly
  const MAX_AI_INPUT_EDGE = 960;
  let inRgba = sourceRgba;
  let inW = width;
  let inH = height;
  if (Math.max(width, height) > MAX_AI_INPUT_EDGE) {
    const s = MAX_AI_INPUT_EDGE / Math.max(width, height);
    inW = Math.max(16, Math.round(width * s));
    inH = Math.max(16, Math.round(height * s));
    inRgba = resizeRgbaHighQuality(sourceRgba, width, height, inW, inH);
  }

  // Fixed tile geometry: 128px core + 12px margin on each side -> constant 152x152 tensor shape!
  // Keeping identical tensor dims across every tile prevents WebGPU from recompiling shaders per edge tile.
  const CORE = 128;
  const PAD = 12;
  const TILE_IN = CORE + PAD * 2; // 152
  const SCALE = 4;
  const TILE_OUT = TILE_IN * SCALE; // 608
  const planeIn = TILE_IN * TILE_IN;
  const planeOut = TILE_OUT * TILE_OUT;

  const outW = inW * SCALE;
  const outH = inH * SCALE;
  const outRgba = new Uint8ClampedArray(outW * outH * 4);

  // Preserve original alpha channel cleanly via high-quality resize
  let hasAlpha = false;
  for (let i = 3; i < inRgba.length; i += 4) {
    if (inRgba[i] < 252) {
      hasAlpha = true;
      break;
    }
  }
  const alphaRef = hasAlpha ? resizeRgbaHighQuality(inRgba, inW, inH, outW, outH) : null;

  const cols = Math.ceil(inW / CORE);
  const rows = Math.ceil(inH / CORE);
  const totalTiles = cols * rows;
  const inputBuf = new Float32Array(3 * planeIn);
  const inputName = session.inputNames?.[0] || 'input';
  const outputName = session.outputNames?.[0] || 'output';

  let tileIdx = 0;
  for (let ty = 0; ty < rows; ty++) {
    const y0 = ty * CORE;
    const coreH = Math.min(CORE, inH - y0);
    for (let tx = 0; tx < cols; tx++) {
      const x0 = tx * CORE;
      const coreW = Math.min(CORE, inW - x0);
      tileIdx++;

      const pct = Math.min(94, Math.round(48 + ((tileIdx - 1) / totalTiles) * 46));
      onProgress?.(
        pct,
        `Real-ESRGAN (${device.toUpperCase()}) đang tái tạo chi tiết mảnh ${tileIdx}/${totalTiles}...`
      );

      // Fill fixed 152x152 CHW float32 tile using mirror/edge clamping
      for (let py = 0; py < TILE_IN; py++) {
        const sy = Math.max(0, Math.min(inH - 1, y0 + py - PAD));
        const srcRow = sy * inW;
        const dstRow = py * TILE_IN;
        for (let px = 0; px < TILE_IN; px++) {
          const sx = Math.max(0, Math.min(inW - 1, x0 + px - PAD));
          const o = (srcRow + sx) * 4;
          const di = dstRow + px;
          inputBuf[di] = inRgba[o] / 255;
          inputBuf[planeIn + di] = inRgba[o + 1] / 255;
          inputBuf[2 * planeIn + di] = inRgba[o + 2] / 255;
        }
      }

      const tensor = new ort.Tensor('float32', inputBuf, [1, 3, TILE_IN, TILE_IN]);
      const results = await session.run({ [inputName]: tensor });
      const outData: Float32Array = results[outputName].data;

      // Copy ONLY the unpadded core region [PAD*4 .. (PAD + coreW)*4] into final 4x image!
      const outStartX = x0 * SCALE;
      const outStartY = y0 * SCALE;
      const copyW = coreW * SCALE;
      const copyH = coreH * SCALE;
      const padOut = PAD * SCALE;

      for (let cy = 0; cy < copyH; cy++) {
        const srcRow = (padOut + cy) * TILE_OUT + padOut;
        const dstRow = (outStartY + cy) * outW + outStartX;
        for (let cx = 0; cx < copyW; cx++) {
          const si = srcRow + cx;
          const di = (dstRow + cx) * 4;
          const r = outData[si];
          const g = outData[planeOut + si];
          const b = outData[2 * planeOut + si];
          outRgba[di] = r <= 0 ? 0 : r >= 1 ? 255 : Math.round(r * 255);
          outRgba[di + 1] = g <= 0 ? 0 : g >= 1 ? 255 : Math.round(g * 255);
          outRgba[di + 2] = b <= 0 ? 0 : b >= 1 ? 255 : Math.round(b * 255);
          outRgba[di + 3] = alphaRef ? alphaRef[di + 3] : 255;
        }
      }
    }
  }

  // Adjust to requested final scale cleanly (capped at 4096px)
  const MAX_FINAL_EDGE = 4096;
  const desiredW = Math.min(MAX_FINAL_EDGE, Math.round(width * targetFactor));
  const desiredH = Math.min(MAX_FINAL_EDGE, Math.round(height * targetFactor));
  const fitScale = Math.min(desiredW / width, desiredH / height);
  const finalW = Math.max(width, Math.round(width * fitScale));
  const finalH = Math.max(height, Math.round(height * fitScale));

  let finalRgba: Uint8ClampedArray = outRgba;
  let resW = outW;
  let resH = outH;

  if (finalW !== outW || finalH !== outH) {
    onProgress?.(97, `Đang hoàn thiện độ phân giải ${finalW}×${finalH}...`);
    finalRgba = resizeRgbaHighQuality(outRgba, outW, outH, finalW, finalH);
    resW = finalW;
    resH = finalH;
  }

  onProgress?.(100, 'Hoàn tất Upscale AI Real-ESRGAN!');
  return {
    rgba: finalRgba,
    width: resW,
    height: resH,
    actualScale: Number((resW / width).toFixed(2)),
    modelName,
    device,
    durationMs: Math.round(performance.now() - t0),
  };
}

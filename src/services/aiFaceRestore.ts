/**
 * Dedicated In-Browser AI Face & Hair Detail Restoration Engine (Zero API Keys, 100% Client-Side)
 *
 * Open-Source Models Integrated (Hugging Face / GitHub):
 *  1. Face Detector + 5-Point Landmarks: OpenCV Zoo YuNet (`opencv/face_detection_yunet`, 232 KB ONNX)
 *     - Detects multiple faces + 5 facial keypoints (right eye, left eye, nose, mouth corners).
 *  2. Face & Hair Restoration Studio Models:
 *     - `gfpgan-1.4`: TencentARC GFPGAN v1.4 FP16 (`sidkonduru/gfpgan-v1.4-onnx`, 162 MB, Apache-2.0, 512×512)
 *       Restores razor-sharp eyes, eyelashes, eyebrows, lips, skin pores & individual hair strands!
 *     - `gpen-256`: Yang Tao GPEN-BFR-256 (`facefusion/models-3.0.0`, 72 MB, MIT, 256×256)
 *       Fast lightweight portrait & hair detail restorer (2× smaller download).
 *
 * Pipeline:
 *  - Auto-detect all faces via YuNet (or use a user-selected manual box in Photo Studio).
 *  - Exact Umeyama 2D similarity alignment to the official FFHQ 5-point template (includes full hair crown!).
 *  - Run GFPGAN v1.4 / GPEN-BFR neural network on WebGPU (or WASM fallback).
 *  - Gentle tone/color consistency anchor + smooth cosine-feathered oval inverse warp back onto the original image
 *    so ONLY faces, eyes, lips, and hair become crisp with ZERO seams!
 */

export type FaceRestoreModelId = 'gfpgan-1.4' | 'gpen-256';

export interface DetectedFace {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
  /** [re_x, re_y, le_x, le_y, nose_x, nose_y, rmouth_x, rmouth_y, lmouth_x, lmouth_y] */
  landmarks: [number, number][];
}

export interface FaceRestoreOptions {
  model?: FaceRestoreModelId;
  /** Blend strength 0.1 .. 1.0 (default 0.88 — natural high-detail restoration) */
  strength?: number;
  /** Optional micro-clarity boost strictly on eyes & hair strands (0..1, default 0.25) */
  hairEyeClarity?: number;
  /** Optional manual face box (e.g. from Photo Studio selection) if user wants to force-restore a specific region */
  manualBox?: { x: number; y: number; w: number; h: number } | null;
  onProgress?: (pct: number, msg: string) => void;
}

export interface FaceRestoreResult {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  facesRestored: number;
  modelName: string;
  device: 'webgpu' | 'wasm';
  durationMs: number;
}

const ORT_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/ort.all.min.mjs';
const ORT_WASM_DIR = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/';
const MODEL_CACHE_NAME = 'vectorforge-onnx-face-v1';

const YUNET_URL =
  'https://huggingface.co/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx';

const FACE_MODELS: Record<
  FaceRestoreModelId,
  { url: string; label: string; size: number; repo: string }
> = {
  'gfpgan-1.4': {
    url: 'https://huggingface.co/sidkonduru/gfpgan-v1.4-onnx/resolve/main/gfpgan14-fp16.onnx',
    label: 'GFPGAN v1.4 FP16 (512px • 162MB)',
    size: 512,
    repo: 'TencentARC/GFPGAN',
  },
  'gpen-256': {
    url: 'https://huggingface.co/facefusion/models-3.0.0/resolve/main/gpen_bfr_256.onnx',
    label: 'GPEN-BFR-256 (Nhanh • 72MB)',
    size: 256,
    repo: 'yangxy/GPEN',
  },
};

// Official TencentARC GFPGAN / facexlib FFHQ 512×512 5-point canonical landmarks
// Order: person's right eye (viewer's left), person's left eye (viewer's right), nose, right mouth, left mouth
const FFHQ_512_TEMPLATE: [number, number][] = [
  [192.98138, 239.94708],
  [318.90277, 240.1936],
  [256.63416, 314.01935],
  [201.26117, 371.41043],
  [313.08905, 371.15118],
];

let ortPromise: Promise<any> | null = null;
let cachedYunet: any | null = null;
const cachedRestorers = new Map<
  FaceRestoreModelId,
  { session: any; device: 'webgpu' | 'wasm'; modelName: string; size: number }
>();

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

async function fetchModelWithCache(
  url: string,
  label: string,
  progressStart: number,
  progressEnd: number,
  onProgress?: (pct: number, msg: string) => void
): Promise<Uint8Array> {
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(MODEL_CACHE_NAME);
      const cached = await cache.match(url);
      if (cached) {
        onProgress?.(progressEnd, `Đã nạp ${label} từ bộ nhớ đệm trình duyệt...`);
        return new Uint8Array(await cached.arrayBuffer());
      }
    }
  } catch {
    // Ignore cache API failure
  }

  onProgress?.(
    progressStart,
    `Đang tải ${label} từ Hugging Face (chỉ tải 1 lần, tự lưu cache)...`
  );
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
          const frac = received / total;
          const pct = Math.min(
            progressEnd,
            Math.max(progressStart, Math.round(progressStart + frac * (progressEnd - progressStart)))
          );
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
    // Cache quota exceeded — ignore
  }
  return bytes;
}

async function getYunetSession(onProgress?: (pct: number, msg: string) => void): Promise<any> {
  if (cachedYunet) return cachedYunet;
  const ort = await loadOrt();
  const bytes = await fetchModelWithCache(
    YUNET_URL,
    'OpenCV YuNet Face Detector (0.2MB)',
    4,
    12,
    onProgress
  );
  // YuNet is tiny (232KB) and runs in ~25ms cleanly on WASM everywhere
  cachedYunet = await ort.InferenceSession.create(bytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return cachedYunet;
}

async function getFaceRestorerSession(
  modelId: FaceRestoreModelId,
  onProgress?: (pct: number, msg: string) => void
): Promise<{ session: any; device: 'webgpu' | 'wasm'; modelName: string; size: number }> {
  const existing = cachedRestorers.get(modelId);
  if (existing) return existing;

  const ort = await loadOrt();
  const spec = FACE_MODELS[modelId];
  const bytes = await fetchModelWithCache(spec.url, spec.label, 14, 58, onProgress);

  // Run GFPGAN v1.4 / GPEN-BFR on WASM (exact IEEE-754 FP32 accumulation):
  // WebGPU shader-f16 overflows StyleGAN2 ModulatedConv2d activations into NaN/flat blobs!
  onProgress?.(60, `Đang khởi tạo ${spec.label} (WASM FP32 chính xác cao)...`);
  const session = await ort.InferenceSession.create(bytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  const entry = { session, device: 'wasm' as const, modelName: spec.label, size: spec.size };
  cachedRestorers.set(modelId, entry);
  return entry;
}

function rgbaToCanvas(rgba: Uint8ClampedArray, width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  const copy = new Uint8ClampedArray(rgba);
  ctx.putImageData(new ImageData(copy, width, height), 0, 0);
  return c;
}

function iouBox(a: DetectedFace, b: DetectedFace): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter <= 0) return 0;
  return inter / Math.max(1e-6, a.w * a.h + b.w * b.h - inter);
}

/** Detect all faces + 5 landmarks using OpenCV YuNet 2023mar (640×640 BGR 0..255) */
export async function detectFacesYuNet(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  onProgress?: (pct: number, msg: string) => void
): Promise<DetectedFace[]> {
  const ort = await loadOrt();
  const session = await getYunetSession(onProgress);

  const DET_SIZE = 640;
  const scale = Math.min(DET_SIZE / width, DET_SIZE / height);
  const drawW = Math.max(1, Math.round(width * scale));
  const drawH = Math.max(1, Math.round(height * scale));

  const srcCanvas = rgbaToCanvas(rgba, width, height);
  const detCanvas = document.createElement('canvas');
  detCanvas.width = DET_SIZE;
  detCanvas.height = DET_SIZE;
  const detCtx = detCanvas.getContext('2d')!;
  detCtx.fillStyle = '#000000';
  detCtx.fillRect(0, 0, DET_SIZE, DET_SIZE);
  detCtx.imageSmoothingEnabled = true;
  detCtx.imageSmoothingQuality = 'high';
  detCtx.drawImage(srcCanvas, 0, 0, drawW, drawH);

  const detData = detCtx.getImageData(0, 0, DET_SIZE, DET_SIZE).data;
  const plane = DET_SIZE * DET_SIZE;
  const inputData = new Float32Array(3 * plane);
  // OpenCV YuNet expects BGR in 0..255 float32 NCHW
  for (let i = 0; i < plane; i++) {
    const off = i * 4;
    inputData[i] = detData[off + 2]; // B
    inputData[plane + i] = detData[off + 1]; // G
    inputData[2 * plane + i] = detData[off]; // R
  }

  const inputName = session.inputNames[0] || 'input';
  const tensor = new ort.Tensor('float32', inputData, [1, 3, DET_SIZE, DET_SIZE]);
  const outputs = await session.run({ [inputName]: tensor });

  const strides = [8, 16, 32];
  const rawCandidates: DetectedFace[] = [];

  for (const stride of strides) {
    const cls = outputs[`cls_${stride}`]?.data as Float32Array | undefined;
    const obj = outputs[`obj_${stride}`]?.data as Float32Array | undefined;
    const bbox = outputs[`bbox_${stride}`]?.data as Float32Array | undefined;
    const kps = outputs[`kps_${stride}`]?.data as Float32Array | undefined;
    if (!cls || !obj || !bbox || !kps) continue;

    const cols = Math.floor(DET_SIZE / stride);
    const rows = Math.floor(DET_SIZE / stride);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const clsScore = Math.max(0, Math.min(1, cls[idx]));
        const objScore = Math.max(0, Math.min(1, obj[idx]));
        const score = Math.sqrt(clsScore * objScore);
        if (score < 0.35) continue;

        const cx = (c + bbox[idx * 4 + 0]) * stride;
        const cy = (r + bbox[idx * 4 + 1]) * stride;
        const bw = Math.exp(bbox[idx * 4 + 2]) * stride;
        const bh = Math.exp(bbox[idx * 4 + 3]) * stride;
        const x1 = (cx - bw * 0.5) / scale;
        const y1 = (cy - bh * 0.5) / scale;

        const landmarks: [number, number][] = [];
        for (let n = 0; n < 5; n++) {
          const lx = ((c + kps[idx * 10 + 2 * n]) * stride) / scale;
          const ly = ((r + kps[idx * 10 + 2 * n + 1]) * stride) / scale;
          landmarks.push([lx, ly]);
        }

        rawCandidates.push({
          x: x1,
          y: y1,
          w: bw / scale,
          h: bh / scale,
          score,
          landmarks,
        });
      }
    }
  }

  rawCandidates.sort((a, b) => b.score - a.score);
  // Filter tiny spurious detections (< 24px) & prefer high-confidence human faces (>= 0.72)
  const validSize = rawCandidates.filter((f) => f.w >= 24 && f.h >= 24);
  const filtered =
    validSize.some((f) => f.score >= 0.72)
      ? validSize.filter((f) => f.score >= 0.72)
      : validSize.filter((f) => f.score >= 0.55);

  const kept: DetectedFace[] = [];
  for (const cand of filtered) {
    if (kept.every((k) => iouBox(cand, k) < 0.35)) {
      kept.push(cand);
      if (kept.length >= 12) break;
    }
  }
  return kept;
}

/**
 * Exact closed-form Umeyama 2D Similarity Transform (scale + rotation + translation)
 * Maps srcPts (in image pixels) -> dstPts (in FFHQ 512/256 crop space):
 *   x' = a * x - b * y + tx
 *   y' = b * x + a * y + ty
 */
function solveSimilarity2D(
  srcPts: [number, number][],
  dstPts: [number, number][]
): { a: number; b: number; tx: number; ty: number } {
  const n = srcPts.length;
  let sx = 0;
  let sy = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    sx += srcPts[i][0];
    sy += srcPts[i][1];
    dx += dstPts[i][0];
    dy += dstPts[i][1];
  }
  sx /= n;
  sy /= n;
  dx /= n;
  dy /= n;

  let denom = 0;
  let numA = 0;
  let numB = 0;
  for (let i = 0; i < n; i++) {
    const ux = srcPts[i][0] - sx;
    const uy = srcPts[i][1] - sy;
    const vx = dstPts[i][0] - dx;
    const vy = dstPts[i][1] - dy;
    denom += ux * ux + uy * uy;
    numA += ux * vx + uy * vy;
    numB += ux * vy - uy * vx;
  }

  const invDen = 1 / Math.max(1e-6, denom);
  const a = numA * invDen;
  const b = numB * invDen;
  const tx = dx - (a * sx - b * sy);
  const ty = dy - (b * sx + a * sy);
  return { a, b, tx, ty };
}

/** Invert 2D similarity matrix M = [a, -b, tx; b, a, ty] */
function invertSimilarity2D(m: { a: number; b: number; tx: number; ty: number }) {
  const det = Math.max(1e-8, m.a * m.a + m.b * m.b);
  const ia = m.a / det;
  const ib = -m.b / det;
  const itx = -(ia * m.tx - ib * m.ty);
  const ity = -(ib * m.tx + ia * m.ty);
  return { a: ia, b: ib, tx: itx, ty: ity };
}

/** Gentle targeted micro-clarity boost on eyes/brows/hair strands inside the restored face crop */
function boostFaceHairClarity(rgba: Uint8ClampedArray, size: number, amount: number): void {
  if (amount <= 0.01) return;
  // Fast 3×3 Gaussian-like blur for crisp high-frequency hair/eyelash unsharp mask
  const copy = new Uint8ClampedArray(rgba);
  const strength = amount * 0.95;
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const idx = (y * size + x) * 4;
      for (let c = 0; c < 3; c++) {
        const blur =
          (copy[idx + c] * 4 +
            copy[idx - 4 + c] * 2 +
            copy[idx + 4 + c] * 2 +
            copy[idx - size * 4 + c] * 2 +
            copy[idx + size * 4 + c] * 2 +
            copy[idx - size * 4 - 4 + c] +
            copy[idx - size * 4 + 4 + c] +
            copy[idx + size * 4 - 4 + c] +
            copy[idx + size * 4 + 4 + c]) *
          (1 / 16);
        const diff = copy[idx + c] - blur;
        if (Math.abs(diff) > 2.5) {
          const v = copy[idx + c] + diff * strength;
          rgba[idx + c] = v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
        }
      }
    }
  }
}

/** Smooth cosine-feathered rounded paste mask in crop space (1.0 on face+hair, 0.0 at outer border) */
function createSoftPasteMask(size: number): Float32Array {
  const mask = new Float32Array(size * size);
  const margin = size * 0.13;
  for (let y = 0; y < size; y++) {
    const dy = Math.min(y, size - 1 - y);
    const wy = dy >= margin ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * dy) / margin);
    for (let x = 0; x < size; x++) {
      const dx = Math.min(x, size - 1 - x);
      const wx = dx >= margin ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * dx) / margin);
      // Soft elliptical radial falloff at extreme corners for completely invisible blending
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;
      const r2 = nx * nx + ny * ny;
      const radial = r2 <= 0.72 ? 1 : r2 >= 1.15 ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * (r2 - 0.72)) / 0.43);
      mask[y * size + x] = wx * wy * radial;
    }
  }
  return mask;
}

/** Subtle luminance/color consistency anchor (25% toward original crop tone so skin matches neck seamlessly) */
function harmonizeCropColor(
  restored: Uint8ClampedArray,
  origCrop: Uint8ClampedArray,
  size: number
): void {
  const n = size * size;
  let rO = 0, gO = 0, bO = 0;
  let rR = 0, gR = 0, bR = 0;
  let cnt = 0;
  const start = Math.floor(size * 0.22);
  const end = Math.floor(size * 0.78);
  for (let y = start; y < end; y++) {
    for (let x = start; x < end; x++) {
      const idx = (y * size + x) * 4;
      rO += origCrop[idx];
      gO += origCrop[idx + 1];
      bO += origCrop[idx + 2];
      rR += restored[idx];
      gR += restored[idx + 1];
      bR += restored[idx + 2];
      cnt++;
    }
  }
  if (cnt === 0) return;
  const dr = ((rO - rR) / cnt) * 0.28;
  const dg = ((gO - gR) / cnt) * 0.28;
  const db = ((bO - bR) / cnt) * 0.28;
  for (let i = 0; i < n; i++) {
    const idx = i * 4;
    restored[idx] = Math.max(0, Math.min(255, Math.round(restored[idx] + dr)));
    restored[idx + 1] = Math.max(0, Math.min(255, Math.round(restored[idx + 1] + dg)));
    restored[idx + 2] = Math.max(0, Math.min(255, Math.round(restored[idx + 2] + db)));
  }
}

/** Run GFPGAN v1.4 or GPEN-BFR-256 on one aligned face crop (`size × size`) */
async function inferFaceCrop(
  session: any,
  cropRgba: Uint8ClampedArray,
  size: number
): Promise<Uint8ClampedArray> {
  const ort = await loadOrt();
  const plane = size * size;
  const inputData = new Float32Array(3 * plane);
  // RGB normalized [-1, 1], NCHW
  for (let i = 0; i < plane; i++) {
    const off = i * 4;
    inputData[i] = cropRgba[off] / 127.5 - 1.0;
    inputData[plane + i] = cropRgba[off + 1] / 127.5 - 1.0;
    inputData[2 * plane + i] = cropRgba[off + 2] / 127.5 - 1.0;
  }

  const inputName = session.inputNames[0] || 'input';
  const feeds: Record<string, any> = {
    [inputName]: new ort.Tensor('float32', inputData, [1, 3, size, size]),
  };
  const results = await session.run(feeds);
  const outName = session.outputNames[0] || 'output';
  const outTensor = results[outName];
  const outData = outTensor.data as Float32Array;

  // Auto-detect [-1, 1] vs [0, 1] range + guard against NaN / flat corrupted output
  let minV = Infinity;
  let maxV = -Infinity;
  let nanCount = 0;
  const sampleStep = Math.max(1, Math.floor(outData.length / 4096));
  for (let i = 0; i < outData.length; i += sampleStep) {
    const v = outData[i];
    if (!Number.isFinite(v)) {
      nanCount++;
      continue;
    }
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  if (nanCount > 20 || !Number.isFinite(minV) || maxV - minV < 0.05) {
    throw new Error('Model trả về dữ liệu không hợp lệ — hãy thử chuyển sang model GPEN-256 hoặc tải lại trang.');
  }
  const isNegOneToOne = minV < -0.15;

  const outRgba = new Uint8ClampedArray(plane * 4);
  for (let i = 0; i < plane; i++) {
    const rRaw = outData[i];
    const gRaw = outData[plane + i];
    const bRaw = outData[2 * plane + i];
    const r = isNegOneToOne ? (rRaw * 0.5 + 0.5) * 255 : rRaw * 255;
    const g = isNegOneToOne ? (gRaw * 0.5 + 0.5) * 255 : gRaw * 255;
    const b = isNegOneToOne ? (bRaw * 0.5 + 0.5) * 255 : bRaw * 255;
    const off = i * 4;
    outRgba[off] = r <= 0 ? 0 : r >= 255 ? 255 : Math.round(r);
    outRgba[off + 1] = g <= 0 ? 0 : g >= 255 ? 255 : Math.round(g);
    outRgba[off + 2] = b <= 0 ? 0 : b >= 255 ? 255 : Math.round(b);
    outRgba[off + 3] = 255;
  }
  return outRgba;
}

/**
 * Main entry point: Detect faces (or use manual box), align to FFHQ template,
 * run GFPGAN v1.4 / GPEN-BFR-256 neural restoration, and seamlessly blend face + hair back!
 */
export async function runAiFaceRestoration(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: FaceRestoreOptions = {}
): Promise<FaceRestoreResult> {
  const t0 = performance.now();
  const modelId: FaceRestoreModelId = options.model ?? 'gfpgan-1.4';
  const strength = Math.max(0.1, Math.min(1.0, options.strength ?? 0.88));
  const hairEyeClarity = Math.max(0, Math.min(1.0, options.hairEyeClarity ?? 0.25));
  const onProgress = options.onProgress;

  onProgress?.(2, 'Đang quét tìm khuôn mặt & chi tiết tóc bằng OpenCV YuNet...');

  let transforms: { a: number; b: number; tx: number; ty: number }[] = [];
  const spec = FACE_MODELS[modelId];
  const cropSize = spec.size;
  const tplScale = cropSize / 512;
  const template: [number, number][] = FFHQ_512_TEMPLATE.map(([x, y]) => [
    x * tplScale,
    y * tplScale,
  ]);

  if (options.manualBox && options.manualBox.w >= 16 && options.manualBox.h >= 16) {
    // User explicitly selected a face region — expand slightly to capture hair & chin cleanly
    const mb = options.manualBox;
    const cx = mb.x + mb.w * 0.5;
    const cy = mb.y + mb.h * 0.46;
    const side = Math.max(mb.w, mb.h) * 1.38;
    const s = cropSize / Math.max(1, side);
    transforms.push({
      a: s,
      b: 0,
      tx: cropSize * 0.5 - cx * s,
      ty: cropSize * 0.5 - cy * s,
    });
  } else {
    const faces = await detectFacesYuNet(rgba, width, height, onProgress);
    for (const face of faces) {
      transforms.push(solveSimilarity2D(face.landmarks, template));
    }
  }

  if (transforms.length === 0) {
    throw new Error(
      'Không phát hiện khuôn mặt người rõ ràng trong ảnh này. Mẹo: Với ảnh nhân vật 3D/hoạt hình hoặc góc nghiêng, hãy mở "Chỉnh sửa ảnh (Photo Studio)", khoanh vùng khuôn mặt rồi bấm "Làm nét khuôn mặt AI"!'
    );
  }

  const { session, device, modelName, size } = await getFaceRestorerSession(modelId, onProgress);
  const srcCanvas = rgbaToCanvas(rgba, width, height);
  const outRgba = new Uint8ClampedArray(rgba);
  const softMask = createSoftPasteMask(size);

  for (let i = 0; i < transforms.length; i++) {
    const M = transforms[i];
    const invM = invertSimilarity2D(M);
    const pct = Math.min(95, Math.round(64 + ((i + 0.3) / transforms.length) * 30));
    onProgress?.(
      pct,
      `Đang tái tạo chi tiết mắt, mũi, môi & sợi tóc — khuôn mặt ${i + 1}/${transforms.length} (${device.toUpperCase()})...`
    );

    // 1. Warp face + hair crown into exact aligned `size × size` crop
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = size;
    cropCanvas.height = size;
    const cropCtx = cropCanvas.getContext('2d')!;
    cropCtx.imageSmoothingEnabled = true;
    cropCtx.imageSmoothingQuality = 'high';
    // Canvas setTransform(a, b, c, d, e, f) => x' = a*x + c*y + e, y' = b*x + d*y + f
    cropCtx.setTransform(M.a, M.b, -M.b, M.a, M.tx, M.ty);
    cropCtx.drawImage(srcCanvas, 0, 0);
    const origCrop = cropCtx.getImageData(0, 0, size, size).data;

    // 2. Run GFPGAN v1.4 / GPEN-BFR neural inference
    const restoredCrop = await inferFaceCrop(session, origCrop, size);

    // 3. Harmonize skin tone + subtle micro-clarity on eyelashes & hair strands
    harmonizeCropColor(restoredCrop, origCrop, size);
    if (hairEyeClarity > 0.01) {
      boostFaceHairClarity(restoredCrop, size, hairEyeClarity);
    }

    // 4. Compute destination bounding box in full image coordinates via inverse transform
    const corners: [number, number][] = [
      [0, 0],
      [size, 0],
      [size, size],
      [0, size],
    ].map(([cx, cy]) => [
      invM.a * cx - invM.b * cy + invM.tx,
      invM.b * cx + invM.a * cy + invM.ty,
    ]);

    const minX = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0]))));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(...corners.map((c) => c[0]))));
    const minY = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]))));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(...corners.map((c) => c[1]))));

    // 5. High-precision bilinear inverse warp + cosine-feathered blend back onto output image
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const u = M.a * x - M.b * y + M.tx;
        const v = M.b * x + M.a * y + M.ty;
        if (u < 0 || v < 0 || u >= size - 1 || v >= size - 1) continue;

        const u0 = Math.floor(u);
        const v0 = Math.floor(v);
        const fu = u - u0;
        const fv = v - v0;
        const i00 = v0 * size + u0;
        const i10 = i00 + 1;
        const i01 = i00 + size;
        const i11 = i01 + 1;

        const w00 = (1 - fu) * (1 - fv);
        const w10 = fu * (1 - fv);
        const w01 = (1 - fu) * fv;
        const w11 = fu * fv;

        const alpha =
          (softMask[i00] * w00 +
            softMask[i10] * w10 +
            softMask[i01] * w01 +
            softMask[i11] * w11) *
          strength;

        if (alpha <= 0.002) continue;

        const r =
          restoredCrop[i00 * 4] * w00 +
          restoredCrop[i10 * 4] * w10 +
          restoredCrop[i01 * 4] * w01 +
          restoredCrop[i11 * 4] * w11;
        const g =
          restoredCrop[i00 * 4 + 1] * w00 +
          restoredCrop[i10 * 4 + 1] * w10 +
          restoredCrop[i01 * 4 + 1] * w01 +
          restoredCrop[i11 * 4 + 1] * w11;
        const b =
          restoredCrop[i00 * 4 + 2] * w00 +
          restoredCrop[i10 * 4 + 2] * w10 +
          restoredCrop[i01 * 4 + 2] * w01 +
          restoredCrop[i11 * 4 + 2] * w11;

        const dstIdx = (y * width + x) * 4;
        const invA = 1 - alpha;
        outRgba[dstIdx] = Math.round(outRgba[dstIdx] * invA + r * alpha);
        outRgba[dstIdx + 1] = Math.round(outRgba[dstIdx + 1] * invA + g * alpha);
        outRgba[dstIdx + 2] = Math.round(outRgba[dstIdx + 2] * invA + b * alpha);
      }
    }
  }

  onProgress?.(100, `Hoàn tất làm nét ${transforms.length} khuôn mặt & chi tiết tóc!`);
  return {
    rgba: outRgba,
    width,
    height,
    facesRestored: transforms.length,
    modelName,
    device,
    durationMs: Math.round(performance.now() - t0),
  };
}

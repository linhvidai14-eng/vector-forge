export type EnhanceProvider =
  | 'local'
  | 'gemini'
  | 'pollinations'
  | 'huggingface'
  | 'openrouter'
  | 'openai'
  | 'custom';
export type EnhancePreset = 'logo-clean' | 'illustration-sharp' | 'deblur-bg';

export interface FreeApiCatalogEntry {
  id: string;
  name: string;
  provider: EnhanceProvider | 'matting-local';
  githubRepo: string;
  keyUrl: string;
  tierBadge: string;
  capabilities: string;
}

/** Curated top open-source & free-tier AI APIs from GitHub (free-llm-api-resources / pollinations / HF / Google AI) */
export const GITHUB_FREE_API_CATALOG: FreeApiCatalogEntry[] = [
  {
    id: 'gemini-free',
    name: 'Google Gemini Free API (AI Studio)',
    provider: 'gemini',
    githubRepo: 'google-gemini/cookbook',
    keyUrl: 'https://aistudio.google.com/apikey',
    tierBadge: 'Miễn phí (Free Tier)',
    capabilities: 'Khôi phục nền hậu kỳ, Làm nét AI, Tạo ảnh từ prompt',
  },
  {
    id: 'pollinations-free',
    name: 'Pollinations.ai (Flux / Kontext)',
    provider: 'pollinations',
    githubRepo: 'pollinations/pollinations',
    keyUrl: 'https://enter.pollinations.ai',
    tierBadge: 'Miễn phí / Không cần thẻ',
    capabilities: 'Tạo ảnh & Tạo nền Studio sạch trực tiếp từ trình duyệt',
  },
  {
    id: 'huggingface-free',
    name: 'Hugging Face Free Inference',
    provider: 'huggingface',
    githubRepo: 'huggingface/diffusers',
    keyUrl: 'https://huggingface.co/settings/tokens',
    tierBadge: 'Miễn phí (HF Token)',
    capabilities: 'FLUX.1-schnell, SDXL, Qwen-Image tạo ảnh & tái tạo nền',
  },
  {
    id: 'openrouter-oauth',
    name: 'OpenRouter (Đăng nhập Google 1 chạm)',
    provider: 'openrouter',
    githubRepo: 'OpenRouterTeam/openrouter-runner',
    keyUrl: 'https://openrouter.ai/keys',
    tierBadge: 'OAuth 1-Click',
    capabilities: 'Tự cấp Key qua Google, gọi Gemini Image & GPT-Image',
  },
  {
    id: 'rmbg-local',
    name: 'BRIA RMBG-1.4 + MODNet (ONNX WebGPU)',
    provider: 'matting-local',
    githubRepo: 'briaai/RMBG-1.4',
    keyUrl: 'https://huggingface.co/briaai/RMBG-1.4',
    tierBadge: '100% Miễn phí cục bộ',
    capabilities: 'Tách chủ thể nhân vật & khử bóng chân ngay trên GPU trình duyệt',
  },
];

export interface DetectedModelInfo {
  id: string;
  displayName: string;
  supportsImageOut: boolean;
}

export interface AiEnhanceConfig {
  provider: EnhanceProvider;
  preset: EnhancePreset;
  // Local Upscale 2x / 4x / 8x options
  localEngine: 'realesrgan' | 'classic';
  localDenoise: number;
  localSharpen: number;
  localUpscaleFactor: 1 | 2 | 4 | 8;
  localCleanColors: boolean;
  // Gemini BYOK + Auto-Detected Models
  geminiApiKey: string;
  geminiModel: string;
  geminiDetectedModels: DetectedModelInfo[];
  geminiTierSummary: string;
  // Pollinations.ai Free API (github.com/pollinations/pollinations)
  pollinationsApiKey: string;
  pollinationsModel: string;
  // Hugging Face Free Serverless Inference (huggingface.co/settings/tokens)
  hfApiKey: string;
  hfModel: string;
  // OpenRouter (1-Click Google/OAuth PKCE!)
  openrouterApiKey: string;
  openrouterModel: string;
  // OpenAI BYOK
  openaiApiKey: string;
  openaiModel: string;
  // Custom / Open-Source Local API (Real-ESRGAN / Local Companion / ComfyUI)
  customEndpointUrl: string;
  customApiKey: string;
  customProtocol: 'companion-esrgan' | 'a1111-esrgan' | 'openai-compatible' | 'generic-json';
  customUpscalerName: string;
  customUpscaleFactor: 2 | 4 | 8;
  // Qwen-Image-Layered Magic Layers Endpoint
  qwenLayeredEndpoint: string;
  qwenLayeredApiKey: string;
  qwenLayeredCount: number;
  // Optional user prompt override
  customPrompt: string;
}

export const ENHANCE_PRESET_PROMPTS: Record<
  EnhancePreset,
  { labelVi: string; labelEn: string; prompt: string }
> = {
  'logo-clean': {
    labelVi: 'Làm nét Logo / Chữ phẳng',
    labelEn: 'Crisp Flat Logo & Text',
    prompt:
      'Upscale and restore this graphic for clean vector tracing. Remove JPEG compression artifacts and blur, make edges razor-sharp, keep flat solid colors clean and uniform, and preserve 100% of the exact layout, typography, shapes, and original colors without redesigning or adding new elements.',
  },
  'illustration-sharp': {
    labelVi: 'Làm nét Minh họa / Anime / 3D',
    labelEn: 'Sharpen Illustration / Anime / 3D',
    prompt:
      'Enhance clarity, linework sharpness, and edge definition of this illustration for high-quality vectorization. Remove noise and fuzzy halos while strictly preserving the exact character design, proportions, text, and original color palette.',
  },
  'deblur-bg': {
    labelVi: 'Khử mờ + Làm sạch nền trắng',
    labelEn: 'Deblur & Clean White Background',
    prompt:
      'Restore sharpness, remove blur and compression artifacts, clean the background to pure solid white (#FFFFFF) with crisp subject boundaries, and keep the subject 100% faithful to the original image for vector conversion.',
  },
};

export const DEFAULT_AI_ENHANCE_CONFIG: AiEnhanceConfig = {
  provider: 'local',
  preset: 'logo-clean',
  localEngine: 'realesrgan',
  localDenoise: 0,
  localSharpen: 55,
  localUpscaleFactor: 4,
  localCleanColors: false,
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash-image',
  geminiDetectedModels: [],
  geminiTierSummary: '',
  pollinationsApiKey: '',
  pollinationsModel: 'flux',
  hfApiKey: '',
  hfModel: 'black-forest-labs/FLUX.1-schnell',
  openrouterApiKey: '',
  openrouterModel: 'google/gemini-2.5-flash-image-preview',
  openaiApiKey: '',
  openaiModel: 'gpt-image-1',
  customEndpointUrl: 'http://127.0.0.1:8787/api/upscale',
  customApiKey: '',
  customProtocol: 'companion-esrgan',
  customUpscalerName: 'RealESRGAN_x4plus_anime_6B',
  customUpscaleFactor: 4,
  qwenLayeredEndpoint: 'http://127.0.0.1:8787/api/decompose',
  qwenLayeredApiKey: '',
  qwenLayeredCount: 6,
  customPrompt: '',
};

const STORAGE_KEY = 'vectorforge_ai_config_v2';
const PKCE_VERIFIER_KEY = 'vectorforge_or_pkce_verifier';

export function loadSavedEnhanceConfig(): AiEnhanceConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('vectorforge_ai_config_v1');
    if (!raw) return { ...DEFAULT_AI_ENHANCE_CONFIG };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_AI_ENHANCE_CONFIG, ...parsed };
  } catch {
    return { ...DEFAULT_AI_ENHANCE_CONFIG };
  }
}

export function saveEnhanceConfig(cfg: AiEnhanceConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}

function getEffectivePrompt(cfg: AiEnhanceConfig): string {
  return cfg.customPrompt.trim() || ENHANCE_PRESET_PROMPTS[cfg.preset].prompt;
}

function dataUrlToBase64(dataUrl: string): { mimeType: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) throw new Error('Invalid image data URL');
  return { mimeType: match[1], base64: match[2] };
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

/**
 * Auto-detect all available Gemini image-generation/editing models for the user's API key
 * and automatically pick the best model supported by their account tier!
 */
export async function detectGeminiModels(apiKey: string): Promise<{
  models: DetectedModelInfo[];
  recommendedModel: string;
  tierSummary: string;
}> {
  const key = apiKey.trim();
  if (!key) throw new Error('Vui lòng nhập Google Gemini API Key.');

  const url = `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(key)}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Không xác thực được Gemini API Key (${resp.status}): ${errText.slice(0, 180)}`);
  }

  const data = await resp.json();
  const rawModels: any[] = data?.models ?? [];

  const imageModels: DetectedModelInfo[] = [];
  for (const m of rawModels) {
    const id = String(m.name || '').replace(/^models\//, '');
    const lower = id.toLowerCase();
    const methods: string[] = m.supportedGenerationMethods ?? [];
    const isImageCapable =
      (lower.includes('image') || lower.includes('imagen')) &&
      (methods.includes('generateContent') || methods.includes('predict'));
    if (isImageCapable) {
      imageModels.push({
        id,
        displayName: m.displayName || id,
        supportsImageOut: true,
      });
    }
  }

  // Rank best models first (Pro Image -> 2.5 Flash Image -> 2.0 Flash Exp Image -> others)
  const rank = (id: string) => {
    const l = id.toLowerCase();
    if (l.includes('3') && l.includes('pro') && l.includes('image')) return 0;
    if (l.includes('2.5') && l.includes('pro') && l.includes('image')) return 1;
    if (l.includes('2.5') && l.includes('flash') && l.includes('image')) return 2;
    if (l.includes('2.0') && l.includes('image')) return 3;
    if (l.includes('imagen')) return 4;
    return 10;
  };
  imageModels.sort((a, b) => rank(a.id) - rank(b.id));

  const hasProImage = imageModels.some((m) => m.id.toLowerCase().includes('pro'));
  const recommended =
    imageModels[0]?.id || 'gemini-2.5-flash-image';

  const tierSummary =
    imageModels.length > 0
      ? `Hợp lệ • ${imageModels.length} model xử lý ảnh (${hasProImage ? 'Pro / Cao cấp' : 'Flash / Tiêu chuẩn'})`
      : `Key hợp lệ (${rawModels.length} model), dùng mặc định ${recommended}`;

  return {
    models: imageModels.slice(0, 12),
    recommendedModel: recommended,
    tierSummary,
  };
}

/**
 * Start OpenRouter 1-Click OAuth PKCE flow (supports Sign in with Google -> returns API key automatically!).
 */
export async function startOpenRouterOAuth(): Promise<void> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const base64Url = (buf: Uint8Array) =>
    btoa(String.fromCharCode(...buf))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  const verifier = base64Url(bytes);
  sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64Url(new Uint8Array(digest));
  const callbackUrl = `${window.location.origin}${window.location.pathname}`;
  const authUrl = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(callbackUrl)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`;
  window.location.href = authUrl;
}

/**
 * Exchange OpenRouter OAuth ?code=... callback parameter for a live user API key automatically.
 */
export async function consumeOpenRouterOAuthCallback(): Promise<string | null> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
  if (!code || !verifier) return null;

  sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  // Clean URL query param
  window.history.replaceState({}, document.title, window.location.pathname);

  const resp = await fetch('https://openrouter.ai/api/v1/auth/keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code,
      code_verifier: verifier,
      code_challenge_method: 'S256',
    }),
  });
  if (!resp.ok) {
    throw new Error(`OpenRouter OAuth lỗi (${resp.status})`);
  }
  const data = await resp.json();
  return data?.key || null;
}

export async function enhanceWithGemini(pngDataUrl: string, cfg: AiEnhanceConfig): Promise<string> {
  const apiKey = cfg.geminiApiKey.trim();
  if (!apiKey) throw new Error('Vui lòng nhập Google Gemini API Key.');
  const model = cfg.geminiModel.trim() || 'gemini-2.5-flash-image';
  const { mimeType, base64 } = dataUrlToBase64(pngDataUrl);

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    contents: [
      {
        parts: [
          { text: getEffectivePrompt(cfg) },
          { inlineData: { mimeType, data: base64 } },
        ],
      },
    ],
    generationConfig: {
      responseModalities: ['IMAGE', 'TEXT'],
    },
  };

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Gemini API lỗi (${resp.status}): ${errText.slice(0, 260)}`);
  }

  const data = await resp.json();
  const candidates = data?.candidates ?? [];
  for (const cand of candidates) {
    const parts = cand?.content?.parts ?? [];
    for (const part of parts) {
      const inline = part?.inlineData || part?.inline_data;
      if (inline?.data) {
        const outMime = inline.mimeType || inline.mime_type || 'image/png';
        return `data:${outMime};base64,${inline.data}`;
      }
    }
  }

  throw new Error(
    'Gemini API không trả về ảnh đầu ra. Hãy bấm "Quét Model" để chọn đúng model hỗ trợ xuất ảnh.'
  );
}

export async function enhanceWithOpenRouter(pngDataUrl: string, cfg: AiEnhanceConfig): Promise<string> {
  const apiKey = cfg.openrouterApiKey.trim();
  if (!apiKey) throw new Error('Vui lòng đăng nhập OpenRouter hoặc nhập API Key.');
  const model = cfg.openrouterModel.trim() || 'google/gemini-2.5-flash-image-preview';

  const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': window.location.origin,
      'X-Title': 'VectorForge',
    },
    body: JSON.stringify({
      model,
      modalities: ['image', 'text'],
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: getEffectivePrompt(cfg) },
            { type: 'image_url', image_url: { url: pngDataUrl } },
          ],
        },
      ],
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`OpenRouter lỗi (${resp.status}): ${errText.slice(0, 260)}`);
  }

  const data = await resp.json();
  const msg = data?.choices?.[0]?.message;
  const imgUrl =
    msg?.images?.[0]?.image_url?.url ||
    msg?.images?.[0]?.url ||
    (Array.isArray(msg?.content)
      ? msg.content.find((c: any) => c.type === 'image_url')?.image_url?.url
      : null);

  if (imgUrl) return imgUrl;
  throw new Error('Model OpenRouter hiện tại không trả về ảnh. Hãy chọn model hỗ trợ xuất ảnh (ví dụ google/gemini-2.5-flash-image-preview).');
}

export async function enhanceWithOpenAI(
  pngDataUrl: string,
  cfg: AiEnhanceConfig,
  endpointOverride?: string
): Promise<string> {
  const apiKey = (endpointOverride ? cfg.customApiKey : cfg.openaiApiKey).trim();
  if (!apiKey && !endpointOverride) {
    throw new Error('Vui lòng nhập OpenAI API Key.');
  }

  const blob = await dataUrlToBlob(pngDataUrl);
  const form = new FormData();
  form.append('model', cfg.openaiModel.trim() || 'gpt-image-1');
  form.append('prompt', getEffectivePrompt(cfg));
  form.append('image', blob, 'input.png');

  const url = endpointOverride || 'https://api.openai.com/v1/images/edits';
  const headers: Record<string, string> = {};
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: form,
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`OpenAI API lỗi (${resp.status}): ${errText.slice(0, 260)}`);
  }

  const data = await resp.json();
  const item = data?.data?.[0];
  if (item?.b64_json) return `data:image/png;base64,${item.b64_json}`;
  if (item?.url) return item.url;
  throw new Error('API không trả về dữ liệu ảnh (b64_json/url).');
}

export async function enhanceWithCustomEndpoint(
  pngDataUrl: string,
  cfg: AiEnhanceConfig
): Promise<string> {
  const url = cfg.customEndpointUrl.trim();
  if (!url) throw new Error('Vui lòng nhập URL endpoint cục bộ hoặc tùy chỉnh.');

  if (cfg.customProtocol === 'openai-compatible') {
    return enhanceWithOpenAI(pngDataUrl, cfg, url);
  }

  const { base64 } = dataUrlToBase64(pngDataUrl);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.customApiKey.trim()) {
    headers['Authorization'] = `Bearer ${cfg.customApiKey.trim()}`;
  }

  const payload =
    cfg.customProtocol === 'a1111-esrgan'
      ? {
          resize_mode: 0,
          upscaling_resize: cfg.customUpscaleFactor || 4,
          upscaler_1: cfg.customUpscalerName.trim() || 'R-ESRGAN 4x+ Anime6B',
          image: pngDataUrl,
        }
      : {
          image: pngDataUrl,
          image_base64: base64,
          scale: cfg.customUpscaleFactor || 4,
          model: cfg.customUpscalerName.trim() || 'RealESRGAN_x4plus_anime_6B',
          prompt: getEffectivePrompt(cfg),
        };

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Custom Endpoint lỗi (${resp.status}): ${errText.slice(0, 260)}`);
  }

  const data = await resp.json();
  const rawImg = data?.image || data?.image_base64 || data?.data?.[0]?.b64_json;
  if (!rawImg || typeof rawImg !== 'string') {
    throw new Error('Endpoint không trả về trường `image` hoặc `image_base64`.');
  }
  return rawImg.startsWith('data:') ? rawImg : `data:image/png;base64,${rawImg}`;
}

/**
 * Call Qwen-Image-Layered (Local GPU Companion `companion/server.py` or Cloud API)
 * to decompose a poster into semantic transparent RGBA PNG layers (Canva Magic Layers style!).
 */
export async function decomposeWithQwenLayeredApi(
  pngDataUrl: string,
  cfg: AiEnhanceConfig
): Promise<{ name: string; dataUrl: string }[]> {
  const url = cfg.qwenLayeredEndpoint.trim();
  if (!url) throw new Error('Vui lòng nhập URL API Qwen-Image-Layered (Local Companion hoặc Cloud).');

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.qwenLayeredApiKey.trim()) {
    headers['Authorization'] = `Bearer ${cfg.qwenLayeredApiKey.trim()}`;
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      image: pngDataUrl,
      image_url: pngDataUrl,
      num_layers: cfg.qwenLayeredCount || 6,
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Qwen-Image-Layered API lỗi (${resp.status}): ${errText.slice(0, 240)}`);
  }

  const data = await resp.json();
  const rawLayers: any[] = data?.layers || data?.images || [];
  if (!Array.isArray(rawLayers) || rawLayers.length === 0) {
    throw new Error('API không trả về danh sách `layers` hợp lệ.');
  }

  return rawLayers.map((item, idx) => {
    const rawUrl = typeof item === 'string' ? item : item?.dataUrl || item?.url || item?.image;
    const dataUrl =
      typeof rawUrl === 'string' && (rawUrl.startsWith('data:') || rawUrl.startsWith('http'))
        ? rawUrl
        : `data:image/png;base64,${rawUrl}`;
    const name =
      (typeof item === 'object' && item?.name) ||
      (idx === rawLayers.length - 1 ? 'Nền hậu kỳ (AI)' : `AI Layer ${idx + 1}`);
    return { name, dataUrl };
  });
}

// --- AI Background Restoration & Free API Hub Image Generation ---

const BG_RESTORE_PROMPT =
  'You are an expert studio photo retoucher. Image 1 is the original image. Image 2 marks the exact foreground subject and floor cast-shadow area in bright magenta (#FF00FF). Completely erase the entire foreground subject and ALL cast shadows inside the magenta region, and seamlessly reconstruct ONLY the clean empty background behind it — matching the exact surrounding color gradient, studio lighting, floor horizon, perspective, and subtle texture. Return ONLY the spotless empty background with identical dimensions and framing to Image 1, with zero trace, outline, or ghost of the removed subject.';

/**
 * Sample representative border hex colors (top, bottom, left, right) so even text-only free APIs
 * (Pollinations / HuggingFace FLUX) can generate a matching seamless studio backdrop!
 */
export function sampleBorderColorSummary(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): { topHex: string; bottomHex: string; sideHex: string } {
  const avgRegion = (x0: number, y0: number, x1: number, y1: number) => {
    let r = 0, g = 0, b = 0, c = 0;
    const sx = Math.max(1, Math.floor((x1 - x0) / 24));
    const sy = Math.max(1, Math.floor((y1 - y0) / 16));
    for (let y = y0; y < y1; y += sy) {
      for (let x = x0; x < x1; x += sx) {
        const o = (y * width + x) * 4;
        if (rgba[o + 3] < 128) continue;
        r += rgba[o];
        g += rgba[o + 1];
        b += rgba[o + 2];
        c++;
      }
    }
    if (c === 0) return '#ffffff';
    const h = (v: number) => Math.max(0, Math.min(255, Math.round(v / c))).toString(16).padStart(2, '0');
    return `#${h(r)}${h(g)}${h(b)}`;
  };
  const topHex = avgRegion(0, 0, width, Math.max(8, Math.floor(height * 0.08)));
  const bottomHex = avgRegion(0, Math.floor(height * 0.92), width, height);
  const sideHex = avgRegion(0, Math.floor(height * 0.25), Math.max(8, Math.floor(width * 0.08)), Math.floor(height * 0.75));
  return { topHex, bottomHex, sideHex };
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh trả về từ API.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Restore clean empty background using Google Gemini Free API (preferred), OpenRouter, OpenAI,
 * Hugging Face Free Inference, or Pollinations.ai Free API!
 */
export async function restoreBackgroundWithAi(
  originalDataUrl: string,
  maskOverlayDataUrl: string,
  width: number,
  height: number,
  cfg: AiEnhanceConfig,
  providerOverride?: 'gemini' | 'openrouter' | 'pollinations' | 'huggingface' | 'openai',
  borderHint?: { topHex: string; bottomHex: string; sideHex: string }
): Promise<{ dataUrl: string; providerLabel: string }> {
  // Auto-select best configured provider if not explicitly overridden
  const chosen =
    providerOverride ||
    (cfg.geminiApiKey.trim()
      ? 'gemini'
      : cfg.openrouterApiKey.trim()
        ? 'openrouter'
        : cfg.openaiApiKey.trim()
          ? 'openai'
          : cfg.hfApiKey.trim()
            ? 'huggingface'
            : 'pollinations');

  if (chosen === 'gemini') {
    const apiKey = cfg.geminiApiKey.trim();
    if (!apiKey) {
      throw new Error(
        'Chưa có Google Gemini API Key. Bạn có thể chọn "LaMa Neural AI (Miễn phí 100%)" không cần Key, hoặc bấm "Lấy Key" từ Google AI Studio (aistudio.google.com/apikey) rồi dán vào đây.'
      );
    }

    // Try user's configured model first, then auto-fallback across free-tier Gemini image models!
    const candidatesToTry = Array.from(
      new Set([
        cfg.geminiModel.trim() || 'gemini-2.5-flash-image',
        ...(cfg.geminiDetectedModels || []).map((m) => m.id),
        'gemini-2.5-flash-image',
        'gemini-2.0-flash-exp-image-generation',
        'gemini-2.0-flash-preview-image-generation',
      ])
    ).filter(Boolean);

    const orig = dataUrlToBase64(originalDataUrl);
    const mask = dataUrlToBase64(maskOverlayDataUrl);
    const errors: string[] = [];

    for (const model of candidatesToTry) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const body = {
        contents: [
          {
            parts: [
              { text: BG_RESTORE_PROMPT },
              { inlineData: { mimeType: orig.mimeType, data: orig.base64 } },
              { inlineData: { mimeType: mask.mimeType, data: mask.base64 } },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ['IMAGE', 'TEXT'],
        },
      };

      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!resp.ok) {
        const errText = await resp.text();
        errors.push(`${model} (${resp.status}): ${errText.slice(0, 110)}`);
        continue;
      }

      const data = await resp.json();
      for (const cand of data?.candidates ?? []) {
        for (const part of cand?.content?.parts ?? []) {
          const inline = part?.inlineData || part?.inline_data;
          if (inline?.data) {
            const outMime = inline.mimeType || inline.mime_type || 'image/png';
            return {
              dataUrl: `data:${outMime};base64,${inline.data}`,
              providerLabel: `Gemini (${model})`,
            };
          }
        }
      }
      errors.push(`${model}: không trả về ảnh đầu ra`);
    }

    throw new Error(
      `Gemini API chưa xuất được ảnh (thường do gói Free Tier của key này bị giới hạn hạn mức tạo ảnh 0/ngày trên model Image). Chi tiết: ${errors.slice(0, 2).join(' | ')}. Mẹo: Chọn "LaMa Neural AI (62MB)" để khôi phục nền AI miễn phí không giới hạn ngay trên máy!`
    );
  }

  if (chosen === 'openrouter') {
    const apiKey = cfg.openrouterApiKey.trim();
    if (!apiKey) throw new Error('Chưa kết nối OpenRouter. Vào tab Upscale AI để đăng nhập Google 1 chạm.');
    const model = cfg.openrouterModel.trim() || 'google/gemini-2.5-flash-image-preview';
    const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': window.location.origin,
        'X-Title': 'VectorForge',
      },
      body: JSON.stringify({
        model,
        modalities: ['image', 'text'],
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: BG_RESTORE_PROMPT },
              { type: 'image_url', image_url: { url: originalDataUrl } },
              { type: 'image_url', image_url: { url: maskOverlayDataUrl } },
            ],
          },
        ],
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`OpenRouter lỗi (${resp.status}): ${errText.slice(0, 240)}`);
    }
    const data = await resp.json();
    const msg = data?.choices?.[0]?.message;
    const imgUrl =
      msg?.images?.[0]?.image_url?.url ||
      msg?.images?.[0]?.url ||
      (Array.isArray(msg?.content)
        ? msg.content.find((c: any) => c.type === 'image_url')?.image_url?.url
        : null);
    if (!imgUrl) throw new Error('OpenRouter không trả về ảnh nền.');
    return { dataUrl: imgUrl, providerLabel: `OpenRouter (${model})` };
  }

  if (chosen === 'openai') {
    const outUrl = await enhanceWithOpenAI(originalDataUrl, {
      ...cfg,
      customPrompt: BG_RESTORE_PROMPT,
    });
    return { dataUrl: outUrl, providerLabel: `OpenAI (${cfg.openaiModel})` };
  }

  const hintText = borderHint
    ? `seamless clean empty minimalist studio backdrop gradient transitioning smoothly from ${borderHint.topHex} at top and ${borderHint.sideHex} at sides to ${borderHint.bottomHex} smooth floor horizon, completely empty background, zero characters, zero objects, zero shadows, soft studio lighting, high resolution`
    : 'seamless clean empty minimalist studio backdrop with smooth soft gradient lighting, completely empty background, zero characters, zero objects, high resolution';

  if (chosen === 'huggingface') {
    const dataUrl = await generateWithHuggingFace(hintText, cfg);
    return { dataUrl, providerLabel: `Hugging Face (${cfg.hfModel})` };
  }

  // Default zero-key / free fallback: Pollinations.ai (github.com/pollinations/pollinations)
  const dataUrl = await generateWithPollinations(hintText, width, height, cfg);
  return { dataUrl, providerLabel: `Pollinations.ai (${cfg.pollinationsModel || 'flux'})` };
}

/**
 * Generate a clean studio image / vector-ready artwork via Pollinations.ai Free API (github.com/pollinations/pollinations).
 */
export async function generateWithPollinations(
  prompt: string,
  width: number,
  height: number,
  cfg: AiEnhanceConfig
): Promise<string> {
  const w = Math.max(256, Math.min(1280, Math.round(width / 16) * 16));
  const h = Math.max(256, Math.min(1280, Math.round(height / 16) * 16));
  const model = (cfg.pollinationsModel || 'flux').trim();
  const seed = Math.floor(Math.random() * 999999);
  const key = cfg.pollinationsApiKey.trim();

  const params = new URLSearchParams({
    model,
    width: String(w),
    height: String(h),
    seed: String(seed),
    nologo: 'true',
  });
  if (key) params.set('key', key);

  // Use public zero-key `image.pollinations.ai` first when no key is provided (`gen.pollinations.ai` returns 401 without key!)
  const endpoints = key
    ? [
        `https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}?${params.toString()}`,
        `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?${params.toString()}`,
      ]
    : [
        `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?${params.toString()}`,
        `https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}?${params.toString()}`,
      ];

  let lastErr = '';
  for (const url of endpoints) {
    try {
      const headers: Record<string, string> = {};
      if (key) headers['Authorization'] = `Bearer ${key}`;
      const resp = await fetch(url, { headers });
      if (!resp.ok) {
        lastErr = `HTTP ${resp.status}`;
        continue;
      }
      const ctype = resp.headers.get('content-type') || '';
      if (!ctype.startsWith('image/')) {
        lastErr = `Không phải dữ liệu ảnh (${ctype})`;
        continue;
      }
      const blob = await resp.blob();
      return await blobToDataUrl(blob);
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(
    `Pollinations.ai đang bận hoặc yêu cầu key miễn phí từ enter.pollinations.ai (${lastErr}). Bạn có thể dùng Google Gemini Free API!`
  );
}

/**
 * Generate an image via Hugging Face Free Serverless Inference (FLUX.1-schnell / SDXL).
 */
export async function generateWithHuggingFace(
  prompt: string,
  cfg: AiEnhanceConfig
): Promise<string> {
  const token = cfg.hfApiKey.trim();
  if (!token) {
    throw new Error('Vui lòng nhập Hugging Face Token miễn phí (lấy tại huggingface.co/settings/tokens).');
  }
  const model = (cfg.hfModel || 'black-forest-labs/FLUX.1-schnell').trim();
  const url = `https://router.huggingface.co/hf-inference/models/${model}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ inputs: prompt }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Hugging Face API lỗi (${resp.status}): ${errText.slice(0, 240)}`);
  }
  const blob = await resp.blob();
  return await blobToDataUrl(blob);
}

/**
 * Generate a brand-new vector-ready image from a text prompt using any configured Free AI API
 * (Google Gemini Free, Pollinations.ai Free, Hugging Face Free, or OpenRouter).
 */
export async function generateImageFromPrompt(
  prompt: string,
  width: number,
  height: number,
  cfg: AiEnhanceConfig
): Promise<{ dataUrl: string; providerLabel: string }> {
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt) throw new Error('Vui lòng nhập mô tả ảnh muốn tạo.');

  if (cfg.provider === 'gemini') {
    const apiKey = cfg.geminiApiKey.trim();
    if (!apiKey) throw new Error('Vui lòng nhập Google Gemini API Key miễn phí.');
    const model = cfg.geminiModel.trim() || 'gemini-2.5-flash-image';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: cleanPrompt }] }],
        generationConfig: { responseModalities: ['IMAGE', 'TEXT'] },
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Gemini tạo ảnh lỗi (${resp.status}): ${errText.slice(0, 240)}`);
    }
    const data = await resp.json();
    for (const cand of data?.candidates ?? []) {
      for (const part of cand?.content?.parts ?? []) {
        const inline = part?.inlineData || part?.inline_data;
        if (inline?.data) {
          return {
            dataUrl: `data:${inline.mimeType || inline.mime_type || 'image/png'};base64,${inline.data}`,
            providerLabel: `Gemini (${model})`,
          };
        }
      }
    }
    throw new Error('Gemini không trả về ảnh.');
  }

  if (cfg.provider === 'huggingface') {
    const dataUrl = await generateWithHuggingFace(cleanPrompt, cfg);
    return { dataUrl, providerLabel: `Hugging Face (${cfg.hfModel})` };
  }

  if (cfg.provider === 'openrouter') {
    const apiKey = cfg.openrouterApiKey.trim();
    if (!apiKey) throw new Error('Vui lòng đăng nhập OpenRouter hoặc nhập API Key.');
    const model = cfg.openrouterModel.trim() || 'google/gemini-2.5-flash-image-preview';
    const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': window.location.origin,
        'X-Title': 'VectorForge',
      },
      body: JSON.stringify({
        model,
        modalities: ['image', 'text'],
        messages: [{ role: 'user', content: cleanPrompt }],
      }),
    });
    if (!resp.ok) throw new Error(`OpenRouter lỗi (${resp.status})`);
    const data = await resp.json();
    const msg = data?.choices?.[0]?.message;
    const imgUrl = msg?.images?.[0]?.image_url?.url || msg?.images?.[0]?.url;
    if (!imgUrl) throw new Error('OpenRouter không trả về ảnh.');
    return { dataUrl: imgUrl, providerLabel: `OpenRouter (${model})` };
  }

  // Pollinations.ai free fallback (works even from 'pollinations' or 'local' mode!)
  const dataUrl = await generateWithPollinations(cleanPrompt, width || 1024, height || 1024, cfg);
  return { dataUrl, providerLabel: `Pollinations.ai (${cfg.pollinationsModel || 'flux'})` };
}

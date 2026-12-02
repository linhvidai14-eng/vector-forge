export type EnhanceProvider = 'local' | 'gemini' | 'openrouter' | 'openai' | 'custom';
export type EnhancePreset = 'logo-clean' | 'illustration-sharp' | 'deblur-bg';

export interface DetectedModelInfo {
  id: string;
  displayName: string;
  supportsImageOut: boolean;
}

export interface AiEnhanceConfig {
  provider: EnhanceProvider;
  preset: EnhancePreset;
  // Local Upscale 2x / 4x / 8x options
  localDenoise: number;
  localSharpen: number;
  localUpscaleFactor: 1 | 2 | 4 | 8;
  localCleanColors: boolean;
  // Gemini BYOK + Auto-Detected Models
  geminiApiKey: string;
  geminiModel: string;
  geminiDetectedModels: DetectedModelInfo[];
  geminiTierSummary: string;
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
  localDenoise: 45,
  localSharpen: 55,
  localUpscaleFactor: 2,
  localCleanColors: false,
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash-image',
  geminiDetectedModels: [],
  geminiTierSummary: '',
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

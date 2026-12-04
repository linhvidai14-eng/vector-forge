import React, { useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Redo2,
  RefreshCw,
  RotateCcw,
  ScanFace,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react';
import type { FaceRestoreModelId } from '../services/aiFaceRestore';
import {
  detectGeminiModels,
  ENHANCE_PRESET_PROMPTS,
  GITHUB_FREE_API_CATALOG,
  startOpenRouterOAuth,
  type AiEnhanceConfig,
  type EnhancePreset,
  type EnhanceProvider,
} from '../services/aiEnhance';
import type { COPY, Lang } from '../i18n';

interface AiEnhancePanelProps {
  config: AiEnhanceConfig;
  onChange: (next: AiEnhanceConfig) => void;
  hasImage: boolean;
  isEnhanced: boolean;
  isEnhancing: boolean;
  enhanceError: string | null;
  enhanceSuccess: string | null;
  upscaleProgress: number;
  upscaleStatus: string | null;
  upscaledPngUrl: string | null;
  onRunEnhance: () => void;
  onGenerateNewImage: (prompt: string) => void;
  onRevertOriginal: () => void;
  onPromoteEnhancedToOriginal: () => void;
  canUndoImage: boolean;
  canRedoImage: boolean;
  undoLabel: string | null;
  onUndoImage: () => void;
  onRedoImage: () => void;
  onDownloadUpscaledPng: () => void;
  faceModel: FaceRestoreModelId;
  onFaceModelChange: (m: FaceRestoreModelId) => void;
  faceStrength: number;
  onFaceStrengthChange: (v: number) => void;
  autoFaceAfterUpscale: boolean;
  onAutoFaceAfterUpscaleChange: (v: boolean) => void;
  onRunFaceRestore: () => void;
  lang: Lang;
  t: (typeof COPY)['vi'] | (typeof COPY)['en'];
}

export const AiEnhancePanel: React.FC<AiEnhancePanelProps> = ({
  config,
  onChange,
  hasImage,
  isEnhanced,
  isEnhancing,
  enhanceError,
  enhanceSuccess,
  upscaleProgress,
  upscaleStatus,
  upscaledPngUrl,
  onRunEnhance,
  onGenerateNewImage,
  onRevertOriginal,
  onPromoteEnhancedToOriginal,
  canUndoImage,
  canRedoImage,
  undoLabel,
  onUndoImage,
  onRedoImage,
  onDownloadUpscaledPng,
  faceModel,
  onFaceModelChange,
  faceStrength,
  onFaceStrengthChange,
  autoFaceAfterUpscale,
  onAutoFaceAfterUpscaleChange,
  onRunFaceRestore,
  lang,
  t,
}) => {
  const [isDetectingGemini, setIsDetectingGemini] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [genPrompt, setGenPrompt] = useState('');
  const [showFreeHub, setShowFreeHub] = useState(false);

  const set = <K extends keyof AiEnhanceConfig>(key: K, value: AiEnhanceConfig[K]) => {
    onChange({ ...config, [key]: value });
  };

  const handleDetectGemini = async (keyOverride?: string) => {
    const key = (keyOverride ?? config.geminiApiKey).trim();
    if (!key) return;
    setIsDetectingGemini(true);
    setDetectError(null);
    try {
      const info = await detectGeminiModels(key);
      onChange({
        ...config,
        geminiApiKey: key,
        geminiDetectedModels: info.models,
        geminiModel: info.recommendedModel,
        geminiTierSummary: info.tierSummary,
      });
    } catch (err) {
      setDetectError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsDetectingGemini(false);
    }
  };

  const providers: { id: EnhanceProvider; label: string }[] = [
    { id: 'local', label: lang === 'vi' ? 'AI Real-ESRGAN 2×–8× (Miễn phí GPU)' : 'Real-ESRGAN AI 2×–8× (Free GPU)' },
    { id: 'gemini', label: 'Gemini Free API' },
    { id: 'pollinations', label: 'Pollinations (Free)' },
    { id: 'huggingface', label: 'Hugging Face (Free)' },
    { id: 'openrouter', label: lang === 'vi' ? 'Google 1-Click (OR)' : 'OpenRouter OAuth' },
    { id: 'openai', label: 'OpenAI / ChatGPT' },
    { id: 'custom', label: 'Real-ESRGAN / GPU' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="panel-section">
        <div className="section-title">
          <span>{t.enhanceProvider}</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {providers.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              className={`btn btn-sm ${config.provider === p.id ? 'btn-primary' : ''}`}
              style={idx === 0 ? { gridColumn: 'span 2' } : undefined}
              onClick={() => set('provider', p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* 1. Local Built-in Real-ESRGAN x4plus AI (WebGPU/WASM) OR Fast Classic Upscale */}
        {config.provider === 'local' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
            <div className="field">
              <div className="field-row">
                <span>{lang === 'vi' ? 'Công nghệ làm nét (100% Miễn phí)' : 'Local Upscale Engine'}</span>
              </div>
              <div className="segmented cols-2">
                <button
                  type="button"
                  className={`seg-btn ${(config.localEngine || 'realesrgan') === 'realesrgan' ? 'active' : ''}`}
                  onClick={() => set('localEngine', 'realesrgan')}
                  title="Mạng Neural Real-ESRGAN x4plus thật (tái tạo chi tiết siêu nét ngay trên GPU trình duyệt, 0 API Key)"
                >
                  AI Real-ESRGAN (Nét thật)
                </button>
                <button
                  type="button"
                  className={`seg-btn ${config.localEngine === 'classic' ? 'active' : ''}`}
                  onClick={() => set('localEngine', 'classic')}
                  title="Phóng nhanh Catmull-Rom tức thì không tải model"
                >
                  Cổ điển (Nhanh)
                </button>
              </div>
              {(config.localEngine || 'realesrgan') === 'realesrgan' && (
                <span style={{ fontSize: 11, color: '#93c5fd', lineHeight: 1.4 }}>
                  {lang === 'vi'
                    ? 'Chạy mạng Neural Real-ESRGAN x4plus (34MB FP16, chuẩn Upscayl) trực tiếp trên WebGPU/WASM — tái tạo chi tiết thật thay vì nội suy mờ, chỉ tải model 1 lần và tự lưu cache!'
                    : 'Runs genuine Real-ESRGAN x4plus neural network (34MB FP16) locally via WebGPU/WASM — reconstructs crisp details with zero API keys.'}
                </span>
              )}
            </div>

            <div className="field">
              <div className="field-row">
                <span>{lang === 'vi' ? 'Hệ số phóng đại (Upscale)' : 'Upscale Factor'}</span>
                <strong>{config.localUpscaleFactor}×</strong>
              </div>
              <div className="segmented" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
                {([1, 2, 4, 8] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`seg-btn ${config.localUpscaleFactor === f ? 'active' : ''}`}
                    onClick={() => set('localUpscaleFactor', f)}
                  >
                    {f === 1 ? '1×' : `${f}×`}
                  </button>
                ))}
              </div>
            </div>

            {config.localEngine === 'classic' && (
              <>
                <div className="field">
                  <div className="field-row">
                    <span>{lang === 'vi' ? 'Khử nhiễu giữ cạnh (Để 0% cho ảnh chụp)' : 'Edge Denoise (0% for photos)'}</span>
                    <strong>{config.localDenoise}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={config.localDenoise}
                    onChange={(e) => set('localDenoise', Number(e.target.value))}
                  />
                </div>

                <div className="field">
                  <div className="field-row">
                    <span>{lang === 'vi' ? 'Tăng sắc nét biên (Unsharp)' : 'Edge Sharpen (Unsharp)'}</span>
                    <strong>{config.localSharpen}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={config.localSharpen}
                    onChange={(e) => set('localSharpen', Number(e.target.value))}
                  />
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={config.localCleanColors}
                    onChange={(e) => set('localCleanColors', e.target.checked)}
                  />
                  <span>
                    {lang === 'vi'
                      ? 'Làm phẳng mảng màu (Chỉ dùng cho Logo phẳng, không bật với ảnh chụp)'
                      : 'Color flattening (Flat logos only, keep OFF for photos)'}
                  </span>
                </label>
              </>
            )}

            {upscaleStatus && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: 11, color: '#93c5fd' }}>{upscaleStatus}</div>
                {upscaleProgress > 0 && upscaleProgress < 100 && (
                  <div
                    style={{
                      height: 5,
                      borderRadius: 99,
                      background: 'rgba(148,163,184,0.2)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${upscaleProgress}%`,
                        height: '100%',
                        background: 'linear-gradient(90deg, #38bdf8, #4ade80)',
                        transition: 'width 0.2s ease',
                      }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 2. Google Gemini API with 1-click AI Studio + Auto-Detect Tier & Models */}
        {config.provider === 'gemini' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginTop: 4 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
                style={{ flex: 1, textDecoration: 'none' }}
              >
                <ExternalLink size={12} />
                {lang === 'vi' ? 'Lấy Key từ Google AI Studio' : 'Get Key from AI Studio'}
              </a>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={!config.geminiApiKey.trim() || isDetectingGemini}
                onClick={() => handleDetectGemini()}
              >
                {isDetectingGemini ? <Loader2 size={12} className="spin" /> : <RefreshCw size={12} />}
                {lang === 'vi' ? 'Quét Model' : 'Auto-Detect'}
              </button>
            </div>

            <div className="field">
              <div className="field-row">
                <span>Google Gemini API Key</span>
              </div>
              <input
                type="password"
                className="text-input"
                placeholder="AIza..."
                value={config.geminiApiKey}
                onChange={(e) => set('geminiApiKey', e.target.value)}
                onBlur={() => {
                  if (config.geminiApiKey.trim().startsWith('AIza') && config.geminiDetectedModels.length === 0) {
                    handleDetectGemini(config.geminiApiKey);
                  }
                }}
              />
            </div>

            {config.geminiTierSummary && (
              <div className="alert-box alert-success" style={{ fontSize: 11.5 }}>
                <CheckCircle2 size={12} style={{ display: 'inline', marginRight: 5 }} />
                {config.geminiTierSummary}
              </div>
            )}

            {detectError && <div className="alert-box alert-error">{detectError}</div>}

            <div className="field">
              <div className="field-row">
                <span>{lang === 'vi' ? 'Model ảnh tương ứng tài khoản' : 'Matched Account Model'}</span>
              </div>
              {config.geminiDetectedModels.length > 0 ? (
                <select
                  className="select-input"
                  value={config.geminiModel}
                  onChange={(e) => set('geminiModel', e.target.value)}
                >
                  {config.geminiDetectedModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName} ({m.id})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  className="text-input"
                  value={config.geminiModel}
                  onChange={(e) => set('geminiModel', e.target.value)}
                  placeholder="gemini-2.5-flash-image"
                />
              )}
            </div>
          </div>
        )}

        {/* 2b. Pollinations.ai Free API (github.com/pollinations/pollinations) */}
        {config.provider === 'pollinations' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
            <div className="alert-box alert-info" style={{ fontSize: 11.5 }}>
              {lang === 'vi'
                ? 'Nguồn mở từ GitHub (pollinations/pollinations) — tạo ảnh & khôi phục nền studio bằng Flux / Kontext miễn phí, không cần thẻ tín dụng.'
                : 'Open-source GitHub Free API (pollinations/pollinations) — generate vector-ready images & clean backdrops with Flux / Kontext.'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <select
                className="select-input"
                value={config.pollinationsModel}
                onChange={(e) => set('pollinationsModel', e.target.value)}
              >
                <option value="flux">FLUX (Miễn phí)</option>
                <option value="turbo">Turbo (Cực nhanh)</option>
                <option value="kontext">Kontext (Chỉnh ảnh)</option>
              </select>
              <a
                href="https://enter.pollinations.ai"
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
                style={{ textDecoration: 'none' }}
              >
                <ExternalLink size={12} />
                Key (Tuỳ chọn)
              </a>
            </div>
            <input
              type="password"
              className="text-input"
              placeholder="Pollinations Key (Không bắt buộc)"
              value={config.pollinationsApiKey}
              onChange={(e) => set('pollinationsApiKey', e.target.value)}
            />
          </div>
        )}

        {/* 2c. Hugging Face Free Inference */}
        {config.provider === 'huggingface' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <a
                href="https://huggingface.co/settings/tokens"
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
                style={{ flex: 1, textDecoration: 'none' }}
              >
                <ExternalLink size={12} />
                {lang === 'vi' ? 'Lấy HF Token Miễn phí' : 'Get Free HF Token'}
              </a>
            </div>
            <input
              type="password"
              className="text-input"
              placeholder="hf_..."
              value={config.hfApiKey}
              onChange={(e) => set('hfApiKey', e.target.value)}
            />
            <select
              className="select-input"
              value={config.hfModel}
              onChange={(e) => set('hfModel', e.target.value)}
            >
              <option value="black-forest-labs/FLUX.1-schnell">FLUX.1-schnell (Nhanh, siêu đẹp)</option>
              <option value="stabilityai/stable-diffusion-xl-base-1.0">SDXL Base 1.0</option>
              <option value="black-forest-labs/FLUX.1-dev">FLUX.1-dev (Chi tiết cao)</option>
            </select>
          </div>
        )}

        {/* 3. OpenRouter 1-Click OAuth PKCE (Sign in with Google -> auto-fills key!) */}
        {config.provider === 'openrouter' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginTop: 4 }}>
            <div className="alert-box alert-info" style={{ fontSize: 11.5 }}>
              {lang === 'vi'
                ? 'Đăng nhập bằng tài khoản Google qua OpenRouter OAuth PKCE để tự động cấp API Key gắn vào phần mềm (không cần tự copy-paste key), dùng được cả Gemini Image & GPT-Image.'
                : 'Sign in with Google via OpenRouter OAuth PKCE to automatically receive an API key in-browser.'}
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => startOpenRouterOAuth()}
            >
              <KeyRound size={14} />
              {lang === 'vi'
                ? 'Đăng nhập Google & Tự gắn API Key'
                : 'Sign in with Google (Auto API Key)'}
            </button>
            <div className="field">
              <div className="field-row">
                <span>OpenRouter Key {config.openrouterApiKey ? '(Đã kết nối ✓)' : ''}</span>
              </div>
              <input
                type="password"
                className="text-input"
                placeholder="sk-or-v1-..."
                value={config.openrouterApiKey}
                onChange={(e) => set('openrouterApiKey', e.target.value)}
              />
            </div>
            <div className="field">
              <div className="field-row">
                <span>Model</span>
              </div>
              <select
                className="select-input"
                value={config.openrouterModel}
                onChange={(e) => set('openrouterModel', e.target.value)}
              >
                <option value="google/gemini-2.5-flash-image-preview">Gemini 2.5 Flash Image</option>
                <option value="google/gemini-3-pro-image-preview">Gemini 3 Pro Image</option>
                <option value="openai/gpt-5-image">OpenAI GPT Image</option>
              </select>
            </div>
          </div>
        )}

        {/* 4. OpenAI BYOK */}
        {config.provider === 'openai' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginTop: 4 }}>
            <div className="field">
              <div className="field-row">
                <span>OpenAI API Key</span>
              </div>
              <input
                type="password"
                className="text-input"
                placeholder="sk-..."
                value={config.openaiApiKey}
                onChange={(e) => set('openaiApiKey', e.target.value)}
              />
            </div>
            <div className="field">
              <div className="field-row">
                <span>Model</span>
              </div>
              <input
                type="text"
                className="text-input"
                value={config.openaiModel}
                onChange={(e) => set('openaiModel', e.target.value)}
                placeholder="gpt-image-1"
              />
            </div>
          </div>
        )}

        {/* 5. Local Real-ESRGAN / GPU Companion (2x / 4x / 8x) */}
        {config.provider === 'custom' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginTop: 4 }}>
            <div className="alert-box alert-info" style={{ fontSize: 11.5 }}>
              {lang === 'vi'
                ? 'Chạy Real-ESRGAN 2×/4×/8× siêu nét trên GPU NVIDIA của bạn qua `companion/server.py` có sẵn trong repo hoặc Automatic1111/Forge.'
                : 'Run GPU-accelerated Real-ESRGAN 2×/4×/8× via companion/server.py included in this repo, or Automatic1111/Forge.'}
            </div>
            <select
              className="select-input"
              value={config.customProtocol}
              onChange={(e) => set('customProtocol', e.target.value as AiEnhanceConfig['customProtocol'])}
            >
              <option value="companion-esrgan">VectorForge GPU Companion (Real-ESRGAN)</option>
              <option value="a1111-esrgan">Automatic1111 / Forge (/sdapi/v1/extra-single-image)</option>
              <option value="openai-compatible">OpenAI-Compatible (/images/edits)</option>
              <option value="generic-json">Generic JSON ({`{image_base64, scale}`})</option>
            </select>
            <input
              type="text"
              className="text-input"
              value={config.customEndpointUrl}
              onChange={(e) => set('customEndpointUrl', e.target.value)}
              placeholder="http://127.0.0.1:8787/api/upscale"
            />
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 6 }}>
              <input
                type="text"
                className="text-input"
                value={config.customUpscalerName}
                onChange={(e) => set('customUpscalerName', e.target.value)}
                placeholder="RealESRGAN_x4plus_anime_6B"
              />
              <select
                className="select-input"
                value={config.customUpscaleFactor}
                onChange={(e) => set('customUpscaleFactor', Number(e.target.value) as 2 | 4 | 8)}
              >
                <option value={2}>2×</option>
                <option value={4}>4×</option>
                <option value={8}>8×</option>
              </select>
            </div>
            <input
              type="password"
              className="text-input"
              value={config.customApiKey}
              onChange={(e) => set('customApiKey', e.target.value)}
              placeholder="Bearer Token (Optional)"
            />
          </div>
        )}

        {/* Prompt Preset for Generative AI Providers */}
        {(config.provider === 'gemini' ||
          config.provider === 'openrouter' ||
          config.provider === 'openai' ||
          (config.provider === 'custom' && config.customProtocol === 'openai-compatible')) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
            <div className="field">
              <div className="field-row">
                <span>{lang === 'vi' ? 'Chế độ tối ưu trước Vector' : 'Vector-Prep Preset'}</span>
              </div>
              <select
                className="select-input"
                value={config.preset}
                onChange={(e) => set('preset', e.target.value as EnhancePreset)}
              >
                {(Object.keys(ENHANCE_PRESET_PROMPTS) as EnhancePreset[]).map((k) => (
                  <option key={k} value={k}>
                    {lang === 'vi'
                      ? ENHANCE_PRESET_PROMPTS[k].labelVi
                      : ENHANCE_PRESET_PROMPTS[k].labelEn}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              className="textarea-input"
              value={config.customPrompt}
              onChange={(e) => set('customPrompt', e.target.value)}
              placeholder={ENHANCE_PRESET_PROMPTS[config.preset].prompt}
            />
          </div>
        )}

        <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            disabled={!hasImage || isEnhancing}
            onClick={onRunEnhance}
          >
            {isEnhancing ? <Loader2 size={14} className="spin" /> : <Wand2 size={14} />}
            {isEnhancing ? t.enhancing : t.runEnhance}
          </button>
          {isEnhanced && (
            <button
              type="button"
              className="btn"
              onClick={onRevertOriginal}
              title={lang === 'vi' ? 'Bỏ kết quả Upscale vừa chạy, giữ ảnh gốc hiện tại' : t.revertOriginal}
            >
              <RotateCcw size={14} />
            </button>
          )}
        </div>

        {/* Promote Upscaled Result -> New Original + Undo / Redo History */}
        {(isEnhanced && upscaledPngUrl) && (
          <button
            type="button"
            className="btn btn-sm"
            style={{
              background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.22), rgba(56, 189, 248, 0.22))',
              borderColor: 'rgba(52, 211, 153, 0.5)',
              color: '#a7f3d0',
              fontWeight: 600,
            }}
            disabled={isEnhancing}
            onClick={onPromoteEnhancedToOriginal}
            title={
              lang === 'vi'
                ? 'Đặt ảnh sau Upscale thành ảnh gốc mới để tiếp tục Vector hóa, Tách Layer, Chỉnh sửa hoặc Upscale thêm (có thể Hoàn tác)'
                : 'Promote upscaled result to be the new source image (undoable)'
            }
          >
            <ArrowUpCircle size={14} />
            {lang === 'vi' ? 'Chuyển ảnh sau Upscale → Ảnh gốc' : 'Use Upscaled as Original'}
          </button>
        )}

        {(canUndoImage || canRedoImage) && (
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              disabled={!canUndoImage || isEnhancing}
              onClick={onUndoImage}
              title={
                undoLabel
                  ? `${lang === 'vi' ? 'Hoàn tác về:' : 'Undo to:'} ${undoLabel}`
                  : lang === 'vi'
                  ? 'Hoàn tác về ảnh trước đó (Ctrl+Z)'
                  : 'Undo previous image (Ctrl+Z)'
              }
            >
              <Undo2 size={13} />
              {lang === 'vi' ? 'Hoàn tác' : 'Undo'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              disabled={!canRedoImage || isEnhancing}
              onClick={onRedoImage}
              title={lang === 'vi' ? 'Làm lại bước vừa hoàn tác' : 'Redo'}
            >
              <Redo2 size={13} />
              {lang === 'vi' ? 'Làm lại' : 'Redo'}
            </button>
          </div>
        )}

        {upscaledPngUrl && (
          <button type="button" className="btn btn-success btn-sm" onClick={onDownloadUpscaledPng}>
            <Download size={13} />
            {lang === 'vi' ? 'Tải ảnh PNG sau Upscale / Làm nét' : 'Download Enhanced PNG'}
          </button>
        )}

        {enhanceError && <div className="alert-box alert-error">{enhanceError}</div>}
        {enhanceSuccess && (
          <div className="alert-box alert-success">
            <Sparkles size={13} style={{ display: 'inline', marginRight: 5 }} />
            {enhanceSuccess}
          </div>
        )}
      </div>

      {/* Dedicated AI Face & Hair Detail Restoration (GFPGAN v1.4 / GPEN-BFR-256) */}
      <div className="panel-section">
        <div className="section-title">
          <span>
            <ScanFace size={13} style={{ display: 'inline', marginRight: 5, verticalAlign: '-2px' }} />
            {lang === 'vi'
              ? 'Làm rõ nét Khuôn mặt & Tóc (AI Chân dung)'
              : 'AI Face & Hair Restoration'}
          </span>
        </div>
        <span style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.45 }}>
          {lang === 'vi'
            ? 'Tự nhận diện khuôn mặt bằng OpenCV YuNet và khôi phục riêng mắt, lông mi, mũi, môi & từng sợi tóc siêu nét (giữ nguyên nền) bằng TencentARC GFPGAN v1.4 / GPEN — 100% miễn phí trên trình duyệt.'
            : 'Auto-detects faces via OpenCV YuNet and restores eyes, lips & hair strands via GFPGAN v1.4 / GPEN locally.'}
        </span>

        <div className="segmented cols-2">
          <button
            type="button"
            className={`seg-btn ${faceModel === 'gfpgan-1.4' ? 'active' : ''}`}
            onClick={() => onFaceModelChange('gfpgan-1.4')}
            title="TencentARC GFPGAN v1.4 FP16 (512px, 162MB) — tái tạo mắt, môi, đường nét tóc sắc nét nhất"
          >
            GFPGAN v1.4 (512px)
          </button>
          <button
            type="button"
            className={`seg-btn ${faceModel === 'gpen-256' ? 'active' : ''}`}
            onClick={() => onFaceModelChange('gpen-256')}
            title="GPEN-BFR-256 (256px, 72MB) — tải nhanh gấp đôi, nhẹ máy"
          >
            GPEN-256 (Nhanh)
          </button>
        </div>

        <div className="field">
          <div className="field-row">
            <span>{lang === 'vi' ? 'Cường độ làm nét mặt & tóc' : 'Face Restoration Strength'}</span>
            <strong>{faceStrength}%</strong>
          </div>
          <input
            type="range"
            min={20}
            max={100}
            value={faceStrength}
            onChange={(e) => onFaceStrengthChange(Number(e.target.value))}
          />
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize: 11.5 }}>
          <input
            type="checkbox"
            checked={autoFaceAfterUpscale}
            onChange={(e) => onAutoFaceAfterUpscaleChange(e.target.checked)}
          />
          <span>
            {lang === 'vi'
              ? 'Tự làm nét khuôn mặt ngay sau khi bấm Upscale'
              : 'Auto-restore faces right after Upscale'}
          </span>
        </label>

        <button
          type="button"
          className="btn btn-sm"
          style={{
            background: 'linear-gradient(135deg, rgba(236, 72, 153, 0.22), rgba(139, 92, 246, 0.24))',
            borderColor: 'rgba(244, 114, 182, 0.5)',
            color: '#fbcfe8',
            fontWeight: 600,
          }}
          disabled={!hasImage || isEnhancing}
          onClick={onRunFaceRestore}
        >
          {isEnhancing ? <Loader2 size={13} className="spin" /> : <ScanFace size={14} />}
          {lang === 'vi'
            ? 'Làm rõ nét khuôn mặt & tóc ngay'
            : 'Restore Faces & Hair Now'}
        </button>
      </div>

      {/* Text-to-Image Generator from Free API Hub (for generating fresh logos/mascots/backgrounds straight to vector!) */}
      <div className="panel-section">
        <div className="section-title">
          <span>
            {lang === 'vi'
              ? 'Tạo Ảnh Mới Từ Kho API Free → Vector'
              : 'Generate New Image (Free API Hub)'}
          </span>
        </div>
        <textarea
          className="textarea-input"
          style={{ minHeight: 54 }}
          value={genPrompt}
          onChange={(e) => setGenPrompt(e.target.value)}
          placeholder={
            lang === 'vi'
              ? 'VD: cute 3D mascot character on clean white background, minimalist flat vector logo...'
              : 'e.g. minimalist flat vector fox logo on pure white background...'
          }
        />
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={!genPrompt.trim() || isEnhancing}
          onClick={() => onGenerateNewImage(genPrompt)}
        >
          {isEnhancing ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
          {lang === 'vi'
            ? `Tạo ảnh bằng ${config.provider === 'local' ? 'Pollinations Free' : config.provider.toUpperCase()}`
            : 'Generate & Vectorize'}
        </button>

        {/* Curated GitHub Free API Hub Directory */}
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
          <button
            type="button"
            className="btn btn-sm"
            style={{ width: '100%' }}
            onClick={() => setShowFreeHub((s) => !s)}
          >
            {showFreeHub
              ? 'Ẩn Kho Liên Kết API AI Miễn Phí (GitHub)'
              : 'Mở Kho Liên Kết API AI Miễn Phí (GitHub Hub)'}
          </button>

          {showFreeHub && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
              {GITHUB_FREE_API_CATALOG.map((item) => (
                <div
                  key={item.id}
                  style={{
                    padding: '7px 9px',
                    borderRadius: 8,
                    background: 'rgba(15, 23, 42, 0.55)',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <strong style={{ fontSize: 11.5 }}>{item.name}</strong>
                    <span
                      style={{
                        fontSize: 10,
                        padding: '1px 6px',
                        borderRadius: 99,
                        background: 'rgba(56, 189, 248, 0.16)',
                        color: '#7dd3fc',
                      }}
                    >
                      {item.tierBadge}
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{item.capabilities}</div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                    <a
                      href={item.keyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-sm"
                      style={{ textDecoration: 'none', fontSize: 10.5, padding: '3px 7px' }}
                    >
                      <ExternalLink size={10} />
                      Lấy Key / Repo
                    </a>
                    {item.provider !== 'matting-local' && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        style={{ fontSize: 10.5, padding: '3px 7px' }}
                        onClick={() => set('provider', item.provider as EnhanceProvider)}
                      >
                        Chọn nguồn này
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

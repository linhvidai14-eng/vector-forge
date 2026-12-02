import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  detectGeminiModels,
  ENHANCE_PRESET_PROMPTS,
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
  upscaledPngUrl: string | null;
  onRunEnhance: () => void;
  onRevertOriginal: () => void;
  onDownloadUpscaledPng: () => void;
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
  upscaledPngUrl,
  onRunEnhance,
  onRevertOriginal,
  onDownloadUpscaledPng,
  lang,
  t,
}) => {
  const [isDetectingGemini, setIsDetectingGemini] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);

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
    { id: 'local', label: lang === 'vi' ? 'Upscale 2×–8× (Miễn phí)' : 'Local 2×–8× (Free)' },
    { id: 'gemini', label: 'Google Gemini' },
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

        {/* 1. Local Built-in Progressive 2x / 4x / 8x Upscale */}
        {config.provider === 'local' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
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
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {lang === 'vi'
                  ? 'Phóng đại từng nấc Catmull-Rom + khử nhiễu giữ cạnh (an toàn tối đa 4096px, không tràn RAM).'
                  : 'Progressive multi-stage edge-directed upscale (safely capped at 4096px).'}
              </span>
            </div>

            <div className="field">
              <div className="field-row">
                <span>{lang === 'vi' ? 'Khử nhiễu giữ cạnh (Bilateral)' : 'Edge-Preserving Denoise'}</span>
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
                  ? 'Làm phẳng mảng màu mạnh hơn (hợp Logo phẳng)'
                  : 'Extra color flattening (great for flat logos)'}
              </span>
            </label>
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

        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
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
              title={t.revertOriginal}
            >
              <RotateCcw size={14} />
            </button>
          )}
        </div>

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
    </div>
  );
};

import React, { useState } from 'react';
import {
  Check,
  Copy,
  Crop,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Layers,
  Loader2,
  Package,
  Scissors,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { startOpenRouterOAuth, type AiEnhanceConfig } from '../services/aiEnhance';
import type { MattingModelId } from '../services/aiMatting';
import type { Lang } from '../i18n';

export interface UiLayerItem {
  id: string;
  name: string;
  kind: 'background' | 'text' | 'subject' | 'element' | 'custom' | 'ai';
  visible: boolean;
  dataUrl: string;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export type BgRestoreProvider = 'lama' | 'migan' | 'gemini' | 'openrouter';

interface LayersPanelProps {
  hasImage: boolean;
  layers: UiLayerItem[];
  isDecomposing: boolean;
  isRestoringBg: boolean;
  isExportingMultiSvg: boolean;
  layerError: string | null;
  layerSuccess: string | null;
  // Studio AI Subject Matting (BRIA RMBG-1.4 / MODNet)
  mattingModel: MattingModelId;
  onMattingModelChange: (m: MattingModelId) => void;
  shadowTrim: number;
  onShadowTrimChange: (v: number) => void;
  decontaminateEdges: boolean;
  onDecontaminateEdgesChange: (v: boolean) => void;
  mattingProgress: number;
  mattingStatus: string | null;
  hasSubjectMask: boolean;
  onRunAiSubjectMatting: () => void;
  // AI Background Restoration (Gemini Free / Free API Hub)
  bgRestoreProvider: BgRestoreProvider;
  onBgRestoreProviderChange: (p: BgRestoreProvider) => void;
  onRestoreBackgroundAi: () => void;
  // Local Poster Decompose & Box Cutout
  boxCutoutActive: boolean;
  boxTolerance: number;
  onBoxToleranceChange: (v: number) => void;
  inpaintOnBox: boolean;
  onInpaintOnBoxChange: (v: boolean) => void;
  onToggleBoxCutout: () => void;
  onAutoDecomposeLocal: () => void;
  onAutoDecomposeQwen: () => void;
  enhanceConfig: AiEnhanceConfig;
  onEnhanceConfigChange: (next: AiEnhanceConfig) => void;
  onToggleLayerVisible: (id: string) => void;
  onRenameLayer: (id: string, name: string) => void;
  onDeleteLayer: (id: string) => void;
  onCopyLayerPng: (layer: UiLayerItem) => Promise<void>;
  onDownloadLayerPng: (layer: UiLayerItem) => void;
  onSendLayerToVector: (layer: UiLayerItem) => void;
  onDownloadAllPngZip: () => void;
  onExportMultiLayerSvg: () => void;
  lang: Lang;
}

export const LayersPanel: React.FC<LayersPanelProps> = ({
  hasImage,
  layers,
  isDecomposing,
  isRestoringBg,
  isExportingMultiSvg,
  layerError,
  layerSuccess,
  mattingModel,
  onMattingModelChange,
  shadowTrim,
  onShadowTrimChange,
  decontaminateEdges,
  onDecontaminateEdgesChange,
  mattingProgress,
  mattingStatus,
  hasSubjectMask,
  onRunAiSubjectMatting,
  bgRestoreProvider,
  onBgRestoreProviderChange,
  onRestoreBackgroundAi,
  boxCutoutActive,
  boxTolerance,
  onBoxToleranceChange,
  inpaintOnBox,
  onInpaintOnBoxChange,
  onToggleBoxCutout,
  onAutoDecomposeLocal,
  onAutoDecomposeQwen,
  enhanceConfig,
  onEnhanceConfigChange,
  onToggleLayerVisible,
  onRenameLayer,
  onDeleteLayer,
  onCopyLayerPng,
  onDownloadLayerPng,
  onSendLayerToVector,
  onDownloadAllPngZip,
  onExportMultiLayerSvg,
  lang,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showQwenConfig, setShowQwenConfig] = useState(false);

  const handleCopy = async (layer: UiLayerItem) => {
    await onCopyLayerPng(layer);
    setCopiedId(layer.id);
    setTimeout(() => setCopiedId((cur) => (cur === layer.id ? null : cur)), 1800);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* 1. Studio AI Subject Masking (BRIA RMBG-1.4 / MODNet WebGPU ONNX) */}
      <div className="panel-section" style={{ borderColor: 'rgba(56, 189, 248, 0.35)' }}>
        <div className="section-title">
          <span style={{ color: '#7dd3fc' }}>
            {lang === 'vi'
              ? 'Tách Chủ Thể AI Chuẩn Studio (ONNX WebGPU)'
              : 'Studio AI Subject Masking (ONNX WebGPU)'}
          </span>
        </div>

        <div className="field">
          <div className="field-row">
            <span>{lang === 'vi' ? 'Model AI mã nguồn mở (Chạy cục bộ)' : 'Open-Source Local Model'}</span>
          </div>
          <select
            className="select-input"
            value={mattingModel}
            onChange={(e) => onMattingModelChange(e.target.value as MattingModelId)}
            disabled={isDecomposing}
          >
            <option value="rmbg-1.4">
              BRIA RMBG-1.4 — Chuẩn Studio (44MB, Khuyên dùng)
            </option>
            <option value="modnet">
              MODNet — Siêu nhẹ, cực nhanh (6.6MB)
            </option>
          </select>
        </div>

        <div className="field">
          <div className="field-row">
            <span>{lang === 'vi' ? 'Cắt gọn bóng chân & viền mờ' : 'Trim Floor Shadow & Fringe'}</span>
            <strong>{shadowTrim}%</strong>
          </div>
          <input
            type="range"
            min={0}
            max={90}
            value={shadowTrim}
            onChange={(e) => onShadowTrimChange(Number(e.target.value))}
          />
        </div>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            fontSize: 11.5,
            color: 'var(--text-secondary)',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={decontaminateEdges}
            onChange={(e) => onDecontaminateEdgesChange(e.target.checked)}
          />
          <span>
            {lang === 'vi'
              ? 'Khử ám màu nền quanh viền (Giữ sạch áo cùng màu nền)'
              : 'Decontaminate edge color spill (clean rim)'}
          </span>
        </label>

        <button
          type="button"
          className="btn btn-primary"
          disabled={!hasImage || isDecomposing || isRestoringBg}
          onClick={onRunAiSubjectMatting}
        >
          {isDecomposing ? <Loader2 size={14} className="spin" /> : <Scissors size={14} />}
          {lang === 'vi'
            ? 'Tách Chủ Thể AI + Vá Nền Mịn (Miễn phí)'
            : 'AI Subject Cutout + Clean Backdrop (Free)'}
        </button>

        {mattingStatus && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ fontSize: 11, color: '#93c5fd' }}>{mattingStatus}</div>
            {mattingProgress > 0 && mattingProgress < 100 && (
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
                    width: `${mattingProgress}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #38bdf8, #818cf8)',
                    transition: 'width 0.2s ease',
                  }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Content-Preserving Neural AI Background Restoration (LaMa / MI-GAN / Gemini / OpenRouter) */}
      <div className="panel-section" style={{ borderColor: 'rgba(168, 85, 247, 0.35)' }}>
        <div className="section-title">
          <span style={{ color: '#d8b4fe' }}>
            {lang === 'vi'
              ? 'Khôi Phục Nền Hậu Kỳ AI (Giữ 100% Ảnh Gốc)'
              : 'Neural AI Background Restoration (100% Original Preserved)'}
          </span>
        </div>

        <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.45 }}>
          {lang === 'vi'
            ? 'Xóa sạch chủ thể & bóng đổ trong vùng mask, giữ nguyên 100% chi tiết nền gốc (đường chân tường, hoa rơi, ánh sáng) bằng Neural Inpainting thật (LaMa / MI-GAN chạy miễn phí không cần Key) hoặc Gemini API.'
            : 'Reconstructs crisp wall/floor lines & background strictly inside the mask while keeping 100% of unmasked original pixels intact.'}
        </div>

        <div className="field">
          <div className="field-row">
            <span>{lang === 'vi' ? 'Công nghệ khôi phục nền' : 'Inpainting Engine'}</span>
          </div>
          <select
            className="select-input"
            value={bgRestoreProvider}
            onChange={(e) => onBgRestoreProviderChange(e.target.value as BgRestoreProvider)}
          >
            <option value="lama">LaMa Neural AI (62MB WebGPU/WASM — Miễn phí 100%, Không cần Key)</option>
            <option value="migan">MI-GAN v2 Neural AI (28MB — Siêu nhẹ, Miễn phí 100%, Không cần Key)</option>
            <option value="gemini">Google Gemini Free API (AI Studio — Tự ghép giữ nền gốc)</option>
            <option value="openrouter">OpenRouter (Đăng nhập Google 1 chạm — Tự ghép giữ nền gốc)</option>
          </select>
        </div>

        {bgRestoreProvider === 'gemini' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="password"
                className="text-input"
                style={{ flex: 1 }}
                placeholder="Dán Gemini API Key (AIza...)"
                value={enhanceConfig.geminiApiKey}
                onChange={(e) =>
                  onEnhanceConfigChange({ ...enhanceConfig, geminiApiKey: e.target.value })
                }
              />
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
                style={{ textDecoration: 'none', whiteSpace: 'nowrap' }}
                title="Lấy Gemini API Key từ Google AI Studio"
              >
                <ExternalLink size={11} />
                Lấy Key
              </a>
            </div>
          </div>
        )}

        {bgRestoreProvider === 'openrouter' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => startOpenRouterOAuth()}
            >
              <KeyRound size={12} />
              {enhanceConfig.openrouterApiKey
                ? 'Đã kết nối OpenRouter ✓ (Đổi tài khoản)'
                : 'Đăng nhập Google qua OpenRouter (1 chạm)'}
            </button>
            <input
              type="password"
              className="text-input"
              placeholder="Hoặc dán OpenRouter Key (sk-or-v1-...)"
              value={enhanceConfig.openrouterApiKey}
              onChange={(e) =>
                onEnhanceConfigChange({ ...enhanceConfig, openrouterApiKey: e.target.value })
              }
            />
          </div>
        )}

        <button
          type="button"
          className="btn"
          style={{
            background: 'linear-gradient(135deg, rgba(139, 92, 246, 0.28), rgba(59, 130, 246, 0.28))',
            borderColor: 'rgba(168, 85, 247, 0.58)',
            color: '#f3e8ff',
          }}
          disabled={!hasImage || isDecomposing || isRestoringBg}
          onClick={onRestoreBackgroundAi}
        >
          {isRestoringBg ? <Loader2 size={14} className="spin" /> : <ImagePlus size={14} />}
          {lang === 'vi'
            ? isRestoringBg
              ? 'AI đang tái tạo nền hậu kỳ...'
              : hasSubjectMask
                ? 'Khôi phục nền sạch (Giữ nguyên 100% nền gốc)'
                : 'Tự tạo Mask + Khôi phục nền Neural AI'
            : isRestoringBg
              ? 'AI restoring clean background...'
              : 'Restore Clean Background (Preserve Original)'}
        </button>

        {layerSuccess && <div className="alert-box alert-success" style={{ fontSize: 11.5 }}>{layerSuccess}</div>}
        {layerError && <div className="alert-box alert-error">{layerError}</div>}
      </div>

      {/* 3. Poster Decomposition & Interactive Box Cutout */}
      <div className="panel-section">
        <div className="section-title">
          <span>{lang === 'vi' ? 'Tách Poster / Khoanh Khung Thủ Công' : 'Poster Split & Manual Cutout'}</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!hasImage || isDecomposing}
            onClick={onAutoDecomposeLocal}
          >
            <Sparkles size={13} />
            {lang === 'vi' ? 'Tách chữ & Poster' : 'Auto Split Poster'}
          </button>

          <button
            type="button"
            className={`btn btn-sm ${boxCutoutActive ? 'btn-primary' : ''}`}
            style={
              boxCutoutActive
                ? { background: '#10b981', borderColor: '#10b981', color: '#fff' }
                : undefined
            }
            disabled={!hasImage || isDecomposing}
            onClick={onToggleBoxCutout}
          >
            <Crop size={13} />
            {lang === 'vi'
              ? boxCutoutActive
                ? 'Dừng (Esc)'
                : 'Khoanh khung'
              : boxCutoutActive
              ? 'Stop (Esc)'
              : 'Box Cutout'}
          </button>
        </div>

        <div className="field">
          <div className="field-row">
            <span>{lang === 'vi' ? 'Độ nhạy tách chữ/khung' : 'Poster/Box Tolerance'}</span>
            <strong>ΔE {boxTolerance}</strong>
          </div>
          <input
            type="range"
            min={6}
            max={48}
            value={boxTolerance}
            onChange={(e) => onBoxToleranceChange(Number(e.target.value))}
          />
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={inpaintOnBox}
            onChange={(e) => onInpaintOnBoxChange(e.target.checked)}
          />
          <span>
            {lang === 'vi'
              ? 'Tự vá nền mịn đa tầng sau khi khoanh tách'
              : 'Auto multi-scale inpaint after box cutout'}
          </span>
        </label>

        {/* Advanced AI Qwen-Image-Layered Bridge */}
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 9, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: '#c4b5fd' }}>
              Qwen-Image-Layered (Local GPU)
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowQwenConfig((s) => !s)}
            >
              {showQwenConfig ? 'Ẩn' : 'Cấu hình'}
            </button>
          </div>

          {showQwenConfig && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <input
                type="text"
                className="text-input"
                placeholder="http://127.0.0.1:8787/api/decompose"
                value={enhanceConfig.qwenLayeredEndpoint}
                onChange={(e) =>
                  onEnhanceConfigChange({ ...enhanceConfig, qwenLayeredEndpoint: e.target.value })
                }
              />
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 6 }}>
                <input
                  type="password"
                  className="text-input"
                  placeholder="API Key (Optional)"
                  value={enhanceConfig.qwenLayeredApiKey}
                  onChange={(e) =>
                    onEnhanceConfigChange({ ...enhanceConfig, qwenLayeredApiKey: e.target.value })
                  }
                />
                <select
                  className="select-input"
                  value={enhanceConfig.qwenLayeredCount}
                  onChange={(e) =>
                    onEnhanceConfigChange({
                      ...enhanceConfig,
                      qwenLayeredCount: Number(e.target.value),
                    })
                  }
                >
                  <option value={4}>4 Layers</option>
                  <option value={6}>6 Layers</option>
                  <option value={8}>8 Layers</option>
                </select>
              </div>
            </div>
          )}

          <button
            type="button"
            className="btn btn-sm"
            style={{ borderColor: 'rgba(139, 92, 246, 0.5)', color: '#ddd6fe' }}
            disabled={!hasImage || isDecomposing}
            onClick={onAutoDecomposeQwen}
          >
            <Wand2 size={13} />
            {lang === 'vi' ? 'Bóc tách AI chuẩn Canva (Qwen-Image-Layered)' : 'AI Magic Layers (Qwen-Image-Layered)'}
          </button>
        </div>
      </div>

      {/* 4. Extracted Layers List */}
      <div className="panel-section">
        <div className="section-title">
          <span>
            <Layers size={12} style={{ display: 'inline', marginRight: 5 }} />
            {lang === 'vi' ? `Danh sách Layer (${layers.length})` : `Extracted Layers (${layers.length})`}
          </span>
        </div>

        {layers.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.5 }}>
            {lang === 'vi'
              ? 'Bấm "Tách Chủ Thể AI + Vá Nền Mịn" ở trên để mask nhân vật chuẩn studio (không đục lỗ áo, không lem bóng chân), hoặc dùng "Tách chữ & Poster"!'
              : 'Click "AI Subject Cutout + Clean Backdrop" above for studio-grade character masking, or "Auto Split Poster"!'}
          </p>
        ) : (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 330, overflowY: 'auto' }}>
              {layers.map((layer) => (
                <div key={layer.id} className="layer-card">
                  <div className="layer-thumb checkerboard">
                    <img src={layer.dataUrl} alt={layer.name} />
                  </div>
                  <div className="layer-meta">
                    <input
                      type="text"
                      className="layer-name-input"
                      value={layer.name}
                      onChange={(e) => onRenameLayer(layer.id, e.target.value)}
                    />
                    <div className="layer-actions">
                      <button
                        type="button"
                        className="layer-icon-btn"
                        title={layer.visible ? 'Ẩn layer' : 'Hiện layer'}
                        onClick={() => onToggleLayerVisible(layer.id)}
                      >
                        {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                      </button>
                      <button
                        type="button"
                        className="layer-icon-btn"
                        title="Copy ảnh PNG vào Clipboard (Ctrl+V sang Photoshop/Canva)"
                        onClick={() => handleCopy(layer)}
                      >
                        {copiedId === layer.id ? <Check size={12} color="#4ade80" /> : <Copy size={12} />}
                      </button>
                      <button
                        type="button"
                        className="layer-icon-btn"
                        title="Tải Layer PNG trong suốt"
                        onClick={() => onDownloadLayerPng(layer)}
                      >
                        <Download size={12} />
                      </button>
                      <button
                        type="button"
                        className="layer-icon-btn accent"
                        title="Chuyển Layer này sang Vector hóa"
                        onClick={() => onSendLayerToVector(layer)}
                      >
                        Vector
                      </button>
                      <button
                        type="button"
                        className="layer-icon-btn danger"
                        title="Xóa Layer"
                        onClick={() => onDeleteLayer(layer.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 4 }}>
              <button type="button" className="btn btn-sm" onClick={onDownloadAllPngZip}>
                <Package size={12} />
                {lang === 'vi' ? 'Tải all PNG (.ZIP)' : 'All PNGs (.ZIP)'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={isExportingMultiSvg}
                onClick={onExportMultiLayerSvg}
              >
                {isExportingMultiSvg ? <Loader2 size={12} className="spin" /> : <Layers size={12} />}
                {lang === 'vi' ? 'Xuất SVG đa Layer' : 'Multi-Layer .SVG'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

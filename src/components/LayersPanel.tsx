import React, { useState } from 'react';
import {
  Check,
  Copy,
  Crop,
  Download,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Package,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { AiEnhanceConfig } from '../services/aiEnhance';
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

interface LayersPanelProps {
  hasImage: boolean;
  layers: UiLayerItem[];
  isDecomposing: boolean;
  isExportingMultiSvg: boolean;
  layerError: string | null;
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
  isExportingMultiSvg,
  layerError,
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
      {/* Extraction Tools Card */}
      <div className="panel-section">
        <div className="section-title">
          <span>{lang === 'vi' ? 'Bóc tách Content thành Layer PNG' : 'Magic Layer Decomposition'}</span>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          disabled={!hasImage || isDecomposing}
          onClick={onAutoDecomposeLocal}
        >
          {isDecomposing ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
          {lang === 'vi' ? 'Tự động bóc tách nhanh (Miễn phí)' : 'Auto Decompose (Free Local)'}
        </button>

        <button
          type="button"
          className={`btn ${boxCutoutActive ? 'btn-primary' : ''}`}
          style={
            boxCutoutActive
              ? { background: '#10b981', borderColor: '#10b981', color: '#fff' }
              : undefined
          }
          disabled={!hasImage || isDecomposing}
          onClick={onToggleBoxCutout}
        >
          <Crop size={14} />
          {lang === 'vi'
            ? boxCutoutActive
              ? 'Đang khoanh cắt Layer... (Bấm Esc dừng)'
              : 'Khoanh khung tách riêng vật thể / chữ'
            : boxCutoutActive
            ? 'Drawing Cutout Box... (Esc to stop)'
            : 'Draw Box to Extract Object / Text'}
        </button>

        <div className="field">
          <div className="field-row">
            <span>{lang === 'vi' ? 'Độ nhạy tách nền Layer' : 'Layer Cutout Tolerance'}</span>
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
              ? 'Tự vá nền hậu kỳ (Inpaint) sau khi khoanh tách'
              : 'Auto inpaint clean background after box cutout'}
          </span>
        </label>

        {/* Advanced AI Qwen-Image-Layered Bridge */}
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 9, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: '#c4b5fd' }}>
              Qwen-Image-Layered (Canva Magic Layers)
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowQwenConfig((s) => !s)}
            >
              {showQwenConfig ? 'Ẩn cấu hình' : 'Cấu hình AI'}
            </button>
          </div>

          {showQwenConfig && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <div className="alert-box alert-info" style={{ fontSize: 11 }}>
                {lang === 'vi'
                  ? 'Hỗ trợ mã nguồn mở QwenLM/Qwen-Image-Layered chạy qua Local GPU Companion (companion/server.py) hoặc Cloud API (fal.ai / Replicate).'
                  : 'Connect to open-source QwenLM/Qwen-Image-Layered via companion/server.py (local NVIDIA GPU) or Cloud API.'}
              </div>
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

        {layerError && <div className="alert-box alert-error">{layerError}</div>}
      </div>

      {/* Extracted Layers List */}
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
              ? 'Chưa có layer nào. Bấm "Tự động bóc tách nhanh" hoặc dùng công cụ "Khoanh khung" kéo chọn Logo, Chữ, Hoa sen, Chủ thể ngay trên ảnh!'
              : 'No layers yet. Click "Auto Decompose" or drag a cutout box over any object, text, or logo!'}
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

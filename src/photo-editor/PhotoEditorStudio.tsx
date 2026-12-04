import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Circle,
  Copy,
  Crop,
  Download,
  Droplets,
  Eraser,
  ExternalLink,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Grid3X3,
  Lasso,
  Loader2,
  Move,
  Paintbrush,
  Palette,
  Redo2,
  RotateCcw,
  RotateCw,
  ScanFace,
  Scissors,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { runAiFaceRestoration, type FaceRestoreModelId } from '../services/aiFaceRestore';
import { runNeuralBackgroundInpaint } from '../services/aiInpaint';
import { TOKEN_ACTIONS, type TokenActionCode } from '../config/supabaseConfig';
import {
  consumeActionTokens,
  getCurrentAccount,
  type UserAccount,
} from '../services/authService';
import { AuthGateModal } from '../components/AuthGateModal';
import { TokenLimitModal } from '../components/TokenLimitModal';
import {
  applyAdjustments,
  applyRegionBlur,
  applyRegionFastPatchFill,
  applyRegionMosaic,
  applyRegionTransparentErase,
  computeAutoEnhance,
  computeHistogram,
  cropRgba,
  DEFAULT_ADJUSTMENTS,
  featherMask,
  flipRgba,
  invertMask,
  isAdjustmentsNeutral,
  PHOTO_PRESETS,
  resizeRgba,
  rgbaToCanvas,
  rotate90Rgba,
  straightenRgba,
  type PhotoAdjustments,
} from './photoEngine';
import {
  broadcastStudioApply,
  loadStudioSession,
  saveStudioSession,
} from './studioBridge';
import './photoEditor.css';

export interface PhotoEditorInitialImage {
  name: string;
  dataUrl: string;
  width?: number;
  height?: number;
}

interface PhotoEditorStudioProps {
  initialImage?: PhotoEditorInitialImage | null;
  standaloneMode?: boolean;
  sessionId?: string | null;
  lang?: 'vi' | 'en';
  onChargeTokens?: (actionCode: TokenActionCode, costOverride?: number) => Promise<boolean>;
  onApplyToVectorForge?: (result: {
    name: string;
    dataUrl: string;
    width: number;
    height: number;
  }) => void;
  onClose?: () => void;
  onPopOutNewTab?: (current: { name: string; dataUrl: string; width: number; height: number }) => void;
}

type StudioTool = 'pan' | 'rect' | 'ellipse' | 'lasso' | 'brush' | 'crop';
type InspectorTab = 'adjust' | 'presets' | 'select' | 'transform';

interface PixelState {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  label: string;
}

interface RectNorm {
  x: number;
  y: number;
  w: number;
  h: number;
}

async function decodeDataUrl(dataUrl: string): Promise<{
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0, w, h);
      resolve({ rgba: ctx.getImageData(0, 0, w, h).data, width: w, height: h });
    };
    img.onerror = () => reject(new Error('Không thể đọc ảnh này.'));
    img.src = dataUrl;
  });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const SLIDER_GROUPS: {
  titleVi: string;
  titleEn: string;
  items: { key: keyof PhotoAdjustments; labelVi: string; labelEn: string; min: number; max: number }[];
}[] = [
  {
    titleVi: 'Ánh sáng & Cân bằng phơi sáng',
    titleEn: 'Light & Exposure',
    items: [
      { key: 'exposure', labelVi: 'Phơi sáng (Exposure)', labelEn: 'Exposure', min: -100, max: 100 },
      { key: 'brightness', labelVi: 'Độ sáng (Brightness)', labelEn: 'Brightness', min: -100, max: 100 },
      { key: 'contrast', labelVi: 'Tương phản (Contrast)', labelEn: 'Contrast', min: -100, max: 100 },
      { key: 'highlights', labelVi: 'Vùng sáng (Highlights)', labelEn: 'Highlights', min: -100, max: 100 },
      { key: 'shadows', labelVi: 'Vùng tối (Shadows)', labelEn: 'Shadows', min: -100, max: 100 },
      { key: 'whites', labelVi: 'Điểm trắng (Whites)', labelEn: 'Whites', min: -100, max: 100 },
      { key: 'blacks', labelVi: 'Điểm đen (Blacks)', labelEn: 'Blacks', min: -100, max: 100 },
    ],
  },
  {
    titleVi: 'Màu sắc & Độ bão hòa',
    titleEn: 'Color & White Balance',
    items: [
      { key: 'temperature', labelVi: 'Nhiệt độ màu (Warm/Cool)', labelEn: 'Temperature', min: -100, max: 100 },
      { key: 'tint', labelVi: 'Sắc thái (Green/Magenta)', labelEn: 'Tint', min: -100, max: 100 },
      { key: 'saturation', labelVi: 'Độ bão hòa (Saturation)', labelEn: 'Saturation', min: -100, max: 100 },
      { key: 'vibrance', labelVi: 'Độ rực rỡ (Vibrance)', labelEn: 'Vibrance', min: -100, max: 100 },
      { key: 'hue', labelVi: 'Xoay sắc màu (Hue °)', labelEn: 'Hue', min: -180, max: 180 },
    ],
  },
  {
    titleVi: 'Tăng giảm từng kênh màu (RGB)',
    titleEn: 'RGB Channel Balance',
    items: [
      { key: 'redGain', labelVi: 'Kênh Đỏ (Red)', labelEn: 'Red Channel', min: -100, max: 100 },
      { key: 'greenGain', labelVi: 'Kênh Xanh lá (Green)', labelEn: 'Green Channel', min: -100, max: 100 },
      { key: 'blueGain', labelVi: 'Kênh Xanh dương (Blue)', labelEn: 'Blue Channel', min: -100, max: 100 },
    ],
  },
  {
    titleVi: 'Độ nét, Khử nhiễu & Hiệu ứng',
    titleEn: 'Detail & Optics',
    items: [
      { key: 'sharpen', labelVi: 'Sắc nét (Sharpen)', labelEn: 'Sharpen', min: 0, max: 100 },
      { key: 'clarity', labelVi: 'Độ rõ khối (Clarity)', labelEn: 'Clarity', min: -100, max: 100 },
      { key: 'denoise', labelVi: 'Khử nhiễu (Denoise)', labelEn: 'Denoise', min: 0, max: 100 },
      { key: 'blur', labelVi: 'Làm mờ toàn ảnh (Blur)', labelEn: 'Global Blur', min: 0, max: 40 },
      { key: 'vignette', labelVi: 'Tối / Sáng góc (Vignette)', labelEn: 'Vignette', min: -100, max: 100 },
    ],
  },
];

export const PhotoEditorStudio: React.FC<PhotoEditorStudioProps> = ({
  initialImage,
  standaloneMode = false,
  sessionId = null,
  lang = 'vi',
  onChargeTokens,
  onApplyToVectorForge,
  onClose,
  onPopOutNewTab,
}) => {
  const [standaloneAcc, setStandaloneAcc] = useState<UserAccount | null>(null);
  const [standaloneAuthReady, setStandaloneAuthReady] = useState(!standaloneMode);
  const [standaloneShortage, setStandaloneShortage] = useState<{
    actionLabel: string;
    required: number;
    balance: number;
    banned?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!standaloneMode) return;
    getCurrentAccount()
      .then((acc) => setStandaloneAcc(acc))
      .catch(() => setStandaloneAcc(null))
      .finally(() => setStandaloneAuthReady(true));
  }, [standaloneMode]);

  const chargeStudioTokens = useCallback(
    async (actionCode: TokenActionCode): Promise<boolean> => {
      if (onChargeTokens) return onChargeTokens(actionCode);
      const res = await consumeActionTokens(actionCode);
      if (!res.ok) {
        setStandaloneShortage({
          actionLabel: res.actionLabel || TOKEN_ACTIONS[actionCode].labelVi,
          required: res.required ?? TOKEN_ACTIONS[actionCode].cost,
          balance: res.balance,
          banned: res.reason === 'BANNED',
        });
        setStandaloneAcc((prev) => (prev ? { ...prev, tokens: res.balance } : prev));
        return false;
      }
      setStandaloneAcc((prev) => (prev ? { ...prev, tokens: res.balance } : prev));
      return true;
    },
    [onChargeTokens]
  );
  const [fileName, setFileName] = useState(initialImage?.name || 'photo-edit.png');
  const [baseState, setBaseState] = useState<PixelState | null>(null);
  const [undoStack, setUndoStack] = useState<PixelState[]>([]);
  const [redoStack, setRedoStack] = useState<PixelState[]>([]);

  const [adj, setAdj] = useState<PhotoAdjustments>(DEFAULT_ADJUSTMENTS);
  const [activePreset, setActivePreset] = useState('original');
  const [tool, setTool] = useState<StudioTool>('pan');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('adjust');

  // Selection Mask (0..255 matching baseState dimensions)
  const [selectionMask, setSelectionMask] = useState<Uint8Array | null>(null);
  const [selectionBrushSize, setSelectionBrushSize] = useState(40);
  const [selectionFeather, setSelectionFeather] = useState(8);
  const [regionBlurRadius, setRegionBlurRadius] = useState(16);
  const [mosaicBlockSize, setMosaicBlockSize] = useState(14);
  const [restrictColorToSelection, setRestrictColorToSelection] = useState(false);

  // Crop & Transform
  const [cropRect, setCropRect] = useState<RectNorm | null>(null);
  const [cropAspect, setCropAspect] = useState<number | null>(null);
  const [straightenAngle, setStraightenAngle] = useState(0);
  const [resizeW, setResizeW] = useState(0);
  const [resizeH, setResizeH] = useState(0);
  const [lockAspect, setLockAspect] = useState(true);

  // Export options
  const [exportFmt, setExportFmt] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [exportQuality, setExportQuality] = useState(92);

  // Viewport
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showOriginalHold, setShowOriginalHold] = useState(false);

  // Busy / AI status
  const [isAiBusy, setIsAiBusy] = useState(false);
  const [aiProgress, setAiProgress] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [faceModel, setFaceModel] = useState<FaceRestoreModelId>('gfpgan-1.4');
  const [faceStrength, setFaceStrength] = useState(88);

  const stageRef = useRef<HTMLDivElement>(null);
  const mainCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const histCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Pointer interaction refs
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    panStartX: number;
    panStartY: number;
    lassoPts: { x: number; y: number }[];
    maskDraft: Uint8Array | null;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    curX: 0,
    curY: 0,
    panStartX: 0,
    panStartY: 0,
    lassoPts: [],
    maskDraft: null,
  });

  const showToast = useCallback((msg: string, ms = 3200) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, ms);
  }, []);

  const fitViewport = useCallback((w: number, h: number) => {
    const el = stageRef.current;
    if (!el || !w || !h) return;
    const availW = Math.max(240, el.clientWidth - 64);
    const availH = Math.max(200, el.clientHeight - 108);
    const nextZoom = Math.min(availW / w, availH / h, 1.5);
    setZoom(Math.max(0.1, Math.min(4, nextZoom)));
    setPan({ x: 0, y: 0 });
  }, []);

  const loadIntoStudio = useCallback(
    async (dataUrl: string, name: string) => {
      const decoded = await decodeDataUrl(dataUrl);
      const next: PixelState = {
        rgba: decoded.rgba,
        width: decoded.width,
        height: decoded.height,
        label: 'Ảnh ban đầu',
      };
      setFileName(name);
      setBaseState(next);
      setUndoStack([]);
      setRedoStack([]);
      setAdj(DEFAULT_ADJUSTMENTS);
      setActivePreset('original');
      setSelectionMask(null);
      setCropRect(null);
      setStraightenAngle(0);
      setResizeW(decoded.width);
      setResizeH(decoded.height);
      requestAnimationFrame(() => fitViewport(decoded.width, decoded.height));
    },
    [fitViewport]
  );

  // Initial load from prop OR IndexedDB cross-tab session
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (initialImage?.dataUrl) {
        if (!cancelled) await loadIntoStudio(initialImage.dataUrl, initialImage.name);
        return;
      }
      if (sessionId) {
        try {
          const payload = await loadStudioSession(sessionId);
          if (payload && !cancelled) {
            await loadIntoStudio(payload.dataUrl, payload.name);
          }
        } catch (err) {
          console.error(err);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialImage, sessionId, loadIntoStudio]);

  // Compute live preview RGBA (non-destructive adjustments on top of baseState)
  const effectiveMask = useMemo(() => {
    if (!selectionMask || !baseState) return null;
    if (selectionMask.length !== baseState.width * baseState.height) return null;
    return selectionFeather > 0
      ? featherMask(selectionMask, baseState.width, baseState.height, selectionFeather)
      : selectionMask;
  }, [selectionMask, selectionFeather, baseState]);

  const renderedRgba = useMemo(() => {
    if (!baseState) return null;
    if (showOriginalHold) return baseState.rgba;
    const maskToUse = restrictColorToSelection && effectiveMask ? effectiveMask : null;
    return applyAdjustments(baseState.rgba, baseState.width, baseState.height, adj, maskToUse);
  }, [baseState, adj, showOriginalHold, restrictColorToSelection, effectiveMask]);

  // Paint main canvas & live RGB histogram whenever renderedRgba changes
  useEffect(() => {
    if (!baseState || !renderedRgba) return;
    const canvas = mainCanvasRef.current;
    if (canvas) {
      if (canvas.width !== baseState.width || canvas.height !== baseState.height) {
        canvas.width = baseState.width;
        canvas.height = baseState.height;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const copy = new Uint8ClampedArray(renderedRgba);
        ctx.putImageData(new ImageData(copy, baseState.width, baseState.height), 0, 0);
      }
    }

    // Draw live RGB Histogram
    const hCanvas = histCanvasRef.current;
    if (hCanvas) {
      const ctx = hCanvas.getContext('2d');
      if (ctx) {
        const hw = hCanvas.width;
        const hh = hCanvas.height;
        ctx.clearRect(0, 0, hw, hh);
        const hist = computeHistogram(renderedRgba);
        const maxV = Math.max(1, hist.maxCount);
        const drawChannel = (bins: Uint32Array, fill: string, stroke: string) => {
          ctx.beginPath();
          ctx.moveTo(0, hh);
          for (let i = 0; i < 256; i++) {
            const x = (i / 255) * hw;
            const y = hh - Math.min(1, bins[i] / maxV) * (hh - 6);
            ctx.lineTo(x, y);
          }
          ctx.lineTo(hw, hh);
          ctx.closePath();
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 1;
          ctx.stroke();
        };
        ctx.globalCompositeOperation = 'screen';
        drawChannel(hist.r, 'rgba(239, 68, 68, 0.35)', 'rgba(248, 113, 113, 0.85)');
        drawChannel(hist.g, 'rgba(34, 197, 94, 0.35)', 'rgba(74, 222, 128, 0.85)');
        drawChannel(hist.b, 'rgba(59, 130, 246, 0.38)', 'rgba(96, 165, 250, 0.9)');
        ctx.globalCompositeOperation = 'source-over';
      }
    }
  }, [baseState, renderedRgba, inspectorTab]);

  // Draw selection mask & crop box on overlay canvas
  const redrawOverlay = useCallback(
    (tempShape?: {
      type: 'rect' | 'ellipse' | 'lasso';
      x0: number;
      y0: number;
      x1: number;
      y1: number;
      pts?: { x: number; y: number }[];
    }) => {
      const overlay = overlayCanvasRef.current;
      if (!overlay || !baseState) return;
      if (overlay.width !== baseState.width || overlay.height !== baseState.height) {
        overlay.width = baseState.width;
        overlay.height = baseState.height;
      }
      const ctx = overlay.getContext('2d')!;
      ctx.clearRect(0, 0, overlay.width, overlay.height);

      // 1. Existing selection mask tint
      const activeMask = dragRef.current.maskDraft || selectionMask;
      if (activeMask && activeMask.length === baseState.width * baseState.height) {
        const imgData = ctx.createImageData(baseState.width, baseState.height);
        const d = imgData.data;
        const w = baseState.width;
        const h = baseState.height;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const p = y * w + x;
            const v = activeMask[p];
            if (v > 8) {
              const idx = p * 4;
              // Detect outline pixel for crisp bright cyan border
              const isEdge =
                x === 0 ||
                y === 0 ||
                x === w - 1 ||
                y === h - 1 ||
                activeMask[p - 1] <= 8 ||
                activeMask[p + 1] <= 8 ||
                activeMask[p - w] <= 8 ||
                activeMask[p + w] <= 8;
              if (isEdge) {
                const dash = ((x + y) >> 3) & 1;
                d[idx] = dash ? 255 : 56;
                d[idx + 1] = dash ? 255 : 189;
                d[idx + 2] = 255;
                d[idx + 3] = 240;
              } else {
                d[idx] = 56;
                d[idx + 1] = 189;
                d[idx + 2] = 248;
                d[idx + 3] = Math.round((v / 255) * 78);
              }
            }
          }
        }
        ctx.putImageData(imgData, 0, 0);
      }

      // 2. Live rubberband shape while dragging
      if (tempShape) {
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
        ctx.lineWidth = Math.max(1.5, 2 / Math.max(0.25, zoom));
        ctx.setLineDash([6 / Math.max(0.25, zoom), 4 / Math.max(0.25, zoom)]);
        if (tempShape.type === 'rect') {
          const rx = Math.min(tempShape.x0, tempShape.x1);
          const ry = Math.min(tempShape.y0, tempShape.y1);
          const rw = Math.abs(tempShape.x1 - tempShape.x0);
          const rh = Math.abs(tempShape.y1 - tempShape.y0);
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeRect(rx, ry, rw, rh);
        } else if (tempShape.type === 'ellipse') {
          const cx = (tempShape.x0 + tempShape.x1) * 0.5;
          const cy = (tempShape.y0 + tempShape.y1) * 0.5;
          const rx = Math.abs(tempShape.x1 - tempShape.x0) * 0.5;
          const ry = Math.abs(tempShape.y1 - tempShape.y0) * 0.5;
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (tempShape.type === 'lasso' && tempShape.pts && tempShape.pts.length > 1) {
          ctx.beginPath();
          ctx.moveTo(tempShape.pts[0].x, tempShape.pts[0].y);
          for (let i = 1; i < tempShape.pts.length; i++) {
            ctx.lineTo(tempShape.pts[i].x, tempShape.pts[i].y);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // 3. Crop box with rule-of-thirds overlay
      if (tool === 'crop' && cropRect) {
        const cx = cropRect.x * baseState.width;
        const cy = cropRect.y * baseState.height;
        const cw = cropRect.w * baseState.width;
        const ch = cropRect.h * baseState.height;

        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
        ctx.fillRect(0, 0, baseState.width, baseState.height);
        ctx.clearRect(cx, cy, cw, ch);

        const lw = Math.max(1.5, 2 / Math.max(0.25, zoom));
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = lw;
        ctx.strokeRect(cx, cy, cw, ch);

        // Rule of thirds
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = lw * 0.6;
        for (let i = 1; i <= 2; i++) {
          ctx.beginPath();
          ctx.moveTo(cx + (cw * i) / 3, cy);
          ctx.lineTo(cx + (cw * i) / 3, cy + ch);
          ctx.moveTo(cx, cy + (ch * i) / 3);
          ctx.lineTo(cx + cw, cy + (ch * i) / 3);
          ctx.stroke();
        }
        ctx.restore();
      }
    },
    [baseState, selectionMask, tool, cropRect, zoom]
  );

  useEffect(() => {
    redrawOverlay();
  }, [redrawOverlay]);

  // Commit helper: pushes current baseState to undoStack and replaces baseState
  const commitPixelState = useCallback(
    (nextRgba: Uint8ClampedArray, width: number, height: number, label: string, resetAdj = false) => {
      if (!baseState) return;
      setUndoStack((prev) => [...prev.slice(-29), baseState]);
      setRedoStack([]);
      setBaseState({ rgba: nextRgba, width, height, label });
      setResizeW(width);
      setResizeH(height);
      if (resetAdj) {
        setAdj(DEFAULT_ADJUSTMENTS);
        setActivePreset('original');
      }
      if (width !== baseState.width || height !== baseState.height) {
        setSelectionMask(null);
        setCropRect(null);
      }
    },
    [baseState]
  );

  /** Bake current non-destructive color/light adjustments into base pixels before running destructive region/transform ops */
  const getBakedCurrent = useCallback((): { rgba: Uint8ClampedArray; width: number; height: number } | null => {
    if (!baseState) return null;
    if (isAdjustmentsNeutral(adj)) {
      return { rgba: new Uint8ClampedArray(baseState.rgba), width: baseState.width, height: baseState.height };
    }
    const maskToUse = restrictColorToSelection && effectiveMask ? effectiveMask : null;
    const baked = applyAdjustments(baseState.rgba, baseState.width, baseState.height, adj, maskToUse);
    return { rgba: baked, width: baseState.width, height: baseState.height };
  }, [baseState, adj, restrictColorToSelection, effectiveMask]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0 || !baseState) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, baseState]);
    setUndoStack((u) => u.slice(0, -1));
    setBaseState(prev);
    setResizeW(prev.width);
    setResizeH(prev.height);
    setSelectionMask(null);
    setCropRect(null);
    showToast(lang === 'vi' ? `Đã hoàn tác về: ${prev.label}` : `Undid to: ${prev.label}`);
  }, [undoStack, baseState, lang, showToast]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0 || !baseState) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, baseState]);
    setRedoStack((r) => r.slice(0, -1));
    setBaseState(next);
    setResizeW(next.width);
    setResizeH(next.height);
    setSelectionMask(null);
    setCropRect(null);
    showToast(lang === 'vi' ? `Đã làm lại: ${next.label}` : `Redid: ${next.label}`);
  }, [redoStack, baseState, lang, showToast]);

  // Keyboard shortcuts (Ctrl+Z, Ctrl+Y, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'Escape') {
        setSelectionMask(null);
        setCropRect(null);
      } else if (e.key === '\\') {
        setShowOriginalHold(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === '\\') setShowOriginalHold(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleUndo, handleRedo]);

  // Convert client pointer to image coordinates
  const clientToImage = (clientX: number, clientY: number): { x: number; y: number } => {
    const overlay = overlayCanvasRef.current;
    if (!overlay || !baseState) return { x: 0, y: 0 };
    const rect = overlay.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * baseState.width;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * baseState.height;
    return {
      x: Math.max(0, Math.min(baseState.width, x)),
      y: Math.max(0, Math.min(baseState.height, y)),
    };
  };

  const paintBrushDot = (mask: Uint8Array, w: number, h: number, cx: number, cy: number, radius: number) => {
    const r = Math.max(2, Math.round(radius));
    const r2 = r * r;
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(h - 1, Math.ceil(cy + r));
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(w - 1, Math.ceil(cx + r));
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= r2) {
          mask[y * w + x] = 255;
        }
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!baseState) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = clientToImage(e.clientX, e.clientY);

    if (tool === 'pan' || e.button === 1) {
      dragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        curX: e.clientX,
        curY: e.clientY,
        panStartX: pan.x,
        panStartY: pan.y,
        lassoPts: [],
        maskDraft: null,
      };
      return;
    }

    if (tool === 'brush') {
      const draft =
        selectionMask && selectionMask.length === baseState.width * baseState.height
          ? new Uint8Array(selectionMask)
          : new Uint8Array(baseState.width * baseState.height);
      paintBrushDot(draft, baseState.width, baseState.height, pt.x, pt.y, selectionBrushSize * 0.5);
      dragRef.current = {
        active: true,
        startX: pt.x,
        startY: pt.y,
        curX: pt.x,
        curY: pt.y,
        panStartX: 0,
        panStartY: 0,
        lassoPts: [],
        maskDraft: draft,
      };
      redrawOverlay();
      return;
    }

    dragRef.current = {
      active: true,
      startX: pt.x,
      startY: pt.y,
      curX: pt.x,
      curY: pt.y,
      panStartX: 0,
      panStartY: 0,
      lassoPts: tool === 'lasso' ? [pt] : [],
      maskDraft: null,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active || !baseState) return;

    if (tool === 'pan') {
      setPan({
        x: dragRef.current.panStartX + (e.clientX - dragRef.current.startX),
        y: dragRef.current.panStartY + (e.clientY - dragRef.current.startY),
      });
      return;
    }

    const pt = clientToImage(e.clientX, e.clientY);
    if (tool === 'brush' && dragRef.current.maskDraft) {
      // Interpolate brush line between prev and cur
      const dist = Math.hypot(pt.x - dragRef.current.curX, pt.y - dragRef.current.curY);
      const steps = Math.max(1, Math.ceil(dist / Math.max(2, selectionBrushSize * 0.18)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const ix = dragRef.current.curX + (pt.x - dragRef.current.curX) * t;
        const iy = dragRef.current.curY + (pt.y - dragRef.current.curY) * t;
        paintBrushDot(dragRef.current.maskDraft, baseState.width, baseState.height, ix, iy, selectionBrushSize * 0.5);
      }
      dragRef.current.curX = pt.x;
      dragRef.current.curY = pt.y;
      redrawOverlay();
      return;
    }

    dragRef.current.curX = pt.x;
    dragRef.current.curY = pt.y;

    if (tool === 'crop') {
      let x0 = dragRef.current.startX;
      let y0 = dragRef.current.startY;
      let x1 = pt.x;
      let y1 = pt.y;
      if (cropAspect) {
        const dx = x1 - x0;
        const signY = y1 >= y0 ? 1 : -1;
        const targetH = Math.abs(dx) / cropAspect;
        y1 = Math.max(0, Math.min(baseState.height, y0 + signY * targetH));
      }
      const rx = Math.min(x0, x1) / baseState.width;
      const ry = Math.min(y0, y1) / baseState.height;
      const rw = Math.abs(x1 - x0) / baseState.width;
      const rh = Math.abs(y1 - y0) / baseState.height;
      if (rw > 0.01 && rh > 0.01) {
        setCropRect({ x: rx, y: ry, w: rw, h: rh });
      }
      return;
    }

    if (tool === 'rect' || tool === 'ellipse') {
      redrawOverlay({
        type: tool,
        x0: dragRef.current.startX,
        y0: dragRef.current.startY,
        x1: pt.x,
        y1: pt.y,
      });
    } else if (tool === 'lasso') {
      const pts = dragRef.current.lassoPts;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 3) {
        pts.push(pt);
      }
      redrawOverlay({
        type: 'lasso',
        x0: 0,
        y0: 0,
        x1: 0,
        y1: 0,
        pts,
      });
    }
  };

  const handlePointerUp = () => {
    if (!dragRef.current.active || !baseState) return;
    dragRef.current.active = false;

    if (tool === 'pan' || tool === 'crop') return;

    if (tool === 'brush' && dragRef.current.maskDraft) {
      setSelectionMask(dragRef.current.maskDraft);
      dragRef.current.maskDraft = null;
      return;
    }

    // Rasterize rect / ellipse / lasso into Uint8Array mask
    const w = baseState.width;
    const h = baseState.height;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d')!;
    ctx.fillStyle = '#ffffff';

    if (tool === 'rect') {
      const rx = Math.min(dragRef.current.startX, dragRef.current.curX);
      const ry = Math.min(dragRef.current.startY, dragRef.current.curY);
      const rw = Math.abs(dragRef.current.curX - dragRef.current.startX);
      const rh = Math.abs(dragRef.current.curY - dragRef.current.startY);
      if (rw < 4 || rh < 4) return;
      ctx.fillRect(rx, ry, rw, rh);
    } else if (tool === 'ellipse') {
      const cx = (dragRef.current.startX + dragRef.current.curX) * 0.5;
      const cy = (dragRef.current.startY + dragRef.current.curY) * 0.5;
      const rx = Math.abs(dragRef.current.curX - dragRef.current.startX) * 0.5;
      const ry = Math.abs(dragRef.current.curY - dragRef.current.startY) * 0.5;
      if (rx < 3 || ry < 3) return;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (tool === 'lasso') {
      const pts = dragRef.current.lassoPts;
      if (pts.length < 3) return;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.fill();
    }

    const imgData = ctx.getImageData(0, 0, w, h).data;
    const nextMask = new Uint8Array(w * h);
    for (let p = 0; p < w * h; p++) {
      nextMask[p] = imgData[p * 4 + 3];
    }
    setSelectionMask(nextMask);
    setInspectorTab('select');
  };

  // --- Regional Actions (Blur, Mosaic, AI Erase, Fast Patch, Cut Transparent) ---
  const handleRegionBlur = () => {
    const cur = getBakedCurrent();
    if (!cur || !effectiveMask) return;
    const out = applyRegionBlur(cur.rgba, cur.width, cur.height, effectiveMask, regionBlurRadius);
    commitPixelState(out, cur.width, cur.height, `Làm mờ vùng chọn (${regionBlurRadius}px)`, true);
    showToast(`Đã làm mờ vùng chọn (${regionBlurRadius}px) — bấm Ctrl+Z để hoàn tác.`);
  };

  const handleRegionMosaic = () => {
    const cur = getBakedCurrent();
    if (!cur || !effectiveMask) return;
    const out = applyRegionMosaic(cur.rgba, cur.width, cur.height, effectiveMask, mosaicBlockSize);
    commitPixelState(out, cur.width, cur.height, `Che mờ Mosaic (${mosaicBlockSize}px)`, true);
    showToast('Đã che mờ dạng Mosaic vùng chọn!');
  };

  const handleRegionCutTransparent = () => {
    const cur = getBakedCurrent();
    if (!cur || !effectiveMask) return;
    const out = applyRegionTransparentErase(cur.rgba, effectiveMask);
    commitPixelState(out, cur.width, cur.height, 'Xóa vùng chọn thành trong suốt', true);
    setSelectionMask(null);
    showToast('Đã xóa vùng chọn thành nền trong suốt (PNG alpha).');
  };

  const handleRegionFastPatch = () => {
    const cur = getBakedCurrent();
    if (!cur || !effectiveMask) return;
    const out = applyRegionFastPatchFill(cur.rgba, cur.width, cur.height, effectiveMask);
    commitPixelState(out, cur.width, cur.height, 'Vá xóa nhanh vùng chọn', true);
    setSelectionMask(null);
    showToast('Đã vá xóa nhanh vùng chọn! Với nền phức tạp hãy dùng "Xóa vật thể AI (LaMa)".');
  };

  const handleRegionAiErase = async () => {
    const cur = getBakedCurrent();
    if (!cur || !selectionMask) return;
    if (!(await chargeStudioTokens('photo_studio_ai_erase'))) return;
    setIsAiBusy(true);
    setAiProgress(5);
    try {
      // Binary mask (0 or 1) for LaMa Neural Inpainting
      const binMask = new Uint8Array(selectionMask.length);
      for (let i = 0; i < selectionMask.length; i++) {
        binMask[i] = selectionMask[i] > 32 ? 1 : 0;
      }
      const res = await runNeuralBackgroundInpaint(
        cur.rgba,
        binMask,
        cur.width,
        cur.height,
        'lama',
        (pct, msg) => {
          setAiProgress(pct);
          setToast(msg);
        }
      );
      commitPixelState(
        res.rgba,
        cur.width,
        cur.height,
        `Xóa vật thể AI (${res.modelName})`,
        true
      );
      setSelectionMask(null);
      showToast(
        `Đã xóa vật thể & vá nền sạch bằng ${res.modelName} (${(res.durationMs / 1000).toFixed(1)}s)!`,
        4500
      );
    } catch (err) {
      showToast(
        `Lỗi AI LaMa: ${err instanceof Error ? err.message : String(err)} — hãy thử nút "Vá nhanh (0.1s)".`,
        5000
      );
    } finally {
      setIsAiBusy(false);
      setAiProgress(0);
    }
  };

  /** AI Face & Hair Restoration inside Photo Studio (auto-detects faces OR restores inside active selection box!) */
  const handleAiFaceRestore = async (useSelectionBox = false) => {
    const cur = getBakedCurrent();
    if (!cur) return;
    if (!(await chargeStudioTokens('photo_studio_face_restore'))) return;
    setIsAiBusy(true);
    setAiProgress(4);
    try {
      let manualBox: { x: number; y: number; w: number; h: number } | null = null;
      if (useSelectionBox && selectionMask && selectionMask.length === cur.width * cur.height) {
        let minX = cur.width, minY = cur.height, maxX = -1, maxY = -1;
        for (let y = 0; y < cur.height; y++) {
          for (let x = 0; x < cur.width; x++) {
            if (selectionMask[y * cur.width + x] > 32) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX > minX + 12 && maxY > minY + 12) {
          manualBox = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        }
      }

      const res = await runAiFaceRestoration(cur.rgba, cur.width, cur.height, {
        model: faceModel,
        strength: faceStrength / 100,
        hairEyeClarity: 0.28,
        manualBox,
        onProgress: (pct, msg) => {
          setAiProgress(pct);
          setToast(msg);
        },
      });
      commitPixelState(
        res.rgba,
        cur.width,
        cur.height,
        `Làm nét ${res.facesRestored} khuôn mặt & tóc (${res.modelName})`,
        true
      );
      if (useSelectionBox) setSelectionMask(null);
      showToast(
        `Đã khôi phục chi tiết mặt, mắt & tóc cho ${res.facesRestored} khuôn mặt (${res.device.toUpperCase()}, ${(res.durationMs / 1000).toFixed(1)}s)!`,
        4500
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 5500);
    } finally {
      setIsAiBusy(false);
      setAiProgress(0);
    }
  };

  // --- Geometry Transforms ---
  const handleApplyCrop = () => {
    const cur = getBakedCurrent();
    if (!cur || !cropRect) return;
    const res = cropRgba(
      cur.rgba,
      cur.width,
      cur.height,
      cropRect.x * cur.width,
      cropRect.y * cur.height,
      cropRect.w * cur.width,
      cropRect.h * cur.height
    );
    commitPixelState(res.rgba, res.width, res.height, `Cắt ảnh (${res.width}×${res.height})`, true);
    setCropRect(null);
    setTool('pan');
    requestAnimationFrame(() => fitViewport(res.width, res.height));
    showToast(`Đã cắt ảnh còn ${res.width}×${res.height} px!`);
  };

  const handleRotate = (cw: boolean) => {
    const cur = getBakedCurrent();
    if (!cur) return;
    const res = rotate90Rgba(cur.rgba, cur.width, cur.height, cw);
    commitPixelState(res.rgba, res.width, res.height, cw ? 'Xoay phải 90°' : 'Xoay trái 90°', true);
    requestAnimationFrame(() => fitViewport(res.width, res.height));
  };

  const handleFlip = (horiz: boolean) => {
    const cur = getBakedCurrent();
    if (!cur) return;
    const out = flipRgba(cur.rgba, cur.width, cur.height, horiz);
    commitPixelState(out, cur.width, cur.height, horiz ? 'Lật ngang' : 'Lật dọc', true);
  };

  const handleApplyStraighten = () => {
    const cur = getBakedCurrent();
    if (!cur || Math.abs(straightenAngle) < 0.1) return;
    const out = straightenRgba(cur.rgba, cur.width, cur.height, straightenAngle);
    commitPixelState(out, cur.width, cur.height, `Căn thẳng ${straightenAngle}°`, true);
    setStraightenAngle(0);
    showToast(`Đã xoay căn thẳng ${straightenAngle}°!`);
  };

  const handleApplyResize = () => {
    const cur = getBakedCurrent();
    if (!cur || resizeW < 1 || resizeH < 1) return;
    const res = resizeRgba(cur.rgba, cur.width, cur.height, resizeW, resizeH);
    commitPixelState(res.rgba, res.width, res.height, `Đổi cỡ ${res.width}×${res.height}`, true);
    requestAnimationFrame(() => fitViewport(res.width, res.height));
    showToast(`Đã đổi kích thước ảnh thành ${res.width}×${res.height} px!`);
  };

  const handleBakeAdjustments = () => {
    const cur = getBakedCurrent();
    if (!cur || isAdjustmentsNeutral(adj)) return;
    commitPixelState(cur.rgba, cur.width, cur.height, 'Áp dụng chỉnh màu & ánh sáng', true);
    showToast('Đã lưu lớp chỉnh màu vào ảnh (có thể tiếp tục chỉnh hoặc Hoàn tác Ctrl+Z).');
  };

  const handleAutoEnhance = () => {
    if (!baseState) return;
    const suggested = computeAutoEnhance(baseState.rgba);
    setAdj({ ...DEFAULT_ADJUSTMENTS, ...suggested });
    setActivePreset('auto');
    showToast('Đã tự động cân bằng ánh sáng, độ tương phản & nhiệt độ màu!');
  };

  // --- Export / Copy / Apply Back to VectorForge ---
  const buildCurrentOutput = useCallback((): {
    canvas: HTMLCanvasElement;
    dataUrl: string;
    width: number;
    height: number;
  } | null => {
    const cur = getBakedCurrent();
    if (!cur) return null;
    const canvas = rgbaToCanvas(cur.rgba, cur.width, cur.height);
    return {
      canvas,
      dataUrl: canvas.toDataURL('image/png'),
      width: cur.width,
      height: cur.height,
    };
  }, [getBakedCurrent]);

  const handleCopyPng = async () => {
    const out = buildCurrentOutput();
    if (!out) return;
    const blob = await new Promise<Blob | null>((res) => out.canvas.toBlob(res, 'image/png'));
    if (!blob) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('Đã copy ảnh PNG vào bộ nhớ đệm (Ctrl+V để dán)!');
    } catch {
      showToast('Trình duyệt chặn Clipboard — hãy dùng nút Tải ảnh ngay bên cạnh.');
    }
  };

  const handleDownload = async () => {
    const out = buildCurrentOutput();
    if (!out) return;
    if (!(await chargeStudioTokens('photo_studio_apply'))) return;
    const mime =
      exportFmt === 'jpeg' ? 'image/jpeg' : exportFmt === 'webp' ? 'image/webp' : 'image/png';
    const blob = await new Promise<Blob | null>((res) =>
      out.canvas.toBlob(res, mime, exportQuality / 100)
    );
    if (!blob) return;
    const stem = fileName.replace(/\.[^.]+$/, '');
    downloadBlob(blob, `${stem}-edited.${exportFmt === 'jpeg' ? 'jpg' : exportFmt}`);
    showToast(`Đã tải xuống ${stem}-edited.${exportFmt === 'jpeg' ? 'jpg' : exportFmt}!`);
  };

  const handleApplyBack = async () => {
    const out = buildCurrentOutput();
    if (!out) return;
    if (!(await chargeStudioTokens('photo_studio_apply'))) return;
    if (standaloneMode) {
      const sid = sessionId || 'latest';
      await saveStudioSession({
        id: `${sid}-result`,
        name: fileName,
        dataUrl: out.dataUrl,
        width: out.width,
        height: out.height,
        updatedAt: Date.now(),
      });
      broadcastStudioApply(`${sid}-result`, fileName);
      showToast('Đã gửi ảnh sau chỉnh sửa về tab VectorForge chính!', 4000);
    } else if (onApplyToVectorForge) {
      onApplyToVectorForge({
        name: fileName,
        dataUrl: out.dataUrl,
        width: out.width,
        height: out.height,
      });
    }
  };

  const handleOpenLocalFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        loadIntoStudio(reader.result, file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const hasSelection = Boolean(selectionMask);
  const hasAdjChanges = !isAdjustmentsNeutral(adj);

  const cursorStyle =
    tool === 'pan' ? 'grab' : tool === 'brush' ? 'cell' : 'crosshair';

  return (
    <div className="pe-shell">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.bmp"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleOpenLocalFile(f);
          e.target.value = '';
        }}
      />

      {/* Top Studio Bar */}
      <header className="pe-topbar">
        <div className="pe-group">
          {!standaloneMode && onClose && (
            <button type="button" className="pe-btn pe-btn-sm" onClick={onClose}>
              <ArrowLeft size={14} />
              Quay lại
            </button>
          )}
          <div className="pe-brand">
            <div className="pe-brand-icon">
              <Sliders size={15} />
            </div>
            <span>Photo Studio</span>
          </div>
          {baseState && (
            <span className="pe-pill">
              <strong>{fileName}</strong>
              <span>
                {baseState.width}×{baseState.height}
              </span>
            </span>
          )}
          <button
            type="button"
            className="pe-btn pe-btn-sm"
            onClick={() => fileInputRef.current?.click()}
            title="Mở ảnh khác từ máy tính"
          >
            <FolderOpen size={13} />
            Mở ảnh
          </button>
        </div>

        {/* Center Undo / Redo / Compare / Zoom */}
        <div className="pe-group">
          <button
            type="button"
            className="pe-btn pe-btn-sm"
            disabled={undoStack.length === 0 || isAiBusy}
            onClick={handleUndo}
            title="Hoàn tác (Ctrl+Z)"
          >
            <Undo2 size={13} />
            Hoàn tác {undoStack.length > 0 ? `(${undoStack.length})` : ''}
          </button>
          <button
            type="button"
            className="pe-btn pe-btn-sm"
            disabled={redoStack.length === 0 || isAiBusy}
            onClick={handleRedo}
            title="Làm lại (Ctrl+Y)"
          >
            <Redo2 size={13} />
          </button>
          <button
            type="button"
            className={`pe-btn pe-btn-sm ${showOriginalHold ? 'pe-btn-active' : ''}`}
            disabled={!baseState}
            onClick={() => setShowOriginalHold((s) => !s)}
            title="So sánh ảnh trước & sau khi chỉnh màu (phím \)"
          >
            <Eye size={13} />
            {showOriginalHold ? 'Đang xem Gốc' : 'So sánh Gốc'}
          </button>
          <button
            type="button"
            className="pe-btn pe-btn-sm"
            disabled={!baseState}
            onClick={() => setZoom((z) => Math.max(0.1, z * 0.85))}
          >
            <ZoomOut size={13} />
          </button>
          <button
            type="button"
            className="pe-btn pe-btn-sm"
            disabled={!baseState}
            onClick={() => baseState && fitViewport(baseState.width, baseState.height)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="pe-btn pe-btn-sm"
            disabled={!baseState}
            onClick={() => setZoom((z) => Math.min(6, z * 1.18))}
          >
            <ZoomIn size={13} />
          </button>
        </div>

        {/* Right Actions */}
        <div className="pe-group">
          {!standaloneMode && onPopOutNewTab && baseState && (
            <button
              type="button"
              className="pe-btn pe-btn-sm"
              onClick={() => {
                const out = buildCurrentOutput();
                if (out) {
                  onPopOutNewTab({
                    name: fileName,
                    dataUrl: out.dataUrl,
                    width: out.width,
                    height: out.height,
                  });
                }
              }}
              title="Mở Photo Studio ra 1 tab trình duyệt hoàn toàn riêng biệt (đồng bộ 2 chiều với VectorForge)"
            >
              <ExternalLink size={13} />
              Tab mới
            </button>
          )}
          <button
            type="button"
            className="pe-btn pe-btn-sm"
            disabled={!baseState}
            onClick={handleCopyPng}
          >
            <Copy size={13} />
            Copy
          </button>
          <button
            type="button"
            className="pe-btn pe-btn-sm"
            disabled={!baseState}
            onClick={handleDownload}
          >
            <Download size={13} />
            Tải
          </button>
          <button
            type="button"
            className="pe-btn pe-btn-sm pe-btn-success"
            disabled={!baseState || isAiBusy}
            onClick={handleApplyBack}
          >
            <Check size={14} />
            {standaloneMode ? 'Gửi về VectorForge' : 'Áp dụng về app'}
          </button>
        </div>
      </header>

      {/* Main Studio Body */}
      <div className="pe-body">
        {/* Left Tool Dock */}
        <aside className="pe-tooldock">
          <button
            type="button"
            className={`pe-tool-btn ${tool === 'pan' ? 'active' : ''}`}
            onClick={() => setTool('pan')}
            title="Di chuyển khung nhìn (Pan)"
          >
            <Move size={17} />
            <span>Xem</span>
          </button>
          <div className="pe-tool-sep" />
          <button
            type="button"
            className={`pe-tool-btn ${tool === 'rect' ? 'active' : ''}`}
            onClick={() => {
              setTool('rect');
              setInspectorTab('select');
            }}
            title="Khoanh vùng Hình chữ nhật (để Blur / Mosaic / Xóa)"
          >
            <Square size={17} />
            <span>Vuông</span>
          </button>
          <button
            type="button"
            className={`pe-tool-btn ${tool === 'ellipse' ? 'active' : ''}`}
            onClick={() => {
              setTool('ellipse');
              setInspectorTab('select');
            }}
            title="Khoanh vùng Elip / Tròn"
          >
            <Circle size={17} />
            <span>Tròn</span>
          </button>
          <button
            type="button"
            className={`pe-tool-btn ${tool === 'lasso' ? 'active' : ''}`}
            onClick={() => {
              setTool('lasso');
              setInspectorTab('select');
            }}
            title="Khoanh vùng tự do (Lasso)"
          >
            <Lasso size={17} />
            <span>Tự do</span>
          </button>
          <button
            type="button"
            className={`pe-tool-btn ${tool === 'brush' ? 'active' : ''}`}
            onClick={() => {
              setTool('brush');
              setInspectorTab('select');
            }}
            title="Cọ tô vùng chọn (Brush Select)"
          >
            <Paintbrush size={17} />
            <span>Cọ chọn</span>
          </button>
          <div className="pe-tool-sep" />
          <button
            type="button"
            className={`pe-tool-btn ${tool === 'crop' ? 'active' : ''}`}
            onClick={() => {
              setTool('crop');
              setInspectorTab('transform');
              if (!cropRect) setCropRect({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
            }}
            title="Cắt ảnh (Crop)"
          >
            <Crop size={17} />
            <span>Cắt</span>
          </button>
        </aside>

        {/* Center Interactive Canvas Stage */}
        <main
          ref={stageRef}
          className="pe-stage"
          onWheel={(e) => {
            if (!baseState) return;
            e.preventDefault();
            const factor = e.deltaY < 0 ? 1.12 : 0.89;
            setZoom((z) => Math.max(0.1, Math.min(8, z * factor)));
          }}
        >
          {toast && (
            <div className="pe-status-toast">
              {isAiBusy && <Loader2 size={13} className="spin" />}
              <span>{toast}</span>
            </div>
          )}

          {!baseState ? (
            <div className="pe-empty">
              <Sliders size={38} opacity={0.45} />
              <div style={{ fontSize: 15, fontWeight: 600, color: '#e2e8f0' }}>
                VectorForge Photo Studio
              </div>
              <div style={{ maxWidth: 360, lineHeight: 1.5 }}>
                Chỉnh màu, cân bằng ánh sáng, độ bão hòa, tăng giảm RGB, sắc nét, khoanh vùng Blur / Mosaic và Xóa vật thể AI (LaMa).
              </div>
              <button
                type="button"
                className="pe-btn pe-btn-primary"
                onClick={() => fileInputRef.current?.click()}
              >
                <FolderOpen size={14} />
                Chọn ảnh để chỉnh sửa
              </button>
            </div>
          ) : (
            <div
              className="pe-canvas-wrap"
              style={{
                width: Math.round(baseState.width * zoom),
                height: Math.round(baseState.height * zoom),
                transform: `translate(${pan.x}px, ${pan.y}px)`,
              }}
            >
              <canvas
                ref={mainCanvasRef}
                className="pe-canvas-main"
                style={{ width: '100%', height: '100%' }}
              />
              <canvas
                ref={overlayCanvasRef}
                className="pe-canvas-overlay"
                style={{ cursor: cursorStyle }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
              />
            </div>
          )}

          {/* Contextual Floating Action Bar when Selection or Crop is active */}
          {hasSelection && tool !== 'crop' && (
            <div className="pe-floating-bar">
              <button
                type="button"
                className="pe-btn pe-btn-sm pe-btn-primary"
                disabled={isAiBusy}
                onClick={handleRegionBlur}
              >
                <Droplets size={13} />
                Blur vùng chọn
              </button>
              <button
                type="button"
                className="pe-btn pe-btn-sm"
                disabled={isAiBusy}
                onClick={handleRegionMosaic}
              >
                <Grid3X3 size={13} />
                Mosaic
              </button>
              <button
                type="button"
                className="pe-btn pe-btn-sm pe-btn-success"
                disabled={isAiBusy}
                onClick={handleRegionAiErase}
                title="Dùng mạng Neural LaMa AI xóa vật thể & khôi phục nền tự nhiên (100% miễn phí)"
              >
                {isAiBusy ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                Xóa vật thể AI
              </button>
              <button
                type="button"
                className="pe-btn pe-btn-sm"
                style={{
                  background: 'rgba(236, 72, 153, 0.22)',
                  borderColor: 'rgba(244, 114, 182, 0.5)',
                  color: '#fbcfe8',
                }}
                disabled={isAiBusy}
                onClick={() => handleAiFaceRestore(true)}
                title="Làm rõ nét khuôn mặt, mắt, mũi, môi & sợi tóc riêng cho vùng vừa khoanh (GFPGAN / GPEN AI)"
              >
                <ScanFace size={13} />
                Nét mặt AI
              </button>
              <button
                type="button"
                className="pe-btn pe-btn-sm"
                disabled={isAiBusy}
                onClick={handleRegionFastPatch}
              >
                <Wand2 size={13} />
                Vá nhanh
              </button>
              <button
                type="button"
                className="pe-btn pe-btn-sm pe-btn-danger"
                disabled={isAiBusy}
                onClick={handleRegionCutTransparent}
              >
                <Eraser size={13} />
                Xóa trong suốt
              </button>
              <button
                type="button"
                className="pe-btn pe-btn-sm"
                onClick={() => selectionMask && setSelectionMask(invertMask(selectionMask))}
                title="Đảo ngược vùng chọn (chọn nền ngoài)"
              >
                Đảo chọn
              </button>
              <button
                type="button"
                className="pe-btn pe-btn-sm"
                onClick={() => setSelectionMask(null)}
                title="Bỏ vùng chọn (Esc)"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {tool === 'crop' && cropRect && (
            <div className="pe-floating-bar">
              <span style={{ fontSize: 11.5, color: '#94a3b8' }}>
                Khung cắt: {Math.round(cropRect.w * (baseState?.width || 0))}×
                {Math.round(cropRect.h * (baseState?.height || 0))} px
              </span>
              <button type="button" className="pe-btn pe-btn-sm pe-btn-success" onClick={handleApplyCrop}>
                <Check size={13} />
                Áp dụng cắt ảnh
              </button>
              <button
                type="button"
                className="pe-btn pe-btn-sm"
                onClick={() => {
                  setCropRect(null);
                  setTool('pan');
                }}
              >
                Hủy
              </button>
            </div>
          )}
        </main>

        {/* Right Inspector Sidebar */}
        <aside className="pe-sidebar">
          <nav className="pe-tabs">
            <button
              type="button"
              className={`pe-tab ${inspectorTab === 'adjust' ? 'active' : ''}`}
              onClick={() => setInspectorTab('adjust')}
            >
              <Sliders size={14} />
              <span>Màu & Sáng</span>
            </button>
            <button
              type="button"
              className={`pe-tab ${inspectorTab === 'presets' ? 'active' : ''}`}
              onClick={() => setInspectorTab('presets')}
            >
              <Palette size={14} />
              <span>Bộ lọc</span>
            </button>
            <button
              type="button"
              className={`pe-tab ${inspectorTab === 'select' ? 'active' : ''}`}
              onClick={() => setInspectorTab('select')}
            >
              <Scissors size={14} />
              <span>Vùng chọn</span>
            </button>
            <button
              type="button"
              className={`pe-tab ${inspectorTab === 'transform' ? 'active' : ''}`}
              onClick={() => setInspectorTab('transform')}
            >
              <Crop size={14} />
              <span>Cắt & Xuất</span>
            </button>
          </nav>

          <div className="pe-sidebar-scroll">
            {/* TAB 1: LIGHT, COLOR, RGB, DETAIL */}
            {inspectorTab === 'adjust' && (
              <>
                <div className="pe-card">
                  <div className="pe-card-title">
                    <span>Biểu đồ ánh sáng (RGB Histogram)</span>
                    <button
                      type="button"
                      className="pe-btn pe-btn-sm"
                      style={{ height: 22, fontSize: 10.5, padding: '0 7px' }}
                      disabled={!hasAdjChanges}
                      onClick={() => {
                        setAdj(DEFAULT_ADJUSTMENTS);
                        setActivePreset('original');
                      }}
                    >
                      Đặt lại
                    </button>
                  </div>
                  <canvas ref={histCanvasRef} width={300} height={76} className="pe-histogram" />
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="pe-btn pe-btn-sm pe-btn-primary"
                      style={{ flex: 1 }}
                      disabled={!baseState}
                      onClick={handleAutoEnhance}
                    >
                      <Sparkles size={13} />
                      Cân bằng tự động
                    </button>
                    <button
                      type="button"
                      className="pe-btn pe-btn-sm"
                      disabled={!hasAdjChanges}
                      onClick={handleBakeAdjustments}
                      title="Ghi cố định thông số màu hiện tại vào ảnh (vẫn Undo được)"
                    >
                      <Check size={13} />
                      Lưu lớp màu
                    </button>
                  </div>
                  {hasSelection && (
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        fontSize: 11.5,
                        color: '#7dd3fc',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={restrictColorToSelection}
                        onChange={(e) => setRestrictColorToSelection(e.target.checked)}
                      />
                      <span>Chỉ áp dụng chỉnh màu trong vùng đang khoanh</span>
                    </label>
                  )}
                </div>

                {/* AI Face & Hair Restoration Card right inside Photo Studio */}
                <div className="pe-card">
                  <div className="pe-card-title">
                    <span>Làm rõ nét Khuôn mặt & Tóc (AI)</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                    <button
                      type="button"
                      className={`pe-btn pe-btn-sm ${faceModel === 'gfpgan-1.4' ? 'pe-btn-active' : ''}`}
                      onClick={() => setFaceModel('gfpgan-1.4')}
                    >
                      GFPGAN v1.4
                    </button>
                    <button
                      type="button"
                      className={`pe-btn pe-btn-sm ${faceModel === 'gpen-256' ? 'pe-btn-active' : ''}`}
                      onClick={() => setFaceModel('gpen-256')}
                    >
                      GPEN-256 (Nhanh)
                    </button>
                  </div>
                  <div className="pe-slider-row">
                    <div className="pe-slider-head">
                      <span>Cường độ khôi phục mặt & tóc</span>
                      <span className="pe-slider-val">{faceStrength}%</span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={100}
                      value={faceStrength}
                      onChange={(e) => setFaceStrength(Number(e.target.value))}
                    />
                  </div>
                  <button
                    type="button"
                    className="pe-btn pe-btn-sm"
                    style={{
                      background: 'linear-gradient(135deg, rgba(236, 72, 153, 0.24), rgba(139, 92, 246, 0.25))',
                      borderColor: 'rgba(244, 114, 182, 0.5)',
                      color: '#fbcfe8',
                      fontWeight: 600,
                    }}
                    disabled={!baseState || isAiBusy}
                    onClick={() => handleAiFaceRestore(hasSelection)}
                  >
                    {isAiBusy ? <Loader2 size={13} className="spin" /> : <ScanFace size={14} />}
                    {hasSelection
                      ? 'Làm nét khuôn mặt trong vùng khoanh'
                      : 'Tự nhận diện & làm nét mặt + tóc AI'}
                  </button>
                  {isAiBusy && aiProgress > 0 && (
                    <div className="pe-progress-track">
                      <div className="pe-progress-fill" style={{ width: `${aiProgress}%` }} />
                    </div>
                  )}
                </div>

                {SLIDER_GROUPS.map((grp) => (
                  <div key={grp.titleEn} className="pe-card">
                    <div className="pe-card-title">
                      <span>{lang === 'vi' ? grp.titleVi : grp.titleEn}</span>
                    </div>
                    {grp.items.map((item) => {
                      const val = adj[item.key];
                      return (
                        <div key={item.key} className="pe-slider-row">
                          <div className="pe-slider-head">
                            <span>{lang === 'vi' ? item.labelVi : item.labelEn}</span>
                            <span
                              className="pe-slider-val"
                              title="Bấm đúp để đưa về 0"
                              onDoubleClick={() => setAdj((prev) => ({ ...prev, [item.key]: 0 }))}
                            >
                              {val > 0 ? `+${val}` : val}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={item.min}
                            max={item.max}
                            value={val}
                            onChange={(e) =>
                              setAdj((prev) => ({ ...prev, [item.key]: Number(e.target.value) }))
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                ))}
              </>
            )}

            {/* TAB 2: PRESETS / LUTS */}
            {inspectorTab === 'presets' && (
              <div className="pe-card">
                <div className="pe-card-title">
                  <span>Bộ lọc màu nhanh (1 chạm)</span>
                </div>
                <div className="pe-preset-grid">
                  {PHOTO_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`pe-preset-card ${activePreset === p.id ? 'active' : ''}`}
                      onClick={() => {
                        setActivePreset(p.id);
                        setAdj({ ...DEFAULT_ADJUSTMENTS, ...p.values });
                      }}
                    >
                      <span className="pe-preset-swatch" style={{ background: p.swatch }} />
                      <span>{lang === 'vi' ? p.labelVi : p.labelEn}</span>
                    </button>
                  ))}
                </div>
                <span style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.45 }}>
                  Chọn bộ lọc rồi chuyển sang tab <strong>Màu & Sáng</strong> để tinh chỉnh sâu thêm từng thanh trượt.
                </span>
              </div>
            )}

            {/* TAB 3: SELECTION, BLUR, MOSAIC & OBJECT ERASER */}
            {inspectorTab === 'select' && (
              <>
                <div className="pe-card">
                  <div className="pe-card-title">
                    <span>Công cụ khoanh vùng</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <button
                      type="button"
                      className={`pe-btn pe-btn-sm ${tool === 'rect' ? 'pe-btn-active' : ''}`}
                      onClick={() => setTool('rect')}
                    >
                      <Square size={13} />
                      Chữ nhật
                    </button>
                    <button
                      type="button"
                      className={`pe-btn pe-btn-sm ${tool === 'ellipse' ? 'pe-btn-active' : ''}`}
                      onClick={() => setTool('ellipse')}
                    >
                      <Circle size={13} />
                      Elip / Tròn
                    </button>
                    <button
                      type="button"
                      className={`pe-btn pe-btn-sm ${tool === 'lasso' ? 'pe-btn-active' : ''}`}
                      onClick={() => setTool('lasso')}
                    >
                      <Lasso size={13} />
                      Tự do (Lasso)
                    </button>
                    <button
                      type="button"
                      className={`pe-btn pe-btn-sm ${tool === 'brush' ? 'pe-btn-active' : ''}`}
                      onClick={() => setTool('brush')}
                    >
                      <Paintbrush size={13} />
                      Cọ tô vùng
                    </button>
                  </div>

                  {tool === 'brush' && (
                    <div className="pe-slider-row">
                      <div className="pe-slider-head">
                        <span>Cỡ cọ chọn vùng</span>
                        <span className="pe-slider-val">{selectionBrushSize} px</span>
                      </div>
                      <input
                        type="range"
                        min={8}
                        max={160}
                        value={selectionBrushSize}
                        onChange={(e) => setSelectionBrushSize(Number(e.target.value))}
                      />
                    </div>
                  )}

                  <div className="pe-slider-row">
                    <div className="pe-slider-head">
                      <span>Làm mềm biên vùng chọn (Feather)</span>
                      <span className="pe-slider-val">{selectionFeather} px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      value={selectionFeather}
                      onChange={(e) => setSelectionFeather(Number(e.target.value))}
                    />
                  </div>

                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="pe-btn pe-btn-sm"
                      style={{ flex: 1 }}
                      disabled={!hasSelection}
                      onClick={() => selectionMask && setSelectionMask(invertMask(selectionMask))}
                    >
                      Đảo vùng chọn
                    </button>
                    <button
                      type="button"
                      className="pe-btn pe-btn-sm"
                      style={{ flex: 1 }}
                      disabled={!hasSelection}
                      onClick={() => setSelectionMask(null)}
                    >
                      <Trash2 size={12} />
                      Bỏ chọn
                    </button>
                  </div>
                </div>

                <div className="pe-card">
                  <div className="pe-card-title">
                    <span>Làm mờ vùng chọn (Blur / Mosaic)</span>
                  </div>
                  <div className="pe-slider-row">
                    <div className="pe-slider-head">
                      <span>Bán kính làm mờ (Gaussian Blur)</span>
                      <span className="pe-slider-val">{regionBlurRadius} px</span>
                    </div>
                    <input
                      type="range"
                      min={3}
                      max={60}
                      value={regionBlurRadius}
                      onChange={(e) => setRegionBlurRadius(Number(e.target.value))}
                    />
                  </div>
                  <button
                    type="button"
                    className="pe-btn pe-btn-primary"
                    disabled={!hasSelection || isAiBusy}
                    onClick={handleRegionBlur}
                  >
                    <Droplets size={14} />
                    Làm mờ vùng đang khoanh (Blur)
                  </button>

                  <div className="pe-slider-row" style={{ marginTop: 4 }}>
                    <div className="pe-slider-head">
                      <span>Cỡ ô che mờ (Mosaic)</span>
                      <span className="pe-slider-val">{mosaicBlockSize} px</span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={44}
                      value={mosaicBlockSize}
                      onChange={(e) => setMosaicBlockSize(Number(e.target.value))}
                    />
                  </div>
                  <button
                    type="button"
                    className="pe-btn"
                    disabled={!hasSelection || isAiBusy}
                    onClick={handleRegionMosaic}
                  >
                    <Grid3X3 size={14} />
                    Che mờ dạng Mosaic
                  </button>
                </div>

                <div className="pe-card">
                  <div className="pe-card-title">
                    <span>Xóa vật thể & Xóa nền vùng chọn</span>
                  </div>
                  <button
                    type="button"
                    className="pe-btn pe-btn-success"
                    disabled={!hasSelection || isAiBusy}
                    onClick={handleRegionAiErase}
                  >
                    {isAiBusy ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                    Xóa vật thể AI (LaMa Neural — Miễn phí)
                  </button>
                  {isAiBusy && aiProgress > 0 && (
                    <div className="pe-progress-track">
                      <div className="pe-progress-fill" style={{ width: `${aiProgress}%` }} />
                    </div>
                  )}
                  <button
                    type="button"
                    className="pe-btn"
                    disabled={!hasSelection || isAiBusy}
                    onClick={handleRegionFastPatch}
                  >
                    <Wand2 size={14} />
                    Vá xóa nhanh tức thì (0.1s)
                  </button>
                  <button
                    type="button"
                    className="pe-btn pe-btn-danger"
                    disabled={!hasSelection || isAiBusy}
                    onClick={handleRegionCutTransparent}
                  >
                    <Eraser size={14} />
                    Xóa thành nền trong suốt (Alpha 0)
                  </button>
                  <span style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.4 }}>
                    Mẹo: Khoanh vùng chữ, watermark hoặc vật thể thừa bằng <strong>Chữ nhật / Lasso / Cọ tô</strong> rồi bấm <strong>Xóa vật thể AI</strong> để vá nền sạch tự nhiên!
                  </span>
                </div>
              </>
            )}

            {/* TAB 4: CROP, ROTATE, RESIZE & EXPORT */}
            {inspectorTab === 'transform' && (
              <>
                <div className="pe-card">
                  <div className="pe-card-title">
                    <span>Cắt ảnh (Crop)</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
                    {[
                      { label: 'Tự do', ratio: null },
                      { label: '1:1', ratio: 1 },
                      { label: '4:3', ratio: 4 / 3 },
                      { label: '16:9', ratio: 16 / 9 },
                      { label: '9:16', ratio: 9 / 16 },
                      { label: '3:2', ratio: 3 / 2 },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        className={`pe-btn pe-btn-sm ${cropAspect === opt.ratio && tool === 'crop' ? 'pe-btn-active' : ''}`}
                        onClick={() => {
                          setTool('crop');
                          setCropAspect(opt.ratio);
                          if (baseState) {
                            if (!opt.ratio) {
                              setCropRect({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
                            } else {
                              const imgRatio = baseState.width / baseState.height;
                              let w = 0.84;
                              let h = (w * imgRatio) / opt.ratio;
                              if (h > 0.86) {
                                h = 0.86;
                                w = (h * opt.ratio) / imgRatio;
                              }
                              setCropRect({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
                            }
                          }
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {tool === 'crop' && cropRect && (
                    <button type="button" className="pe-btn pe-btn-success" onClick={handleApplyCrop}>
                      <Check size={14} />
                      Cắt ảnh theo khung đã chọn
                    </button>
                  )}
                </div>

                <div className="pe-card">
                  <div className="pe-card-title">
                    <span>Xoay, Lật & Căn thẳng góc</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <button type="button" className="pe-btn pe-btn-sm" onClick={() => handleRotate(false)}>
                      <RotateCcw size={13} />
                      Xoay trái 90°
                    </button>
                    <button type="button" className="pe-btn pe-btn-sm" onClick={() => handleRotate(true)}>
                      <RotateCw size={13} />
                      Xoay phải 90°
                    </button>
                    <button type="button" className="pe-btn pe-btn-sm" onClick={() => handleFlip(true)}>
                      <FlipHorizontal2 size={13} />
                      Lật ngang
                    </button>
                    <button type="button" className="pe-btn pe-btn-sm" onClick={() => handleFlip(false)}>
                      <FlipVertical2 size={13} />
                      Lật dọc
                    </button>
                  </div>
                  <div className="pe-slider-row">
                    <div className="pe-slider-head">
                      <span>Góc xoay căn thẳng</span>
                      <span className="pe-slider-val">{straightenAngle}°</span>
                    </div>
                    <input
                      type="range"
                      min={-45}
                      max={45}
                      step={0.5}
                      value={straightenAngle}
                      onChange={(e) => setStraightenAngle(Number(e.target.value))}
                    />
                  </div>
                  <button
                    type="button"
                    className="pe-btn pe-btn-sm pe-btn-primary"
                    disabled={Math.abs(straightenAngle) < 0.1}
                    onClick={handleApplyStraighten}
                  >
                    Áp dụng xoay {straightenAngle}°
                  </button>
                </div>

                <div className="pe-card">
                  <div className="pe-card-title">
                    <span>Đổi kích thước (Resize)</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <div>
                      <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Rộng (px)</div>
                      <input
                        type="number"
                        className="pe-input"
                        value={resizeW}
                        min={1}
                        max={8192}
                        onChange={(e) => {
                          const nw = Math.max(1, Number(e.target.value) || 1);
                          setResizeW(nw);
                          if (lockAspect && baseState) {
                            setResizeH(Math.max(1, Math.round((nw * baseState.height) / baseState.width)));
                          }
                        }}
                      />
                    </div>
                    <div>
                      <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 3 }}>Cao (px)</div>
                      <input
                        type="number"
                        className="pe-input"
                        value={resizeH}
                        min={1}
                        max={8192}
                        onChange={(e) => {
                          const nh = Math.max(1, Number(e.target.value) || 1);
                          setResizeH(nh);
                          if (lockAspect && baseState) {
                            setResizeW(Math.max(1, Math.round((nh * baseState.width) / baseState.height)));
                          }
                        }}
                      />
                    </div>
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={lockAspect}
                      onChange={(e) => setLockAspect(e.target.checked)}
                    />
                    <span>Giữ đúng tỷ lệ khung hình</span>
                  </label>
                  <button
                    type="button"
                    className="pe-btn pe-btn-sm pe-btn-primary"
                    disabled={!baseState}
                    onClick={handleApplyResize}
                  >
                    Áp dụng kích thước mới
                  </button>
                </div>

                <div className="pe-card">
                  <div className="pe-card-title">
                    <span>Xuất ảnh chỉnh sửa</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
                    {(['png', 'jpeg', 'webp'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        className={`pe-btn pe-btn-sm ${exportFmt === fmt ? 'pe-btn-active' : ''}`}
                        onClick={() => setExportFmt(fmt)}
                      >
                        .{fmt.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  {exportFmt !== 'png' && (
                    <div className="pe-slider-row">
                      <div className="pe-slider-head">
                        <span>Chất lượng nén</span>
                        <span className="pe-slider-val">{exportQuality}%</span>
                      </div>
                      <input
                        type="range"
                        min={40}
                        max={100}
                        value={exportQuality}
                        onChange={(e) => setExportQuality(Number(e.target.value))}
                      />
                    </div>
                  )}
                  <button
                    type="button"
                    className="pe-btn pe-btn-success"
                    disabled={!baseState}
                    onClick={handleDownload}
                  >
                    <Download size={14} />
                    Tải xuống (.{exportFmt.toUpperCase()})
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>

      {standaloneMode && standaloneAuthReady && !standaloneAcc && (
        <AuthGateModal onAuthenticated={(acc) => setStandaloneAcc(acc)} />
      )}
      {standaloneShortage && standaloneAcc && (
        <TokenLimitModal
          account={standaloneAcc}
          shortage={standaloneShortage}
          onClose={() => setStandaloneShortage(null)}
        />
      )}
    </div>
  );
};

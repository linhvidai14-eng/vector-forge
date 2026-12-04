import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  BookOpen,
  Camera,
  Check,
  Clipboard,
  Coins,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  LogOut,
  Package,
  Paintbrush,
  Palette,
  Shield,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  UserPlus,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { AiEnhancePanel } from './components/AiEnhancePanel';
import {
  CanvasStage,
  type CanvasCopyTarget,
  type CanvasPickTool,
  type FilmstripItem,
  type ViewMode,
} from './components/CanvasStage';
import { LayersPanel, type BgRestoreProvider, type UiLayerItem } from './components/LayersPanel';
import { PalettePanel } from './components/PalettePanel';
import {
  exportMultiLayerSvg,
  exportToAi,
  exportToDxf,
  exportToEps,
  exportToPdf,
  exportToSvg,
} from './engine/exporters';
import {
  DEFAULT_TRACE_OPTIONS,
  resolveEffectiveOptions,
  rgbToHex,
  type ArtworkType,
  type BrushStroke,
  type DetailLevel,
  type RectBox,
  type RGB,
  type SuggestedPalette,
  type TraceOptions,
  type VectorResult,
  type WizardMode,
} from './engine/types';
import { useVectorWorker } from './hooks/useVectorWorker';
import { COPY, type Lang } from './i18n';
import {
  consumeOpenRouterOAuthCallback,
  decomposeWithQwenLayeredApi,
  enhanceWithCustomEndpoint,
  enhanceWithGemini,
  enhanceWithOpenAI,
  enhanceWithOpenRouter,
  generateImageFromPrompt,
  loadSavedEnhanceConfig,
  restoreBackgroundWithAi,
  sampleBorderColorSummary,
  saveEnhanceConfig,
  type AiEnhanceConfig,
} from './services/aiEnhance';
import {
  compositeInpaintOntoOriginal,
  runNeuralBackgroundInpaint,
} from './services/aiInpaint';
import { runAiSubjectMatting, type MattingModelId } from './services/aiMatting';
import { runNeuralRealEsrganUpscale } from './services/aiUpscale';
import { runAiFaceRestoration, type FaceRestoreModelId } from './services/aiFaceRestore';
import {
  PhotoEditorStudio,
  type PhotoEditorInitialImage,
} from './photo-editor/PhotoEditorStudio';
import {
  loadStudioSession,
  saveStudioSession,
  subscribeStudioApply,
} from './photo-editor/studioBridge';
import { isAdminEmail, TOKEN_ACTIONS, type TokenActionCode } from './config/supabaseConfig';
import {
  consumeActionTokens,
  getCurrentAccount,
  isAccountUnlimited,
  onAuthStateChanged,
  signOutAccount,
  type UserAccount,
} from './services/authService';
import { AuthGateModal } from './components/AuthGateModal';
import { TokenLimitModal } from './components/TokenLimitModal';
import { AdminDashboardModal } from './components/AdminDashboardModal';
import { UserGuideModal } from './components/UserGuideModal';

type SidebarTab = 'vectorize' | 'layers' | 'enhance' | 'batch' | 'export';
type ExportFormat = 'svg' | 'ai' | 'eps' | 'pdf' | 'dxf';
type BatchFormat = ExportFormat | 'png';
type QuickPresetId = 'cartoon' | 'photo' | 'text' | 'ultra' | null;

interface LoadedRaster {
  name: string;
  dataUrl: string;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

interface ImageHistorySnapshot {
  originalRaster: LoadedRaster;
  activeRaster: LoadedRaster;
  isEnhanced: boolean;
  upscaledPngUrl: string | null;
  enhancedSize: { width: number; height: number };
  label: string;
}

interface BatchItem {
  id: string;
  file: File;
  thumbUrl: string;
  status: 'wait' | 'run' | 'done' | 'err';
  error?: string;
}

const MAX_TRACE_LONG_EDGE = 2048;

function isLikelyImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|bmp|avif|jfif|svg|ico|tiff?)$/i.test(file.name);
}

async function decodeImageSourceToRaster(
  src: string,
  name: string,
  maxEdge = MAX_TRACE_LONG_EDGE
): Promise<LoadedRaster> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (maxEdge > 0 && Math.max(w, h) > maxEdge) {
        const scale = maxEdge / Math.max(w, h);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas 2D unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      resolve({
        name,
        dataUrl: canvas.toDataURL('image/png'),
        rgba: imageData.data,
        width: w,
        height: h,
      });
    };
    img.onerror = () => reject(new Error('Không thể đọc file ảnh này.'));
    img.src = src;
  });
}

function rgbaToDataUrl(rgba: Uint8ClampedArray, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const copy = new Uint8ClampedArray(rgba);
  ctx.putImageData(new ImageData(copy, width, height), 0, 0);
  return canvas.toDataURL('image/png');
}

function createBuiltInSampleDataUrl(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 640, 480);

  ctx.fillStyle = '#1e3a8a';
  ctx.beginPath();
  ctx.arc(320, 240, 175, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(320, 240, 145, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 105 : 44;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = 320 + Math.cos(a) * r;
    const y = 240 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.roundRect(175, 340, 290, 56, 28);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VECTOR FORGE', 320, 369);

  return canvas.toDataURL('image/png');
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

export default function App() {
  const {
    traceImage,
    analyzePalettes,
    generateCustomKPalette,
    enhanceLocal,
    decomposePosterLayers,
    extractBoxLayer,
    inpaintMask,
  } = useVectorWorker();

  const [lang, setLang] = useState<Lang>('vi');
  const t = COPY[lang];

  const [tab, setTab] = useState<SidebarTab>('vectorize');
  const [originalRaster, setOriginalRaster] = useState<LoadedRaster | null>(null);
  const [activeRaster, setActiveRaster] = useState<LoadedRaster | null>(null);
  const [isEnhanced, setIsEnhanced] = useState(false);
  const [upscaledPngUrl, setUpscaledPngUrl] = useState<string | null>(null);
  const [enhancedSize, setEnhancedSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const [options, setOptions] = useState<TraceOptions>(DEFAULT_TRACE_OPTIONS);
  const [activePreset, setActivePreset] = useState<QuickPresetId>(null);
  const [suggestedPalettes, setSuggestedPalettes] = useState<SuggestedPalette[]>([]);
  const [vectorResult, setVectorResult] = useState<VectorResult | null>(null);
  const [isTracing, setIsTracing] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>('dual');
  const [showPaths, setShowPaths] = useState(false);
  const [pickTool, setPickTool] = useState<CanvasPickTool>('none');
  const [brushRadius, setBrushRadius] = useState(42);
  const [showBrushOverlay, setShowBrushOverlay] = useState(true);
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  // Magic Layers & Studio AI Matting state
  const [layers, setLayers] = useState<UiLayerItem[]>([]);
  const [isDecomposing, setIsDecomposing] = useState(false);
  const [isRestoringBg, setIsRestoringBg] = useState(false);
  const [isExportingMultiSvg, setIsExportingMultiSvg] = useState(false);
  const [layerError, setLayerError] = useState<string | null>(null);
  const [layerSuccess, setLayerSuccess] = useState<string | null>(null);
  const [mattingModel, setMattingModel] = useState<MattingModelId>('rmbg-1.4');
  const [shadowTrim, setShadowTrim] = useState(48);
  const [decontaminateEdges, setDecontaminateEdges] = useState(true);
  const [mattingProgress, setMattingProgress] = useState(0);
  const [mattingStatus, setMattingStatus] = useState<string | null>(null);
  const [lastMaskOverlayUrl, setLastMaskOverlayUrl] = useState<string | null>(null);
  const [lastInpaintMask, setLastInpaintMask] = useState<Uint8Array | null>(null);
  const [bgRestoreProvider, setBgRestoreProvider] = useState<BgRestoreProvider>('lama');
  const [boxTolerance, setBoxTolerance] = useState(20);
  const [inpaintOnBox, setInpaintOnBox] = useState(true);

  // AI Enhance state
  const [enhanceConfig, setEnhanceConfig] = useState<AiEnhanceConfig>(() => loadSavedEnhanceConfig());
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [enhanceError, setEnhanceError] = useState<string | null>(null);
  const [enhanceSuccess, setEnhanceSuccess] = useState<string | null>(null);
  const [upscaleProgress, setUpscaleProgress] = useState(0);
  const [upscaleStatus, setUpscaleStatus] = useState<string | null>(null);

  // Batch state
  const [batchQueue, setBatchQueue] = useState<BatchItem[]>([]);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [batchFormat, setBatchFormat] = useState<BatchFormat>('svg');
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [fileLoadError, setFileLoadError] = useState<string | null>(null);

  // Image Undo/Redo history stack (for Upscale Promote -> Original & Photo Studio edits)
  const [imageUndoStack, setImageUndoStack] = useState<ImageHistorySnapshot[]>([]);
  const [imageRedoStack, setImageRedoStack] = useState<ImageHistorySnapshot[]>([]);

  // Isolated Photo Studio state (opens in dedicated full-screen tab OR separate browser tab)
  const [photoStudioOpen, setPhotoStudioOpen] = useState(false);
  const [photoStudioSeed, setPhotoStudioSeed] = useState<PhotoEditorInitialImage | null>(null);

  // Dedicated AI Face & Hair Restoration state (GFPGAN v1.4 / GPEN-BFR-256)
  const [faceModel, setFaceModel] = useState<FaceRestoreModelId>('gfpgan-1.4');
  const [faceStrength, setFaceStrength] = useState(88);
  const [autoFaceAfterUpscale, setAutoFaceAfterUpscale] = useState(false);

  // Auth, Token Economy & Admin Dashboard state
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [forceShowAuthModal, setForceShowAuthModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [tokenModalState, setTokenModalState] = useState<{
    open: boolean;
    shortage: { actionLabel: string; required: number; balance: number; banned?: boolean } | null;
  }>({ open: false, shortage: null });

  const refreshAccount = useCallback(async () => {
    try {
      const acc = await getCurrentAccount();
      setAccount(acc);
    } catch {
      setAccount(null);
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    refreshAccount();
    return onAuthStateChanged((acc) => {
      setAccount(acc);
      setAuthReady(true);
    });
  }, [refreshAccount]);

  /** Atomic server/sandbox token gate — returns true if allowed, opens Zalo upgrade modal if out of tokens */
  const chargeTokens = useCallback(
    async (actionCode: TokenActionCode, costOverride?: number): Promise<boolean> => {
      if (!account) return false;
      try {
        const res = await consumeActionTokens(actionCode, costOverride);
        if (!res.ok) {
          setTokenModalState({
            open: true,
            shortage: {
              actionLabel: res.actionLabel || TOKEN_ACTIONS[actionCode].labelVi,
              required: res.required ?? TOKEN_ACTIONS[actionCode].cost,
              balance: res.balance,
              banned: res.reason === 'BANNED',
            },
          });
          setAccount((prev) => (prev ? { ...prev, tokens: res.balance } : prev));
          return false;
        }
        setAccount((prev) =>
          prev
            ? {
                ...prev,
                tokens: res.balance,
                totalActions: prev.totalActions + 1,
                totalTokensSpent: prev.totalTokensSpent + (res.cost || 0),
              }
            : prev
        );
        return true;
      } catch (err) {
        console.error('Token charge error:', err);
        return false;
      }
    },
    [account]
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const batchInputRef = useRef<HTMLInputElement | null>(null);
  const traceSeqRef = useRef(0);

  const updateEnhanceConfig = useCallback((next: AiEnhanceConfig) => {
    setEnhanceConfig(next);
    saveEnhanceConfig(next);
  }, []);

  // Automatically complete OpenRouter 1-Click OAuth PKCE callback if returning with ?code=...
  useEffect(() => {
    consumeOpenRouterOAuthCallback()
      .then((key) => {
        if (key) {
          setEnhanceConfig((prev) => {
            const next: AiEnhanceConfig = { ...prev, provider: 'openrouter', openrouterApiKey: key };
            saveEnhanceConfig(next);
            return next;
          });
          setTab('enhance');
          setEnhanceSuccess('Đã đăng nhập Google qua OpenRouter & tự động gắn API Key thành công!');
        }
      })
      .catch((err) => setEnhanceError(err instanceof Error ? err.message : String(err)));
  }, []);

  const loadFromFile = useCallback(async (file: File, batchId?: string | null) => {
    setFileLoadError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const raster = await decodeImageSourceToRaster(String(reader.result), file.name);
        setOriginalRaster(raster);
        setActiveRaster(raster);
        setIsEnhanced(false);
        setUpscaledPngUrl(null);
        setEnhancedSize({ width: 0, height: 0 });
        setImageUndoStack([]);
        setImageRedoStack([]);
        setEnhanceError(null);
        setEnhanceSuccess(null);
        setLayers([]);
        setLastMaskOverlayUrl(null);
        setLastInpaintMask(null);
        setLayerError(null);
        setLayerSuccess(null);
        if (batchId !== undefined) setActiveBatchId(batchId);
        setOptions((prev) => ({
          ...prev,
          bgSeeds: [],
          customPalette: [],
          smoothBrushStrokes: [],
        }));
        setViewMode('dual');
      } catch (err) {
        console.error(err);
        setFileLoadError(`Không thể mở ảnh "${file.name}" — định dạng không được trình duyệt hỗ trợ hoặc file lỗi.`);
      }
    };
    reader.onerror = () => {
      setFileLoadError(`Lỗi đọc file "${file.name}".`);
    };
    reader.readAsDataURL(file);
  }, []);

  const appendBatchFiles = useCallback(
    (files: FileList | File[], autoSwitchToBatchTab: boolean) => {
      const list = Array.from(files).filter(isLikelyImageFile);
      if (list.length === 0) {
        setFileLoadError('Không tìm thấy file ảnh hợp lệ (hỗ trợ PNG, JPG, WEBP, GIF, BMP, AVIF, SVG).');
        return;
      }
      setFileLoadError(null);

      if (list.length === 1 && !autoSwitchToBatchTab) {
        loadFromFile(list[0], null);
        return;
      }

      const newItems: BatchItem[] = list.map((file) => ({
        id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        thumbUrl: URL.createObjectURL(file),
        status: 'wait' as const,
      }));

      setBatchQueue((prev) => [...prev, ...newItems]);
      if (autoSwitchToBatchTab) setTab('batch');
      loadFromFile(newItems[0].file, newItems[0].id);
    },
    [loadFromFile]
  );

  const handleFilesDropped = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files).filter(isLikelyImageFile);
      if (list.length === 0) {
        setFileLoadError('Không tìm thấy file ảnh hợp lệ (hỗ trợ PNG, JPG, WEBP, GIF, BMP, AVIF, SVG).');
        return;
      }
      if (list.length > 1) {
        appendBatchFiles(list, true);
      } else {
        loadFromFile(list[0], null);
      }
    },
    [appendBatchFiles, loadFromFile]
  );

  const handleSelectBatchItem = useCallback(
    (id: string) => {
      const item = batchQueue.find((x) => x.id === id);
      if (!item) return;
      loadFromFile(item.file, item.id);
    },
    [batchQueue, loadFromFile]
  );

  const handleRemoveBatchItem = useCallback(
    (id: string) => {
      setBatchQueue((prev) => {
        const target = prev.find((x) => x.id === id);
        if (target?.thumbUrl) URL.revokeObjectURL(target.thumbUrl);
        return prev.filter((x) => x.id !== id);
      });
      setActiveBatchId((cur) => (cur === id ? null : cur));
    },
    []
  );

  // Global Ctrl+V clipboard paste + B/V/S/D/P/Esc shortcuts
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            loadFromFile(file);
            e.preventDefault();
            break;
          }
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') setPickTool('none');
      if (!activeRaster) return;
      const k = e.key.toLowerCase();
      if (k === 'b') setViewMode('bitmap');
      else if (k === 'v') setViewMode('vector');
      else if (k === 's') setViewMode('split');
      else if (k === 'd') setViewMode('dual');
      else if (k === 'p') setShowPaths((v) => !v);
    };

    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeRaster, loadFromFile]);

  const handlePasteButton = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((ty) => ty.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const file = new File([blob], 'clipboard-image.png', { type: imgType });
          loadFromFile(file);
          return;
        }
      }
    } catch {
      alert(
        lang === 'vi'
          ? 'Hãy nhấn Ctrl+V trực tiếp trên trang để dán ảnh từ Clipboard.'
          : 'Press Ctrl+V directly on the page to paste an image from your clipboard.'
      );
    }
  };

  const handleLoadDemo = async () => {
    const dataUrl = createBuiltInSampleDataUrl();
    const raster = await decodeImageSourceToRaster(dataUrl, 'vectorforge-sample.png');
    setOriginalRaster(raster);
    setActiveRaster(raster);
    setIsEnhanced(false);
    setUpscaledPngUrl(null);
    setLayers([]);
    setOptions((prev) => ({
      ...prev,
      mode: 'basic',
      artworkType: 'artwork',
      detail: 'high',
      colorMode: 'custom',
      geometricFit: true,
      removeBackground: true,
      bgSeeds: [],
      customPalette: [],
      smoothBrushStrokes: [],
    }));
  };

  // Recompute Suggested Palettes (2..64)
  useEffect(() => {
    if (!activeRaster) return;
    let cancelled = false;
    analyzePalettes(
      activeRaster.rgba,
      activeRaster.width,
      activeRaster.height,
      options.removeBackground,
      options.bgTolerance
    )
      .then((pals) => {
        if (cancelled) return;
        setSuggestedPalettes(pals);
        setOptions((prev) => {
          if (prev.customPalette.length >= 2) return prev;
          const defaultPal = pals.find((p) => p.count === 16) || pals[pals.length - 1];
          return defaultPal ? { ...prev, customPalette: defaultPal.colors } : prev;
        });
      })
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [activeRaster, options.removeBackground, options.bgTolerance, analyzePalettes]);

  // Debounced live vectorization
  useEffect(() => {
    if (!activeRaster) return;
    const seq = ++traceSeqRef.current;
    const timer = setTimeout(() => {
      setIsTracing(true);
      traceImage(activeRaster.rgba, activeRaster.width, activeRaster.height, options)
        .then((res) => {
          if (seq !== traceSeqRef.current) return;
          setVectorResult(res);
          setIsTracing(false);
        })
        .catch((err) => {
          console.error(err);
          if (seq === traceSeqRef.current) setIsTracing(false);
        });
    }, 110);
    return () => clearTimeout(timer);
  }, [activeRaster, options, traceImage]);

  const svgString = useMemo(() => {
    if (!vectorResult) return '';
    return exportToSvg(vectorResult, options.precision, true, false);
  }, [vectorResult, options.precision]);

  const previewSvgString = useMemo(() => {
    if (!vectorResult) return '';
    return exportToSvg(vectorResult, options.precision, true, true);
  }, [vectorResult, options.precision]);

  const handleCloseImage = () => {
    setOriginalRaster(null);
    setActiveRaster(null);
    setVectorResult(null);
    setSuggestedPalettes([]);
    setLayers([]);
    setLastMaskOverlayUrl(null);
    setLastInpaintMask(null);
    setLayerSuccess(null);
    setMattingStatus(null);
    setMattingProgress(0);
    setIsEnhanced(false);
    setUpscaledPngUrl(null);
    setEnhancedSize({ width: 0, height: 0 });
    setActiveBatchId(null);
    setPickTool('none');
    setEnhanceError(null);
    setEnhanceSuccess(null);
    setLayerError(null);
    setOptions((prev) => ({ ...prev, bgSeeds: [], customPalette: [], smoothBrushStrokes: [] }));
  };

  // --- 4 One-Click Quick Presets ---
  const applyQuickPreset = async (preset: 'cartoon' | 'photo' | 'text' | 'ultra') => {
    if (activeRaster) {
      if (!(await chargeTokens('vector_trace'))) return;
    }
    setActivePreset(preset);
    const pickPal = (count: number) =>
      suggestedPalettes.find((p) => p.count === count)?.colors ?? options.customPalette;

    if (preset === 'cartoon') {
      setOptions((prev) => ({
        ...prev,
        mode: 'basic',
        artworkType: 'illustration',
        detail: 'medium',
        colorMode: 'custom',
        customPalette: pickPal(32),
        protectTextAndSharp: true,
        geometricFit: false,
        roundness: 68,
        simplifyLevel: 54,
        preDenoise: 42,
      }));
    } else if (preset === 'photo') {
      setOptions((prev) => ({
        ...prev,
        mode: 'basic',
        artworkType: 'illustration',
        detail: 'medium',
        colorMode: 'custom',
        customPalette: pickPal(64),
        protectTextAndSharp: false,
        geometricFit: false,
        roundness: 74,
        simplifyLevel: 66,
        preDenoise: 48,
      }));
    } else if (preset === 'text') {
      setOptions((prev) => ({
        ...prev,
        mode: 'basic',
        artworkType: 'artwork',
        detail: 'high',
        colorMode: 'custom',
        customPalette: pickPal(16),
        protectTextAndSharp: true,
        geometricFit: true,
        roundness: 44,
        simplifyLevel: 38,
        defringeStrength: 2,
        preDenoise: 14,
      }));
    } else if (preset === 'ultra') {
      // Max Fidelity: Unlimited original colors, full pixel precision, minimal simplification!
      setOptions((prev) => ({
        ...prev,
        mode: 'advanced',
        artworkType: 'illustration',
        detail: 'high',
        colorMode: 'unlimited',
        protectTextAndSharp: true,
        geometricFit: false,
        roundness: 25,
        simplifyLevel: 12,
        regionDeltaE: 4.0,
        minRegionArea: 2,
        smoothIterations: 2,
        cornerAngleDeg: 108,
        curveError: 0.45,
        defringeStrength: 1,
        preDenoise: 0,
        precision: 2,
      }));
    }
  };

  const handleCommitBrushStroke = useCallback((stroke: BrushStroke) => {
    setOptions((prev) => ({
      ...prev,
      smoothBrushStrokes: [...prev.smoothBrushStrokes, stroke],
    }));
  }, []);

  const handleGenerateExactK = async (k: number) => {
    if (!activeRaster) return;
    try {
      const colors = await generateCustomKPalette(
        activeRaster.rgba,
        activeRaster.width,
        activeRaster.height,
        options.removeBackground,
        options.bgTolerance,
        k
      );
      setOptions((prev) => ({ ...prev, colorMode: 'custom', customPalette: colors }));
    } catch (err) {
      console.error(err);
    }
  };

  const handleCanvasPixelClick = (x: number, y: number) => {
    if (!activeRaster) return;
    const ix = Math.max(0, Math.min(activeRaster.width - 1, Math.round(x)));
    const iy = Math.max(0, Math.min(activeRaster.height - 1, Math.round(y)));

    if (pickTool === 'eyedropper') {
      const idx = (iy * activeRaster.width + ix) * 4;
      const picked: RGB = {
        r: activeRaster.rgba[idx],
        g: activeRaster.rgba[idx + 1],
        b: activeRaster.rgba[idx + 2],
      };
      const pickedHex = rgbToHex(picked);
      setOptions((prev) => {
        if (prev.customPalette.some((c) => rgbToHex(c) === pickedHex)) return prev;
        return {
          ...prev,
          colorMode: 'custom',
          customPalette: [...prev.customPalette, picked],
        };
      });
    } else if (pickTool === 'bg-seed') {
      setOptions((prev) => ({
        ...prev,
        bgSeeds: [...prev.bgSeeds, { x: ix, y: iy }],
      }));
    }
  };

  // --- Studio AI Subject Matting (BRIA RMBG-1.4 / MODNet ONNX WebGPU) & AI Background Restoration ---
  const handleRunAiSubjectMatting = async () => {
    if (!activeRaster) return;
    if (!(await chargeTokens('ai_matting'))) return;
    setIsDecomposing(true);
    setLayerError(null);
    setLayerSuccess(null);
    setMattingProgress(5);
    setMattingStatus('Đang khởi tạo AI tách chủ thể...');
    try {
      const matte = await runAiSubjectMatting(
        activeRaster.dataUrl,
        activeRaster.rgba,
        activeRaster.width,
        activeRaster.height,
        {
          model: mattingModel,
          shadowTrim,
          decontaminateEdges,
          onProgress: (pct, msg) => {
            setMattingProgress(pct);
            setMattingStatus(msg);
          },
        }
      );

      setLastMaskOverlayUrl(matte.maskOverlayDataUrl);
      setLastInpaintMask(matte.inpaintMask);
      setMattingStatus('Đang vá nền hậu kỳ nhanh (bấm nút LaMa Neural AI bên dưới để khôi phục nền phức tạp siêu nét)...');
      const cleanBgRgba = await inpaintMask(
        activeRaster.rgba,
        matte.inpaintMask,
        activeRaster.width,
        activeRaster.height
      );

      const subjectLayer: UiLayerItem = {
        id: `layer-ai-subject-${Date.now()}`,
        name: `Chủ thể AI (${mattingModel === 'rmbg-1.4' ? 'RMBG-1.4' : 'MODNet'})`,
        kind: 'subject',
        visible: true,
        dataUrl: rgbaToDataUrl(matte.subjectRgba, matte.width, matte.height),
        rgba: matte.subjectRgba,
        width: matte.width,
        height: matte.height,
      };
      const bgLayer: UiLayerItem = {
        id: `layer-bg-${Date.now()}`,
        name: 'Nền hậu kỳ (Đã vá mịn đa tầng)',
        kind: 'background',
        visible: true,
        dataUrl: rgbaToDataUrl(cleanBgRgba, matte.width, matte.height),
        rgba: cleanBgRgba,
        width: matte.width,
        height: matte.height,
      };

      setLayers([subjectLayer, bgLayer]);
      setViewMode('layers');
      setLayerSuccess(
        `Đã tách chủ thể sạch bằng ${matte.modelName} (${matte.device.toUpperCase()}, ${(matte.durationMs / 1000).toFixed(1)}s)! Nếu nền phức tạp, bấm "Khôi phục nền bằng AI (Gemini)" bên dưới.`
      );
      setMattingStatus(null);
    } catch (err) {
      setLayerError(err instanceof Error ? err.message : String(err));
      setMattingStatus(null);
    } finally {
      setIsDecomposing(false);
    }
  };

  const handleRestoreBackgroundAi = async () => {
    if (!activeRaster) return;
    if (!(await chargeTokens('ai_bg_restore'))) return;
    setIsRestoringBg(true);
    setLayerError(null);
    setLayerSuccess(null);
    try {
      let maskOverlay = lastMaskOverlayUrl;
      let inpaintMaskData = lastInpaintMask;
      let freshlyCreatedSubject: UiLayerItem | null = null;

      // If user hasn't run AI subject masking yet, auto-run it first to get an exact subject+shadow mask!
      if (!maskOverlay || !inpaintMaskData) {
        setMattingStatus('Đang tự tạo mask chủ thể bằng BRIA RMBG-1.4...');
        const matte = await runAiSubjectMatting(
          activeRaster.dataUrl,
          activeRaster.rgba,
          activeRaster.width,
          activeRaster.height,
          {
            model: mattingModel,
            shadowTrim,
            decontaminateEdges,
            onProgress: (pct, msg) => {
              setMattingProgress(pct);
              setMattingStatus(msg);
            },
          }
        );
        maskOverlay = matte.maskOverlayDataUrl;
        inpaintMaskData = matte.inpaintMask;
        setLastMaskOverlayUrl(maskOverlay);
        setLastInpaintMask(inpaintMaskData);
        freshlyCreatedSubject = {
          id: `layer-ai-subject-${Date.now()}`,
          name: `Chủ thể AI (${mattingModel === 'rmbg-1.4' ? 'RMBG-1.4' : 'MODNet'})`,
          kind: 'subject',
          visible: true,
          dataUrl: rgbaToDataUrl(matte.subjectRgba, matte.width, matte.height),
          rgba: matte.subjectRgba,
          width: matte.width,
          height: matte.height,
        };
      }

      let finalRgba: Uint8ClampedArray;
      let providerLabel: string;

      if (bgRestoreProvider === 'lama' || bgRestoreProvider === 'migan') {
        // 100% Free Client-Side Neural Inpainting (LaMa 62MB or MI-GAN 28MB — preserves 100% of original unmasked pixels!)
        const res = await runNeuralBackgroundInpaint(
          activeRaster.rgba,
          inpaintMaskData,
          activeRaster.width,
          activeRaster.height,
          bgRestoreProvider,
          (pct, msg) => {
            setMattingProgress(pct);
            setMattingStatus(msg);
          }
        );
        finalRgba = res.rgba;
        providerLabel = `${res.modelName} (${res.device.toUpperCase()}, ${(res.durationMs / 1000).toFixed(1)}s)`;
      } else {
        setMattingStatus(`Đang gọi ${bgRestoreProvider.toUpperCase()} khôi phục nền hậu kỳ sạch...`);
        const borderHint = sampleBorderColorSummary(
          activeRaster.rgba,
          activeRaster.width,
          activeRaster.height
        );
        const aiOut = await restoreBackgroundWithAi(
          activeRaster.dataUrl,
          maskOverlay,
          activeRaster.width,
          activeRaster.height,
          enhanceConfig,
          bgRestoreProvider,
          borderHint
        );
        providerLabel = aiOut.providerLabel;

        // Resize/align AI restored background cleanly to exact canvas dimensions AND composite strictly inside mask
        // so 100% of original unmasked background content (petals, horizon, textures) NEVER drifts or disappears!
        const decoded = await decodeImageSourceToRaster(aiOut.dataUrl, 'ai-bg.png', 0);
        const canvas = document.createElement('canvas');
        canvas.width = activeRaster.width;
        canvas.height = activeRaster.height;
        const ctx = canvas.getContext('2d')!;
        const img = new Image();
        await new Promise<void>((res, rej) => {
          img.onload = () => res();
          img.onerror = () => rej(new Error('Không thể giải mã ảnh nền từ AI.'));
          img.src = decoded.dataUrl;
        });
        ctx.drawImage(img, 0, 0, activeRaster.width, activeRaster.height);
        const alignedRgba = ctx.getImageData(0, 0, activeRaster.width, activeRaster.height).data;
        finalRgba = compositeInpaintOntoOriginal(
          activeRaster.rgba,
          alignedRgba,
          inpaintMaskData,
          activeRaster.width,
          activeRaster.height
        );
      }

      const finalDataUrl = rgbaToDataUrl(finalRgba, activeRaster.width, activeRaster.height);
      const aiBgLayer: UiLayerItem = {
        id: `layer-bg-ai-${Date.now()}`,
        name: `Nền hậu kỳ (${providerLabel})`,
        kind: 'background',
        visible: true,
        dataUrl: finalDataUrl,
        rgba: finalRgba,
        width: activeRaster.width,
        height: activeRaster.height,
      };

      setLayers((prev) => {
        const base = freshlyCreatedSubject && prev.length === 0 ? [freshlyCreatedSubject] : [...prev];
        const bgIdx = base.findIndex((l) => l.kind === 'background');
        if (bgIdx >= 0) {
          base[bgIdx] = aiBgLayer;
          return base;
        }
        return [...base, aiBgLayer];
      });
      setViewMode('layers');
      setLayerSuccess(`Đã khôi phục nền hậu kỳ giữ nguyên 100% ảnh gốc bằng ${providerLabel}!`);
      setMattingStatus(null);
    } catch (err) {
      setLayerError(err instanceof Error ? err.message : String(err));
      setMattingStatus(null);
    } finally {
      setIsRestoringBg(false);
    }
  };

  // --- Magic Layers Actions ---
  const handleAutoDecomposeLocal = async () => {
    if (!activeRaster) return;
    if (!(await chargeTokens('layer_decompose'))) return;
    setIsDecomposing(true);
    setLayerError(null);
    try {
      const extracted = await decomposePosterLayers(
        activeRaster.rgba,
        activeRaster.width,
        activeRaster.height,
        boxTolerance
      );
      const uiLayers: UiLayerItem[] = extracted.map((l) => ({
        id: l.id,
        name: l.name,
        kind: l.kind,
        visible: true,
        dataUrl: rgbaToDataUrl(l.rgba, l.width, l.height),
        rgba: l.rgba,
        width: l.width,
        height: l.height,
      }));
      setLayers(uiLayers);
      setViewMode('layers');
    } catch (err) {
      setLayerError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsDecomposing(false);
    }
  };

  const handleAutoDecomposeQwen = async () => {
    if (!activeRaster) return;
    if (!(await chargeTokens('layer_decompose'))) return;
    setIsDecomposing(true);
    setLayerError(null);
    try {
      const remoteLayers = await decomposeWithQwenLayeredApi(activeRaster.dataUrl, enhanceConfig);
      const uiLayers: UiLayerItem[] = [];
      for (let i = 0; i < remoteLayers.length; i++) {
        const rl = remoteLayers[i];
        const decoded = await decodeImageSourceToRaster(rl.dataUrl, rl.name, 0);
        uiLayers.push({
          id: `layer-qwen-${i}-${Date.now()}`,
          name: rl.name,
          kind: i === remoteLayers.length - 1 ? 'background' : 'ai',
          visible: true,
          dataUrl: decoded.dataUrl,
          rgba: decoded.rgba,
          width: decoded.width,
          height: decoded.height,
        });
      }
      setLayers(uiLayers);
      setViewMode('layers');
    } catch (err) {
      setLayerError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsDecomposing(false);
    }
  };

  const handleCommitBoxCutout = useCallback(
    async (box: RectBox) => {
      if (!activeRaster) return;
      setIsDecomposing(true);
      setLayerError(null);
      try {
        const { layer, inpaintedBg } = await extractBoxLayer(
          activeRaster.rgba,
          activeRaster.width,
          activeRaster.height,
          box,
          boxTolerance,
          inpaintOnBox,
          `Layer cắt #${layers.length + 1}`
        );
        const newItem: UiLayerItem = {
          id: layer.id,
          name: layer.name,
          kind: 'custom',
          visible: true,
          dataUrl: rgbaToDataUrl(layer.rgba, layer.width, layer.height),
          rgba: layer.rgba,
          width: layer.width,
          height: layer.height,
        };
        setLayers((prev) => {
          const next = [newItem, ...prev];
          if (inpaintedBg) {
            const bgIdx = next.findIndex((l) => l.kind === 'background');
            const bgItem: UiLayerItem = {
              id: bgIdx >= 0 ? next[bgIdx].id : `layer-bg-${Date.now()}`,
              name: 'Nền hậu kỳ (Đã vá sạch)',
              kind: 'background',
              visible: true,
              dataUrl: rgbaToDataUrl(inpaintedBg, activeRaster.width, activeRaster.height),
              rgba: inpaintedBg,
              width: activeRaster.width,
              height: activeRaster.height,
            };
            if (bgIdx >= 0) next[bgIdx] = bgItem;
            else next.push(bgItem);
          }
          return next;
        });
      } catch (err) {
        setLayerError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsDecomposing(false);
      }
    },
    [activeRaster, boxTolerance, inpaintOnBox, layers.length, extractBoxLayer]
  );

  const handleCopyLayerPng = async (layer: UiLayerItem) => {
    try {
      const resp = await fetch(layer.dataUrl);
      const blob = await resp.blob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    } catch {
      alert('Trình duyệt không cho phép copy ảnh trực tiếp — hãy dùng nút Tải PNG kế bên.');
    }
  };

  const handleDownloadLayerPng = async (layer: UiLayerItem) => {
    const resp = await fetch(layer.dataUrl);
    const blob = await resp.blob();
    const safeName = layer.name.replace(/[^a-zA-Z0-9_\-\u00C0-\u1EF9 ]/g, '_').trim() || 'layer';
    downloadBlob(blob, `${safeName}.png`);
  };

  const handleSendLayerToVector = (layer: UiLayerItem) => {
    setActiveRaster({
      name: `${layer.name}.png`,
      dataUrl: layer.dataUrl,
      rgba: new Uint8ClampedArray(layer.rgba),
      width: layer.width,
      height: layer.height,
    });
    setOptions((prev) => ({
      ...prev,
      removeBackground: false,
      bgSeeds: [],
      customPalette: [],
      smoothBrushStrokes: [],
    }));
    setTab('vectorize');
    setViewMode('dual');
  };

  const handleDownloadAllPngZip = async () => {
    if (layers.length === 0) return;
    const zip = new JSZip();
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      const resp = await fetch(l.dataUrl);
      const blob = await resp.blob();
      const safeName = l.name.replace(/[^a-zA-Z0-9_\-\u00C0-\u1EF9 ]/g, '_').trim() || `layer_${i + 1}`;
      zip.file(`${String(i + 1).padStart(2, '0')}_${safeName}.png`, blob);
    }
    const out = await zip.generateAsync({ type: 'blob' });
    downloadBlob(out, `${baseFileName}-layers-png.zip`);
  };

  const handleExportMultiLayerSvg = async () => {
    const visibleLayers = layers.filter((l) => l.visible);
    if (visibleLayers.length === 0 || !activeRaster) return;
    setIsExportingMultiSvg(true);
    try {
      const vectorized: { id: string; name: string; result: VectorResult }[] = [];
      for (const l of visibleLayers) {
        const layerOpts: TraceOptions = {
          ...options,
          removeBackground: false,
          bgSeeds: [],
          smoothBrushStrokes: [],
          // Text layers keep crisp sharp protection; illustrations keep smooth rounding
          protectTextAndSharp: l.kind === 'text' ? true : options.protectTextAndSharp,
          roundness: l.kind === 'text' ? 20 : options.roundness,
        };
        const res = await traceImage(l.rgba, l.width, l.height, layerOpts);
        vectorized.push({ id: l.id, name: l.name, result: res });
      }
      const multiSvg = exportMultiLayerSvg(
        activeRaster.width,
        activeRaster.height,
        vectorized,
        options.precision
      );
      downloadBlob(
        new Blob([multiSvg], { type: 'image/svg+xml;charset=utf-8' }),
        `${baseFileName}-multilayer.svg`
      );
    } catch (err) {
      setLayerError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsExportingMultiSvg(false);
    }
  };

  // --- Run Pre-Enhance (Local 2x-8x / Gemini / OpenRouter / OpenAI / Real-ESRGAN) ---
  const handleRunEnhance = async () => {
    if (!originalRaster) return;
    let actionCode: TokenActionCode = 'upscale_cloud_ai';
    if (enhanceConfig.provider === 'local') {
      const useRealEsrgan = (enhanceConfig.localEngine || 'realesrgan') === 'realesrgan';
      if (!useRealEsrgan) {
        actionCode = 'upscale_classic';
      } else if (enhanceConfig.localUpscaleFactor >= 8) {
        actionCode = 'upscale_esrgan_8x';
      } else if (enhanceConfig.localUpscaleFactor >= 4) {
        actionCode = 'upscale_esrgan_4x';
      } else {
        actionCode = 'upscale_esrgan_2x';
      }
    }
    if (!(await chargeTokens(actionCode))) return;
    setIsEnhancing(true);
    setEnhanceError(null);
    setEnhanceSuccess(null);

    try {
      if (enhanceConfig.provider === 'local') {
        const useRealEsrgan = (enhanceConfig.localEngine || 'realesrgan') === 'realesrgan';
        let res: {
          rgba: Uint8ClampedArray;
          width: number;
          height: number;
          actualScale: number;
          label?: string;
        };

        if (useRealEsrgan) {
          setUpscaleProgress(4);
          setUpscaleStatus('Đang khởi động mạng Neural Real-ESRGAN x4plus...');
          const aiRes = await runNeuralRealEsrganUpscale(
            originalRaster.rgba,
            originalRaster.width,
            originalRaster.height,
            enhanceConfig.localUpscaleFactor,
            (pct, msg) => {
              setUpscaleProgress(pct);
              setUpscaleStatus(msg);
            }
          );
          res = {
            rgba: aiRes.rgba,
            width: aiRes.width,
            height: aiRes.height,
            actualScale: aiRes.actualScale,
            label: `${aiRes.modelName} (${aiRes.device.toUpperCase()}, ${(aiRes.durationMs / 1000).toFixed(1)}s)`,
          };
          setUpscaleStatus(null);
        } else {
          res = await enhanceLocal(originalRaster.rgba, originalRaster.width, originalRaster.height, {
            denoiseStrength: enhanceConfig.localDenoise,
            sharpenAmount: enhanceConfig.localSharpen,
            upscaleFactor: enhanceConfig.localUpscaleFactor,
            cleanColors: enhanceConfig.localCleanColors,
          });
        }

        let finalRgba: Uint8ClampedArray = res.rgba;
        let faceSuffix = '';
        if (autoFaceAfterUpscale) {
          try {
            setUpscaleStatus('Đang tự động tìm & làm rõ nét khuôn mặt + tóc (GFPGAN / GPEN)...');
            const faceRes = await runAiFaceRestoration(res.rgba, res.width, res.height, {
              model: faceModel,
              strength: faceStrength / 100,
              hairEyeClarity: 0.28,
              onProgress: (pct, msg) => {
                setUpscaleProgress(pct);
                setUpscaleStatus(msg);
              },
            });
            finalRgba = faceRes.rgba;
            faceSuffix = ` + làm nét ${faceRes.facesRestored} khuôn mặt (${faceRes.modelName})`;
          } catch {
            // No face found — cleanly keep the upscaled result
          }
          setUpscaleStatus(null);
        }

        const fullPngUrl = rgbaToDataUrl(finalRgba, res.width, res.height);
        setUpscaledPngUrl(fullPngUrl);
        setEnhancedSize({ width: res.width, height: res.height });

        // Keep vectorization snappy (<= 2048px) while letting user download full up-to-4096px upscaled PNG!
        const traceRaster =
          Math.max(res.width, res.height) > MAX_TRACE_LONG_EDGE
            ? await decodeImageSourceToRaster(fullPngUrl, originalRaster.name, MAX_TRACE_LONG_EDGE)
            : {
                name: originalRaster.name,
                dataUrl: fullPngUrl,
                rgba: finalRgba,
                width: res.width,
                height: res.height,
              };

        setActiveRaster(traceRaster);
        setIsEnhanced(true);
        setEnhanceSuccess(
          lang === 'vi'
            ? `Đã nâng nét ${res.actualScale}× (${res.width}×${res.height} px)${res.label ? ` bằng ${res.label}` : ''}${faceSuffix} — chuột phải vào ảnh sau làm nét để "Thay thế ảnh gốc" hoặc so sánh trực tiếp!`
            : `Upscaled ${res.actualScale}× (${res.width}×${res.height} px)${res.label ? ` via ${res.label}` : ''}${faceSuffix} — compare Before vs After on canvas!`
        );
      } else {
        let outUrl: string;
        if (enhanceConfig.provider === 'gemini') {
          outUrl = await enhanceWithGemini(originalRaster.dataUrl, enhanceConfig);
        } else if (enhanceConfig.provider === 'openrouter') {
          outUrl = await enhanceWithOpenRouter(originalRaster.dataUrl, enhanceConfig);
        } else if (enhanceConfig.provider === 'openai') {
          outUrl = await enhanceWithOpenAI(originalRaster.dataUrl, enhanceConfig);
        } else if (enhanceConfig.provider === 'pollinations' || enhanceConfig.provider === 'huggingface') {
          const gen = await generateImageFromPrompt(
            enhanceConfig.customPrompt.trim() ||
              'ultra crisp clean vector-ready studio illustration, sharp edges, flat vibrant colors',
            originalRaster.width,
            originalRaster.height,
            enhanceConfig
          );
          outUrl = gen.dataUrl;
        } else {
          outUrl = await enhanceWithCustomEndpoint(originalRaster.dataUrl, enhanceConfig);
        }
        setUpscaledPngUrl(outUrl);
        const enhancedFull = await decodeImageSourceToRaster(outUrl, originalRaster.name, 0);
        setEnhancedSize({ width: enhancedFull.width, height: enhancedFull.height });
        const enhancedRaster =
          Math.max(enhancedFull.width, enhancedFull.height) > MAX_TRACE_LONG_EDGE
            ? await decodeImageSourceToRaster(outUrl, originalRaster.name, MAX_TRACE_LONG_EDGE)
            : enhancedFull;
        setActiveRaster(enhancedRaster);
        setIsEnhanced(true);
        setEnhanceSuccess(
          lang === 'vi'
            ? `AI đã nâng nét thành công (${enhancedFull.width}×${enhancedFull.height} px) — so sánh trực tiếp Ảnh gốc & Sau làm nét trên khung ảnh!`
            : `AI enhanced (${enhancedFull.width}×${enhancedFull.height} px) — compare Before vs After on canvas!`
        );
      }
      setViewMode('dual');
    } catch (err) {
      setEnhanceError(err instanceof Error ? err.message : String(err));
      setUpscaleStatus(null);
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleGenerateNewImage = async (prompt: string) => {
    if (!(await chargeTokens('ai_generate_image'))) return;
    setIsEnhancing(true);
    setEnhanceError(null);
    setEnhanceSuccess(null);
    try {
      const { dataUrl, providerLabel } = await generateImageFromPrompt(prompt, 1024, 1024, enhanceConfig);
      const raster = await decodeImageSourceToRaster(dataUrl, 'ai-generated.png', MAX_TRACE_LONG_EDGE);
      setOriginalRaster(raster);
      setActiveRaster(raster);
      setUpscaledPngUrl(dataUrl);
      setIsEnhanced(false);
      setLayers([]);
      setLastMaskOverlayUrl(null);
      setOptions((prev) => ({ ...prev, bgSeeds: [], customPalette: [], smoothBrushStrokes: [] }));
      setViewMode('dual');
      setEnhanceSuccess(
        `Đã tạo ảnh mới từ ${providerLabel} (${raster.width}×${raster.height}) và tự động chuyển Vector!`
      );
    } catch (err) {
      setEnhanceError(err instanceof Error ? err.message : String(err));
      setUpscaleStatus(null);
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleRevertOriginal = () => {
    if (!originalRaster) return;
    setActiveRaster(originalRaster);
    setIsEnhanced(false);
    setUpscaledPngUrl(null);
    setEnhancedSize({ width: 0, height: 0 });
    setEnhanceSuccess(null);
    setEnhanceError(null);
  };

  /** Dedicated AI Face & Hair Restoration (runs on current upscaled image if available, else original) */
  const handleRunFaceRestore = async () => {
    if (!originalRaster) return;
    if (!(await chargeTokens('face_restore'))) return;
    setIsEnhancing(true);
    setEnhanceError(null);
    setEnhanceSuccess(null);
    setUpscaleProgress(4);
    setUpscaleStatus('Đang quét tìm khuôn mặt & khởi chạy AI làm nét mặt/tóc...');

    try {
      const targetRaster =
        isEnhanced && upscaledPngUrl
          ? await decodeImageSourceToRaster(upscaledPngUrl, originalRaster.name, 0)
          : originalRaster;

      const faceRes = await runAiFaceRestoration(
        targetRaster.rgba,
        targetRaster.width,
        targetRaster.height,
        {
          model: faceModel,
          strength: faceStrength / 100,
          hairEyeClarity: 0.28,
          onProgress: (pct, msg) => {
            setUpscaleProgress(pct);
            setUpscaleStatus(msg);
          },
        }
      );

      const outPngUrl = rgbaToDataUrl(faceRes.rgba, faceRes.width, faceRes.height);
      setUpscaledPngUrl(outPngUrl);
      setEnhancedSize({ width: faceRes.width, height: faceRes.height });

      const traceRaster =
        Math.max(faceRes.width, faceRes.height) > MAX_TRACE_LONG_EDGE
          ? await decodeImageSourceToRaster(outPngUrl, originalRaster.name, MAX_TRACE_LONG_EDGE)
          : {
              name: originalRaster.name,
              dataUrl: outPngUrl,
              rgba: faceRes.rgba,
              width: faceRes.width,
              height: faceRes.height,
            };

      setActiveRaster(traceRaster);
      setIsEnhanced(true);
      setViewMode('dual');
      setUpscaleStatus(null);
      setEnhanceSuccess(
        lang === 'vi'
          ? `Đã làm rõ nét ${faceRes.facesRestored} khuôn mặt & chi tiết tóc bằng ${faceRes.modelName} (${faceRes.device.toUpperCase()}, ${(faceRes.durationMs / 1000).toFixed(1)}s) — giữ nguyên 100% nền gốc! Chuột phải ảnh để "Thay thế ảnh gốc".`
          : `Restored ${faceRes.facesRestored} face(s) & hair via ${faceRes.modelName} (${faceRes.device.toUpperCase()}, ${(faceRes.durationMs / 1000).toFixed(1)}s)!`
      );
    } catch (err) {
      setEnhanceError(err instanceof Error ? err.message : String(err));
      setUpscaleStatus(null);
    } finally {
      setIsEnhancing(false);
    }
  };

  /** Snapshot current image state onto Undo stack before mutating originalRaster */
  const pushCurrentImageSnapshot = useCallback(
    (label: string) => {
      if (!originalRaster || !activeRaster) return;
      const snap: ImageHistorySnapshot = {
        originalRaster,
        activeRaster,
        isEnhanced,
        upscaledPngUrl,
        enhancedSize,
        label,
      };
      setImageUndoStack((prev) => [...prev.slice(-14), snap]);
      setImageRedoStack([]);
    },
    [originalRaster, activeRaster, isEnhanced, upscaledPngUrl, enhancedSize]
  );

  /** Promote the Upscaled/Enhanced image to become the new Original source image (undoable!) */
  const handlePromoteEnhancedToOriginal = async () => {
    if (!originalRaster || !upscaledPngUrl) return;
    setIsEnhancing(true);
    setEnhanceError(null);
    try {
      pushCurrentImageSnapshot(
        `Ảnh gốc ${originalRaster.width}×${originalRaster.height} (trước khi đặt bản Upscale)`
      );
      const promotedFull = await decodeImageSourceToRaster(upscaledPngUrl, originalRaster.name, 0);
      const promotedTrace =
        Math.max(promotedFull.width, promotedFull.height) > MAX_TRACE_LONG_EDGE
          ? await decodeImageSourceToRaster(upscaledPngUrl, originalRaster.name, MAX_TRACE_LONG_EDGE)
          : promotedFull;

      setOriginalRaster(promotedFull);
      setActiveRaster(promotedTrace);
      setIsEnhanced(false);
      setUpscaledPngUrl(null);
      setEnhancedSize({ width: 0, height: 0 });
      setLayers([]);
      setLastMaskOverlayUrl(null);
      setLastInpaintMask(null);
      setEnhanceSuccess(
        lang === 'vi'
          ? `Đã chuyển ảnh sau Upscale (${promotedFull.width}×${promotedFull.height} px) thành Ảnh gốc mới! Bấm "Hoàn tác" bất cứ lúc nào để quay lại ảnh cũ.`
          : `Promoted upscaled image (${promotedFull.width}×${promotedFull.height} px) to New Original! Click Undo anytime to revert.`
      );
    } catch (err) {
      setEnhanceError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsEnhancing(false);
    }
  };

  /** Undo last original-image replacement (Upscale promotion or Photo Studio commit) */
  const handleUndoImage = useCallback(() => {
    if (imageUndoStack.length === 0 || !originalRaster || !activeRaster) return;
    const prev = imageUndoStack[imageUndoStack.length - 1];
    const currentSnap: ImageHistorySnapshot = {
      originalRaster,
      activeRaster,
      isEnhanced,
      upscaledPngUrl,
      enhancedSize,
      label: `Ảnh ${originalRaster.width}×${originalRaster.height}`,
    };
    setImageRedoStack((r) => [...r.slice(-14), currentSnap]);
    setImageUndoStack((u) => u.slice(0, -1));
    setOriginalRaster(prev.originalRaster);
    setActiveRaster(prev.activeRaster);
    setIsEnhanced(prev.isEnhanced);
    setUpscaledPngUrl(prev.upscaledPngUrl);
    setEnhancedSize(prev.enhancedSize);
    setLayers([]);
    setLastMaskOverlayUrl(null);
    setLastInpaintMask(null);
    setEnhanceSuccess(
      lang === 'vi'
        ? `Đã hoàn tác về: ${prev.label}`
        : `Reverted to: ${prev.label}`
    );
  }, [imageUndoStack, originalRaster, activeRaster, isEnhanced, upscaledPngUrl, enhancedSize, lang]);

  /** Redo undone original-image replacement */
  const handleRedoImage = useCallback(() => {
    if (imageRedoStack.length === 0 || !originalRaster || !activeRaster) return;
    const next = imageRedoStack[imageRedoStack.length - 1];
    const currentSnap: ImageHistorySnapshot = {
      originalRaster,
      activeRaster,
      isEnhanced,
      upscaledPngUrl,
      enhancedSize,
      label: `Ảnh ${originalRaster.width}×${originalRaster.height}`,
    };
    setImageUndoStack((u) => [...u.slice(-14), currentSnap]);
    setImageRedoStack((r) => r.slice(0, -1));
    setOriginalRaster(next.originalRaster);
    setActiveRaster(next.activeRaster);
    setIsEnhanced(next.isEnhanced);
    setUpscaledPngUrl(next.upscaledPngUrl);
    setEnhancedSize(next.enhancedSize);
    setLayers([]);
    setLastMaskOverlayUrl(null);
    setLastInpaintMask(null);
    setEnhanceSuccess(
      lang === 'vi'
        ? `Đã làm lại: ${next.label}`
        : `Redid: ${next.label}`
    );
  }, [imageRedoStack, originalRaster, activeRaster, isEnhanced, upscaledPngUrl, enhancedSize, lang]);

  /** Apply an edited image from Photo Studio (inline or separate browser tab) back into VectorForge */
  const handleApplyFromPhotoStudio = useCallback(
    async (res: { name: string; dataUrl: string; width: number; height: number }) => {
      try {
        if (originalRaster && activeRaster) {
          pushCurrentImageSnapshot(
            `Ảnh gốc ${originalRaster.width}×${originalRaster.height} (trước khi chỉnh Photo Studio)`
          );
        }
        const fullRaster = await decodeImageSourceToRaster(res.dataUrl, res.name, 0);
        const traceRaster =
          Math.max(fullRaster.width, fullRaster.height) > MAX_TRACE_LONG_EDGE
            ? await decodeImageSourceToRaster(res.dataUrl, res.name, MAX_TRACE_LONG_EDGE)
            : fullRaster;
        setOriginalRaster(fullRaster);
        setActiveRaster(traceRaster);
        setIsEnhanced(false);
        setUpscaledPngUrl(null);
        setEnhancedSize({ width: 0, height: 0 });
        setLayers([]);
        setLastMaskOverlayUrl(null);
        setLastInpaintMask(null);
        setPhotoStudioOpen(false);
        setEnhanceSuccess(
          lang === 'vi'
            ? `Đã nhận ảnh từ Photo Studio (${fullRaster.width}×${fullRaster.height} px) làm ảnh gốc mới! (Bấm Hoàn tác để quay lại ảnh cũ)`
            : `Applied Photo Studio edit (${fullRaster.width}×${fullRaster.height} px) as source image!`
        );
      } catch (err) {
        console.error(err);
      }
    },
    [originalRaster, activeRaster, pushCurrentImageSnapshot, lang]
  );

  // Listen for live BroadcastChannel results sent back from a separate Photo Studio browser tab!
  useEffect(() => {
    return subscribeStudioApply(async (msg) => {
      try {
        const payload = await loadStudioSession(msg.sessionId);
        if (payload) {
          await handleApplyFromPhotoStudio({
            name: payload.name,
            dataUrl: payload.dataUrl,
            width: payload.width,
            height: payload.height,
          });
        }
      } catch (err) {
        console.error('Failed to sync from Photo Studio tab:', err);
      }
    });
  }, [handleApplyFromPhotoStudio]);

  /** Open Photo Studio in-app dedicated workspace OR pop out to a real separate browser tab */
  const getCurrentPhotoSeed = useCallback((): PhotoEditorInitialImage | null => {
    if (isEnhanced && upscaledPngUrl && originalRaster) {
      return {
        name: originalRaster.name,
        dataUrl: upscaledPngUrl,
        width: enhancedSize.width || activeRaster?.width,
        height: enhancedSize.height || activeRaster?.height,
      };
    }
    if (originalRaster) {
      return {
        name: originalRaster.name,
        dataUrl: originalRaster.dataUrl,
        width: originalRaster.width,
        height: originalRaster.height,
      };
    }
    return null;
  }, [isEnhanced, upscaledPngUrl, originalRaster, enhancedSize, activeRaster]);

  const handleOpenPhotoStudioInline = () => {
    setPhotoStudioSeed(getCurrentPhotoSeed());
    setPhotoStudioOpen(true);
  };

  const handlePopOutPhotoStudioTab = async (overrideSeed?: {
    name: string;
    dataUrl: string;
    width: number;
    height: number;
  }) => {
    const seed = overrideSeed || getCurrentPhotoSeed();
    const sid = `vf-${Date.now()}`;
    if (seed) {
      await saveStudioSession({
        id: sid,
        name: seed.name,
        dataUrl: seed.dataUrl,
        width: seed.width || 0,
        height: seed.height || 0,
        updatedAt: Date.now(),
      });
    }
    const url = `${window.location.origin}${window.location.pathname}?studio=photo${seed ? `&session=${encodeURIComponent(sid)}` : ''}`;
    const win = window.open(url, '_blank', 'noopener');
    if (!win) {
      // Popup blocked fallback: open dedicated full-screen Photo Studio inside current window
      setPhotoStudioSeed(seed);
      setPhotoStudioOpen(true);
    } else {
      setPhotoStudioOpen(false);
    }
  };

  /** Convert any canvas target ('original' | 'enhanced' | 'vector' | 'layers') into a crisp PNG Blob */
  const resolveTargetPngBlob = useCallback(
    async (target: CanvasCopyTarget): Promise<Blob> => {
      if (target === 'original') {
        const src = originalRaster?.dataUrl || activeRaster?.dataUrl;
        if (!src) throw new Error('Chưa có ảnh gốc.');
        return (await fetch(src)).blob();
      }
      if (target === 'enhanced') {
        const src = upscaledPngUrl || activeRaster?.dataUrl;
        if (!src) throw new Error('Chưa có ảnh đã làm nét.');
        return (await fetch(src)).blob();
      }
      if (target === 'layers' && layers.length > 0 && activeRaster) {
        const canvas = document.createElement('canvas');
        canvas.width = activeRaster.width;
        canvas.height = activeRaster.height;
        const ctx = canvas.getContext('2d')!;
        const visible = [...layers].reverse().filter((l) => l.visible);
        for (const l of visible) {
          const img = new Image();
          await new Promise<void>((res, rej) => {
            img.onload = () => res();
            img.onerror = () => rej(new Error('Lỗi dựng ảnh Layer.'));
            img.src = l.dataUrl;
          });
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }
        return await new Promise<Blob>((res, rej) =>
          canvas.toBlob((b) => (b ? res(b) : rej(new Error('Không tạo được PNG.'))), 'image/png')
        );
      }
      // target === 'vector': rasterize preview SVG at full crisp resolution to PNG!
      if (!vectorResult || !previewSvgString) throw new Error('Chưa có kết quả Vector.');
      const svgBlob = new Blob([previewSvgString], { type: 'image/svg+xml;charset=utf-8' });
      const svgUrl = URL.createObjectURL(svgBlob);
      try {
        const img = new Image();
        await new Promise<void>((res, rej) => {
          img.onload = () => res();
          img.onerror = () => rej(new Error('Không dựng được ảnh PNG từ SVG.'));
          img.src = svgUrl;
        });
        const canvas = document.createElement('canvas');
        canvas.width = vectorResult.width;
        canvas.height = vectorResult.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return await new Promise<Blob>((res, rej) =>
          canvas.toBlob((b) => (b ? res(b) : rej(new Error('Không xuất được PNG.'))), 'image/png')
        );
      } finally {
        URL.revokeObjectURL(svgUrl);
      }
    },
    [originalRaster, activeRaster, upscaledPngUrl, layers, vectorResult, previewSvgString]
  );

  const handleCopyImagePng = useCallback(
    async (target: CanvasCopyTarget) => {
      const blob = await resolveTargetPngBlob(target);
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      } catch {
        throw new Error('Trình duyệt chặn Clipboard ảnh — hãy dùng nút Tải PNG ngay bên dưới.');
      }
    },
    [resolveTargetPngBlob]
  );

  // Multi-format Export Helpers
  const baseFileName = useMemo(() => {
    const raw = activeRaster?.name || 'vectorforge-output';
    return raw.replace(/\.[^.]+$/, '');
  }, [activeRaster]);

  const handleDownloadImagePng = useCallback(
    async (target: CanvasCopyTarget) => {
      const blob = await resolveTargetPngBlob(target);
      const suffix =
        target === 'original'
          ? 'original'
          : target === 'enhanced'
          ? 'upscaled'
          : target === 'layers'
          ? 'layers'
          : 'vector';
      downloadBlob(blob, `${baseFileName}-${suffix}.png`);
    },
    [resolveTargetPngBlob, baseFileName]
  );

  const handleDownloadUpscaledPng = async () => {
    if (!upscaledPngUrl) return;
    const resp = await fetch(upscaledPngUrl);
    const blob = await resp.blob();
    downloadBlob(blob, `${baseFileName}-enhanced.png`);
  };

  const handleExport = async (format: ExportFormat) => {
    if (!vectorResult) return;
    if (!(await chargeTokens('vector_export'))) return;
    if (format === 'svg') {
      downloadBlob(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }), `${baseFileName}.svg`);
    } else if (format === 'ai') {
      const ai = exportToAi(vectorResult, options.precision);
      downloadBlob(new Blob([ai], { type: 'application/postscript' }), `${baseFileName}.ai`);
    } else if (format === 'eps') {
      const eps = exportToEps(vectorResult, options.precision);
      downloadBlob(new Blob([eps], { type: 'application/postscript' }), `${baseFileName}.eps`);
    } else if (format === 'pdf') {
      const pdf = exportToPdf(vectorResult, options.precision);
      downloadBlob(new Blob([pdf.buffer as ArrayBuffer], { type: 'application/pdf' }), `${baseFileName}.pdf`);
    } else if (format === 'dxf') {
      const dxf = exportToDxf(vectorResult);
      downloadBlob(new Blob([dxf], { type: 'application/dxf' }), `${baseFileName}.dxf`);
    }
  };

  const handleCopySvg = async () => {
    if (!svgString) return;
    if (!(await chargeTokens('vector_export'))) return;
    try {
      await navigator.clipboard.writeText(svgString);
      setCopiedFeedback(true);
      setTimeout(() => setCopiedFeedback(false), 2000);
    } catch {
      alert('Trình duyệt chặn quyền Clipboard. Hãy dùng nút Tải .SVG.');
    }
  };

  // Batch Processing Runner -> ZIP download
  const handleRunBatch = async () => {
    if (batchQueue.length === 0 || isBatchRunning) return;
    if (!(await chargeTokens('batch_item', batchQueue.length * TOKEN_ACTIONS.batch_item.cost))) return;
    setIsBatchRunning(true);
    const zip = new JSZip();

    for (let i = 0; i < batchQueue.length; i++) {
      const item = batchQueue[i];
      setBatchQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: 'run' } : x)));
      try {
        const dataUrl = await new Promise<string>((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(String(r.result));
          r.onerror = () => rej(new Error('Read error'));
          r.readAsDataURL(item.file);
        });
        const raster = await decodeImageSourceToRaster(dataUrl, item.file.name);
        const stem = item.file.name.replace(/\.[^.]+$/, '');
        if (batchFormat === 'png') {
          const enh = await enhanceLocal(raster.rgba, raster.width, raster.height, {
            denoiseStrength: enhanceConfig.localDenoise,
            sharpenAmount: enhanceConfig.localSharpen,
            upscaleFactor: enhanceConfig.localUpscaleFactor,
            cleanColors: enhanceConfig.localCleanColors,
          });
          const pngUrl = rgbaToDataUrl(enh.rgba, enh.width, enh.height);
          const blob = await (await fetch(pngUrl)).blob();
          zip.file(`${stem}-upscaled.png`, blob);
        } else {
          const result = await traceImage(raster.rgba, raster.width, raster.height, options);
          if (batchFormat === 'svg') zip.file(`${stem}.svg`, exportToSvg(result, options.precision, true));
          else if (batchFormat === 'ai') zip.file(`${stem}.ai`, exportToAi(result, options.precision));
          else if (batchFormat === 'eps') zip.file(`${stem}.eps`, exportToEps(result, options.precision));
          else if (batchFormat === 'pdf') zip.file(`${stem}.pdf`, exportToPdf(result, options.precision));
          else if (batchFormat === 'dxf') zip.file(`${stem}.dxf`, exportToDxf(result));
        }

        setBatchQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: 'done' } : x)));
      } catch (err) {
        setBatchQueue((q) =>
          q.map((x) => (x.id === item.id ? { ...x, status: 'err', error: String(err) } : x))
        );
      }
    }

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `vectorforge-batch-${batchFormat}.zip`);
    setIsBatchRunning(false);
  };

  const effective = resolveEffectiveOptions(options);
  const filmstripItems: FilmstripItem[] = useMemo(
    () =>
      batchQueue.map((item) => ({
        id: item.id,
        name: item.file.name,
        thumbUrl: item.thumbUrl,
        active: item.id === activeBatchId,
      })),
    [batchQueue, activeBatchId]
  );

  return (
    <div className="app-shell">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.bmp,.gif,.avif,.jfif,.svg"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files) handleFilesDropped(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={batchInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.bmp,.gif,.avif,.jfif,.svg"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files) appendBatchFiles(e.target.files, true);
          e.target.value = '';
        }}
      />

      {/* Top Navigation Bar */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Sparkles size={16} />
          </div>
          <span>VectorForge</span>
          <span className="brand-badge">{t.subtitle}</span>
        </div>

        <div className="topbar-center">
          {activeRaster && (
            <div className="file-pill">
              <strong>{activeRaster.name}</strong>
              <span>
                {activeRaster.width}×{activeRaster.height}
              </span>
              {isEnhanced && <span className="enhanced-tag">{t.enhancedBadge}</span>}
              <button
                type="button"
                className="file-close-btn"
                onClick={handleCloseImage}
                title={t.closeImage}
              >
                <X size={12} />
              </button>
            </div>
          )}
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowGuideModal(true)}
            title="Hướng dẫn sử dụng nhanh các tính năng & phím tắt"
          >
            <BookOpen size={13} />
            Hướng dẫn
          </button>
          {account && (
            <>
              <button
                type="button"
                className={`vf-token-pill ${
                  isAccountUnlimited(account) ? 'admin' : account.tokens < 50 ? 'low' : ''
                }`}
                onClick={() => setTokenModalState({ open: true, shortage: null })}
                title="Xem số dư Token, bảng giá từng thao tác & nhóm Zalo hỗ trợ/gia hạn"
              >
                <Coins size={13} />
                {isAccountUnlimited(account)
                  ? isAdminEmail(account.email)
                    ? 'Admin ∞'
                    : 'Pro ∞'
                  : account.isGuest
                  ? `Dùng thử: ${account.tokens.toLocaleString()} Token`
                  : `${account.tokens.toLocaleString()} Token`}
              </button>
              {account.isGuest && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    setAuthModalMode('register');
                    setForceShowAuthModal(true);
                  }}
                  title="Đăng ký tài khoản miễn phí nhận ngay 1.000 Token + tự hồi 300 Token mỗi ngày"
                >
                  <UserPlus size={13} />
                  Đăng ký (+1.000)
                </button>
              )}
              {isAdminEmail(account.email) && (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{
                    background: 'rgba(16, 185, 129, 0.18)',
                    borderColor: 'rgba(52, 211, 153, 0.5)',
                    color: '#a7f3d0',
                  }}
                  onClick={() => setShowAdminModal(true)}
                  title="Bảng Quản Trị Admin: xem toàn bộ tài khoản, gia hạn & cấp Token"
                >
                  <Shield size={13} />
                  Quản trị
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={async () => {
                  await signOutAccount();
                  setAccount(null);
                  setShowAdminModal(false);
                  setForceShowAuthModal(false);
                }}
                title={account.isGuest ? 'Đăng nhập / Đổi tài khoản' : `Đăng xuất (${account.email})`}
              >
                <LogOut size={13} />
              </button>
            </>
          )}
          {imageUndoStack.length > 0 && (
            <button
              className="btn btn-sm"
              onClick={handleUndoImage}
              title={
                imageUndoStack[imageUndoStack.length - 1]?.label
                  ? `Hoàn tác về: ${imageUndoStack[imageUndoStack.length - 1].label}`
                  : 'Hoàn tác ảnh trước đó'
              }
            >
              <Undo2 size={13} />
              {lang === 'vi' ? 'Hoàn tác' : 'Undo'}
            </button>
          )}
          <button
            className="btn btn-sm"
            style={{
              background: 'linear-gradient(135deg, rgba(6, 182, 212, 0.2), rgba(99, 102, 241, 0.22))',
              borderColor: 'rgba(56, 189, 248, 0.45)',
              color: '#bae6fd',
            }}
            onClick={handleOpenPhotoStudioInline}
            title={
              lang === 'vi'
                ? 'Mở Photo Studio (Tab chỉnh sửa ảnh độc lập: ánh sáng, màu sắc, bão hòa, RGB, sắc nét, khoanh vùng Blur & Xóa vật thể AI)'
                : 'Open isolated Photo Studio (Light, Color, RGB, Sharpen, Selective Blur & AI Erase)'
            }
          >
            <ImageIcon size={13} />
            {lang === 'vi' ? 'Chỉnh sửa ảnh' : 'Photo Studio'}
          </button>
          <button
            className="btn btn-sm"
            onClick={() => handlePopOutPhotoStudioTab()}
            title={
              lang === 'vi'
                ? 'Mở Photo Studio ra 1 tab trình duyệt riêng biệt (đồng bộ 2 chiều về VectorForge)'
                : 'Open Photo Studio in a separate browser tab'
            }
          >
            <ExternalLink size={13} />
          </button>
          <button className="btn btn-sm" onClick={() => fileInputRef.current?.click()}>
            <FolderOpen size={13} />
            {t.openImage}
          </button>
          <button className="btn btn-sm" onClick={handlePasteButton}>
            <Clipboard size={13} />
            {t.pasteClipboard}
          </button>
          <button
            className="btn btn-sm"
            onClick={() => setLang((l) => (l === 'vi' ? 'en' : 'vi'))}
            title="Switch Language"
          >
            <Globe size={13} />
            {lang.toUpperCase()}
          </button>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <div className="workspace">
        <CanvasStage
          imageDataUrl={activeRaster?.dataUrl ?? null}
          imageWidth={activeRaster?.width ?? 0}
          imageHeight={activeRaster?.height ?? 0}
          originalBitmapUrl={originalRaster?.dataUrl ?? null}
          originalWidth={originalRaster?.width ?? 0}
          originalHeight={originalRaster?.height ?? 0}
          enhancedBitmapUrl={upscaledPngUrl}
          enhancedWidth={enhancedSize.width || activeRaster?.width || 0}
          enhancedHeight={enhancedSize.height || activeRaster?.height || 0}
          isEnhanced={isEnhanced}
          compareMode={tab === 'enhance' ? 'enhance' : 'vector'}
          vectorResult={vectorResult}
          svgString={previewSvgString}
          layers={layers}
          filmstripItems={filmstripItems}
          onSelectFilmstripItem={handleSelectBatchItem}
          viewMode={viewMode}
          setViewMode={setViewMode}
          showPaths={showPaths}
          setShowPaths={setShowPaths}
          pickTool={pickTool}
          onCancelPickTool={() => setPickTool('none')}
          onCanvasPixelClick={handleCanvasPixelClick}
          bgSeeds={options.bgSeeds}
          brushStrokes={options.smoothBrushStrokes}
          brushRadius={brushRadius}
          showBrushOverlay={showBrushOverlay}
          onCommitBrushStroke={handleCommitBrushStroke}
          onCommitBoxCutout={handleCommitBoxCutout}
          isTracing={isTracing || isDecomposing}
          onFilesDropped={handleFilesDropped}
          onOpenPicker={() => fileInputRef.current?.click()}
          onPasteClick={handlePasteButton}
          onLoadDemo={handleLoadDemo}
          onCopyImagePng={handleCopyImagePng}
          onDownloadImagePng={handleDownloadImagePng}
          onPromoteEnhancedToOriginal={handlePromoteEnhancedToOriginal}
          onCopySvg={handleCopySvg}
          onDownloadSvg={() => handleExport('svg')}
          t={t}
        />

        {/* Right Inspector Sidebar */}
        <aside className="sidebar">
          <nav className="sidebar-tabs">
            <button
              className={`sidebar-tab ${tab === 'vectorize' ? 'active' : ''}`}
              onClick={() => setTab('vectorize')}
            >
              <Sliders size={15} />
              <span>{t.tabVectorize}</span>
            </button>
            <button
              className={`sidebar-tab ${tab === 'layers' ? 'active' : ''}`}
              onClick={() => setTab('layers')}
            >
              <Layers size={15} />
              <span>{lang === 'vi' ? 'Tách Layer' : 'Layers'}</span>
            </button>
            <button
              className={`sidebar-tab ${tab === 'enhance' ? 'active' : ''}`}
              onClick={() => setTab('enhance')}
            >
              <Wand2 size={15} />
              <span>{lang === 'vi' ? 'Upscale AI' : 'Enhance'}</span>
            </button>
            <button
              className={`sidebar-tab ${tab === 'batch' ? 'active' : ''}`}
              onClick={() => setTab('batch')}
            >
              <Package size={15} />
              <span>{t.tabBatch}</span>
            </button>
            <button
              className={`sidebar-tab ${tab === 'export' ? 'active' : ''}`}
              onClick={() => setTab('export')}
            >
              <Download size={15} />
              <span>{t.tabExport}</span>
            </button>
          </nav>

          <div className="sidebar-body">
            {tab === 'vectorize' && (
              <>
                {/* 4 One-Click Quick Presets */}
                <div className="panel-section">
                  <div className="section-title">
                    <span>{lang === 'vi' ? 'Cấu hình nhanh (1 chạm)' : 'Quick Presets'}</span>
                  </div>
                  <div className="preset-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                    <button
                      type="button"
                      className={`preset-btn ${activePreset === 'cartoon' ? 'active' : ''}`}
                      onClick={() => applyQuickPreset('cartoon')}
                      title="32 màu, nét bo mượt cho tranh hoạt hình & 3D"
                    >
                      <Palette size={14} />
                      <span>{lang === 'vi' ? 'Hoạt hình' : 'Cartoon'}</span>
                    </button>
                    <button
                      type="button"
                      className={`preset-btn ${activePreset === 'photo' ? 'active' : ''}`}
                      onClick={() => applyQuickPreset('photo')}
                      title="64 màu, tối ưu số điểm neo cho ảnh chụp"
                    >
                      <Camera size={14} />
                      <span>{lang === 'vi' ? 'Ảnh chụp' : 'Photo'}</span>
                    </button>
                    <button
                      type="button"
                      className={`preset-btn ${activePreset === 'text' ? 'active' : ''}`}
                      onClick={() => applyQuickPreset('text')}
                      title="Lõi Hình học chuẩn: thẳng cạnh sao/khung, tròn vòng cung, sắc nét chữ & logo"
                    >
                      <Type size={14} />
                      <span>{lang === 'vi' ? 'Logo / Text' : 'Logo & Text'}</span>
                    </button>
                    <button
                      type="button"
                      className={`preset-btn ${activePreset === 'ultra' ? 'active' : ''}`}
                      style={
                        activePreset === 'ultra'
                          ? { borderColor: '#f59e0b', background: 'rgba(245, 158, 11, 0.2)', color: '#fde68a' }
                          : { borderColor: 'rgba(245, 158, 11, 0.35)' }
                      }
                      onClick={() => applyQuickPreset('ultra')}
                      title="Không giới hạn màu, giữ tối đa điểm ảnh (2048px) & chi tiết bám sát ảnh gốc nhất"
                    >
                      <Zap size={14} color="#fbbf24" />
                      <span>{lang === 'vi' ? 'Tối đa (Siêu nét)' : 'Max Fidelity'}</span>
                    </button>
                  </div>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 7,
                      fontSize: 11.5,
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      marginTop: 2,
                    }}
                    title="Chuyên dụng cho Logo / Hình khối rõ ràng: ép cạnh thẳng tắp (hết uốn éo ngôi sao), phục hồi đỉnh nhọn và làm tròn chuẩn vòng cung"
                  >
                    <input
                      type="checkbox"
                      checked={effective.geometricFit}
                      onChange={(e) => {
                        setActivePreset(null);
                        setOptions((prev) => ({
                          ...prev,
                          geometricFit: e.target.checked,
                          artworkType: e.target.checked ? 'artwork' : 'illustration',
                        }));
                      }}
                    />
                    <span>
                      {lang === 'vi'
                        ? 'Lõi Hình học Logo/Text (Thẳng nét, tròn cung, sắc góc)'
                        : 'Geometric Logo Engine (Crisp lines, corners & arcs)'}
                    </span>
                  </label>

                  {fileLoadError && <div className="alert-box alert-error">{fileLoadError}</div>}
                </div>

                {/* Wizard Mode */}
                <div className="panel-section">
                  <div className="section-title">
                    <span>{t.modeTitle}</span>
                  </div>
                  <div className="segmented cols-3">
                    {(['auto', 'basic', 'advanced'] as WizardMode[]).map((m) => (
                      <button
                        key={m}
                        className={`seg-btn ${options.mode === m ? 'active' : ''}`}
                        onClick={() => {
                          setActivePreset(null);
                          if (m === 'auto') {
                            setOptions((prev) => ({
                              ...prev,
                              mode: 'auto',
                              artworkType: 'illustration',
                              detail: 'medium',
                              colorMode: 'unlimited',
                            }));
                          } else if (m === 'advanced') {
                            setOptions((prev) => ({
                              ...resolveEffectiveOptions(prev),
                              mode: 'advanced',
                            }));
                          } else {
                            setOptions((prev) => ({ ...prev, mode: 'basic' }));
                          }
                        }}
                      >
                        {m === 'auto' ? t.modeAuto : m === 'basic' ? t.modeBasic : t.modeAdvanced}
                      </button>
                    ))}
                  </div>

                  {options.mode !== 'auto' && (
                    <>
                      <div className="field">
                        <div className="field-row">
                          <span>{t.artworkTitle}</span>
                        </div>
                        <div className="segmented cols-2">
                          {(['artwork', 'illustration'] as ArtworkType[]).map((at) => (
                            <button
                              key={at}
                              className={`seg-btn ${options.artworkType === at ? 'active' : ''}`}
                              onClick={() => {
                                setActivePreset(null);
                                setOptions((prev) => ({ ...prev, artworkType: at }));
                              }}
                            >
                              {at === 'artwork' ? t.typeArtwork : t.typeIllustration}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="field">
                        <div className="field-row">
                          <span>{t.detailTitle}</span>
                        </div>
                        <div className="segmented cols-3">
                          {(['low', 'medium', 'high'] as DetailLevel[]).map((d) => (
                            <button
                              key={d}
                              className={`seg-btn ${options.detail === d ? 'active' : ''}`}
                              onClick={() => {
                                setActivePreset(null);
                                setOptions((prev) => {
                                  const next = { ...prev, detail: d };
                                  return prev.mode === 'advanced'
                                    ? {
                                        ...resolveEffectiveOptions({ ...next, mode: 'basic' }),
                                        mode: 'advanced',
                                      }
                                    : next;
                                });
                              }}
                            >
                              {d === 'low' ? t.detailLow : d === 'medium' ? t.detailMedium : t.detailHigh}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* Color Mode & Palette Selection (2..64) */}
                <div className="panel-section">
                  <div className="section-title">
                    <span>{t.colorsTitle}</span>
                  </div>
                  <div className="segmented cols-2">
                    <button
                      className={`seg-btn ${options.colorMode === 'unlimited' ? 'active' : ''}`}
                      onClick={() => setOptions((prev) => ({ ...prev, colorMode: 'unlimited' }))}
                    >
                      {t.unlimitedColors}
                    </button>
                    <button
                      className={`seg-btn ${options.colorMode === 'custom' ? 'active' : ''}`}
                      onClick={() => setOptions((prev) => ({ ...prev, colorMode: 'custom' }))}
                    >
                      {t.customColors}
                    </button>
                  </div>

                  {options.colorMode === 'custom' && (
                    <PalettePanel
                      suggestedPalettes={suggestedPalettes}
                      customPalette={options.customPalette}
                      onSelectPalette={(colors) =>
                        setOptions((prev) => ({ ...prev, customPalette: colors }))
                      }
                      onGenerateExactK={handleGenerateExactK}
                      onUpdateColor={(idx, color) =>
                        setOptions((prev) => {
                          const cp = [...prev.customPalette];
                          cp[idx] = color;
                          return { ...prev, customPalette: cp };
                        })
                      }
                      onAddColor={() =>
                        setOptions((prev) => ({
                          ...prev,
                          customPalette: [...prev.customPalette, { r: 79, g: 140, b: 255 }],
                        }))
                      }
                      onRemoveColor={(idx) =>
                        setOptions((prev) => ({
                          ...prev,
                          customPalette: prev.customPalette.filter((_, i) => i !== idx),
                        }))
                      }
                      eyedropperActive={pickTool === 'eyedropper'}
                      onToggleEyedropper={() => {
                        setPickTool((p) => {
                          const next = p === 'eyedropper' ? 'none' : 'eyedropper';
                          if (next === 'eyedropper' && viewMode === 'vector') {
                            setViewMode('dual');
                          }
                          return next;
                        });
                      }}
                      t={t}
                    />
                  )}
                </div>

                {/* Curve Rounding, Auto Text Protect & Local Smooth Brush */}
                <div className="panel-section">
                  <div className="section-title">
                    <span>{t.curvePolishTitle}</span>
                    {vectorResult &&
                      options.protectTextAndSharp &&
                      vectorResult.stats.protectedRegions > 0 && (
                        <span style={{ color: '#4ade80', fontSize: 10.5 }}>
                          <ShieldCheck size={11} style={{ display: 'inline', marginRight: 3 }} />
                          {vectorResult.stats.protectedRegions} vùng chữ/vuông
                        </span>
                      )}
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={options.protectTextAndSharp}
                      onChange={(e) =>
                        setOptions((prev) => ({ ...prev, protectTextAndSharp: e.target.checked }))
                      }
                    />
                    <span>
                      {lang === 'vi'
                        ? 'Tự bảo vệ Chữ & Góc vuông (giữ thẳng & sắc nét)'
                        : 'Auto Protect Text & Rectilinear Shapes'}
                    </span>
                  </label>

                  <div className="field">
                    <div className="field-row">
                      <span>{t.roundnessLabel}</span>
                      <strong>{options.roundness}%</strong>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={options.roundness}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          roundness: Number(e.target.value),
                          smoothIterations: Math.round(1 + (Number(e.target.value) / 100) * 5),
                        }))
                      }
                    />
                  </div>

                  <div className="field">
                    <div className="field-row">
                      <span>{t.simplifyLabel}</span>
                      <strong>{options.simplifyLevel}%</strong>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={options.simplifyLevel}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          simplifyLevel: Number(e.target.value),
                        }))
                      }
                    />
                  </div>

                  {/* Local Smooth Brush */}
                  <div
                    style={{
                      borderTop: '1px solid var(--border)',
                      paddingTop: 9,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${pickTool === 'smooth-brush' ? 'btn-primary' : ''}`}
                        style={{
                          flex: 1,
                          ...(pickTool === 'smooth-brush'
                            ? { background: '#8b5cf6', borderColor: '#8b5cf6' }
                            : {}),
                        }}
                        disabled={!activeRaster}
                        onClick={() =>
                          setPickTool((p) => (p === 'smooth-brush' ? 'none' : 'smooth-brush'))
                        }
                      >
                        <Paintbrush size={13} />
                        {lang === 'vi' ? 'Cọ làm tròn nét cục bộ' : 'Local Smooth Brush'}
                      </button>
                      {options.smoothBrushStrokes.length > 0 && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm"
                            title="Hoàn tác nét cọ cuối"
                            onClick={() =>
                              setOptions((prev) => ({
                                ...prev,
                                smoothBrushStrokes: prev.smoothBrushStrokes.slice(0, -1),
                              }))
                            }
                          >
                            <Undo2 size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            title="Xóa toàn bộ vùng cọ"
                            onClick={() =>
                              setOptions((prev) => ({ ...prev, smoothBrushStrokes: [] }))
                            }
                          >
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                    </div>

                    {(pickTool === 'smooth-brush' || options.smoothBrushStrokes.length > 0) && (
                      <>
                        <div className="field">
                          <div className="field-row">
                            <span>{lang === 'vi' ? 'Kích cỡ cọ' : 'Brush Size'}</span>
                            <strong>{brushRadius} px</strong>
                          </div>
                          <input
                            type="range"
                            min={12}
                            max={140}
                            value={brushRadius}
                            onChange={(e) => setBrushRadius(Number(e.target.value))}
                          />
                        </div>
                        <div className="field">
                          <div className="field-row">
                            <span>
                              {lang === 'vi' ? 'Lực bo tròn & giảm điểm vùng cọ' : 'Brush Roundness Boost'}
                            </span>
                            <strong>{options.smoothBrushStrength}%</strong>
                          </div>
                          <input
                            type="range"
                            min={20}
                            max={100}
                            value={options.smoothBrushStrength}
                            onChange={(e) =>
                              setOptions((prev) => ({
                                ...prev,
                                smoothBrushStrength: Number(e.target.value),
                              }))
                            }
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
                            checked={showBrushOverlay}
                            onChange={(e) => setShowBrushOverlay(e.target.checked)}
                          />
                          <span>
                            {lang === 'vi'
                              ? `Hiện vùng đã bôi cọ (${options.smoothBrushStrokes.length} nét)`
                              : `Show painted mask (${options.smoothBrushStrokes.length} strokes)`}
                          </span>
                        </label>
                      </>
                    )}
                  </div>
                </div>

                {/* Background Removal */}
                <div className="panel-section">
                  <div className="section-title">
                    <span>{t.bgTitle}</span>
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={options.removeBackground}
                      onChange={(e) =>
                        setOptions((prev) => ({ ...prev, removeBackground: e.target.checked }))
                      }
                    />
                    <span>{t.removeBg}</span>
                  </label>

                  {(options.removeBackground || options.bgSeeds.length > 0) && (
                    <div className="field">
                      <div className="field-row">
                        <span>{t.bgTolerance}</span>
                        <strong>ΔE {options.bgTolerance}</strong>
                      </div>
                      <input
                        type="range"
                        min={4}
                        max={55}
                        value={options.bgTolerance}
                        onChange={(e) =>
                          setOptions((prev) => ({ ...prev, bgTolerance: Number(e.target.value) }))
                        }
                      />
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${pickTool === 'bg-seed' ? 'btn-primary' : ''}`}
                      style={{ flex: 1 }}
                      disabled={!activeRaster}
                      onClick={() => setPickTool((p) => (p === 'bg-seed' ? 'none' : 'bg-seed'))}
                    >
                      <Eraser size={13} />
                      {t.pickBgHole}
                    </button>
                    {options.bgSeeds.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setOptions((prev) => ({ ...prev, bgSeeds: [] }))}
                      >
                        <Trash2 size={13} />
                        {options.bgSeeds.length}
                      </button>
                    )}
                  </div>
                </div>

                {/* Advanced Sliders */}
                {options.mode === 'advanced' && (
                  <div className="panel-section">
                    <div className="section-title">
                      <span>{t.advParams}</span>
                    </div>

                    {options.colorMode === 'unlimited' && (
                      <div className="field">
                        <div className="field-row">
                          <span>{t.regionDeltaE}</span>
                          <strong>{effective.regionDeltaE}</strong>
                        </div>
                        <input
                          type="range"
                          min={4}
                          max={36}
                          step={0.5}
                          value={options.regionDeltaE}
                          onChange={(e) =>
                            setOptions((p) => ({ ...p, regionDeltaE: Number(e.target.value) }))
                          }
                        />
                      </div>
                    )}

                    <div className="field">
                      <div className="field-row">
                        <span>{t.minArea}</span>
                        <strong>{options.minRegionArea} px²</strong>
                      </div>
                      <input
                        type="range"
                        min={2}
                        max={120}
                        value={options.minRegionArea}
                        onChange={(e) =>
                          setOptions((p) => ({ ...p, minRegionArea: Number(e.target.value) }))
                        }
                      />
                    </div>

                    <div className="field">
                      <div className="field-row">
                        <span>{t.smoothness}</span>
                        <strong>{options.smoothIterations}</strong>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={6}
                        value={options.smoothIterations}
                        onChange={(e) =>
                          setOptions((p) => ({ ...p, smoothIterations: Number(e.target.value) }))
                        }
                      />
                    </div>

                    <div className="field">
                      <div className="field-row">
                        <span>{t.cornerAngle}</span>
                        <strong>{options.cornerAngleDeg}°</strong>
                      </div>
                      <input
                        type="range"
                        min={85}
                        max={160}
                        value={options.cornerAngleDeg}
                        onChange={(e) =>
                          setOptions((p) => ({ ...p, cornerAngleDeg: Number(e.target.value) }))
                        }
                      />
                    </div>

                    <div className="field">
                      <div className="field-row">
                        <span>{t.curveError}</span>
                        <strong>{options.curveError.toFixed(2)}</strong>
                      </div>
                      <input
                        type="range"
                        min={0.35}
                        max={3.5}
                        step={0.05}
                        value={options.curveError}
                        onChange={(e) =>
                          setOptions((p) => ({ ...p, curveError: Number(e.target.value) }))
                        }
                      />
                    </div>
                  </div>
                )}
              </>
            )}

            {tab === 'layers' && (
              <LayersPanel
                hasImage={Boolean(activeRaster)}
                layers={layers}
                isDecomposing={isDecomposing}
                isRestoringBg={isRestoringBg}
                isExportingMultiSvg={isExportingMultiSvg}
                layerError={layerError}
                layerSuccess={layerSuccess}
                mattingModel={mattingModel}
                onMattingModelChange={setMattingModel}
                shadowTrim={shadowTrim}
                onShadowTrimChange={setShadowTrim}
                decontaminateEdges={decontaminateEdges}
                onDecontaminateEdgesChange={setDecontaminateEdges}
                mattingProgress={mattingProgress}
                mattingStatus={mattingStatus}
                hasSubjectMask={Boolean(lastMaskOverlayUrl)}
                onRunAiSubjectMatting={handleRunAiSubjectMatting}
                bgRestoreProvider={bgRestoreProvider}
                onBgRestoreProviderChange={setBgRestoreProvider}
                onRestoreBackgroundAi={handleRestoreBackgroundAi}
                boxCutoutActive={pickTool === 'box-cutout'}
                boxTolerance={boxTolerance}
                onBoxToleranceChange={setBoxTolerance}
                inpaintOnBox={inpaintOnBox}
                onInpaintOnBoxChange={setInpaintOnBox}
                onToggleBoxCutout={() => {
                  setPickTool((p) => {
                    const next = p === 'box-cutout' ? 'none' : 'box-cutout';
                    if (next === 'box-cutout' && viewMode === 'vector') {
                      setViewMode('bitmap');
                    }
                    return next;
                  });
                }}
                onAutoDecomposeLocal={handleAutoDecomposeLocal}
                onAutoDecomposeQwen={handleAutoDecomposeQwen}
                enhanceConfig={enhanceConfig}
                onEnhanceConfigChange={updateEnhanceConfig}
                onToggleLayerVisible={(id) =>
                  setLayers((prev) =>
                    prev.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l))
                  )
                }
                onRenameLayer={(id, name) =>
                  setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, name } : l)))
                }
                onDeleteLayer={(id) => setLayers((prev) => prev.filter((l) => l.id !== id))}
                onCopyLayerPng={handleCopyLayerPng}
                onDownloadLayerPng={handleDownloadLayerPng}
                onSendLayerToVector={handleSendLayerToVector}
                onDownloadAllPngZip={handleDownloadAllPngZip}
                onExportMultiLayerSvg={handleExportMultiLayerSvg}
                lang={lang}
              />
            )}

            {tab === 'enhance' && (
              <AiEnhancePanel
                config={enhanceConfig}
                onChange={updateEnhanceConfig}
                hasImage={Boolean(originalRaster)}
                isEnhanced={isEnhanced}
                isEnhancing={isEnhancing}
                enhanceError={enhanceError}
                enhanceSuccess={enhanceSuccess}
                upscaleProgress={upscaleProgress}
                upscaleStatus={upscaleStatus}
                upscaledPngUrl={upscaledPngUrl}
                onRunEnhance={handleRunEnhance}
                onGenerateNewImage={handleGenerateNewImage}
                onRevertOriginal={handleRevertOriginal}
                onPromoteEnhancedToOriginal={handlePromoteEnhancedToOriginal}
                canUndoImage={imageUndoStack.length > 0}
                canRedoImage={imageRedoStack.length > 0}
                undoLabel={imageUndoStack[imageUndoStack.length - 1]?.label ?? null}
                onUndoImage={handleUndoImage}
                onRedoImage={handleRedoImage}
                onDownloadUpscaledPng={handleDownloadUpscaledPng}
                faceModel={faceModel}
                onFaceModelChange={setFaceModel}
                faceStrength={faceStrength}
                onFaceStrengthChange={setFaceStrength}
                autoFaceAfterUpscale={autoFaceAfterUpscale}
                onAutoFaceAfterUpscaleChange={setAutoFaceAfterUpscale}
                onRunFaceRestore={handleRunFaceRestore}
                lang={lang}
                t={t}
              />
            )}

            {tab === 'batch' && (
              <div className="panel-section">
                <div className="section-title">
                  <span>{t.tabBatch}</span>
                  <span>{batchQueue.length} ảnh</span>
                </div>
                <p style={{ color: 'var(--text-secondary)', fontSize: 11.5, lineHeight: 1.45 }}>
                  {lang === 'vi'
                    ? 'Chọn nhiều ảnh cùng lúc — bấm vào từng ảnh để xem/chỉnh trên khung chính, hoặc xuất toàn bộ thành 1 file .ZIP.'
                    : 'Select multiple images — click any thumbnail to inspect/edit on canvas, or batch export all to one .ZIP.'}
                </p>

                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    className="btn btn-sm btn-primary"
                    style={{ flex: 1 }}
                    onClick={() => batchInputRef.current?.click()}
                  >
                    <FolderOpen size={13} />
                    {t.addBatchFiles}
                  </button>
                  <select
                    className="select-input"
                    style={{ width: 112 }}
                    value={batchFormat}
                    onChange={(e) => setBatchFormat(e.target.value as BatchFormat)}
                  >
                    <option value="svg">.SVG</option>
                    <option value="ai">.AI</option>
                    <option value="eps">.EPS</option>
                    <option value="pdf">.PDF</option>
                    <option value="dxf">.DXF</option>
                    <option value="png">.PNG (Upscale)</option>
                  </select>
                </div>

                {fileLoadError && <div className="alert-box alert-error">{fileLoadError}</div>}

                {batchQueue.length > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      maxHeight: 340,
                      overflowY: 'auto',
                    }}
                  >
                    {batchQueue.map((item) => (
                      <div
                        key={item.id}
                        className={`batch-thumb-card ${item.id === activeBatchId ? 'active' : ''}`}
                        onClick={() => handleSelectBatchItem(item.id)}
                        title="Bấm để mở ảnh này lên khung xem trước"
                      >
                        <img className="batch-thumb-img" src={item.thumbUrl} alt={item.file.name} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: 12,
                              fontWeight: 500,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {item.file.name}
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                            {(item.file.size / 1024).toFixed(0)} KB
                            {item.error ? ` • Lỗi: ${item.error.slice(0, 40)}` : ''}
                          </div>
                        </div>
                        <span className={`status-badge status-${item.status}`}>
                          {item.status.toUpperCase()}
                        </span>
                        <button
                          type="button"
                          className="file-close-btn"
                          title="Xóa ảnh khỏi danh sách"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveBatchItem(item.id);
                          }}
                        >
                          <X size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                    disabled={batchQueue.length === 0 || isBatchRunning}
                    onClick={handleRunBatch}
                  >
                    {isBatchRunning ? <Loader2 size={14} className="spin" /> : <Package size={14} />}
                    {t.runBatch}
                  </button>
                  {batchQueue.length > 0 && !isBatchRunning && (
                    <button
                      className="btn"
                      title="Xóa toàn bộ danh sách"
                      onClick={() => {
                        batchQueue.forEach((x) => URL.revokeObjectURL(x.thumbUrl));
                        setBatchQueue([]);
                        setActiveBatchId(null);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            )}

            {tab === 'export' && (
              <>
                <div className="panel-section">
                  <div className="section-title">
                    <span>{t.tabExport}</span>
                    {svgString && <span>{(new Blob([svgString]).size / 1024).toFixed(1)} KB SVG</span>}
                  </div>

                  {/* Quick Copy PNG & Download PNG right inside Export tab */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <button
                      className="btn btn-sm btn-primary"
                      disabled={!activeRaster}
                      onClick={() => handleCopyImagePng(isEnhanced ? 'enhanced' : 'vector')}
                    >
                      <Copy size={13} />
                      Copy ảnh PNG
                    </button>
                    <button
                      className="btn btn-sm"
                      disabled={!activeRaster}
                      onClick={() => handleDownloadImagePng(isEnhanced ? 'enhanced' : 'vector')}
                    >
                      <Download size={13} />
                      Tải ảnh PNG
                    </button>
                  </div>

                  <div className="field">
                    <div className="field-row">
                      <span>{lang === 'vi' ? 'Độ chính xác tọa độ SVG' : 'SVG Coordinate Precision'}</span>
                      <strong>{options.precision} số thập phân</strong>
                    </div>
                    <div className="segmented cols-3">
                      {[1, 2, 3].map((p) => (
                        <button
                          key={p}
                          type="button"
                          className={`seg-btn ${options.precision === p ? 'active' : ''}`}
                          onClick={() => setOptions((prev) => ({ ...prev, precision: p }))}
                        >
                          {p === 1 ? '1 (Nhẹ)' : p === 2 ? '2 (Chuẩn)' : '3 (Siêu chính xác)'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="export-grid">
                    <button
                      className="export-card"
                      disabled={!vectorResult}
                      onClick={() => handleExport('svg')}
                    >
                      <strong>.SVG</strong>
                      <span>Web / Figma / Illustrator</span>
                    </button>
                    <button
                      className="export-card"
                      disabled={!vectorResult}
                      onClick={() => handleExport('ai')}
                    >
                      <strong>.AI</strong>
                      <span>Adobe Illustrator Vector</span>
                    </button>
                    <button
                      className="export-card"
                      disabled={!vectorResult}
                      onClick={() => handleExport('eps')}
                    >
                      <strong>.EPS</strong>
                      <span>Print / CorelDRAW</span>
                    </button>
                    <button
                      className="export-card"
                      disabled={!vectorResult}
                      onClick={() => handleExport('pdf')}
                    >
                      <strong>.PDF</strong>
                      <span>Native Vector PDF</span>
                    </button>
                    <button
                      className="export-card"
                      style={{ gridColumn: 'span 2' }}
                      disabled={!vectorResult}
                      onClick={() => handleExport('dxf')}
                    >
                      <strong>.DXF (AutoCAD)</strong>
                      <span>Laser Cutting / CNC / CAD Polylines</span>
                    </button>
                  </div>

                  <div className="alert-box alert-info">{t.exportQuickTip}</div>
                </div>

                {vectorResult && (
                  <div className="panel-section">
                    <div className="section-title">
                      <span>
                        <Layers size={12} style={{ display: 'inline', marginRight: 5 }} />
                        Vector Telemetry
                      </span>
                    </div>
                    <div className="field-row">
                      <span>Filled Shapes</span>
                      <strong>{vectorResult.stats.pathCount.toLocaleString()}</strong>
                    </div>
                    <div className="field-row">
                      <span>Cubic Bézier Curves</span>
                      <strong>
                        {vectorResult.stats.bezierCount.toLocaleString()} (
                        {(vectorResult.stats.bezierRatio * 100).toFixed(1)}%)
                      </strong>
                    </div>
                    <div className="field-row">
                      <span>Straight Lines</span>
                      <strong>{vectorResult.stats.lineCount.toLocaleString()}</strong>
                    </div>
                    <div className="field-row">
                      <span>Avg Segments / Path</span>
                      <strong>
                        {(
                          vectorResult.stats.totalSegments /
                          Math.max(1, vectorResult.stats.subpathCount)
                        ).toFixed(1)}
                      </strong>
                    </div>
                    <div className="field-row">
                      <span>Unique Colors</span>
                      <strong>{vectorResult.stats.uniqueColors.toLocaleString()}</strong>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="sidebar-footer">
            <button
              className={`btn ${copiedFeedback ? 'btn-success' : ''}`}
              style={{ flex: 1 }}
              disabled={!vectorResult}
              onClick={handleCopySvg}
            >
              {copiedFeedback ? <Check size={14} /> : <Copy size={14} />}
              {copiedFeedback ? t.copied : 'Copy SVG'}
            </button>
            <button
              className="btn btn-primary"
              style={{ flex: 1 }}
              disabled={!vectorResult}
              onClick={() => handleExport('svg')}
            >
              <Download size={14} />
              {t.downloadSvg}
            </button>
          </div>
        </aside>
      </div>

      {/* Completely Isolated Photo Studio Workspace (zero interference with VectorForge tabs) */}
      {photoStudioOpen && (
        <PhotoEditorStudio
          initialImage={photoStudioSeed}
          lang={lang}
          onChargeTokens={chargeTokens}
          onApplyToVectorForge={handleApplyFromPhotoStudio}
          onClose={() => setPhotoStudioOpen(false)}
          onPopOutNewTab={(cur) => handlePopOutPhotoStudioTab(cur)}
        />
      )}

      {/* Mandatory Auth Gate (Email + Google + Facebook OAuth + 300-token Quick Guest Trial) */}
      {authReady && (!account || forceShowAuthModal) && (
        <AuthGateModal
          initialMode={authModalMode}
          allowClose={Boolean(account)}
          onClose={() => setForceShowAuthModal(false)}
          onAuthenticated={(acc) => {
            setAccount(acc);
            setForceShowAuthModal(false);
          }}
        />
      )}

      {/* Out-of-Tokens / Guest Trial Register Prompt / Zalo Support & Extension Modal */}
      {tokenModalState.open && account && (
        <TokenLimitModal
          account={account}
          shortage={tokenModalState.shortage}
          onRequestRegister={() => {
            setAuthModalMode('register');
            setForceShowAuthModal(true);
          }}
          onClose={() => setTokenModalState({ open: false, shortage: null })}
        />
      )}

      {/* In-App Visual Quick User Guide Modal */}
      {showGuideModal && <UserGuideModal onClose={() => setShowGuideModal(false)} />}

      {/* Admin Dashboard (Strictly gated to holi1512@gmail.com & linhvidai14@gmail.com) */}
      {showAdminModal && account && isAdminEmail(account.email) && (
        <AdminDashboardModal
          currentAdmin={account}
          onClose={() => {
            setShowAdminModal(false);
            refreshAccount();
          }}
        />
      )}
    </div>
  );
}

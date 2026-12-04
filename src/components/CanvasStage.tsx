import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Check,
  Clipboard,
  Columns2,
  Copy,
  Download,
  Eye,
  FolderOpen,
  GitBranch,
  Image as ImageIcon,
  Layers,
  LayoutPanelLeft,
  Loader2,
  Maximize2,
  MoreVertical,
  MoveHorizontal,
  Sparkles,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { shapeToSvgD } from '../engine/exporters';
import type { BgSeed, BrushStroke, Point, RectBox, VectorResult } from '../engine/types';
import type { COPY } from '../i18n';
import type { UiLayerItem } from './LayersPanel';

export type ViewMode = 'bitmap' | 'vector' | 'split' | 'dual' | 'layers';
export type CanvasPickTool = 'none' | 'eyedropper' | 'bg-seed' | 'smooth-brush' | 'box-cutout';
export type CanvasCompareMode = 'vector' | 'enhance';
export type CanvasCopyTarget = 'original' | 'enhanced' | 'vector' | 'layers';

export interface FilmstripItem {
  id: string;
  name: string;
  thumbUrl: string;
  active: boolean;
}

interface CanvasStageProps {
  /** Active bitmap used for vector tracing (may be upscaled) */
  imageDataUrl: string | null;
  imageWidth: number;
  imageHeight: number;
  /** True pre-upscale original bitmap (used for Before/After comparison in Upscale AI tab!) */
  originalBitmapUrl: string | null;
  originalWidth: number;
  originalHeight: number;
  /** Post-upscale / enhanced PNG URL when enhancement has run */
  enhancedBitmapUrl: string | null;
  enhancedWidth: number;
  enhancedHeight: number;
  isEnhanced: boolean;
  /** 'vector' (default) vs 'enhance' (auto when in Upscale AI tab) */
  compareMode: CanvasCompareMode;
  vectorResult: VectorResult | null;
  svgString: string;
  layers: UiLayerItem[];
  filmstripItems: FilmstripItem[];
  onSelectFilmstripItem: (id: string) => void;
  viewMode: ViewMode;
  setViewMode: (m: ViewMode) => void;
  showPaths: boolean;
  setShowPaths: (v: boolean) => void;
  pickTool: CanvasPickTool;
  onCancelPickTool: () => void;
  onCanvasPixelClick: (x: number, y: number) => void;
  bgSeeds: BgSeed[];
  brushStrokes: BrushStroke[];
  brushRadius: number;
  showBrushOverlay: boolean;
  onCommitBrushStroke: (stroke: BrushStroke) => void;
  onCommitBoxCutout: (box: RectBox) => void;
  isTracing: boolean;
  onFilesDropped: (files: FileList | File[]) => void;
  onOpenPicker: () => void;
  onPasteClick: () => void;
  onLoadDemo: () => void;
  onCopyImagePng: (target: CanvasCopyTarget) => Promise<void>;
  onDownloadImagePng: (target: CanvasCopyTarget) => Promise<void>;
  onPromoteEnhancedToOriginal?: () => void | Promise<void>;
  onCopySvg: () => Promise<void>;
  onDownloadSvg: () => void;
  t: (typeof COPY)['vi'] | (typeof COPY)['en'];
}

interface ContextMenuState {
  x: number;
  y: number;
  target: CanvasCopyTarget;
  title: string;
}

export const CanvasStage: React.FC<CanvasStageProps> = ({
  imageDataUrl,
  imageWidth,
  imageHeight,
  originalBitmapUrl,
  originalWidth,
  originalHeight,
  enhancedBitmapUrl,
  enhancedWidth,
  enhancedHeight,
  isEnhanced,
  compareMode,
  vectorResult,
  svgString,
  layers,
  filmstripItems,
  onSelectFilmstripItem,
  viewMode,
  setViewMode,
  showPaths,
  setShowPaths,
  pickTool,
  onCancelPickTool,
  onCanvasPixelClick,
  bgSeeds,
  brushStrokes,
  brushRadius,
  showBrushOverlay,
  onCommitBrushStroke,
  onCommitBoxCutout,
  isTracing,
  onFilesDropped,
  onOpenPicker,
  onPasteClick,
  onLoadDemo,
  onCopyImagePng,
  onDownloadImagePng,
  onPromoteEnhancedToOriginal,
  onCopySvg,
  onDownloadSvg,
  t,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ mx: 0, my: 0, px: 0, py: 0 });
  const [splitPct, setSplitPct] = useState(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // Context menu & copy toast feedback
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Live Smooth Brush & Box Cutout drawing state
  const [activeStroke, setActiveStroke] = useState<BrushStroke | null>(null);
  const activeStrokeRef = useRef<BrushStroke | null>(null);
  const [activeBox, setActiveBox] = useState<RectBox | null>(null);
  const boxStartRef = useRef<Point | null>(null);
  const activeBoxRef = useRef<RectBox | null>(null);
  const toolFrameRef = useRef<HTMLElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 2000);
  }, []);

  // Close context menu on any outside click or Escape
  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCtxMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [ctxMenu]);

  // Display reference size (keep consistent aspect box across Left & Right panes)
  const stageW = compareMode === 'enhance' && originalWidth > 0 ? originalWidth : imageWidth;
  const stageH = compareMode === 'enhance' && originalHeight > 0 ? originalHeight : imageHeight;

  const fitToViewport = useCallback(
    (modeOverride?: ViewMode) => {
      const vp = viewportRef.current;
      if (!vp || !stageW || !stageH) return;
      const rect = vp.getBoundingClientRect();
      const padX = 88;
      const padY = filmstripItems.length > 1 ? 185 : 148;
      const curMode = modeOverride ?? viewMode;
      const totalW = curMode === 'dual' ? stageW * 2 + 24 : stageW;
      const totalH = curMode === 'dual' ? stageH + 40 : stageH + 36;
      const scale = Math.min(
        (rect.width - padX) / totalW,
        (rect.height - padY) / totalH,
        1.15
      );
      setZoom(Math.max(0.08, Number(scale.toFixed(3))));
      setPan({ x: 0, y: 0 });
    },
    [stageW, stageH, viewMode, filmstripItems.length]
  );

  useEffect(() => {
    fitToViewport();
  }, [fitToViewport]);

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (!imageDataUrl) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      setZoom((z) => Math.max(0.08, Math.min(12, z * factor)));
    },
    [imageDataUrl]
  );

  const getHitFramePoint = (clientX: number, clientY: number): { frame: HTMLElement; pt: Point } | null => {
    const frames = viewportRef.current?.querySelectorAll('.stage-frame');
    if (!frames) return null;
    for (const node of Array.from(frames)) {
      const el = node as HTMLElement;
      const r = el.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        const x = ((clientX - r.left) / r.width) * imageWidth;
        const y = ((clientY - r.top) / r.height) * imageHeight;
        if (x >= 0 && y >= 0 && x <= imageWidth && y <= imageHeight) {
          return { frame: el, pt: { x, y } };
        }
      }
    }
    return null;
  };

  const openContextMenuAt = (
    clientX: number,
    clientY: number,
    target: CanvasCopyTarget,
    title: string
  ) => {
    const menuW = 228;
    const menuH = 220;
    const x = Math.min(clientX, window.innerWidth - menuW - 10);
    const y = Math.min(clientY, window.innerHeight - menuH - 10);
    setCtxMenu({ x: Math.max(8, x), y: Math.max(8, y), target, title });
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 2) return; // Right-click opens custom context menu, never pans
    if (!imageDataUrl || isDraggingSplit) return;

    if (pickTool === 'box-cutout' && e.button === 0) {
      const hit = getHitFramePoint(e.clientX, e.clientY);
      if (!hit) return;
      toolFrameRef.current = hit.frame;
      boxStartRef.current = hit.pt;
      const box: RectBox = { x: hit.pt.x, y: hit.pt.y, w: 0, h: 0 };
      activeBoxRef.current = box;
      setActiveBox(box);
      e.preventDefault();
      return;
    }

    if (pickTool === 'smooth-brush' && e.button === 0) {
      const hit = getHitFramePoint(e.clientX, e.clientY);
      if (!hit) return;
      toolFrameRef.current = hit.frame;
      const stroke: BrushStroke = { radius: brushRadius, points: [hit.pt] };
      activeStrokeRef.current = stroke;
      setActiveStroke(stroke);
      e.preventDefault();
      return;
    }

    if ((pickTool === 'eyedropper' || pickTool === 'bg-seed') && e.button === 0) {
      const hit = getHitFramePoint(e.clientX, e.clientY);
      if (hit) {
        onCanvasPixelClick(hit.pt.x, hit.pt.y);
      }
      return;
    }

    if (e.button === 0 || e.button === 1) {
      setIsPanning(true);
      panStartRef.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
    }
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (activeBoxRef.current && boxStartRef.current && toolFrameRef.current) {
        const r = toolFrameRef.current.getBoundingClientRect();
        const x = Math.max(0, Math.min(imageWidth, ((e.clientX - r.left) / r.width) * imageWidth));
        const y = Math.max(0, Math.min(imageHeight, ((e.clientY - r.top) / r.height) * imageHeight));
        const s = boxStartRef.current;
        const nextBox: RectBox = {
          x: Math.min(s.x, x),
          y: Math.min(s.y, y),
          w: Math.abs(x - s.x),
          h: Math.abs(y - s.y),
        };
        activeBoxRef.current = nextBox;
        setActiveBox(nextBox);
        return;
      }

      if (activeStrokeRef.current && toolFrameRef.current) {
        const r = toolFrameRef.current.getBoundingClientRect();
        const x = Math.max(0, Math.min(imageWidth, ((e.clientX - r.left) / r.width) * imageWidth));
        const y = Math.max(0, Math.min(imageHeight, ((e.clientY - r.top) / r.height) * imageHeight));
        const pts = activeStrokeRef.current.points;
        const last = pts[pts.length - 1];
        if (Math.hypot(x - last.x, y - last.y) >= 3) {
          const nextStroke: BrushStroke = {
            radius: activeStrokeRef.current.radius,
            points: [...pts, { x, y }],
          };
          activeStrokeRef.current = nextStroke;
          setActiveStroke(nextStroke);
        }
        return;
      }

      if (isPanning) {
        setPan({
          x: panStartRef.current.px + (e.clientX - panStartRef.current.mx),
          y: panStartRef.current.py + (e.clientY - panStartRef.current.my),
        });
      } else if (isDraggingSplit) {
        const frame = viewportRef.current?.querySelector('.stage-frame') as HTMLElement | null;
        if (!frame) return;
        const rect = frame.getBoundingClientRect();
        const pct = ((e.clientX - rect.left) / rect.width) * 100;
        setSplitPct(Math.max(2, Math.min(98, pct)));
      }
    };

    const onUp = () => {
      if (activeBoxRef.current) {
        const finished = activeBoxRef.current;
        activeBoxRef.current = null;
        boxStartRef.current = null;
        toolFrameRef.current = null;
        setActiveBox(null);
        if (finished.w >= 10 && finished.h >= 10) {
          onCommitBoxCutout(finished);
        }
      }
      if (activeStrokeRef.current) {
        const finished = activeStrokeRef.current;
        activeStrokeRef.current = null;
        toolFrameRef.current = null;
        setActiveStroke(null);
        onCommitBrushStroke(finished);
      }
      setIsPanning(false);
      setIsDraggingSplit(false);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isPanning, isDraggingSplit, imageWidth, imageHeight, onCommitBrushStroke, onCommitBoxCutout]);

  const vectorUrl = useMemo(() => {
    if (!svgString) return null;
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    return URL.createObjectURL(blob);
  }, [svgString]);

  useEffect(() => {
    return () => {
      if (vectorUrl) URL.revokeObjectURL(vectorUrl);
    };
  }, [vectorUrl]);

  const pathsOverlayUrl = useMemo(() => {
    if (!showPaths || !vectorResult || compareMode === 'enhance') return null;
    const strokeW = Math.max(0.45, Math.min(2.2, 1.1 / Math.max(0.4, zoom)));
    const paths = vectorResult.shapes.map((sh) => `<path d="${shapeToSvgD(sh, 1)}"/>`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vectorResult.width} ${vectorResult.height}" width="${vectorResult.width}" height="${vectorResult.height}"><g fill="none" stroke="#00e5ff" stroke-opacity="0.88" stroke-width="${strokeW.toFixed(2)}">${paths}</g></svg>`;
    return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  }, [showPaths, vectorResult, zoom, compareMode]);

  useEffect(() => {
    return () => {
      if (pathsOverlayUrl) URL.revokeObjectURL(pathsOverlayUrl);
    };
  }, [pathsOverlayUrl]);

  const renderOverlays = () => {
    const allStrokes = activeStroke ? [...brushStrokes, activeStroke] : brushStrokes;
    const showStrokes =
      compareMode === 'vector' &&
      allStrokes.length > 0 &&
      (showBrushOverlay || pickTool === 'smooth-brush' || Boolean(activeStroke));
    if (!showStrokes && !activeBox) return null;

    return (
      <div className="stage-layer" style={{ zIndex: 18 }}>
        <svg
          viewBox={`0 0 ${imageWidth} ${imageHeight}`}
          style={{ width: '100%', height: '100%', display: 'block' }}
        >
          {showStrokes && (
            <g fill="none" stroke="rgba(192, 132, 252, 0.42)" strokeLinecap="round" strokeLinejoin="round">
              {allStrokes.map((st, idx) => {
                if (st.points.length === 1) {
                  return (
                    <circle
                      key={idx}
                      cx={st.points[0].x}
                      cy={st.points[0].y}
                      r={st.radius}
                      fill="rgba(192, 132, 252, 0.42)"
                      stroke="none"
                    />
                  );
                }
                const d = st.points
                  .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                  .join(' ');
                return <path key={idx} d={d} strokeWidth={st.radius * 2} />;
              })}
            </g>
          )}
          {activeBox && (
            <rect
              x={activeBox.x}
              y={activeBox.y}
              width={activeBox.w}
              height={activeBox.h}
              fill="rgba(16, 185, 129, 0.16)"
              stroke="#10b981"
              strokeWidth={Math.max(2, 2 / Math.max(0.3, zoom))}
              strokeDasharray={`${Math.max(6, 6 / Math.max(0.3, zoom))} ${Math.max(4, 4 / Math.max(0.3, zoom))}`}
            />
          )}
        </svg>
      </div>
    );
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onFilesDropped(e.dataTransfer.files);
    }
  };

  const handleQuickCopyPng = async (target: CanvasCopyTarget, label: string) => {
    try {
      await onCopyImagePng(target);
      showToast(`Đã copy ảnh PNG (${label}) vào Clipboard!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể copy ảnh PNG.');
    }
  };

  const cursorClass =
    pickTool !== 'none'
      ? 'cursor-crosshair'
      : isPanning
      ? 'cursor-grabbing'
      : imageDataUrl
      ? 'cursor-grab'
      : '';

  // Size stage directly by zoom so pane header pills & action buttons NEVER shrink into micro-text!
  const scaledW = Math.max(1, Math.round(stageW * zoom));
  const scaledH = Math.max(1, Math.round(stageH * zoom));
  const exactBoxStyle: React.CSSProperties = {
    width: `${scaledW}px`,
    height: `${scaledH}px`,
    minWidth: `${scaledW}px`,
    minHeight: `${scaledH}px`,
    flexShrink: 0,
  };

  // Resolve Left & Right sources based on compareMode ('enhance' vs 'vector')
  const isEnhanceCompare = compareMode === 'enhance';
  const leftSrc = isEnhanceCompare ? (originalBitmapUrl || imageDataUrl) : imageDataUrl;
  const rightSrc = isEnhanceCompare
    ? (enhancedBitmapUrl || imageDataUrl)
    : vectorUrl;

  const leftLabel = isEnhanceCompare
    ? `Ảnh gốc (${originalWidth}×${originalHeight})`
    : `Ảnh gốc (${imageWidth}×${imageHeight})`;
  const rightLabel = isEnhanceCompare
    ? isEnhanced && enhancedWidth > 0
      ? `Sau Upscale / Làm nét (${enhancedWidth}×${enhancedHeight})`
      : 'Sau Upscale (Chưa chạy — bấm Làm nét ảnh ngay)'
    : 'Kết quả Vector (SVG)';
  const leftCopyTarget: CanvasCopyTarget = 'original';
  const rightCopyTarget: CanvasCopyTarget = isEnhanceCompare ? 'enhanced' : 'vector';

  const renderPaneHeader = (label: string, target: CanvasCopyTarget) => (
    <div className="dual-pane-header" onMouseDown={(e) => e.stopPropagation()}>
      <div className="dual-pane-label">{label}</div>
      <button
        type="button"
        className="pane-action-btn"
        title="Copy ảnh PNG vào Clipboard (Ctrl+V sang Photoshop / Canva / Zalo)"
        onClick={(e) => {
          e.stopPropagation();
          handleQuickCopyPng(target, label);
        }}
      >
        <Copy size={11} />
        Copy PNG
      </button>
      <button
        type="button"
        className="pane-action-btn"
        title="Menu thao tác nhanh (Copy PNG, Tải ảnh, Zoom...)"
        onClick={(e) => {
          e.stopPropagation();
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          openContextMenuAt(rect.left, rect.bottom + 6, target, label);
        }}
      >
        <MoreVertical size={12} />
      </button>
    </div>
  );

  return (
    <div
      className="canvas-column"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      {/* Stats Bar */}
      {imageDataUrl && (
        <div className="stats-bar">
          {isEnhanceCompare ? (
            <>
              <span style={{ color: '#7dd3fc' }}>
                <strong>So sánh Upscale / Làm nét</strong>
              </span>
              <span>
                Gốc: <strong>{originalWidth}×{originalHeight}</strong>
              </span>
              <span>
                Sau làm nét:{' '}
                <strong style={{ color: isEnhanced ? '#4ade80' : undefined }}>
                  {isEnhanced ? `${enhancedWidth}×${enhancedHeight}` : 'Chưa chạy'}
                </strong>
              </span>
            </>
          ) : (
            vectorResult && (
              <>
                <span>
                  <strong>
                    {vectorResult.width}×{vectorResult.height}
                  </strong>
                </span>
                <span>
                  Paths: <strong>{vectorResult.stats.pathCount.toLocaleString()}</strong>
                </span>
                <span>
                  Anchors: <strong>{vectorResult.stats.totalSegments.toLocaleString()}</strong>
                </span>
                <span>
                  Bézier: <strong>{(vectorResult.stats.bezierRatio * 100).toFixed(0)}%</strong>
                </span>
                <span>
                  Colors: <strong>{vectorResult.stats.uniqueColors.toLocaleString()}</strong>
                </span>
                <span>
                  <strong>{vectorResult.stats.durationMs}ms</strong>
                </span>
              </>
            )
          )}
        </div>
      )}

      {/* Multi-Image Quick Switcher Filmstrip (appears automatically when 2+ images are opened!) */}
      {filmstripItems.length > 1 && (
        <div className="batch-filmstrip" onMouseDown={(e) => e.stopPropagation()}>
          <span style={{ fontSize: 10.5, color: 'var(--text-muted)', padding: '0 4px', whiteSpace: 'nowrap' }}>
            {filmstripItems.length} ảnh:
          </span>
          {filmstripItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`filmstrip-chip ${item.active ? 'active' : ''}`}
              onClick={() => onSelectFilmstripItem(item.id)}
              title={item.name}
            >
              <img src={item.thumbUrl} alt={item.name} />
              <span style={{ maxWidth: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.name}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Active Tool Banner (positioned cleanly below stats-bar so it NEVER overlaps!) */}
      {pickTool !== 'none' && (
        <div
          className="mode-banner"
          style={{
            top: filmstripItems.length > 1 ? 94 : 48,
            ...(pickTool === 'smooth-brush'
              ? { background: 'rgba(139, 92, 246, 0.94)' }
              : pickTool === 'box-cutout'
              ? { background: 'rgba(16, 185, 129, 0.94)' }
              : {}),
          }}
        >
          <span>
            {pickTool === 'eyedropper'
              ? 'Click lên ảnh gốc để chấm thêm màu vào bảng màu'
              : pickTool === 'smooth-brush'
              ? `Cọ làm tròn nét (${brushRadius}px): Giữ chuột & bôi vào vùng cần bo tròn`
              : pickTool === 'box-cutout'
              ? 'Kéo khung chữ nhật quanh Logo / Cụm chữ / Vật thể để tách thành Layer PNG trong suốt'
              : 'Click vào vùng nền cần xóa trong suốt trên ảnh'}
          </span>
          <button
            className="btn btn-sm"
            style={{ background: 'rgba(0,0,0,0.35)', border: 'none', color: '#fff' }}
            onClick={onCancelPickTool}
          >
            Xong (Esc)
          </button>
        </div>
      )}

      {isTracing && (
        <div className="processing-overlay">
          <Loader2 size={14} className="spin" />
          <span>{t.tracing}</span>
        </div>
      )}

      {toastMsg && (
        <div className="canvas-toast">
          <Check size={14} />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Main Viewport */}
      <div
        ref={viewportRef}
        className={`canvas-viewport ${cursorClass}`}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
      >
        {!imageDataUrl ? (
          <div className={`dropzone ${isDragOver ? 'dragging' : ''}`}>
            <div className="dropzone-icon">
              <Upload size={28} />
            </div>
            <h2>{t.dropTitle}</h2>
            <p>{t.dropDesc}</p>
            <div className="dropzone-actions">
              <button className="btn btn-primary" onClick={onOpenPicker}>
                <FolderOpen size={15} />
                {t.openImage}
              </button>
              <button className="btn" onClick={onPasteClick}>
                <Clipboard size={15} />
                {t.pasteClipboard}
              </button>
              <button className="btn" onClick={onLoadDemo}>
                <Sparkles size={15} />
                {t.loadDemo}
              </button>
            </div>
          </div>
        ) : viewMode === 'layers' && layers.length > 0 ? (
          /* Live Composited Layers View */
          <div
            className="dual-pane-card"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}
          >
            {renderPaneHeader(`Xem ghép Layer (${layers.filter((l) => l.visible).length}/${layers.length})`, 'layers')}
            <div
              className="stage-frame checkerboard"
              style={exactBoxStyle}
              onContextMenu={(e) => {
                e.preventDefault();
                openContextMenuAt(e.clientX, e.clientY, 'layers', 'Layer ghép hiện tại');
              }}
            >
              {[...layers]
                .reverse()
                .filter((l) => l.visible)
                .map((l) => (
                  <div key={l.id} className="stage-layer">
                    <img
                      src={l.dataUrl}
                      alt={l.name}
                      draggable={false}
                      style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                    />
                  </div>
                ))}
              {renderOverlays()}
            </div>
          </div>
        ) : viewMode === 'dual' ? (
          <div
            className="dual-stage-wrap"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}
          >
            <div className="dual-pane-card">
              {renderPaneHeader(leftLabel, leftCopyTarget)}
              <div
                className="stage-frame checkerboard"
                style={exactBoxStyle}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openContextMenuAt(e.clientX, e.clientY, leftCopyTarget, leftLabel);
                }}
              >
                {leftSrc && (
                  <div className="stage-layer">
                    <img
                      src={leftSrc}
                      alt="Original bitmap"
                      draggable={false}
                      style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                    />
                  </div>
                )}
                {renderOverlays()}
                {!isEnhanceCompare &&
                  bgSeeds.map((s, idx) => (
                    <div
                      key={idx}
                      className="seed-pin"
                      style={{ left: s.x * zoom, top: s.y * zoom }}
                    />
                  ))}
              </div>
            </div>

            <div className="dual-pane-card">
              {renderPaneHeader(rightLabel, rightCopyTarget)}
              <div
                className="stage-frame checkerboard"
                style={exactBoxStyle}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openContextMenuAt(e.clientX, e.clientY, rightCopyTarget, rightLabel);
                }}
              >
                {rightSrc && (
                  <div className="stage-layer">
                    <img
                      src={rightSrc}
                      alt={isEnhanceCompare ? 'Enhanced image' : 'Vectorized SVG'}
                      draggable={false}
                      style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                    />
                  </div>
                )}
                {!isEnhanceCompare && showPaths && pathsOverlayUrl && (
                  <div className="stage-layer">
                    <img
                      src={pathsOverlayUrl}
                      alt="Vector paths outline"
                      draggable={false}
                      style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                    />
                  </div>
                )}
                {renderOverlays()}
              </div>
            </div>
          </div>
        ) : (
          <div
            className="dual-pane-card"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}
          >
            {renderPaneHeader(
              viewMode === 'bitmap'
                ? leftLabel
                : viewMode === 'vector'
                ? rightLabel
                : `${leftLabel}  ⟷  ${rightLabel}`,
              viewMode === 'bitmap' ? leftCopyTarget : rightCopyTarget
            )}
            <div
              className="stage-frame checkerboard"
              style={exactBoxStyle}
              onContextMenu={(e) => {
                e.preventDefault();
                const tgt = viewMode === 'bitmap' ? leftCopyTarget : rightCopyTarget;
                const ttl = viewMode === 'bitmap' ? leftLabel : rightLabel;
                openContextMenuAt(e.clientX, e.clientY, tgt, ttl);
              }}
            >
              {(viewMode === 'bitmap' || viewMode === 'split') && leftSrc && (
                <div
                  className="stage-layer"
                  style={
                    viewMode === 'split'
                      ? { clipPath: `inset(0 ${100 - splitPct}% 0 0)` }
                      : undefined
                  }
                >
                  <img
                    src={leftSrc}
                    alt="Original bitmap"
                    draggable={false}
                    style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                  />
                </div>
              )}

              {(viewMode === 'vector' || viewMode === 'split') && rightSrc && (
                <div
                  className="stage-layer"
                  style={
                    viewMode === 'split' ? { clipPath: `inset(0 0 0 ${splitPct}%)` } : undefined
                  }
                >
                  <img
                    src={rightSrc}
                    alt={isEnhanceCompare ? 'Enhanced image' : 'Vectorized SVG'}
                    draggable={false}
                    style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                  />
                </div>
              )}

              {!isEnhanceCompare && showPaths && pathsOverlayUrl && (
                <div className="stage-layer">
                  <img
                    src={pathsOverlayUrl}
                    alt="Vector paths outline"
                    draggable={false}
                    style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                  />
                </div>
              )}

              {renderOverlays()}

              {!isEnhanceCompare &&
                bgSeeds.map((s, idx) => (
                  <div
                    key={idx}
                    className="seed-pin"
                    style={{ left: s.x * zoom, top: s.y * zoom }}
                    title={`Background pin (${Math.round(s.x)}, ${Math.round(s.y)})`}
                  />
                ))}

              {viewMode === 'split' && (
                <div
                  className="split-handle"
                  style={{ left: `${splitPct}%` }}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setIsDraggingSplit(true);
                  }}
                >
                  <div className="split-knob">
                    <MoveHorizontal size={14} />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Custom Context Menu (Right-click on any image OR Left-click on ⋮ button!) */}
      {ctxMenu && (
        <div
          className="canvas-context-menu"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="ctx-menu-header">{ctxMenu.title}</div>
          {ctxMenu.target === 'enhanced' && isEnhanced && onPromoteEnhancedToOriginal && (
            <>
              <button
                type="button"
                className="ctx-menu-item"
                style={{ color: '#a7f3d0', fontWeight: 600 }}
                onClick={async () => {
                  setCtxMenu(null);
                  await onPromoteEnhancedToOriginal();
                  showToast('Đã thay thế ảnh gốc bằng ảnh sau Upscale! Bạn có thể Upscale tiếp hoặc Hoàn tác.');
                }}
              >
                <ArrowUpCircle size={14} color="#34d399" />
                <span>Thay thế ảnh gốc (để Upscale tiếp)</span>
              </button>
              <div className="ctx-menu-divider" />
            </>
          )}
          <button
            type="button"
            className="ctx-menu-item"
            onClick={async () => {
              const target = ctxMenu.target;
              const title = ctxMenu.title;
              setCtxMenu(null);
              await handleQuickCopyPng(target, title);
            }}
          >
            <Copy size={13} color="#4ade80" />
            <span>Copy ảnh (PNG) vào Clipboard</span>
          </button>
          <button
            type="button"
            className="ctx-menu-item"
            onClick={async () => {
              const target = ctxMenu.target;
              setCtxMenu(null);
              await onDownloadImagePng(target);
            }}
          >
            <Download size={13} color="#60a5fa" />
            <span>Tải ảnh PNG này</span>
          </button>
          {vectorResult && (
            <>
              <div className="ctx-menu-divider" />
              <button
                type="button"
                className="ctx-menu-item"
                onClick={async () => {
                  setCtxMenu(null);
                  await onCopySvg();
                  showToast('Đã copy mã SVG vào Clipboard!');
                }}
              >
                <Clipboard size={13} color="#c084fc" />
                <span>Copy mã Vector (.SVG)</span>
              </button>
              <button
                type="button"
                className="ctx-menu-item"
                onClick={() => {
                  setCtxMenu(null);
                  onDownloadSvg();
                }}
              >
                <Download size={13} color="#c084fc" />
                <span>Tải file Vector (.SVG)</span>
              </button>
            </>
          )}
          <div className="ctx-menu-divider" />
          <button
            type="button"
            className="ctx-menu-item"
            onClick={() => {
              setCtxMenu(null);
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
          >
            <ZoomIn size={13} />
            <span>Phóng đúng 100% (1:1)</span>
          </button>
          <button
            type="button"
            className="ctx-menu-item"
            onClick={() => {
              setCtxMenu(null);
              fitToViewport();
            }}
          >
            <Maximize2 size={13} />
            <span>Vừa khung màn hình</span>
          </button>
        </div>
      )}

      {/* Bottom Floating Controls Dock */}
      {imageDataUrl && (
        <div className="canvas-dock">
          <div className="dock-group">
            <button
              className={`dock-btn ${viewMode === 'bitmap' ? 'active' : ''}`}
              onClick={() => setViewMode('bitmap')}
              title="Xem ảnh gốc (Phím B)"
            >
              <ImageIcon size={13} />
              {t.viewBitmap}
            </button>
            <button
              className={`dock-btn ${viewMode === 'vector' ? 'active' : ''}`}
              onClick={() => setViewMode('vector')}
              title={isEnhanceCompare ? 'Xem ảnh sau làm nét (Phím V)' : 'Xem kết quả Vector (Phím V)'}
            >
              <Eye size={13} />
              {isEnhanceCompare ? 'Sau Upscale (V)' : t.viewVector}
            </button>
            <button
              className={`dock-btn ${viewMode === 'split' ? 'active' : ''}`}
              onClick={() => setViewMode('split')}
              title="So sánh kéo trượt (Phím S)"
            >
              <Columns2 size={13} />
              {t.viewSplit}
            </button>
            <button
              className={`dock-btn ${viewMode === 'dual' ? 'active' : ''}`}
              onClick={() => setViewMode('dual')}
              title="So sánh 2 bên (Phím D)"
            >
              <LayoutPanelLeft size={13} />
              {t.viewDual}
            </button>
            {layers.length > 0 && (
              <button
                className={`dock-btn ${viewMode === 'layers' ? 'active' : ''}`}
                onClick={() => setViewMode('layers')}
                title="Xem lớp đã tách"
              >
                <Layers size={13} />
                Layers ({layers.length})
              </button>
            )}
          </div>

          {!isEnhanceCompare && (
            <>
              <div className="dock-divider" />
              <div className="dock-group">
                <button
                  className={`dock-btn ${showPaths ? 'active-alt' : ''}`}
                  onClick={() => setShowPaths(!showPaths)}
                  title="Hiện đường viền vector (Phím P)"
                >
                  <GitBranch size={13} />
                  {t.viewPaths}
                </button>
              </div>
            </>
          )}

          <div className="dock-divider" />

          <div className="dock-group">
            <button
              className="dock-btn"
              onClick={() => setZoom((z) => Math.max(0.08, z / 1.25))}
              title="Thu nhỏ"
            >
              <ZoomOut size={14} />
            </button>
            <span
              style={{
                minWidth: 42,
                textAlign: 'center',
                fontFamily: 'JetBrains Mono, monospace',
                fontSize: 11.5,
                color: '#cbd5e1',
              }}
            >
              {Math.round(zoom * 100)}%
            </span>
            <button
              className="dock-btn"
              onClick={() => setZoom((z) => Math.min(12, z * 1.25))}
              title="Phóng to"
            >
              <ZoomIn size={14} />
            </button>
            <button className="dock-btn" onClick={() => fitToViewport()} title="Vừa khung màn hình">
              <Maximize2 size={13} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clipboard,
  Columns2,
  Eye,
  FolderOpen,
  GitBranch,
  Image as ImageIcon,
  Layers,
  LayoutPanelLeft,
  Loader2,
  Maximize2,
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

interface CanvasStageProps {
  imageDataUrl: string | null;
  imageWidth: number;
  imageHeight: number;
  vectorResult: VectorResult | null;
  svgString: string;
  layers: UiLayerItem[];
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
  t: (typeof COPY)['vi'] | (typeof COPY)['en'];
}

export const CanvasStage: React.FC<CanvasStageProps> = ({
  imageDataUrl,
  imageWidth,
  imageHeight,
  vectorResult,
  svgString,
  layers,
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

  // Live Smooth Brush & Box Cutout drawing state
  const [activeStroke, setActiveStroke] = useState<BrushStroke | null>(null);
  const activeStrokeRef = useRef<BrushStroke | null>(null);
  const [activeBox, setActiveBox] = useState<RectBox | null>(null);
  const boxStartRef = useRef<Point | null>(null);
  const activeBoxRef = useRef<RectBox | null>(null);
  const toolFrameRef = useRef<HTMLElement | null>(null);

  const fitToViewport = useCallback(
    (modeOverride?: ViewMode) => {
      const vp = viewportRef.current;
      if (!vp || !imageWidth || !imageHeight) return;
      const rect = vp.getBoundingClientRect();
      const padX = 72;
      const padY = 128;
      const curMode = modeOverride ?? viewMode;
      const totalW = curMode === 'dual' ? imageWidth * 2 + 24 : imageWidth;
      const totalH = curMode === 'dual' ? imageHeight + 36 : imageHeight;
      const scale = Math.min(
        (rect.width - padX) / totalW,
        (rect.height - padY) / totalH,
        1.15
      );
      setZoom(Math.max(0.08, Number(scale.toFixed(3))));
      setPan({ x: 0, y: 0 });
    },
    [imageWidth, imageHeight, viewMode]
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

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!imageDataUrl || isDraggingSplit) return;

    if (pickTool === 'box-cutout' && e.button === 0) {
      const hit = getHitFramePoint(e.clientX, e.clientY);
      if (!hit) return;
      toolFrameRef.current = hit.frame;
      boxStartRef.current = hit.pt;
      const box: RectBox = { x: hit.pt.x, y: hit.pt.y, w: 0, h: 0 };
      activeBoxRef.current = box;
      setActiveBox(box);
      return;
    }

    if (pickTool === 'smooth-brush' && e.button === 0) {
      const hit = getHitFramePoint(e.clientX, e.clientY);
      if (!hit) return;
      toolFrameRef.current = hit.frame;
      const stroke: BrushStroke = { radius: brushRadius, points: [hit.pt] };
      activeStrokeRef.current = stroke;
      setActiveStroke(stroke);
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
      if (boxStartRef.current && toolFrameRef.current) {
        const r = toolFrameRef.current.getBoundingClientRect();
        const x = Math.max(0, Math.min(imageWidth, ((e.clientX - r.left) / r.width) * imageWidth));
        const y = Math.max(0, Math.min(imageHeight, ((e.clientY - r.top) / r.height) * imageHeight));
        const sx = boxStartRef.current.x;
        const sy = boxStartRef.current.y;
        const box: RectBox = {
          x: Math.min(sx, x),
          y: Math.min(sy, y),
          w: Math.abs(x - sx),
          h: Math.abs(y - sy),
        };
        activeBoxRef.current = box;
        setActiveBox(box);
        return;
      }

      if (activeStrokeRef.current && toolFrameRef.current) {
        const r = toolFrameRef.current.getBoundingClientRect();
        const x = Math.max(0, Math.min(imageWidth, ((e.clientX - r.left) / r.width) * imageWidth));
        const y = Math.max(0, Math.min(imageHeight, ((e.clientY - r.top) / r.height) * imageHeight));
        const cur = activeStrokeRef.current;
        const last = cur.points[cur.points.length - 1];
        if (!last || Math.hypot(x - last.x, y - last.y) >= 3) {
          const updated: BrushStroke = { ...cur, points: [...cur.points, { x, y }] };
          activeStrokeRef.current = updated;
          setActiveStroke(updated);
        }
        return;
      }

      if (isDraggingSplit) {
        const frameEl = viewportRef.current?.querySelector('.stage-frame') as HTMLElement | null;
        if (!frameEl) return;
        const r = frameEl.getBoundingClientRect();
        const pct = ((e.clientX - r.left) / r.width) * 100;
        setSplitPct(Math.max(2, Math.min(98, pct)));
        return;
      }
      if (!isPanning) return;
      const dx = e.clientX - panStartRef.current.mx;
      const dy = e.clientY - panStartRef.current.my;
      setPan({ x: panStartRef.current.px + dx, y: panStartRef.current.py + dy });
    };

    const onUp = () => {
      if (boxStartRef.current && activeBoxRef.current) {
        const finished = activeBoxRef.current;
        boxStartRef.current = null;
        activeBoxRef.current = null;
        toolFrameRef.current = null;
        setActiveBox(null);
        if (finished.w >= 8 && finished.h >= 8) {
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
    if (!showPaths || !vectorResult) return null;
    const strokeW = Math.max(0.45, Math.min(2.2, 1.1 / Math.max(0.4, zoom)));
    const paths = vectorResult.shapes.map((sh) => `<path d="${shapeToSvgD(sh, 1)}"/>`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vectorResult.width} ${vectorResult.height}" width="${vectorResult.width}" height="${vectorResult.height}"><g fill="none" stroke="#00e5ff" stroke-opacity="0.88" stroke-width="${strokeW.toFixed(2)}">${paths}</g></svg>`;
    return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  }, [showPaths, vectorResult, zoom]);

  useEffect(() => {
    return () => {
      if (pathsOverlayUrl) URL.revokeObjectURL(pathsOverlayUrl);
    };
  }, [pathsOverlayUrl]);

  const renderOverlays = () => {
    const allStrokes = activeStroke ? [...brushStrokes, activeStroke] : brushStrokes;
    const showStrokes = allStrokes.length > 0 && (showBrushOverlay || pickTool === 'smooth-brush' || Boolean(activeStroke));
    if (!showStrokes && !activeBox) return null;

    return (
      <div className="stage-layer" style={{ zIndex: 18 }}>
        <svg viewBox={`0 0 ${imageWidth} ${imageHeight}`} width={imageWidth} height={imageHeight}>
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

  const cursorClass =
    pickTool !== 'none'
      ? 'cursor-crosshair'
      : isPanning
      ? 'cursor-grabbing'
      : imageDataUrl
      ? 'cursor-grab'
      : '';

  const exactBoxStyle: React.CSSProperties = {
    width: `${imageWidth}px`,
    height: `${imageHeight}px`,
    minWidth: `${imageWidth}px`,
    minHeight: `${imageHeight}px`,
    flexShrink: 0,
  };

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
      {vectorResult && (
        <div className="stats-bar">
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
        </div>
      )}

      {/* Active Tool Banner */}
      {pickTool !== 'none' && (
        <div
          className="mode-banner"
          style={
            pickTool === 'smooth-brush'
              ? { background: 'rgba(139, 92, 246, 0.94)' }
              : pickTool === 'box-cutout'
              ? { background: 'rgba(16, 185, 129, 0.94)' }
              : undefined
          }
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
          /* Live Composited Layers View (bottom-to-top stacking of toggled PNG layers!) */
          <div
            className="stage-frame checkerboard"
            style={{
              ...exactBoxStyle,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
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
        ) : viewMode === 'dual' ? (
          <div
            className="dual-stage-wrap"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          >
            <div className="dual-pane-card">
              <div className="dual-pane-label">Ảnh gốc (Bitmap)</div>
              <div className="stage-frame checkerboard" style={exactBoxStyle}>
                <div className="stage-layer">
                  <img
                    src={imageDataUrl}
                    alt="Original bitmap"
                    draggable={false}
                    style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                  />
                </div>
                {renderOverlays()}
                {bgSeeds.map((s, idx) => (
                  <div key={idx} className="seed-pin" style={{ left: s.x, top: s.y }} />
                ))}
              </div>
            </div>

            <div className="dual-pane-card">
              <div className="dual-pane-label">Kết quả Vector (SVG)</div>
              <div className="stage-frame checkerboard" style={exactBoxStyle}>
                {vectorUrl && (
                  <div className="stage-layer">
                    <img
                      src={vectorUrl}
                      alt="Vectorized SVG"
                      draggable={false}
                      style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                    />
                  </div>
                )}
                {showPaths && pathsOverlayUrl && (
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
            className="stage-frame checkerboard"
            style={{
              ...exactBoxStyle,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          >
            {(viewMode === 'bitmap' || viewMode === 'split') && (
              <div
                className="stage-layer"
                style={
                  viewMode === 'split'
                    ? { clipPath: `inset(0 ${100 - splitPct}% 0 0)` }
                    : undefined
                }
              >
                <img
                  src={imageDataUrl}
                  alt="Original bitmap"
                  draggable={false}
                  style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                />
              </div>
            )}

            {(viewMode === 'vector' || viewMode === 'split') && vectorUrl && (
              <div
                className="stage-layer"
                style={
                  viewMode === 'split' ? { clipPath: `inset(0 0 0 ${splitPct}%)` } : undefined
                }
              >
                <img
                  src={vectorUrl}
                  alt="Vectorized SVG"
                  draggable={false}
                  style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                />
              </div>
            )}

            {showPaths && pathsOverlayUrl && (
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

            {bgSeeds.map((s, idx) => (
              <div
                key={idx}
                className="seed-pin"
                style={{ left: s.x, top: s.y }}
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
        )}
      </div>

      {/* Bottom Floating Controls Dock */}
      {imageDataUrl && (
        <div className="canvas-dock">
          <div className="dock-group">
            <button
              className={`dock-btn ${viewMode === 'bitmap' ? 'active' : ''}`}
              onClick={() => setViewMode('bitmap')}
            >
              <ImageIcon size={13} />
              {t.viewBitmap}
            </button>
            <button
              className={`dock-btn ${viewMode === 'vector' ? 'active' : ''}`}
              onClick={() => setViewMode('vector')}
            >
              <Eye size={13} />
              {t.viewVector}
            </button>
            <button
              className={`dock-btn ${viewMode === 'split' ? 'active' : ''}`}
              onClick={() => setViewMode('split')}
            >
              <Columns2 size={13} />
              {t.viewSplit}
            </button>
            <button
              className={`dock-btn ${viewMode === 'dual' ? 'active' : ''}`}
              onClick={() => setViewMode('dual')}
            >
              <LayoutPanelLeft size={13} />
              {t.viewDual}
            </button>
            {layers.length > 0 && (
              <button
                className={`dock-btn ${viewMode === 'layers' ? 'active' : ''}`}
                onClick={() => setViewMode('layers')}
              >
                <Layers size={13} />
                Layers ({layers.length})
              </button>
            )}
          </div>

          <div className="dock-divider" />

          <div className="dock-group">
            <button
              className={`dock-btn ${showPaths ? 'active-alt' : ''}`}
              onClick={() => setShowPaths(!showPaths)}
            >
              <GitBranch size={13} />
              {t.viewPaths}
            </button>
          </div>

          <div className="dock-divider" />

          <div className="dock-group">
            <button
              className="dock-btn"
              onClick={() => setZoom((z) => Math.max(0.08, z / 1.25))}
              title="Zoom Out"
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
              title="Zoom In"
            >
              <ZoomIn size={14} />
            </button>
            <button className="dock-btn" onClick={() => fitToViewport()} title="Fit to Screen">
              <Maximize2 size={13} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

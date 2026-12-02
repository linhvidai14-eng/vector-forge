import {
  analyzePalettesBuffer,
  decomposePosterBuffer,
  enhanceLocalBuffer,
  extractBoxLayerBuffer,
  generateCustomKPaletteBuffer,
  inpaintMaskBuffer,
  traceImageBuffer,
} from './vectorizer';
import type { LocalEnhanceOptions, RectBox, TraceOptions } from './types';

export type WorkerRequest =
  | {
      id: number;
      type: 'trace';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      options: TraceOptions;
    }
  | {
      id: number;
      type: 'palettes';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      removeBackground: boolean;
      bgTolerance: number;
    }
  | {
      id: number;
      type: 'custom-k-palette';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      removeBackground: boolean;
      bgTolerance: number;
      k: number;
    }
  | {
      id: number;
      type: 'local-enhance';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      options: LocalEnhanceOptions;
    }
  | {
      id: number;
      type: 'decompose-layers';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      bgTolerance: number;
    }
  | {
      id: number;
      type: 'extract-box-layer';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      box: RectBox;
      tolerance: number;
      inpaintSource: boolean;
      name?: string;
    }
  | {
      id: number;
      type: 'inpaint-mask';
      rgba: Uint8ClampedArray;
      mask: Uint8Array;
      width: number;
      height: number;
    };

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'trace') {
      const result = traceImageBuffer(msg.rgba, msg.width, msg.height, msg.options);
      self.postMessage({ id: msg.id, ok: true, type: 'trace', result });
    } else if (msg.type === 'palettes') {
      const palettes = analyzePalettesBuffer(
        msg.rgba,
        msg.width,
        msg.height,
        msg.removeBackground,
        msg.bgTolerance
      );
      self.postMessage({ id: msg.id, ok: true, type: 'palettes', palettes });
    } else if (msg.type === 'custom-k-palette') {
      const colors = generateCustomKPaletteBuffer(
        msg.rgba,
        msg.width,
        msg.height,
        msg.removeBackground,
        msg.bgTolerance,
        msg.k
      );
      self.postMessage({ id: msg.id, ok: true, type: 'custom-k-palette', colors });
    } else if (msg.type === 'local-enhance') {
      const enhanced = enhanceLocalBuffer(msg.rgba, msg.width, msg.height, msg.options);
      self.postMessage(
        {
          id: msg.id,
          ok: true,
          type: 'local-enhance',
          rgba: enhanced.rgba,
          width: enhanced.width,
          height: enhanced.height,
          actualScale: enhanced.actualScale,
        },
        { transfer: [enhanced.rgba.buffer] }
      );
    } else if (msg.type === 'decompose-layers') {
      const layers = decomposePosterBuffer(msg.rgba, msg.width, msg.height, msg.bgTolerance);
      const transfers = layers.map((l) => l.rgba.buffer);
      self.postMessage({ id: msg.id, ok: true, type: 'decompose-layers', layers }, { transfer: transfers });
    } else if (msg.type === 'extract-box-layer') {
      const out = extractBoxLayerBuffer(
        msg.rgba,
        msg.width,
        msg.height,
        msg.box,
        msg.tolerance,
        msg.inpaintSource,
        msg.name
      );
      const transfers: Transferable[] = [out.layer.rgba.buffer];
      if (out.inpaintedBg) transfers.push(out.inpaintedBg.buffer);
      self.postMessage(
        {
          id: msg.id,
          ok: true,
          type: 'extract-box-layer',
          layer: out.layer,
          inpaintedBg: out.inpaintedBg,
        },
        { transfer: transfers }
      );
    } else if (msg.type === 'inpaint-mask') {
      const rgba = inpaintMaskBuffer(msg.rgba, msg.mask, msg.width, msg.height);
      self.postMessage(
        {
          id: msg.id,
          ok: true,
          type: 'inpaint-mask',
          rgba,
        },
        { transfer: [rgba.buffer] }
      );
    }
  } catch (err) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};

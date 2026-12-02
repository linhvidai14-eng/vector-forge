import { useCallback, useEffect, useRef } from 'react';
import type {
  ExtractedLayerData,
  LocalEnhanceOptions,
  RectBox,
  RGB,
  SuggestedPalette,
  TraceOptions,
  VectorResult,
} from '../engine/types';

interface PendingJob {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
}

export function useVectorWorker() {
  const workerRef = useRef<Worker | null>(null);
  const nextIdRef = useRef(1);
  const pendingRef = useRef<Map<number, PendingJob>>(new Map());

  useEffect(() => {
    const worker = new Worker('./worker.js', {
      type: 'module',
    });

    worker.onmessage = (ev: MessageEvent<any>) => {
      const msg = ev.data;
      const job = pendingRef.current.get(msg.id);
      if (!job) return;
      pendingRef.current.delete(msg.id);
      if (msg.ok) {
        job.resolve(msg);
      } else {
        job.reject(new Error(msg.error || 'Worker processing error'));
      }
    };

    worker.onerror = (err) => {
      for (const job of pendingRef.current.values()) {
        job.reject(new Error(err.message || 'Web Worker crashed'));
      }
      pendingRef.current.clear();
    };

    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
      pendingRef.current.clear();
    };
  }, []);

  const callWorker = useCallback(<T,>(payload: Record<string, any>): Promise<T> => {
    return new Promise((resolve, reject) => {
      const worker = workerRef.current;
      if (!worker) {
        reject(new Error('Vector worker not ready'));
        return;
      }
      const id = nextIdRef.current++;
      pendingRef.current.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id });
    });
  }, []);

  const traceImage = useCallback(
    async (
      rgba: Uint8ClampedArray,
      width: number,
      height: number,
      options: TraceOptions
    ): Promise<VectorResult> => {
      const res = await callWorker<{ result: VectorResult }>({
        type: 'trace',
        rgba: new Uint8ClampedArray(rgba),
        width,
        height,
        options,
      });
      return res.result;
    },
    [callWorker]
  );

  const analyzePalettes = useCallback(
    async (
      rgba: Uint8ClampedArray,
      width: number,
      height: number,
      removeBackground: boolean,
      bgTolerance: number
    ): Promise<SuggestedPalette[]> => {
      const res = await callWorker<{ palettes: SuggestedPalette[] }>({
        type: 'palettes',
        rgba: new Uint8ClampedArray(rgba),
        width,
        height,
        removeBackground,
        bgTolerance,
      });
      return res.palettes;
    },
    [callWorker]
  );

  const generateCustomKPalette = useCallback(
    async (
      rgba: Uint8ClampedArray,
      width: number,
      height: number,
      removeBackground: boolean,
      bgTolerance: number,
      k: number
    ): Promise<RGB[]> => {
      const res = await callWorker<{ colors: RGB[] }>({
        type: 'custom-k-palette',
        rgba: new Uint8ClampedArray(rgba),
        width,
        height,
        removeBackground,
        bgTolerance,
        k,
      });
      return res.colors;
    },
    [callWorker]
  );

  const enhanceLocal = useCallback(
    async (
      rgba: Uint8ClampedArray,
      width: number,
      height: number,
      options: LocalEnhanceOptions
    ): Promise<{ rgba: Uint8ClampedArray; width: number; height: number; actualScale: number }> => {
      const res = await callWorker<{
        rgba: Uint8ClampedArray;
        width: number;
        height: number;
        actualScale: number;
      }>({
        type: 'local-enhance',
        rgba: new Uint8ClampedArray(rgba),
        width,
        height,
        options,
      });
      return {
        rgba: res.rgba,
        width: res.width,
        height: res.height,
        actualScale: res.actualScale,
      };
    },
    [callWorker]
  );

  const decomposePosterLayers = useCallback(
    async (
      rgba: Uint8ClampedArray,
      width: number,
      height: number,
      bgTolerance: number
    ): Promise<ExtractedLayerData[]> => {
      const res = await callWorker<{ layers: ExtractedLayerData[] }>({
        type: 'decompose-layers',
        rgba: new Uint8ClampedArray(rgba),
        width,
        height,
        bgTolerance,
      });
      return res.layers;
    },
    [callWorker]
  );

  const extractBoxLayer = useCallback(
    async (
      rgba: Uint8ClampedArray,
      width: number,
      height: number,
      box: RectBox,
      tolerance: number,
      inpaintSource: boolean,
      name?: string
    ): Promise<{ layer: ExtractedLayerData; inpaintedBg?: Uint8ClampedArray }> => {
      const res = await callWorker<{ layer: ExtractedLayerData; inpaintedBg?: Uint8ClampedArray }>({
        type: 'extract-box-layer',
        rgba: new Uint8ClampedArray(rgba),
        width,
        height,
        box,
        tolerance,
        inpaintSource,
        name,
      });
      return { layer: res.layer, inpaintedBg: res.inpaintedBg };
    },
    [callWorker]
  );

  const inpaintMask = useCallback(
    async (
      rgba: Uint8ClampedArray,
      mask: Uint8Array,
      width: number,
      height: number
    ): Promise<Uint8ClampedArray> => {
      const res = await callWorker<{ rgba: Uint8ClampedArray }>({
        type: 'inpaint-mask',
        rgba: new Uint8ClampedArray(rgba),
        mask: new Uint8Array(mask),
        width,
        height,
      });
      return res.rgba;
    },
    [callWorker]
  );

  return {
    traceImage,
    analyzePalettes,
    generateCustomKPalette,
    enhanceLocal,
    decomposePosterLayers,
    extractBoxLayer,
    inpaintMask,
  };
}

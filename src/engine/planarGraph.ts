import { fitPolylineToSegments, reverseFittedChain } from './curveFit';
import type { SegmentedImage } from './segment';
import {
  rgbToHex,
  type PathSegment,
  type Point,
  type TraceOptions,
  type VectorResult,
  type VectorShape,
  type VectorSubpath,
} from './types';

interface DirectedGridEdge {
  u: number; // vertex index = y * (W+1) + x
  v: number;
  leftRegion: number; // region on the LEFT of u->v (always >= 0)
  rightRegion: number; // region on the RIGHT of u->v (-1 for outside/bg)
}

interface SharedChain {
  id: number;
  startVertex: number;
  endVertex: number;
  closed: boolean;
  leftRegion: number;
  rightRegion: number;
  pts: Point[];
  fittedStart: Point;
  fittedSegments: PathSegment[];
}

/**
 * Exact Shared-Edge Planar Graph Vectorizer.
 *
 * Guarantees ZERO hairline gaps between adjacent colored regions:
 * 1. Extracts all boundary half-edges on the (W+1)x(H+1) pixel-corner grid.
 * 2. Identifies junction vertices (degree != 2) and decomposes boundaries into maximal shared chains.
 * 3. Smooths and fits each shared chain to Cubic Bezier curves ONCE.
 * 4. Region A receives the chain forward; adjacent Region B receives the exact mathematically
 *    reversed Bezier control points!
 */
export function buildPlanarVectorResult(
  seg: SegmentedImage,
  opts: TraceOptions,
  startTimeMs: number
): VectorResult {
  const { width: W, height: H, labels, regionColors, regionAreas, protectedRegions, brushMask } = seg;
  const gw = W + 1;
  const vKey = (x: number, y: number) => y * gw + x;
  const vToPt = (key: number): Point => ({ x: key % gw, y: Math.floor(key / gw) });

  let protectedCount = 0;
  for (let i = 0; i < protectedRegions.length; i++) {
    if (protectedRegions[i] === 1) protectedCount++;
  }

  // 1. Collect all unique undirected boundary segments between distinct regions,
  // oriented canonically with the higher-ID region (always >= 0) on the LEFT.
  // Also count undirected vertex degree so we know all topological junction vertices.
  const vertexDegree = new Uint8Array((W + 1) * (H + 1));
  const canonicalEdges: DirectedGridEdge[] = [];

  // Horizontal grid edges: between (x, y-1) [above] and (x, y) [below]
  for (let y = 0; y <= H; y++) {
    for (let x = 0; x < W; x++) {
      const above = y > 0 ? labels[(y - 1) * W + x] : -1;
      const below = y < H ? labels[y * W + x] : -1;
      if (above === below) continue;

      const u = vKey(x, y);
      const v = vKey(x + 1, y);
      vertexDegree[u]++;
      vertexDegree[v]++;

      // Screen coords: Y increases downward.
      // Moving right (u -> v): LEFT is above (y-1), RIGHT is below (y).
      // Moving left  (v -> u): LEFT is below (y),   RIGHT is above (y-1).
      if (above > below) {
        canonicalEdges.push({ u, v, leftRegion: above, rightRegion: below });
      } else {
        canonicalEdges.push({ u: v, v: u, leftRegion: below, rightRegion: above });
      }
    }
  }

  // Vertical grid edges: between (x-1, y) [left] and (x, y) [right]
  for (let y = 0; y < H; y++) {
    for (let x = 0; x <= W; x++) {
      const leftPx = x > 0 ? labels[y * W + (x - 1)] : -1;
      const rightPx = x < W ? labels[y * W + x] : -1;
      if (leftPx === rightPx) continue;

      const u = vKey(x, y);
      const v = vKey(x, y + 1);
      vertexDegree[u]++;
      vertexDegree[v]++;

      // Moving down (u -> v): LEFT is rightPx (x), RIGHT is leftPx (x-1).
      // Moving up   (v -> u): LEFT is leftPx (x-1), RIGHT is rightPx (x).
      if (rightPx > leftPx) {
        canonicalEdges.push({ u, v, leftRegion: rightPx, rightRegion: leftPx });
      } else {
        canonicalEdges.push({ u: v, v: u, leftRegion: leftPx, rightRegion: rightPx });
      }
    }
  }

  // 2. Index outgoing/incoming canonical edges by vertex for O(E) chain tracing
  // Group edges by unordered pair (leftRegion, rightRegion) and start vertex
  const outByVertex = new Map<number, number[]>();
  const inByVertex = new Map<number, number[]>();
  for (let i = 0; i < canonicalEdges.length; i++) {
    const e = canonicalEdges[i];
    let out = outByVertex.get(e.u);
    if (!out) {
      out = [];
      outByVertex.set(e.u, out);
    }
    out.push(i);

    let inc = inByVertex.get(e.v);
    if (!inc) {
      inc = [];
      inByVertex.set(e.v, inc);
    }
    inc.push(i);
  }

  const used = new Uint8Array(canonicalEdges.length);
  const chains: SharedChain[] = [];

  const traceFromEdge = (startEdgeIdx: number, isOpenStart: boolean) => {
    const e0 = canonicalEdges[startEdgeIdx];
    const lr = e0.leftRegion;
    const rr = e0.rightRegion;
    used[startEdgeIdx] = 1;

    const verts: number[] = [e0.u, e0.v];
    let curV = e0.v;

    // Walk forward while curV is a degree-2 non-junction vertex
    while (vertexDegree[curV] === 2) {
      if (curV === e0.u) break; // Closed loop completed
      const outs = outByVertex.get(curV);
      let nextIdx = -1;
      if (outs) {
        for (const ei of outs) {
          if (used[ei]) continue;
          const ce = canonicalEdges[ei];
          if (ce.leftRegion === lr && ce.rightRegion === rr) {
            nextIdx = ei;
            break;
          }
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      curV = canonicalEdges[nextIdx].v;
      verts.push(curV);
    }

    const closed = !isOpenStart && verts[0] === verts[verts.length - 1];
    const pts = verts.map(vToPt);

    // Check whether this shared chain sits inside the user's Smooth Brush or belongs to a protected Text/Sharp shape!
    let brushedHits = 0;
    if (opts.smoothBrushStrokes.length > 0) {
      const sampleStep = Math.max(1, Math.floor(pts.length / 12));
      let checked = 0;
      for (let k = 0; k < pts.length; k += sampleStep) {
        const px = Math.min(W - 1, Math.max(0, Math.floor(pts[k].x)));
        const py = Math.min(H - 1, Math.max(0, Math.floor(pts[k].y)));
        if (brushMask[py * W + px] === 1) brushedHits++;
        checked++;
      }
      brushedHits = checked > 0 && brushedHits / checked >= 0.3 ? 1 : 0;
    }

    const isProtectedTextOrSharp =
      brushedHits === 0 &&
      opts.protectTextAndSharp &&
      ((lr >= 0 && protectedRegions[lr] === 1) || (rr >= 0 && protectedRegions[rr] === 1));

    let chainSmooth = opts.smoothIterations;
    let chainCornerDeg = opts.cornerAngleDeg;
    let chainErr = opts.curveError;
    let chainSimplify = opts.simplifyLevel;

    if (brushedHits === 1) {
      // Smooth Brush zone: aggressive non-shrinking Taubin rounding + fewer anchor points!
      const boost = opts.smoothBrushStrength / 100;
      chainSmooth = Math.max(chainSmooth + 3, Math.round(5 + boost * 8));
      chainCornerDeg = Math.min(chainCornerDeg, 82); // Round off shading ripples!
      chainErr = Math.max(chainErr * 1.65, 1.8 + boost * 2.2);
      chainSimplify = Math.min(100, Math.max(chainSimplify + 25, Math.round(55 + boost * 40)));
    } else if (isProtectedTextOrSharp) {
      // Protected Text / Rectilinear shape: crisp 90-112 deg corners while curved letters (O, S, R) stay silky Cubic Beziers!
      chainSmooth = Math.min(2, Math.max(1, chainSmooth));
      chainCornerDeg = Math.max(chainCornerDeg, 112);
      chainErr = Math.min(chainErr, 0.78);
      chainSimplify = Math.min(chainSimplify, 28);
    }

    const useGeometric =
      brushedHits === 0 && (opts.geometricFit || isProtectedTextOrSharp);

    const fitted = fitPolylineToSegments(
      pts,
      closed,
      chainSmooth,
      chainCornerDeg,
      chainErr,
      chainSimplify,
      useGeometric
    );

    chains.push({
      id: chains.length,
      startVertex: verts[0],
      endVertex: verts[verts.length - 1],
      closed,
      leftRegion: lr,
      rightRegion: rr,
      pts,
      fittedStart: fitted.start,
      fittedSegments: fitted.segments,
    });
  };

  // Pass 2a: Trace all open chains starting at junction vertices (degree != 2)
  for (let i = 0; i < canonicalEdges.length; i++) {
    if (used[i]) continue;
    const e = canonicalEdges[i];
    if (vertexDegree[e.u] !== 2) {
      traceFromEdge(i, true);
    }
  }

  // Pass 2b: Trace remaining closed loops (all vertices along the loop have degree == 2)
  for (let i = 0; i < canonicalEdges.length; i++) {
    if (used[i]) continue;
    traceFromEdge(i, false);
  }

  // 3. Assign directed chains to every region:
  //    - leftRegion gets chain FORWARD
  //    - rightRegion (if >= 0) gets chain REVERSED (exact shared Bezier boundary!)
  interface RegionChainRef {
    startVertex: number;
    endVertex: number;
    closed: boolean;
    startPt: Point;
    segments: PathSegment[];
  }

  const regionChains = new Map<number, RegionChainRef[]>();
  const pushRegionChain = (rid: number, ref: RegionChainRef) => {
    let arr = regionChains.get(rid);
    if (!arr) {
      arr = [];
      regionChains.set(rid, arr);
    }
    arr.push(ref);
  };

  for (const ch of chains) {
    if (ch.fittedSegments.length === 0) continue;

    if (ch.leftRegion >= 0) {
      pushRegionChain(ch.leftRegion, {
        startVertex: ch.startVertex,
        endVertex: ch.endVertex,
        closed: ch.closed,
        startPt: ch.fittedStart,
        segments: ch.fittedSegments,
      });
    }

    if (ch.rightRegion >= 0) {
      const rev = reverseFittedChain(ch.fittedStart, ch.fittedSegments);
      pushRegionChain(ch.rightRegion, {
        startVertex: ch.endVertex,
        endVertex: ch.startVertex,
        closed: ch.closed,
        startPt: rev.start,
        segments: rev.segments,
      });
    }
  }

  // 4. Stitch each region's directed chains head-to-tail into closed subpaths (outer rings + holes)
  const shapes: VectorShape[] = [];
  let totalSubpaths = 0;
  let totalBeziers = 0;
  let totalLines = 0;
  const uniqueHex = new Set<string>();

  for (const [rid, refs] of regionChains.entries()) {
    const subpaths: VectorSubpath[] = [];
    const openRefs: RegionChainRef[] = [];

    for (const ref of refs) {
      if (ref.closed) {
        subpaths.push({
          start: ref.startPt,
          segments: ref.segments,
          closed: true,
        });
      } else {
        openRefs.push(ref);
      }
    }

    // Stitch open chains by matching endVertex -> startVertex
    if (openRefs.length > 0) {
      const byStart = new Map<number, number[]>();
      for (let i = 0; i < openRefs.length; i++) {
        const sv = openRefs[i].startVertex;
        let list = byStart.get(sv);
        if (!list) {
          list = [];
          byStart.set(sv, list);
        }
        list.push(i);
      }
      const visitedRef = new Uint8Array(openRefs.length);

      for (let i = 0; i < openRefs.length; i++) {
        if (visitedRef[i]) continue;
        visitedRef[i] = 1;
        const first = openRefs[i];
        const stitchedSegs: PathSegment[] = [...first.segments];
        let curEndV = first.endVertex;

        let guard = 0;
        while (curEndV !== first.startVertex && guard++ < openRefs.length + 2) {
          const candidates = byStart.get(curEndV);
          let nextIdx = -1;
          if (candidates) {
            for (const ci of candidates) {
              if (!visitedRef[ci]) {
                nextIdx = ci;
                break;
              }
            }
          }
          if (nextIdx === -1) break;
          visitedRef[nextIdx] = 1;
          const nextRef = openRefs[nextIdx];
          stitchedSegs.push(...nextRef.segments);
          curEndV = nextRef.endVertex;
        }

        subpaths.push({
          start: first.startPt,
          segments: stitchedSegs,
          closed: true,
        });
      }
    }

    if (subpaths.length === 0) continue;

    for (const sp of subpaths) {
      totalSubpaths++;
      for (const s of sp.segments) {
        if (s.type === 'C') totalBeziers++;
        else totalLines++;
      }
    }

    const color = regionColors[rid];
    const hex = rgbToHex(color);
    uniqueHex.add(hex);

    shapes.push({
      id: rid,
      color,
      hex,
      area: regionAreas[rid] ?? 0,
      subpaths,
    });
  }

  // Sort largest area first so background/large shapes sit cleanly at the bottom of the layer tree
  shapes.sort((a, b) => b.area - a.area);

  const totalSegments = totalBeziers + totalLines;
  return {
    width: W,
    height: H,
    shapes,
    stats: {
      pathCount: shapes.length,
      subpathCount: totalSubpaths,
      bezierCount: totalBeziers,
      lineCount: totalLines,
      totalSegments,
      bezierRatio: totalSegments > 0 ? totalBeziers / totalSegments : 0,
      uniqueColors: uniqueHex.size,
      protectedRegions: protectedCount,
      durationMs: Math.round(performance.now() - startTimeMs),
    },
  };
}

import type { PathSegment, Point } from './types';

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function sub(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y };
}

function add(a: Point, b: Point): Point {
  return { x: a.x + b.x, y: a.y + b.y };
}

function scale(p: Point, s: number): Point {
  return { x: p.x * s, y: p.y * s };
}

function dot(a: Point, b: Point): number {
  return a.x * b.x + a.y * b.y;
}

function normalize(p: Point): Point {
  const len = Math.hypot(p.x, p.y);
  if (len < 1e-9) return { x: 0, y: 0 };
  return { x: p.x / len, y: p.y / len };
}

/**
 * Taubin (lambda / mu) non-shrinking curve smoothing.
 * Smooths staircase ripples into sweeping round curves WITHOUT shrinking small circles
 * (eyes, mouths, dots) and keeps open-chain endpoints strictly pinned for watertight junctions!
 */
export function smoothPolylineTaubin(
  pts: Point[],
  closed: boolean,
  iterations: number,
  cornerAngleDeg: number
): Point[] {
  if (iterations <= 0 || pts.length < 3) return pts.slice();

  let cur = pts.slice();
  const lambda = 0.52;
  const mu = -0.50;
  const cosThresh = Math.cos(((180 - cornerAngleDeg) * Math.PI) / 180);

  const step = (input: Point[], factor: number, preserveCorners: boolean): Point[] => {
    const n = input.length;
    const out: Point[] = new Array(n);
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) {
        out[i] = input[i];
        continue;
      }
      const prev = input[(i - 1 + n) % n];
      const p = input[i];
      const nxt = input[(i + 1) % n];

      let weight = factor;
      if (preserveCorners && n >= 5) {
        const prev2 = input[(i - 2 + n) % n];
        const nxt2 = input[(i + 2) % n];
        const v1 = normalize(sub(p, prev2));
        const v2 = normalize(sub(nxt2, p));
        if (dot(v1, v2) < cosThresh) {
          weight = factor * 0.12; // Keep genuine sharp geometric corners crisp
        }
      }

      const avgX = (prev.x + nxt.x) * 0.5;
      const avgY = (prev.y + nxt.y) * 0.5;
      out[i] = {
        x: p.x + (avgX - p.x) * weight,
        y: p.y + (avgY - p.y) * weight,
      };
    }
    return out;
  };

  for (let iter = 0; iter < iterations; iter++) {
    cur = step(cur, lambda, true);
    cur = step(cur, mu, true);
  }
  return cur;
}

/**
 * Find genuine sharp geometric corners using an arc-length chord window + local-minimum suppression.
 */

function findCornerIndices(pts: Point[], closed: boolean, cornerAngleDeg: number): number[] {
  const n = pts.length;
  if (n < 7) return [];
  // Clamp corner threshold <= 122 deg so 45-degree pixel staircases are NEVER treated as sharp corners!
  const safeCornerDeg = Math.max(60, Math.min(122, cornerAngleDeg));
  const cosLimit = Math.cos(((180 - safeCornerDeg) * Math.PI) / 180);

  // Measure direction across an arc-length chord (>= 4.2 px away) to ignore 1px grid quantization ripples
  const minChord = 4.2;
  const maxWin = Math.min(8, Math.floor((n - 1) / 3));
  const minWin = Math.min(3, maxWin);
  if (minWin < 2) return [];

  const getPrev = (i: number): Point => {
    let acc = 0;
    let steps = 0;
    let cur = i;
    while (steps < maxWin) {
      const prev = closed ? (cur - 1 + n) % n : cur - 1;
      if (!closed && prev < 0) break;
      acc += dist(pts[cur], pts[prev]);
      cur = prev;
      steps++;
      if (steps >= minWin && acc >= minChord) break;
    }
    return pts[cur];
  };

  const getNext = (i: number): Point => {
    let acc = 0;
    let steps = 0;
    let cur = i;
    while (steps < maxWin) {
      const nxt = closed ? (cur + 1) % n : cur + 1;
      if (!closed && nxt >= n) break;
      acc += dist(pts[cur], pts[nxt]);
      cur = nxt;
      steps++;
      if (steps >= minWin && acc >= minChord) break;
    }
    return pts[cur];
  };

  const start = closed ? 0 : minWin;
  const end = closed ? n : n - minWin;
  const dots = new Float64Array(n).fill(1);

  for (let i = start; i < end; i++) {
    const p = pts[i];
    const v1 = normalize(sub(p, getPrev(i)));
    const v2 = normalize(sub(getNext(i), p));
    dots[i] = dot(v1, v2);
  }

  // Non-maximum suppression: pick ONLY the sharpest apex vertex in each local neighborhood
  const corners: number[] = [];
  for (let i = start; i < end; i++) {
    if (dots[i] >= cosLimit) continue;
    let isLocalSharpest = true;
    for (let k = -2; k <= 2; k++) {
      if (k === 0) continue;
      const j = closed ? (i + k + n) % n : i + k;
      if (j < start || j >= end) continue;
      if (dots[j] < dots[i] - 1e-6 || (Math.abs(dots[j] - dots[i]) <= 1e-6 && j < i)) {
        isLocalSharpest = false;
        break;
      }
    }
    if (isLocalSharpest) {
      if (corners.length === 0 || i - corners[corners.length - 1] >= minWin + 1) {
        corners.push(i);
      }
    }
  }
  return corners;
}

/**
 * Fit an open or closed polyline into smooth Cubic Bezier ('C') curves with minimal anchor points.
 * Uses non-shrinking Taubin smoothing + Philip J. Schneider Cubic Bezier fitting with G1-continuous
 * closed loops (no destructive RDP polygonization before curve fitting!).
 */
export function fitPolylineToSegments(
  rawPts: Point[],
  closed: boolean,
  smoothIterations: number,
  cornerAngleDeg: number,
  maxError: number,
  simplifyLevel = 40,
  geometricMode = false
): { start: Point; segments: PathSegment[] } {
  if (rawPts.length < 2) {
    return { start: rawPts[0] ?? { x: 0, y: 0 }, segments: [] };
  }

  const dedup: Point[] = [rawPts[0]];
  for (let i = 1; i < rawPts.length; i++) {
    if (dist(rawPts[i], dedup[dedup.length - 1]) > 1e-4) {
      dedup.push(rawPts[i]);
    }
  }
  if (closed && dedup.length > 2 && dist(dedup[0], dedup[dedup.length - 1]) < 1e-4) {
    dedup.pop();
  }

  if (dedup.length < 2) {
    return { start: dedup[0], segments: [] };
  }
  if (dedup.length === 2) {
    return {
      start: dedup[0],
      segments: closed
        ? [{ type: 'L', p1: dedup[1] }, { type: 'L', p1: dedup[0] }]
        : [{ type: 'L', p1: dedup[1] }],
    };
  }

  // 1. Taubin non-shrinking smoothing melts 1px staircase ripples cleanly while keeping radii & junctions exact.
  // In Geometric Logo/Text mode, cap smoothing slightly lower so sharp acute tips (e.g. 36 deg star tips) never blunt!
  const effectiveSmooth = geometricMode ? Math.min(2, Math.max(1, smoothIterations)) : Math.max(1, smoothIterations);
  const pts = smoothPolylineTaubin(dedup, closed, effectiveSmooth, cornerAngleDeg);

  // Scale fitting error smoothly with simplifyLevel so Schneider directly outputs fewer, sweeping Beziers
  const effectiveErr = Math.max(0.38, maxError * (0.72 + (simplifyLevel / 100) * 1.15));
  const errSq = effectiveErr * effectiveErr;
  const corners = findCornerIndices(pts, closed, geometricMode ? Math.max(cornerAngleDeg, 118) : cornerAngleDeg);
  const segments: PathSegment[] = [];

  if (!closed) {
    const isSelfLoop = pts.length >= 4 && dist(pts[0], pts[pts.length - 1]) < 1e-4;
    let splitPoints = [0, ...corners.filter((c) => c > 0 && c < pts.length - 1), pts.length - 1];
    // If an open chain starts and ends at the SAME junction vertex and has no intermediate corners,
    // split at midpoint so Schneider fits two smooth curved arcs instead of a degenerate 0-length chord!
    if (isSelfLoop && splitPoints.length === 2) {
      const mid = Math.floor((pts.length - 1) / 2);
      splitPoints = [0, mid, pts.length - 1];
    }
    for (let s = 0; s < splitPoints.length - 1; s++) {
      const slice = pts.slice(splitPoints[s], splitPoints[s + 1] + 1);
      fitOpenChain(slice, errSq, segments, geometricMode);
    }
    return { start: pts[0], segments: mergeCollinearLines(pts[0], segments, geometricMode ? 0.55 : 0.18) };
  } else {
    if (corners.length === 0) {
      // Dedicated Logo/Geometric Mode: test for an exact mathematical 4-anchor circle first!
      if (geometricMode) {
        const circleFit = tryFitFullCircle(dedup);
        if (circleFit) return circleFit;
      }
      // Closed smooth loop: compute periodic G1 continuous tangents at split points so circles/ovals never pinch!
      const n = pts.length;
      const mid = Math.floor(n / 2);
      const t0 = computePeriodicTangent(pts, 0);
      const tMid = computePeriodicTangent(pts, mid);
      const h1 = pts.slice(0, mid + 1);
      const h2 = [...pts.slice(mid), pts[0]];
      fitOpenChainWithTangents(h1, t0, { x: -tMid.x, y: -tMid.y }, errSq, segments, geometricMode);
      fitOpenChainWithTangents(h2, tMid, { x: -t0.x, y: -t0.y }, errSq, segments, geometricMode);
      return { start: pts[0], segments: mergeCollinearLines(pts[0], segments, geometricMode ? 0.55 : 0.18) };
    } else {
      const startCorner = corners[0];
      const rotated = [...pts.slice(startCorner), ...pts.slice(0, startCorner)];
      const rotCorners = corners.map((c) => (c - startCorner + pts.length) % pts.length);
      rotCorners.push(pts.length);
      const closedLoop = [...rotated, rotated[0]];

      if (geometricMode && corners.length >= 2) {
        return fitGeometricClosedPolygonOrHybrid(closedLoop, rotCorners, errSq);
      }

      for (let s = 0; s < rotCorners.length - 1; s++) {
        const slice = closedLoop.slice(rotCorners[s], rotCorners[s + 1] + 1);
        fitOpenChain(slice, errSq, segments, geometricMode);
      }
      return { start: rotated[0], segments: mergeCollinearLines(rotated[0], segments, geometricMode ? 0.55 : 0.18) };
    }
  }
}

// --- Geometric Primitive Fitting for Clean Logos, Badges, Stars, Circles & Typography ---

interface CircleFitResult {
  cx: number;
  cy: number;
  r: number;
  maxErr: number;
  rmsErr: number;
}

/**
 * Numerically stable centered Kåsa algebraic circle fit.
 */
function fitCircleKasa(pts: Point[]): CircleFitResult | null {
  const n = pts.length;
  if (n < 6) return null;

  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += pts[i].x;
    my += pts[i].y;
  }
  mx /= n;
  my /= n;

  let suu = 0, suv = 0, svv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (let i = 0; i < n; i++) {
    const u = pts[i].x - mx;
    const v = pts[i].y - my;
    const uu = u * u;
    const vv = v * v;
    suu += uu;
    suv += u * v;
    svv += vv;
    suuu += uu * u;
    svvv += vv * v;
    suvv += u * vv;
    svuu += v * uu;
  }

  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-6) return null;

  const rhs1 = 0.5 * (suuu + suvv);
  const rhs2 = 0.5 * (svvv + svuu);
  const uc = (rhs1 * svv - rhs2 * suv) / det;
  const vc = (suu * rhs2 - suv * rhs1) / det;
  const cx = mx + uc;
  const cy = my + vc;

  let sumR = 0;
  for (let i = 0; i < n; i++) {
    sumR += Math.hypot(pts[i].x - cx, pts[i].y - cy);
  }
  const r = sumR / n;
  if (!Number.isFinite(r) || r < 4 || r > 5000) return null;

  let maxErr = 0;
  let sumErrSq = 0;
  for (let i = 0; i < n; i++) {
    const e = Math.abs(Math.hypot(pts[i].x - cx, pts[i].y - cy) - r);
    if (e > maxErr) maxErr = e;
    sumErrSq += e * e;
  }
  return { cx, cy, r, maxErr, rmsErr: Math.sqrt(sumErrSq / n) };
}

/**
 * If a closed cornerless loop is mathematically circular within tight tolerance,
 * emit an EXACT 4-anchor Cubic Bezier circle (k = 0.55228475 * R) preserving original winding!
 */
function tryFitFullCircle(pts: Point[]): { start: Point; segments: PathSegment[] } | null {
  if (pts.length < 12) return null;
  const fit = fitCircleKasa(pts);
  if (!fit || fit.r < 5.5) return null;

  const maxAllowed = Math.max(1.05, Math.min(2.3, fit.r * 0.015));
  const rmsAllowed = Math.max(0.55, Math.min(1.15, fit.r * 0.007));
  if (fit.maxErr > maxAllowed || fit.rmsErr > rmsAllowed) return null;

  // Ensure all 4 quadrants around the circle center are covered (genuine full 360-degree circle)
  let qMask = 0;
  for (let i = 0; i < pts.length; i++) {
    const dx = pts[i].x - fit.cx;
    const dy = pts[i].y - fit.cy;
    const q = (dx >= 0 ? 0 : 1) | (dy >= 0 ? 0 : 2);
    qMask |= 1 << q;
  }
  if (qMask !== 15) return null;

  // Determine signed winding area to preserve exact CW/CCW direction
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area2 += a.x * b.y - b.x * a.y;
  }
  const dir = area2 >= 0 ? 1 : -1;

  const { cx, cy, r } = fit;
  const k = 0.5522847498 * r;
  const p0 = { x: cx + r, y: cy };
  const p1 = { x: cx, y: cy + dir * r };
  const p2 = { x: cx - r, y: cy };
  const p3 = { x: cx, y: cy - dir * r };

  return {
    start: p0,
    segments: [
      { type: 'C', cp1: { x: cx + r, y: cy + dir * k }, cp2: { x: cx + k, y: cy + dir * r }, p1 },
      { type: 'C', cp1: { x: cx - k, y: cy + dir * r }, cp2: { x: cx - r, y: cy + dir * k }, p1: p2 },
      { type: 'C', cp1: { x: cx - r, y: cy - dir * k }, cp2: { x: cx - k, y: cy - dir * r }, p1: p3 },
      { type: 'C', cp1: { x: cx + k, y: cy - dir * r }, cp2: { x: cx + r, y: cy - dir * k }, p1: p0 },
    ],
  };
}

/**
 * If an open arc segment (e.g. outer ring arc, rounded pill cap, curved 'O'/'C' stroke) fits a true
 * mathematical circular arc, emit 1..4 exact circular-arc Cubic Beziers with strictly pinned endpoints
 * (pStart === pts[0], pEnd === pts[last]) so shared planar edges stay 100% watertight!
 */
function tryFitCircularArc(pts: Point[]): PathSegment[] | null {
  const n = pts.length;
  if (n < 9) return null;
  const chord = dist(pts[0], pts[n - 1]);
  if (chord < 8) return null;

  const fit = fitCircleKasa(pts);
  if (!fit || fit.r < 5.5 || fit.r > 3000) return null;

  const maxAllowed = Math.max(0.95, Math.min(1.85, fit.r * 0.013));
  const rmsAllowed = Math.max(0.5, Math.min(0.95, fit.r * 0.0065));
  if (fit.maxErr > maxAllowed || fit.rmsErr > rmsAllowed) return null;

  // Unwrap angles along the chain and verify monotonic sweep (never fit a circle to an S-curve!)
  const { cx, cy, r } = fit;
  let prevAng = Math.atan2(pts[0].y - cy, pts[0].x - cx);
  const startAng = prevAng;
  let totalDelta = 0;
  let posSteps = 0;
  let negSteps = 0;

  for (let i = 1; i < n; i++) {
    const ang = Math.atan2(pts[i].y - cy, pts[i].x - cx);
    let d = ang - prevAng;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    totalDelta += d;
    if (d > 0.03) posSteps++;
    else if (d < -0.03) negSteps++;
    prevAng = ang;
  }

  const absSweep = Math.abs(totalDelta);
  if (absSweep < 0.30 || absSweep > Math.PI * 1.92) return null; // 17 deg .. 345 deg
  // Reject S-curves where angle reverses significantly
  if (posSteps > 1 && negSteps > 1 && Math.min(posSteps, negSteps) > Math.max(posSteps, negSteps) * 0.18) {
    return null;
  }

  const numArcs = Math.max(1, Math.ceil(absSweep / (Math.PI * 0.5)));
  const subAng = totalDelta / numArcs;
  const handleLen = (4 / 3) * Math.tan(subAng / 4) * r;
  const segs: PathSegment[] = [];

  for (let k = 0; k < numArcs; k++) {
    const a0 = startAng + k * subAng;
    const a1 = startAng + (k + 1) * subAng;
    const pStart = k === 0 ? pts[0] : { x: cx + r * Math.cos(a0), y: cy + r * Math.sin(a0) };
    const pEnd = k === numArcs - 1 ? pts[n - 1] : { x: cx + r * Math.cos(a1), y: cy + r * Math.sin(a1) };

    const t0 = { x: -Math.sin(a0), y: Math.cos(a0) };
    const t1 = { x: -Math.sin(a1), y: Math.cos(a1) };

    segs.push({
      type: 'C',
      cp1: { x: pStart.x + t0.x * handleLen, y: pStart.y + t0.y * handleLen },
      cp2: { x: pEnd.x - t1.x * handleLen, y: pEnd.y - t1.y * handleLen },
      p1: pEnd,
    });
  }
  return segs;
}

interface FittedLine {
  p: Point;
  dir: Point; // unit vector
}

function fitOrthogonalLine(pts: Point[]): FittedLine | null {
  const n = pts.length;
  if (n < 2) return null;
  // Skip 1-2 vertices near rounded corner ends when enough interior points exist
  const trim = n >= 9 ? 2 : n >= 6 ? 1 : 0;
  const subPts = pts.slice(trim, n - trim);
  const m = subPts.length;
  if (m < 2) return null;

  let mx = 0, my = 0;
  for (let i = 0; i < m; i++) {
    mx += subPts[i].x;
    my += subPts[i].y;
  }
  mx /= m;
  my /= m;

  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < m; i++) {
    const dx = subPts[i].x - mx;
    const dy = subPts[i].y - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  // Principal eigenvector of 2x2 covariance matrix
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let dx = Math.cos(theta);
  let dy = Math.sin(theta);

  // Align direction with pts[0] -> pts[last]
  const chordX = pts[n - 1].x - pts[0].x;
  const chordY = pts[n - 1].y - pts[0].y;
  if (dx * chordX + dy * chordY < 0) {
    dx = -dx;
    dy = -dy;
  }

  // Axis snapping: snap nearly-horizontal or nearly-vertical logo/text edges (< 1.2 deg) to exact 0/90 deg!
  const chordLen = Math.hypot(chordX, chordY);
  if (chordLen >= 10) {
    const sinTol = Math.sin((1.2 * Math.PI) / 180);
    if (Math.abs(dy) < sinTol) {
      dx = dx >= 0 ? 1 : -1;
      dy = 0;
    } else if (Math.abs(dx) < sinTol) {
      dx = 0;
      dy = dy >= 0 ? 1 : -1;
    }
  }

  return { p: { x: mx, y: my }, dir: { x: dx, y: dy } };
}

function intersectLines(a: FittedLine, b: FittedLine): Point | null {
  const det = a.dir.x * b.dir.y - a.dir.y * b.dir.x;
  if (Math.abs(det) < 0.08) return null; // Nearly parallel
  const dx = b.p.x - a.p.x;
  const dy = b.p.y - a.p.y;
  const t = (dx * b.dir.y - dy * b.dir.x) / det;
  return { x: a.p.x + a.dir.x * t, y: a.p.y + a.dir.y * t };
}

/**
 * Geometric Logo / Polygon / Pill fitter for closed cornered shapes:
 * - Straight slices -> exact single 'L' segments
 * - Adjacent straight slices -> exact sub-pixel line-line intersection apex (razor-sharp star tips!)
 * - Curved slices -> exact circular arcs (e.g. rounded pill caps) or clean Schneider Beziers!
 */
function fitGeometricClosedPolygonOrHybrid(
  closedLoop: Point[],
  rotCorners: number[],
  errSq: number
): { start: Point; segments: PathSegment[] } {
  const numEdges = rotCorners.length - 1;
  const slices: Point[][] = [];
  const isStraightEdge: boolean[] = [];
  const lines: (FittedLine | null)[] = [];

  for (let s = 0; s < numEdges; s++) {
    const slice = closedLoop.slice(rotCorners[s], rotCorners[s + 1] + 1);
    slices.push(slice);
    const chord = dist(slice[0], slice[slice.length - 1]);
    const tol = chord >= 12 ? 0.92 : chord >= 5 ? 0.58 : 0.30;
    const straight = slice.length <= 2 || isNearlyStraight(slice, tol);
    isStraightEdge.push(straight);
    lines.push(straight ? fitOrthogonalLine(slice) : null);
  }

  // Recover exact sub-pixel sharp corner apexes where two straight edges meet (e.g. 10 vertices of a star!)
  const cornerPts: Point[] = [];
  for (let s = 0; s < numEdges; s++) {
    const rawCorner = slices[s][0];
    const prevIdx = (s - 1 + numEdges) % numEdges;
    const prevLine = lines[prevIdx];
    const curLine = lines[s];
    if (prevLine && curLine) {
      const ix = intersectLines(prevLine, curLine);
      if (ix && dist(ix, rawCorner) <= 2.6) {
        cornerPts.push(ix);
        continue;
      }
    }
    cornerPts.push(rawCorner);
  }

  const segments: PathSegment[] = [];
  for (let s = 0; s < numEdges; s++) {
    const pStart = cornerPts[s];
    const pEnd = cornerPts[(s + 1) % numEdges];
    if (isStraightEdge[s]) {
      segments.push({ type: 'L', p1: pEnd });
    } else {
      const slice = slices[s].slice();
      slice[0] = pStart;
      slice[slice.length - 1] = pEnd;
      fitOpenChain(slice, errSq, segments, true);
    }
  }

  return { start: cornerPts[0], segments: mergeCollinearLines(cornerPts[0], segments, 0.55) };
}

function computePeriodicTangent(pts: Point[], idx: number): Point {
  const n = pts.length;
  const step = Math.min(3, Math.max(1, Math.floor(n / 8)));
  const prev = pts[(idx - step + n) % n];
  const nxt = pts[(idx + step) % n];
  const t = normalize(sub(nxt, prev));
  if (t.x === 0 && t.y === 0) {
    return normalize(sub(pts[(idx + 1) % n], pts[(idx - 1 + n) % n]));
  }
  return t;
}

function mergeCollinearLines(start: Point, segs: PathSegment[], tol = 0.18): PathSegment[] {
  if (segs.length <= 1) return segs;
  const out: PathSegment[] = [];
  let curStart = start;

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s.type === 'L' && out.length > 0 && out[out.length - 1].type === 'L') {
      const prevEnd = out[out.length - 1].p1;
      const prevStart = out.length >= 2 ? out[out.length - 2].p1 : start;
      const dx = s.p1.x - prevStart.x;
      const dy = s.p1.y - prevStart.y;
      const len = Math.hypot(dx, dy);
      if (len > 1e-6) {
        const perp = Math.abs(dy * prevEnd.x - dx * prevEnd.y + s.p1.x * prevStart.y - s.p1.y * prevStart.x) / len;
        if (perp < tol) {
          out[out.length - 1] = { type: 'L', p1: s.p1 };
          curStart = s.p1;
          continue;
        }
      }
    }
    out.push(s);
    curStart = s.p1;
  }
  void curStart;
  return out;
}

export function reverseFittedChain(
  start: Point,
  segments: PathSegment[]
): { start: Point; segments: PathSegment[] } {
  if (segments.length === 0) return { start, segments: [] };
  const rev: PathSegment[] = [];
  const lastEnd = segments[segments.length - 1].p1;

  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i];
    const prevPt = i === 0 ? start : segments[i - 1].p1;
    if (seg.type === 'L') {
      rev.push({ type: 'L', p1: prevPt });
    } else {
      rev.push({ type: 'C', cp1: seg.cp2, cp2: seg.cp1, p1: prevPt });
    }
  }
  return { start: lastEnd, segments: rev };
}

// --- Philip J. Schneider Cubic Bezier Curve Fitting ---

function fitOpenChain(
  pts: Point[],
  maxErrorSq: number,
  out: PathSegment[],
  geometricMode = false
): void {
  if (pts.length < 2) return;
  if (pts.length === 2) {
    out.push({ type: 'L', p1: pts[1] });
    return;
  }

  // In Geometric Logo/Text mode, snap straight diagonal pixel staircases (within 0.55..0.90 px)
  // directly to clean straight 'L' segments instead of fitting wobbly Beziers!
  const chord = dist(pts[0], pts[pts.length - 1]);
  const straightTol = geometricMode
    ? chord >= 12
      ? 0.90
      : chord >= 5
        ? 0.55
        : 0.28
    : 0.22;

  if (isNearlyStraight(pts, straightTol)) {
    out.push({ type: 'L', p1: pts[pts.length - 1] });
    return;
  }

  // In Geometric Logo/Text mode, fit exact circular arcs before falling back to freeform Beziers!
  if (geometricMode) {
    const arcSegs = tryFitCircularArc(pts);
    if (arcSegs) {
      out.push(...arcSegs);
      return;
    }
  }

  const tHat1 = computeLeftTangent(pts, 0);
  const tHat2 = computeRightTangent(pts, pts.length - 1);
  fitCubic(pts, 0, pts.length - 1, tHat1, tHat2, maxErrorSq, out, 0);
}

function fitOpenChainWithTangents(
  pts: Point[],
  tHat1: Point,
  tHat2: Point,
  maxErrorSq: number,
  out: PathSegment[],
  geometricMode = false
): void {
  if (pts.length < 2) return;
  if (pts.length === 2) {
    out.push({ type: 'L', p1: pts[1] });
    return;
  }
  const chord = dist(pts[0], pts[pts.length - 1]);
  const straightTol = geometricMode ? (chord >= 12 ? 0.90 : 0.55) : 0.22;
  if (isNearlyStraight(pts, straightTol)) {
    out.push({ type: 'L', p1: pts[pts.length - 1] });
    return;
  }
  if (geometricMode) {
    const arcSegs = tryFitCircularArc(pts);
    if (arcSegs) {
      out.push(...arcSegs);
      return;
    }
  }
  fitCubic(pts, 0, pts.length - 1, tHat1, tHat2, maxErrorSq, out, 0);
}

function isNearlyStraight(pts: Point[], tol: number): boolean {
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) {
    // Coincident endpoints (e.g. closed self-loop at a junction): ONLY degenerate if ALL points stay within tol!
    for (let i = 1; i < pts.length - 1; i++) {
      if (dist(pts[i], a) > tol) return false;
    }
    return true;
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const perp = Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
    if (perp > tol) return false;
  }
  return true;
}

function computeLeftTangent(pts: Point[], idx: number): Point {
  let acc = 0;
  let look = idx;
  const maxLook = Math.min(pts.length - 1, idx + 4);
  while (look < maxLook && acc < 3.0) {
    acc += dist(pts[look], pts[look + 1]);
    look++;
  }
  const n = normalize(sub(pts[look], pts[idx]));
  return n.x === 0 && n.y === 0 ? normalize(sub(pts[Math.min(pts.length - 1, idx + 1)], pts[idx])) : n;
}

function computeRightTangent(pts: Point[], idx: number): Point {
  let acc = 0;
  let look = idx;
  const minLook = Math.max(0, idx - 4);
  while (look > minLook && acc < 3.0) {
    acc += dist(pts[look], pts[look - 1]);
    look--;
  }
  const n = normalize(sub(pts[look], pts[idx]));
  return n.x === 0 && n.y === 0 ? normalize(sub(pts[Math.max(0, idx - 1)], pts[idx])) : n;
}

function computeCenterTangent(pts: Point[], center: number): Point {
  const v1 = sub(pts[center - 1], pts[center]);
  const v2 = sub(pts[center], pts[center + 1]);
  const avg = { x: (v1.x + v2.x) * 0.5, y: (v1.y + v2.y) * 0.5 };
  const n = normalize(avg);
  if (n.x === 0 && n.y === 0) return normalize(sub(pts[center - 1], pts[center + 1]));
  return n;
}

function chordLengthParameterize(pts: Point[], first: number, last: number): Float64Array {
  const u = new Float64Array(last - first + 1);
  u[0] = 0;
  for (let i = first + 1; i <= last; i++) {
    u[i - first] = u[i - first - 1] + dist(pts[i], pts[i - 1]);
  }
  const total = u[last - first];
  if (total > 1e-9) {
    for (let i = 1; i <= last - first; i++) u[i] /= total;
  }
  return u;
}

function bezierEval(b: [Point, Point, Point, Point], t: number): Point {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const c0 = mt2 * mt;
  const c1 = 3 * mt2 * t;
  const c2 = 3 * mt * t2;
  const c3 = t2 * t;
  return {
    x: c0 * b[0].x + c1 * b[1].x + c2 * b[2].x + c3 * b[3].x,
    y: c0 * b[0].y + c1 * b[1].y + c2 * b[2].y + c3 * b[3].y,
  };
}

function generateBezier(
  pts: Point[],
  first: number,
  last: number,
  uPrime: Float64Array,
  tHat1: Point,
  tHat2: Point
): [Point, Point, Point, Point] {
  const nPts = last - first + 1;
  const p0 = pts[first];
  const p3 = pts[last];

  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;

  for (let i = 0; i < nPts; i++) {
    const u = uPrime[i];
    const mt = 1 - u;
    const b0 = mt * mt * mt;
    const b1 = 3 * u * mt * mt;
    const b2 = 3 * u * u * mt;
    const b3 = u * u * u;

    const a1 = scale(tHat1, b1);
    const a2 = scale(tHat2, b2);

    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);

    const tmp = sub(pts[first + i], add(scale(p0, b0 + b1), scale(p3, b2 + b3)));
    x0 += dot(a1, tmp);
    x1 += dot(a2, tmp);
  }

  const detC0C1 = c00 * c11 - c01 * c01;
  let alphaL = 0;
  let alphaR = 0;
  if (Math.abs(detC0C1) > 1e-9) {
    alphaL = (c11 * x0 - c01 * x1) / detC0C1;
    alphaR = (c00 * x1 - c01 * x0) / detC0C1;
  }

  const segLength = dist(p3, p0);
  const epsilon = 1e-6 * segLength;

  if (alphaL < epsilon || alphaR < epsilon || alphaL > segLength * 1.8 || alphaR > segLength * 1.8) {
    const d = segLength / 3;
    return [p0, add(p0, scale(tHat1, d)), add(p3, scale(tHat2, d)), p3];
  }

  return [p0, add(p0, scale(tHat1, alphaL)), add(p3, scale(tHat2, alphaR)), p3];
}

function computeMaxError(
  pts: Point[],
  first: number,
  last: number,
  bez: [Point, Point, Point, Point],
  u: Float64Array
): { maxDistSq: number; splitPoint: number } {
  let maxDistSq = 0;
  let splitPoint = Math.floor((last - first + 1) / 2) + first;
  for (let i = first + 1; i < last; i++) {
    const p = bezierEval(bez, u[i - first]);
    const dx = p.x - pts[i].x;
    const dy = p.y - pts[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= maxDistSq) {
      maxDistSq = d2;
      splitPoint = i;
    }
  }
  return { maxDistSq, splitPoint };
}

function newtonRaphsonRootFind(bez: [Point, Point, Point, Point], pt: Point, u: number): number {
  const q = bezierEval(bez, u);
  const mt = 1 - u;
  const q1x =
    3 * mt * mt * (bez[1].x - bez[0].x) +
    6 * mt * u * (bez[2].x - bez[1].x) +
    3 * u * u * (bez[3].x - bez[2].x);
  const q1y =
    3 * mt * mt * (bez[1].y - bez[0].y) +
    6 * mt * u * (bez[2].y - bez[1].y) +
    3 * u * u * (bez[3].y - bez[2].y);
  const q2x = 6 * mt * (bez[2].x - 2 * bez[1].x + bez[0].x) + 6 * u * (bez[3].x - 2 * bez[2].x + bez[1].x);
  const q2y = 6 * mt * (bez[2].y - 2 * bez[1].y + bez[0].y) + 6 * u * (bez[3].y - 2 * bez[2].y + bez[1].y);

  const dx = q.x - pt.x;
  const dy = q.y - pt.y;
  const num = dx * q1x + dy * q1y;
  const den = q1x * q1x + q1y * q1y + dx * q2x + dy * q2y;
  if (Math.abs(den) < 1e-9) return u;
  const next = u - num / den;
  return next < 0 ? 0 : next > 1 ? 1 : next;
}

function reparameterize(
  pts: Point[],
  first: number,
  last: number,
  u: Float64Array,
  bez: [Point, Point, Point, Point]
): Float64Array {
  const uPrime = new Float64Array(last - first + 1);
  for (let i = first; i <= last; i++) {
    uPrime[i - first] = newtonRaphsonRootFind(bez, pts[i], u[i - first]);
  }
  return uPrime;
}

function fitCubic(
  pts: Point[],
  first: number,
  last: number,
  tHat1: Point,
  tHat2: Point,
  errorSq: number,
  out: PathSegment[],
  depth: number
): void {
  const nPts = last - first + 1;
  if (nPts === 2) {
    out.push({ type: 'L', p1: pts[last] });
    return;
  }

  let u = chordLengthParameterize(pts, first, last);
  let bez = generateBezier(pts, first, last, u, tHat1, tHat2);
  let { maxDistSq, splitPoint } = computeMaxError(pts, first, last, bez, u);

  if (maxDistSq < errorSq || depth >= 14) {
    out.push({ type: 'C', cp1: bez[1], cp2: bez[2], p1: bez[3] });
    return;
  }

  if (maxDistSq < errorSq * 4) {
    for (let i = 0; i < 4; i++) {
      const uPrime = reparameterize(pts, first, last, u, bez);
      bez = generateBezier(pts, first, last, uPrime, tHat1, tHat2);
      const res = computeMaxError(pts, first, last, bez, uPrime);
      if (res.maxDistSq < errorSq) {
        out.push({ type: 'C', cp1: bez[1], cp2: bez[2], p1: bez[3] });
        return;
      }
      u = uPrime;
      splitPoint = res.splitPoint;
    }
  }

  const tHatCenter = computeCenterTangent(pts, splitPoint);
  fitCubic(pts, first, splitPoint, tHat1, tHatCenter, errorSq, out, depth + 1);
  fitCubic(
    pts,
    splitPoint,
    last,
    { x: -tHatCenter.x, y: -tHatCenter.y },
    tHat2,
    errorSq,
    out,
    depth + 1
  );
}

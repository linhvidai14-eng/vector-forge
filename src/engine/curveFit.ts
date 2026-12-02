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
 * Ramer-Douglas-Peucker simplification to drop redundant micro-ripples before Bezier fitting,
 * drastically reducing anchor points on smooth curves when simplifyTolerance > 0.
 */
function rdpSimplify(pts: Point[], epsilon: number): Point[] {
  if (pts.length <= 2 || epsilon <= 0.05) return pts;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);

  let maxD = -1;
  let maxIdx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const d =
      len < 1e-6
        ? dist(p, a)
        : Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
    if (d > maxD) {
      maxD = d;
      maxIdx = i;
    }
  }

  if (maxD > epsilon) {
    const left = rdpSimplify(pts.slice(0, maxIdx + 1), epsilon);
    const right = rdpSimplify(pts.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [a, b];
}

function findCornerIndices(pts: Point[], closed: boolean, cornerAngleDeg: number): number[] {
  const n = pts.length;
  if (n < 6) return [];
  const corners: number[] = [];
  // Only split on genuinely sharp geometric turns
  const cosLimit = Math.cos(((180 - cornerAngleDeg) * Math.PI) / 180);
  const win = Math.min(3, Math.floor((n - 1) / 2));

  const start = closed ? 0 : win;
  const end = closed ? n : n - win;

  for (let i = start; i < end; i++) {
    const pPrev = pts[(i - win + n) % n];
    const p = pts[i];
    const pNext = pts[(i + win) % n];
    const v1 = normalize(sub(p, pPrev));
    const v2 = normalize(sub(pNext, p));
    if (dot(v1, v2) < cosLimit) {
      if (corners.length === 0 || i - corners[corners.length - 1] >= win) {
        corners.push(i);
      }
    }
  }
  return corners;
}

/**
 * Fit an open or closed polyline into smooth Cubic Bezier ('C') curves with minimal anchor points.
 * Always prefers smooth Cubic Beziers over jagged line segments (lines are only emitted for
 * genuinely flat segments within 0.35 px).
 */
export function fitPolylineToSegments(
  rawPts: Point[],
  closed: boolean,
  smoothIterations: number,
  cornerAngleDeg: number,
  maxError: number,
  simplifyLevel = 40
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

  // 1. Taubin non-shrinking smoothing removes 1px staircase ripples cleanly
  let pts = smoothPolylineTaubin(dedup, closed, Math.max(1, smoothIterations), cornerAngleDeg);

  // 2. Mild RDP pre-simplification on long wavy segments to cut unnecessary anchor points
  // Keep epsilon gentle (0.15 .. 1.05 px) so Schneider still sees curved arcs cleanly!
  const rdpEps = (simplifyLevel / 100) * 0.95;
  if (rdpEps > 0.12 && pts.length > 8) {
    if (!closed) {
      const simplified = rdpSimplify(pts, rdpEps);
      if (simplified.length >= 3) pts = simplified;
    } else {
      const half = Math.floor(pts.length / 2);
      const s1 = rdpSimplify(pts.slice(0, half + 1), rdpEps);
      const s2 = rdpSimplify([...pts.slice(half), pts[0]], rdpEps);
      const merged = [...s1.slice(0, -1), ...s2.slice(0, -1)];
      if (merged.length >= 4) pts = merged;
    }
  }

  // Scale fitting error smoothly with simplifyLevel
  const effectiveErr = Math.max(0.35, maxError * (0.75 + (simplifyLevel / 100) * 0.9));
  const errSq = effectiveErr * effectiveErr;
  const corners = findCornerIndices(pts, closed, cornerAngleDeg);
  const segments: PathSegment[] = [];

  if (!closed) {
    const splitPoints = [0, ...corners.filter((c) => c > 0 && c < pts.length - 1), pts.length - 1];
    for (let s = 0; s < splitPoints.length - 1; s++) {
      const slice = pts.slice(splitPoints[s], splitPoints[s + 1] + 1);
      fitOpenChain(slice, errSq, segments);
    }
    return { start: pts[0], segments };
  } else {
    if (corners.length === 0) {
      // Closed smooth loop: split into 2 halves so Schneider fits crisp closed oval/circle Beziers
      const mid = Math.floor(pts.length / 2);
      const h1 = pts.slice(0, mid + 1);
      const h2 = [...pts.slice(mid), pts[0]];
      fitOpenChain(h1, errSq, segments);
      fitOpenChain(h2, errSq, segments);
      return { start: pts[0], segments };
    } else {
      const startCorner = corners[0];
      const rotated = [...pts.slice(startCorner), ...pts.slice(0, startCorner)];
      const rotCorners = corners.map((c) => (c - startCorner + pts.length) % pts.length);
      rotCorners.push(pts.length);
      const closedLoop = [...rotated, rotated[0]];
      for (let s = 0; s < rotCorners.length - 1; s++) {
        const slice = closedLoop.slice(rotCorners[s], rotCorners[s + 1] + 1);
        fitOpenChain(slice, errSq, segments);
      }
      return { start: rotated[0], segments };
    }
  }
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

function fitOpenChain(pts: Point[], maxErrorSq: number, out: PathSegment[]): void {
  if (pts.length < 2) return;
  if (pts.length === 2) {
    out.push({ type: 'L', p1: pts[1] });
    return;
  }
  // Only collapse to a straight line if TRULY straight (< 0.35 px deviation)!
  // Otherwise fit a genuine smooth Cubic Bezier curve!
  if (isNearlyStraight(pts, 0.35)) {
    out.push({ type: 'L', p1: pts[pts.length - 1] });
    return;
  }

  const tHat1 = computeLeftTangent(pts, 0);
  const tHat2 = computeRightTangent(pts, pts.length - 1);
  fitCubic(pts, 0, pts.length - 1, tHat1, tHat2, maxErrorSq, out, 0);
}

function isNearlyStraight(pts: Point[], tol: number): boolean {
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return true;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const perp = Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
    if (perp > tol) return false;
  }
  return true;
}

function computeLeftTangent(pts: Point[], idx: number): Point {
  const look = Math.min(pts.length - 1, idx + 2);
  const n = normalize(sub(pts[look], pts[idx]));
  return n.x === 0 && n.y === 0 ? normalize(sub(pts[Math.min(pts.length - 1, idx + 1)], pts[idx])) : n;
}

function computeRightTangent(pts: Point[], idx: number): Point {
  const look = Math.max(0, idx - 2);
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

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

  // 1. Taubin non-shrinking smoothing melts 1px staircase ripples cleanly while keeping radii & junctions exact
  const pts = smoothPolylineTaubin(dedup, closed, Math.max(1, smoothIterations), cornerAngleDeg);

  // Scale fitting error smoothly with simplifyLevel so Schneider directly outputs fewer, sweeping Beziers
  const effectiveErr = Math.max(0.38, maxError * (0.72 + (simplifyLevel / 100) * 1.15));
  const errSq = effectiveErr * effectiveErr;
  const corners = findCornerIndices(pts, closed, cornerAngleDeg);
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
      fitOpenChain(slice, errSq, segments);
    }
    return { start: pts[0], segments: mergeCollinearLines(pts[0], segments) };
  } else {
    if (corners.length === 0) {
      // Closed smooth loop: compute periodic G1 continuous tangents at split points so circles/ovals never pinch!
      const n = pts.length;
      const mid = Math.floor(n / 2);
      const t0 = computePeriodicTangent(pts, 0);
      const tMid = computePeriodicTangent(pts, mid);
      const h1 = pts.slice(0, mid + 1);
      const h2 = [...pts.slice(mid), pts[0]];
      fitOpenChainWithTangents(h1, t0, { x: -tMid.x, y: -tMid.y }, errSq, segments);
      fitOpenChainWithTangents(h2, tMid, { x: -t0.x, y: -t0.y }, errSq, segments);
      return { start: pts[0], segments: mergeCollinearLines(pts[0], segments) };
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
      return { start: rotated[0], segments: mergeCollinearLines(rotated[0], segments) };
    }
  }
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

function mergeCollinearLines(start: Point, segs: PathSegment[]): PathSegment[] {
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
        if (perp < 0.18) {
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

function fitOpenChain(pts: Point[], maxErrorSq: number, out: PathSegment[]): void {
  if (pts.length < 2) return;
  if (pts.length === 2) {
    out.push({ type: 'L', p1: pts[1] });
    return;
  }
  // Only collapse to a straight line if genuinely flat within 0.20 px!
  // Curving 3+ point arcs always get genuine smooth Cubic Beziers!
  if (isNearlyStraight(pts, 0.20)) {
    out.push({ type: 'L', p1: pts[pts.length - 1] });
    return;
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
  out: PathSegment[]
): void {
  if (pts.length < 2) return;
  if (pts.length === 2) {
    out.push({ type: 'L', p1: pts[1] });
    return;
  }
  if (isNearlyStraight(pts, 0.20)) {
    out.push({ type: 'L', p1: pts[pts.length - 1] });
    return;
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

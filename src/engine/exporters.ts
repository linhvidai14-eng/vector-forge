import type { Point, VectorResult, VectorShape, VectorSubpath } from './types';

function fmt(n: number, precision: number): string {
  const s = n.toFixed(precision);
  // Strip trailing zeros & redundant decimal point for compact output
  if (precision === 0) return s;
  return s.replace(/\.?0+$/, '') || '0';
}

function subpathToSvgD(sp: VectorSubpath, precision: number): string {
  let d = `M${fmt(sp.start.x, precision)} ${fmt(sp.start.y, precision)}`;
  for (const seg of sp.segments) {
    if (seg.type === 'L') {
      d += `L${fmt(seg.p1.x, precision)} ${fmt(seg.p1.y, precision)}`;
    } else {
      d += `C${fmt(seg.cp1.x, precision)} ${fmt(seg.cp1.y, precision)} ${fmt(seg.cp2.x, precision)} ${fmt(seg.cp2.y, precision)} ${fmt(seg.p1.x, precision)} ${fmt(seg.p1.y, precision)}`;
    }
  }
  if (sp.closed) d += 'Z';
  return d;
}

export function shapeToSvgD(shape: VectorShape, precision = 2): string {
  return shape.subpaths.map((sp) => subpathToSvgD(sp, precision)).join('');
}

/**
 * Export clean, Illustrator-ready SVG grouped cleanly with fill-rule="evenodd".
 * When antiSeam is true, adds a micro 0.28px matching stroke to prevent browser sub-pixel hairline gaps.
 */
export function exportToSvg(
  result: VectorResult,
  precision = 2,
  groupByColor = true,
  antiSeam = false
): string {
  const { width, height, shapes } = result;
  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" shape-rendering="geometricPrecision">`,
  ];

  if (groupByColor) {
    // Group shapes by hex color for super clean layer organization in Illustrator/Figma
    const byHex = new Map<string, string[]>();
    for (const sh of shapes) {
      const d = shapeToSvgD(sh, precision);
      if (!d) continue;
      let list = byHex.get(sh.hex);
      if (!list) {
        list = [];
        byHex.set(sh.hex, list);
      }
      list.push(d);
    }
    for (const [hex, ds] of byHex.entries()) {
      const seamAttr = antiSeam ? ` stroke="${hex}" stroke-width="0.28" stroke-linejoin="round"` : '';
      if (ds.length === 1) {
        lines.push(`  <path fill="${hex}"${seamAttr} fill-rule="evenodd" d="${ds[0]}"/>`);
      } else {
        lines.push(`  <g fill="${hex}"${seamAttr} fill-rule="evenodd">`);
        for (const d of ds) {
          lines.push(`    <path d="${d}"/>`);
        }
        lines.push(`  </g>`);
      }
    }
  } else {
    for (const sh of shapes) {
      const d = shapeToSvgD(sh, precision);
      if (!d) continue;
      const seamAttr = antiSeam ? ` stroke="${sh.hex}" stroke-width="0.28" stroke-linejoin="round"` : '';
      lines.push(`  <path fill="${sh.hex}"${seamAttr} fill-rule="evenodd" d="${d}"/>`);
    }
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}

/**
 * Export multiple separated & vectorized layers into ONE Illustrator-ready multi-layer SVG
 * where each layer is a distinct named <g id="..."> group!
 */
export function exportMultiLayerSvg(
  width: number,
  height: number,
  layers: { id: string; name: string; result: VectorResult }[],
  precision = 2
): string {
  const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" shape-rendering="geometricPrecision">`,
  ];

  // Emit bottom-to-top so top foreground layers paint above background layers
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    const safeId = escAttr(l.name.replace(/\s+/g, '_') || l.id);
    lines.push(`  <g id="${safeId}" data-name="${escAttr(l.name)}">`);
    for (const sh of l.result.shapes) {
      const d = shapeToSvgD(sh, precision);
      if (!d) continue;
      lines.push(`    <path fill="${sh.hex}" fill-rule="evenodd" d="${d}"/>`);
    }
    lines.push(`  </g>`);
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}

/**
 * Export Adobe Illustrator PostScript-compatible .AI vector file.
 * Opens natively as editable Bezier paths in Adobe Illustrator!
 */
export function exportToAi(result: VectorResult, precision = 2): string {
  const { width, height, shapes } = result;
  const f = (n: number) => n.toFixed(precision);
  const flipY = (y: number) => height - y;

  const out: string[] = [
    '%!PS-Adobe-3.0',
    '%%Creator: VectorForge Open-Source Vector Studio',
    '%%Title: (VectorForge Export)',
    `%%BoundingBox: 0 0 ${Math.ceil(width)} ${Math.ceil(height)}`,
    `%%HiResBoundingBox: 0.00 0.00 ${width.toFixed(2)} ${height.toFixed(2)}`,
    '%%DocumentProcessColors: Cyan Magenta Yellow Black',
    '%%EndComments',
    '%%BeginProlog',
    '%%EndProlog',
    '%%BeginSetup',
    '%%EndSetup',
    'u',
  ];

  for (const sh of shapes) {
    const r = (sh.color.r / 255).toFixed(3);
    const g = (sh.color.g / 255).toFixed(3);
    const b = (sh.color.b / 255).toFixed(3);
    const isCompound = sh.subpaths.length > 1;
    if (isCompound) out.push('*u');

    for (const sp of sh.subpaths) {
      out.push(`${r} ${g} ${b} Xa`);
      out.push(`${f(sp.start.x)} ${f(flipY(sp.start.y))} m`);
      for (const seg of sp.segments) {
        if (seg.type === 'L') {
          out.push(`${f(seg.p1.x)} ${f(flipY(seg.p1.y))} L`);
        } else {
          out.push(
            `${f(seg.cp1.x)} ${f(flipY(seg.cp1.y))} ${f(seg.cp2.x)} ${f(flipY(seg.cp2.y))} ${f(seg.p1.x)} ${f(flipY(seg.p1.y))} C`
          );
        }
      }
      out.push('f');
    }

    if (isCompound) out.push('*U');
  }

  out.push('U', '%%PageTrailer', '%%Trailer', '%%EOF');
  return out.join('\n');
}

/**
 * Export Encapsulated PostScript (.EPS 3.0) clean vector format.
 */
export function exportToEps(result: VectorResult, precision = 2): string {
  const { width, height, shapes } = result;
  const f = (n: number) => n.toFixed(precision);
  const flipY = (y: number) => height - y;

  const out: string[] = [
    '%!PS-Adobe-3.0 EPSF-3.0',
    '%%Creator: VectorForge Open-Source Vector Studio',
    `%%BoundingBox: 0 0 ${Math.ceil(width)} ${Math.ceil(height)}`,
    `%%HiResBoundingBox: 0.00 0.00 ${width.toFixed(2)} ${height.toFixed(2)}`,
    '%%EndComments',
    'gsave',
  ];

  for (const sh of shapes) {
    const r = (sh.color.r / 255).toFixed(4);
    const g = (sh.color.g / 255).toFixed(4);
    const b = (sh.color.b / 255).toFixed(4);
    out.push(`${r} ${g} ${b} setrgbcolor`);
    out.push('newpath');
    for (const sp of sh.subpaths) {
      out.push(`${f(sp.start.x)} ${f(flipY(sp.start.y))} moveto`);
      for (const seg of sp.segments) {
        if (seg.type === 'L') {
          out.push(`${f(seg.p1.x)} ${f(flipY(seg.p1.y))} lineto`);
        } else {
          out.push(
            `${f(seg.cp1.x)} ${f(flipY(seg.cp1.y))} ${f(seg.cp2.x)} ${f(flipY(seg.cp2.y))} ${f(seg.p1.x)} ${f(flipY(seg.p1.y))} curveto`
          );
        }
      }
      out.push('closepath');
    }
    out.push('eofill');
  }

  out.push('grestore', 'showpage', '%%EOF');
  return out.join('\n');
}

/**
 * Export genuine native Vector PDF 1.4 (infinite zoom, editable in Adobe Illustrator & Acrobat).
 */
export function exportToPdf(result: VectorResult, precision = 2): Uint8Array {
  const { width, height, shapes } = result;
  const f = (n: number) => fmt(n, precision);
  const flipY = (y: number) => height - y;

  const streamLines: string[] = [];
  for (const sh of shapes) {
    const r = (sh.color.r / 255).toFixed(3);
    const g = (sh.color.g / 255).toFixed(3);
    const b = (sh.color.b / 255).toFixed(3);
    streamLines.push(`${r} ${g} ${b} rg`);
    for (const sp of sh.subpaths) {
      streamLines.push(`${f(sp.start.x)} ${f(flipY(sp.start.y))} m`);
      for (const seg of sp.segments) {
        if (seg.type === 'L') {
          streamLines.push(`${f(seg.p1.x)} ${f(flipY(seg.p1.y))} l`);
        } else {
          streamLines.push(
            `${f(seg.cp1.x)} ${f(flipY(seg.cp1.y))} ${f(seg.cp2.x)} ${f(flipY(seg.cp2.y))} ${f(seg.p1.x)} ${f(flipY(seg.p1.y))} c`
          );
        }
      }
      streamLines.push('h');
    }
    streamLines.push('f*');
  }

  const contentStream = streamLines.join('\n');
  const encoder = new TextEncoder();
  const contentBytes = encoder.encode(contentStream);

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width.toFixed(2)} ${height.toFixed(2)}] /Contents 4 0 R /Resources << >> >>\nendobj\n`,
    `4 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }

  const xrefOffset = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${offsets[i].toString().padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return encoder.encode(pdf);
}

function sampleCubic(p0: Point, p1: Point, p2: Point, p3: Point, steps: number): Point[] {
  const pts: Point[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x =
      mt * mt * mt * p0.x +
      3 * mt * mt * t * p1.x +
      3 * mt * t * t * p2.x +
      t * t * t * p3.x;
    const y =
      mt * mt * mt * p0.y +
      3 * mt * mt * t * p1.y +
      3 * mt * t * t * p2.y +
      t * t * t * p3.y;
    pts.push({ x, y });
  }
  return pts;
}

/**
 * Export AutoCAD DXF R12 (closed LWPOLYLINE / POLYLINE entities for CNC, laser cutting, CAD).
 */
export function exportToDxf(result: VectorResult): string {
  const { height, shapes } = result;
  const flipY = (y: number) => height - y;
  const out: string[] = [
    '0', 'SECTION',
    '2', 'HEADER',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
  ];

  for (const sh of shapes) {
    const layer = `C_${sh.hex.replace('#', '')}`;
    for (const sp of sh.subpaths) {
      const verts: Point[] = [sp.start];
      let cur = sp.start;
      for (const seg of sp.segments) {
        if (seg.type === 'L') {
          verts.push(seg.p1);
          cur = seg.p1;
        } else {
          const sampled = sampleCubic(cur, seg.cp1, seg.cp2, seg.p1, 8);
          verts.push(...sampled);
          cur = seg.p1;
        }
      }
      if (verts.length < 3) continue;
      out.push('0', 'POLYLINE', '8', layer, '66', '1', '70', '1');
      for (const v of verts) {
        out.push('0', 'VERTEX', '8', layer, '10', v.x.toFixed(3), '20', flipY(v.y).toFixed(3), '30', '0.0');
      }
      out.push('0', 'SEQEND');
    }
  }

  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}

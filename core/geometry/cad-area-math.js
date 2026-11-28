/**
 * core/geometry/cad-area-math.js
 *
 * Pure 2D geometric area and perimeter computation for DXF entities and picked point contours.
 * Supports Shoelace polygons, LWPOLYLINE / POLYLINE circular bulge arcs, CIRCLE, ARC,
 * ELLIPSE, HATCH, LEADER, and SPLINE.
 * Invariant: Zero DOM, Three.js, or CEG imports.
 */

export function formatAreaSummary(areaMm2, perimeterMm, label = 'AREA') {
  const areaM2 = areaMm2 / 1e6;
  return `${label}: Area=${areaMm2.toFixed(2)} mm² (${areaM2.toFixed(4)} m²) | Perimeter=${perimeterMm.toFixed(2)} mm`;
}

export function computeBulgeSegmentContribution(p1, p2, bulge = 0) {
  const dx = (Number(p2?.x) || 0) - (Number(p1?.x) || 0);
  const dy = (Number(p2?.y) || 0) - (Number(p1?.y) || 0);
  const chord = Math.hypot(dx, dy);
  const b = Number(bulge) || 0;
  if (chord < 1e-9 || Math.abs(b) < 1e-9) {
    return { length: chord, signedSegmentArea: 0 };
  }
  const theta = 4 * Math.atan(Math.abs(b));
  const halfSin = Math.sin(theta / 2);
  if (Math.abs(halfSin) < 1e-9) {
    return { length: chord, signedSegmentArea: 0 };
  }
  const radius = chord / (2 * halfSin);
  const length = radius * theta;
  const segArea = 0.5 * radius * radius * (theta - Math.sin(theta));
  return {
    length,
    signedSegmentArea: b >= 0 ? segArea : -segArea,
  };
}

/**
 * Compute area (mm^2) and perimeter (mm) for an ordered array of vertices
 * optionally carrying `.bulge` factors.
 */
export function computePolygonAreaAndPerimeter(points = [], closed = true) {
  const pts = Array.isArray(points) ? points.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)) : [];
  if (pts.length < 2) {
    return { areaMm2: 0, areaM2: 0, perimeterMm: 0, pointCount: pts.length };
  }

  let crossSum = 0;
  let bulgeArea = 0;
  let perimeterMm = 0;
  const segCount = closed ? pts.length : pts.length - 1;

  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    crossSum += a.x * b.y - b.x * a.y;
    const contrib = computeBulgeSegmentContribution(a, b, a.bulge || 0);
    perimeterMm += contrib.length;
    bulgeArea += contrib.signedSegmentArea;
  }

  const areaMm2 = pts.length >= 3 || Math.abs(bulgeArea) > 1e-9
    ? Math.abs(0.5 * crossSum + bulgeArea)
    : 0;

  return {
    areaMm2,
    areaM2: areaMm2 / 1e6,
    perimeterMm,
    pointCount: pts.length,
    summary: formatAreaSummary(areaMm2, perimeterMm),
  };
}

export function computeEntityAreaAndPerimeter(entity) {
  if (!entity || entity.state?.deleted) return null;
  const type = String(entity.type || '').toUpperCase();
  const g = entity.geometry || {};

  if (type === 'CIRCLE') {
    const r = Number(g.radius) || 0;
    if (r <= 0) return null;
    const areaMm2 = Math.PI * r * r;
    const perimeterMm = 2 * Math.PI * r;
    return {
      areaMm2,
      areaM2: areaMm2 / 1e6,
      perimeterMm,
      entityType: type,
      summary: formatAreaSummary(areaMm2, perimeterMm, 'CIRCLE'),
    };
  }

  if (type === 'ARC') {
    const r = Number(g.radius) || 0;
    if (r <= 0) return null;
    const s = ((Number(g.startAngle ?? 0) % 360) + 360) % 360;
    const e = ((Number(g.endAngle ?? 360) % 360) + 360) % 360;
    let sweepDeg = e - s;
    if (sweepDeg <= 0) sweepDeg += 360;
    const theta = (sweepDeg * Math.PI) / 180;
    const perimeterMm = r * theta;
    const areaMm2 = 0.5 * r * r * theta;
    return {
      areaMm2,
      areaM2: areaMm2 / 1e6,
      perimeterMm,
      entityType: type,
      summary: formatAreaSummary(areaMm2, perimeterMm, 'ARC SECTOR'),
    };
  }

  if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
    const verts = g.vertices || [];
    if (verts.length < 2) return null;
    const closed = Boolean(g.closed ?? g.isClosed);
    const res = computePolygonAreaAndPerimeter(verts, closed);
    return {
      ...res,
      entityType: type,
      summary: formatAreaSummary(res.areaMm2, res.perimeterMm, type),
    };
  }

  if (type === 'ELLIPSE') {
    const m = g.majorAxis || { x: 0, y: 0 };
    const a = Math.hypot(Number(m.x) || 0, Number(m.y) || 0);
    if (a <= 1e-9) return null;
    const ratio = Math.min(1, Math.max(0.01, Number(g.ratio) || 1));
    const b = a * ratio;
    const s = Number(g.startParam ?? 0);
    const e = Number(g.endParam ?? (Math.PI * 2));
    let sweep = e - s;
    if (sweep <= 1e-9) {
      sweep = ((sweep % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      if (sweep <= 1e-9) sweep = Math.PI * 2;
    } else if (Math.abs(sweep - Math.PI * 2) < 1e-6) {
      sweep = Math.PI * 2;
    }
    // Simpson numerical integration for general full or elliptical arc length
    const steps = 64;
    const dt = sweep / steps;
    const speed = (t) => Math.hypot(a * Math.sin(t), b * Math.cos(t));
    let sum = speed(s) + speed(s + sweep);
    for (let i = 1; i < steps; i++) {
      sum += (i % 2 === 0 ? 2 : 4) * speed(s + i * dt);
    }
    const perimeterMm = (sum * dt) / 3;
    const areaMm2 = 0.5 * a * b * sweep;
    return {
      areaMm2,
      areaM2: areaMm2 / 1e6,
      perimeterMm,
      entityType: type,
      summary: formatAreaSummary(areaMm2, perimeterMm, 'ELLIPSE'),
    };
  }

  if (type === 'HATCH') {
    const boundaries = Array.isArray(g.boundaries) ? g.boundaries.filter((b) => Array.isArray(b?.points) && b.points.length >= 2) : [];
    if (!boundaries.length) return null;
    const loops = boundaries
      .map((b) => ({
        pts: b.points,
        metrics: computePolygonAreaAndPerimeter(b.points, true),
      }))
      .sort((a, b) => b.metrics.areaMm2 - a.metrics.areaMm2);
    let perimeterMm = 0;
    let netAreaMm2 = 0;
    for (let i = 0; i < loops.length; i++) {
      perimeterMm += loops[i].metrics.perimeterMm;
      const testPt = centroidPoint(loops[i].pts);
      let depth = 0;
      for (let j = 0; j < i; j++) {
        if (pointInPolygon2D(testPt, loops[j].pts)) depth++;
      }
      netAreaMm2 += (depth % 2 === 0 ? 1 : -1) * loops[i].metrics.areaMm2;
    }
    const areaMm2 = Math.abs(netAreaMm2);
    return {
      areaMm2,
      areaM2: areaMm2 / 1e6,
      perimeterMm,
      entityType: type,
      summary: formatAreaSummary(areaMm2, perimeterMm, 'HATCH'),
    };
  }

  if (type === 'LEADER') {
    const verts = Array.isArray(g.vertices) ? g.vertices : [];
    if (verts.length < 2) return null;
    const res = computePolygonAreaAndPerimeter(verts, false);
    return {
      areaMm2: 0,
      areaM2: 0,
      perimeterMm: res.perimeterMm,
      entityType: type,
      summary: formatAreaSummary(0, res.perimeterMm, 'LEADER'),
    };
  }

  if (type === 'SPLINE') {
    const pts = Array.isArray(g.fitPoints) && g.fitPoints.length >= 2
      ? g.fitPoints
      : sampleSplinePolyline2D(g, Boolean(entity.attributes?.flags & 1));
    if (pts.length < 2) return null;
    const closed = Boolean(entity.attributes?.flags & 1);
    const res = computePolygonAreaAndPerimeter(pts, closed);
    return {
      areaMm2: closed ? res.areaMm2 : 0,
      areaM2: closed ? res.areaM2 : 0,
      perimeterMm: res.perimeterMm,
      entityType: type,
      summary: formatAreaSummary(closed ? res.areaMm2 : 0, res.perimeterMm, 'SPLINE'),
    };
  }

  return null;
}

function centroidPoint(pts) {
  let sx = 0, sy = 0;
  for (const p of pts) {
    sx += Number(p.x) || 0;
    sy += Number(p.y) || 0;
  }
  return { x: sx / pts.length, y: sy / pts.length };
}

function pointInPolygon2D(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x || 0, yi = poly[i].y || 0;
    const xj = poly[j].x || 0, yj = poly[j].y || 0;
    if (((yi > pt.y) !== (yj > pt.y)) && (pt.x < ((xj - xi) * (pt.y - yi)) / ((yj - yi) || 1e-12) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

function sampleSplinePolyline2D(g, closed = false) {
  const cps = Array.isArray(g.controlPoints) ? g.controlPoints : [];
  if (cps.length < 2) return [];
  const p = Number(g.degree ?? 3);
  const knots = Array.isArray(g.knots) ? g.knots : [];
  if (!Number.isInteger(p) || p < 1 || cps.length <= p || knots.length !== cps.length + p + 1) {
    return cps;
  }
  const tMin = knots[p], tMax = knots[knots.length - 1 - p];
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMax <= tMin) return cps;
  const segments = Math.max(24, cps.length * 6);
  const out = [];
  for (let s = 0; s <= segments; s++) {
    const t = s === segments ? tMax - 1e-9 : tMin + ((tMax - tMin) * s) / segments;
    let span = p;
    while (span < cps.length - 1 && t >= knots[span + 1]) span++;
    const d = [];
    for (let j = 0; j <= p; j++) {
      const idx = Math.max(0, Math.min(cps.length - 1, span - p + j));
      d.push({ x: cps[idx].x || 0, y: cps[idx].y || 0 });
    }
    for (let r = 1; r <= p; r++) {
      for (let j = p; j >= r; j--) {
        const denom = (knots[j + 1 + span - r] - knots[j + span - p]) || 1e-12;
        const alpha = (t - knots[j + span - p]) / denom;
        d[j] = {
          x: (1 - alpha) * d[j - 1].x + alpha * d[j].x,
          y: (1 - alpha) * d[j - 1].y + alpha * d[j].y,
        };
      }
    }
    out.push(d[p]);
  }
  if (closed && out.length > 2) out.pop();
  return out;
}

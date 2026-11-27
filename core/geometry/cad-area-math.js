/**
 * core/geometry/cad-area-math.js
 *
 * Pure 2D geometric area and perimeter computation for DXF entities and picked point contours.
 * Supports Shoelace polygons, LWPOLYLINE / POLYLINE circular bulge arcs, CIRCLE, and ARC.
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
    const res = computePolygonAreaAndPerimeter(verts, true);
    return {
      ...res,
      entityType: type,
      summary: formatAreaSummary(res.areaMm2, res.perimeterMm, type),
    };
  }

  return null;
}

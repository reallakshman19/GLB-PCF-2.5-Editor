/**
 * core/geometry/cad-primitive-generators.js
 *
 * Pure 2D CAD primitive math helpers (no DOM, Three.js, or CEG imports):
 * - Regular n-gon vertices for POLYGON drafting
 * - DXF-compliant ELLIPSE axis + ratio normalization (0 < ratio <= 1)
 * - Scanline hatch segment clipper for HATCH rendering
 */

const TAU = Math.PI * 2;
const normZero = (v) => (Math.abs(v) < 1e-9 ? 0 : v);

/**
 * Generate closed polygon vertices centered at `center` with `sides` in [3..64]
 * oriented toward `refPoint`.
 */
export function buildRegularPolygonVertices(center, refPoint, sides = 6, options = {}) {
  const n = Math.max(3, Math.min(64, Math.round(Number(sides) || 6)));
  const cx = Number(center?.x) || 0;
  const cy = Number(center?.y) || 0;
  const cz = Number(center?.z) || 0;
  const dx = (Number(refPoint?.x) || 0) - cx;
  const dy = (Number(refPoint?.y) || 0) - cy;
  const rawR = Math.hypot(dx, dy);
  if (!(rawR > 1e-6)) throw new Error('Polygon radius must be positive');

  const inscribed = options.inscribed !== false;
  const radius = inscribed ? rawR : rawR / Math.cos(Math.PI / n);
  const startAngle = Math.atan2(dy, dx) + (inscribed ? 0 : Math.PI / n);

  const vertices = [];
  for (let i = 0; i < n; i++) {
    const theta = startAngle + (i / n) * TAU;
    vertices.push({
      x: normZero(cx + radius * Math.cos(theta)),
      y: normZero(cy + radius * Math.sin(theta)),
      z: cz,
    });
  }
  return vertices;
}

/**
 * Construct an AcDbEllipse-compliant geometry descriptor (`0 < ratio <= 1`).
 * `minorInput` may be a cursor/minor-axis point `{x, y}` or numeric ratio/distance.
 */
export function buildEllipseGeometry(center, majorPoint, minorInput) {
  const c = { x: Number(center?.x) || 0, y: Number(center?.y) || 0, z: Number(center?.z) || 0 };
  const mx = (Number(majorPoint?.x) || 0) - c.x;
  const my = (Number(majorPoint?.y) || 0) - c.y;
  const mz = (Number(majorPoint?.z) || 0) - c.z;
  const majorLen = Math.hypot(mx, my, mz);
  if (!(majorLen > 1e-6)) throw new Error('Ellipse major axis must be non-zero');

  let minorLen;
  if (typeof minorInput === 'number') {
    minorLen = Math.abs(minorInput);
  } else if (minorInput && Number.isFinite(minorInput.x) && Number.isFinite(minorInput.y)) {
    // Distance from center (or perpendicular distance to major axis if non-collinear)
    const vx = Number(minorInput.x) - c.x;
    const vy = Number(minorInput.y) - c.y;
    const ux = mx / majorLen;
    const uy = my / majorLen;
    const perp = Math.abs(vx * (-uy) + vy * ux);
    minorLen = perp > 1e-6 ? perp : Math.hypot(vx, vy);
  } else {
    minorLen = majorLen * 0.5;
  }

  if (!(minorLen > 1e-6)) throw new Error('Ellipse minor axis must be positive');

  let majorAxis = { x: normZero(mx), y: normZero(my), z: normZero(mz) };
  let ratio = minorLen / majorLen;
  if (ratio > 1) {
    // Swap so DXF majorAxis always represents the longer semi-axis (ratio <= 1)
    const ux = mx / majorLen;
    const uy = my / majorLen;
    majorAxis = { x: normZero(-uy * minorLen), y: normZero(ux * minorLen), z: normZero(mz) };
    ratio = majorLen / minorLen;
  }

  return {
    center: c,
    majorAxis,
    ratio: Math.max(1e-4, Math.min(1, ratio)),
    startParam: 0,
    endParam: TAU,
  };
}

/**
 * Compute clipped 2D hatch line segments `[a, b]` across polygon boundaries.
 */
export function computeHatchPatternLines(boundaries = [], options = {}) {
  const paths = (Array.isArray(boundaries) ? boundaries : [])
    .map((b) => (Array.isArray(b?.points) ? b.points : Array.isArray(b) ? b : []))
    .filter((pts) => pts.length >= 3);
  if (!paths.length) return [];

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let avgZ = 0, zCount = 0;
  for (const poly of paths) {
    for (const p of poly) {
      if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) continue;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      avgZ += Number(p.z) || 0;
      zCount++;
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return [];

  const z = zCount ? avgZ / zCount : 0;
  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (!(diag > 1e-6)) return [];

  const angleRad = ((Number(options.angleDeg ?? 45) || 0) * Math.PI) / 180;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const nx = -sin;
  const ny = cos;

  const minSpacing = diag / Math.max(12, Number(options.maxLines) || 120);
  const spacing = Math.max(Number(options.spacing) || diag / 18, minSpacing, 1e-3);

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const halfSpan = diag * 0.55;
  const segments = [];

  for (let d = -halfSpan; d <= halfSpan; d += spacing) {
    const ox = cx + nx * d;
    const oy = cy + ny * d;
    const hits = [];

    for (const poly of paths) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const da = (a.x - ox) * nx + (a.y - oy) * ny;
        const db = (b.x - ox) * nx + (b.y - oy) * ny;
        if ((da <= 0 && db > 0) || (db <= 0 && da > 0)) {
          const t = da / (da - db);
          const ix = a.x + t * (b.x - a.x);
          const iy = a.y + t * (b.y - a.y);
          const u = (ix - ox) * cos + (iy - oy) * sin;
          hits.push({ u, x: normZero(ix), y: normZero(iy), z });
        }
      }
    }

    hits.sort((p1, p2) => p1.u - p2.u);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      if (Math.abs(hits[i + 1].u - hits[i].u) > 1e-6) {
        segments.push([
          { x: hits[i].x, y: hits[i].y, z },
          { x: hits[i + 1].x, y: hits[i + 1].y, z },
        ]);
      }
    }
  }
  return segments;
}

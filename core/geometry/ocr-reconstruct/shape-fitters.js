/**
 * core/geometry/ocr-reconstruct/shape-fitters.js
 *
 * Analytic shape fitting primitives for OCR vector lines -> CAD DXF entities:
 * - Total least-squares straight / oblique LINE
 * - Kåsa circle & circular ARC
 * - Centered algebraic conic ELLIPSE (isometric circles & arcs)
 * - Regular Polygon / Hexagon recognizer + Douglas-Peucker simplification
 *
 * Pure JS: zero DOM, Three.js, or CEG dependencies.
 */

const TAU = Math.PI * 2;

export function fitLineTLS(pts) {
  const n = pts.length;
  if (n < 2) return null;
  let mx = 0, my = 0;
  for (const p of pts) { mx += p.x; my += p.y; }
  mx /= n; my /= n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of pts) {
    const dx = p.x - mx, dy = p.y - my;
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ux = Math.cos(theta), uy = Math.sin(theta);
  let tMin = Infinity, tMax = -Infinity, maxErr = 0, rms = 0;
  for (const p of pts) {
    const dx = p.x - mx, dy = p.y - my;
    const t = dx * ux + dy * uy;
    const err = Math.abs(-uy * dx + ux * dy);
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
    if (err > maxErr) maxErr = err;
    rms += err * err;
  }
  const z = pts[0]?.z || 0;
  return {
    start: { x: mx + tMin * ux, y: my + tMin * uy, z },
    end: { x: mx + tMax * ux, y: my + tMax * uy, z },
    dirAngleDeg: ((theta * 180) / Math.PI + 360) % 180,
    maxErr,
    rmsErr: Math.sqrt(rms / n),
  };
}

export function douglasPeucker(pts, eps, closed = false) {
  if (!Array.isArray(pts) || pts.length <= 2) return pts ? [...pts] : [];
  if (closed && pts.length >= 4) {
    // Rotate to farthest pair before open DP simplification
    let maxD = -1, anchor = 0;
    for (let i = 0; i < pts.length; i++) {
      const j = (i + Math.floor(pts.length / 2)) % pts.length;
      const d = Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y);
      if (d > maxD) { maxD = d; anchor = i; }
    }
    const ring = [...pts.slice(anchor), ...pts.slice(0, anchor), pts[anchor]];
    const simp = douglasPeucker(ring, eps, false);
    if (simp.length > 2) simp.pop();
    return simp;
  }
  const first = pts[0], last = pts[pts.length - 1];
  const dx = last.x - first.x, dy = last.y - first.y;
  const len = Math.hypot(dx, dy);
  let maxDist = -1, splitIdx = -1;
  for (let i = 1; i < pts.length - 1; i++) {
    const px = pts[i].x - first.x, py = pts[i].y - first.y;
    const d = len > 1e-12 ? Math.abs(px * dy - py * dx) / len : Math.hypot(px, py);
    if (d > maxDist) { maxDist = d; splitIdx = i; }
  }
  if (maxDist > eps && splitIdx > 0) {
    const left = douglasPeucker(pts.slice(0, splitIdx + 1), eps, false);
    const right = douglasPeucker(pts.slice(splitIdx), eps, false);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

export function fitCircleKasa(pts) {
  const n = pts.length;
  if (n < 3) return null;
  let mx = 0, my = 0;
  for (const p of pts) { mx += p.x; my += p.y; }
  mx /= n; my /= n;

  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxxx = 0, syyy = 0, sxyy = 0, sxxy = 0;
  for (const p of pts) {
    const x = p.x - mx, y = p.y - my;
    const xx = x * x, yy = y * y;
    sx += x; sy += y; sxx += xx; syy += yy; sxy += x * y;
    sxxx += xx * x; syyy += yy * y; sxyy += x * yy; sxxy += xx * y;
  }
  const C = n * sxx - sx * sx;
  const D = n * sxy - sx * sy;
  const E = n * sxxx + n * sxyy - (sxx + syy) * sx;
  const G = n * syy - sy * sy;
  const H = n * sxxy + n * syyy - (sxx + syy) * sy;
  const denom = 2 * (C * G - D * D);
  if (Math.abs(denom) < 1e-12) return null;
  const cx = mx + (E * G - D * H) / denom;
  const cy = my + (C * H - D * E) / denom;

  let rSum = 0;
  const rs = new Array(n);
  for (let i = 0; i < n; i++) {
    rs[i] = Math.hypot(pts[i].x - cx, pts[i].y - cy);
    rSum += rs[i];
  }
  const r = rSum / n;
  if (!(r > 1e-4) || !Number.isFinite(r)) return null;
  let maxErr = 0, sq = 0;
  for (const v of rs) {
    const err = Math.abs(v - r);
    if (err > maxErr) maxErr = err;
    sq += err * err;
  }
  return { cx, cy, z: pts[0]?.z || 0, r, maxErr, rmsErr: Math.sqrt(sq / n) };
}

function solveLinearSystem(M, R) {
  const n = R.length;
  const aug = M.map((row, i) => [...row, R[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[piv][col])) piv = r;
    }
    [aug[col], aug[piv]] = [aug[piv], aug[col]];
    if (Math.abs(aug[col][col]) < 1e-12) return null;
    for (let r = col + 1; r < n; r++) {
      const f = aug[r][col] / aug[col][col];
      for (let c = col; c < n + 1; c++) aug[r][c] -= f * aug[col][c];
    }
  }
  const sol = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = aug[i][n];
    for (let j = i + 1; j < n; j++) s -= aug[i][j] * sol[j];
    sol[i] = s / aug[i][i];
  }
  return sol;
}

/**
 * Fit centered quadric A u^2 + B u v + C v^2 + D u + E v = 1 over point set.
 */
export function fitEllipseAlgebraic(pts) {
  const n = pts.length;
  if (n < 6) return null;
  let mx = 0, my = 0;
  for (const p of pts) { mx += p.x; my += p.y; }
  mx /= n; my /= n;
  let scale = 0;
  for (const p of pts) scale = Math.max(scale, Math.abs(p.x - mx), Math.abs(p.y - my));
  if (!(scale > 1e-6)) return null;

  const M = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]);
  const R = [0, 0, 0, 0, 0];
  for (const p of pts) {
    const u = (p.x - mx) / scale, v = (p.y - my) / scale;
    const row = [u * u, u * v, v * v, u, v];
    for (let i = 0; i < 5; i++) {
      R[i] += row[i];
      for (let j = 0; j < 5; j++) M[i][j] += row[i] * row[j];
    }
  }
  const k = solveLinearSystem(M, R);
  if (!k) return null;
  const [A, B, C, D, E] = k;
  const disc = B * B - 4 * A * C;
  if (disc >= 0 || A <= 0 || C <= 0) return null;

  const cu = (2 * C * D - B * E) / disc;
  const cv = (2 * A * E - B * D) / disc;
  const valCenter = A * cu * cu + B * cu * cv + C * cv * cv + D * cu + E * cv - 1;
  const kScale = -valCenter;
  if (!(kScale > 1e-8)) return null;

  const theta = 0.5 * Math.atan2(B, A - C);
  const ct = Math.cos(theta), st = Math.sin(theta);
  const A1 = (A * ct * ct + B * ct * st + C * st * st) / kScale;
  const C1 = (A * st * st - B * ct * st + C * ct * ct) / kScale;
  if (!(A1 > 1e-8) || !(C1 > 1e-8)) return null;

  let a = scale / Math.sqrt(A1), b = scale / Math.sqrt(C1);
  let rot = theta;
  if (b > a) { [a, b] = [b, a]; rot += Math.PI / 2; }
  const cx = mx + cu * scale, cy = my + cv * scale;
  const ratio = b / a;
  if (!(ratio >= 0.08 && ratio <= 1.001)) return null;

  const cr = Math.cos(rot), sr = Math.sin(rot);
  let maxErr = 0, sq = 0;
  for (const p of pts) {
    const dx = p.x - cx, dy = p.y - cy;
    const lx = dx * cr + dy * sr;
    const ly = -dx * sr + dy * cr;
    const nr = Math.hypot(lx / a, ly / b);
    const err = Math.abs(1 - nr) * ((a + b) * 0.5);
    if (err > maxErr) maxErr = err;
    sq += err * err;
  }
  return {
    cx, cy, z: pts[0]?.z || 0, a, b, ratio: Math.min(1, ratio),
    rotRad: rot,
    majorAxis: { x: a * cr, y: a * sr, z: 0 },
    maxErr, rmsErr: Math.sqrt(sq / n),
  };
}

export function angularCoverageRad(pts, cx, cy, rot = 0, a = 1, b = 1) {
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const angles = pts.map((p) => {
    const dx = p.x - cx, dy = p.y - cy;
    const lx = (dx * cr + dy * sr) / a;
    const ly = (-dx * sr + dy * cr) / b;
    return (Math.atan2(ly, lx) + TAU) % TAU;
  }).sort((u, v) => u - v);
  if (angles.length < 3) return 0;
  let maxGap = 0;
  for (let i = 0; i < angles.length; i++) {
    const next = i === angles.length - 1 ? angles[0] + TAU : angles[i + 1];
    maxGap = Math.max(maxGap, next - angles[i]);
  }
  return TAU - maxGap;
}

export function fitRegularPolygon(pts, opts = {}) {
  const dpTol = Math.max(1e-4, Number(opts.polygonFitTol) || 0.08);
  const simplified = douglasPeucker(pts, dpTol, true);
  const n = simplified.length;
  if (n < 3 || n > 12) return null;

  const lens = [];
  let sumLen = 0, cx = 0, cy = 0;
  for (let i = 0; i < n; i++) {
    const p1 = simplified[i], p2 = simplified[(i + 1) % n];
    const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (d < dpTol * 2) return null;
    lens.push(d); sumLen += d; cx += p1.x; cy += p1.y;
  }
  cx /= n; cy /= n;
  const meanLen = sumLen / n;
  if (meanLen < (Number(opts.minPolyEdgeLen) || 0.6)) return null;

  const sideSpread = Math.max(...lens.map((l) => Math.abs(l - meanLen) / meanLen));
  if (n === 6 && sideSpread <= 0.18) {
    // Verify interior angles ~120 deg
    let maxAngErr = 0;
    for (let i = 0; i < 6; i++) {
      const a = simplified[(i + 5) % 6], b = simplified[i], c = simplified[(i + 1) % 6];
      const v1x = a.x - b.x, v1y = a.y - b.y;
      const v2x = c.x - b.x, v2y = c.y - b.y;
      const dot = (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y));
      const ang = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
      maxAngErr = Math.max(maxAngErr, Math.abs(ang - 120));
    }
    if (maxAngErr <= 18) {
      return {
        category: 'HEXAGON',
        sides: 6,
        vertices: simplified.map((p) => ({ x: p.x, y: p.y, z: p.z || 0, bulge: 0 })),
        center: { x: cx, y: cy, z: simplified[0]?.z || 0 },
        maxErr: maxAngErr,
      };
    }
  }
  if (n >= 5 && n <= 8 && sideSpread <= 0.14) {
    return {
      category: 'POLYGON',
      sides: n,
      vertices: simplified.map((p) => ({ x: p.x, y: p.y, z: p.z || 0, bulge: 0 })),
      center: { x: cx, y: cy, z: simplified[0]?.z || 0 },
      maxErr: sideSpread * meanLen,
    };
  }
  return null;
}

/**
 * Fit open curve points against Circular ARC.
 */
export function fitCircularArc(pts, opts = {}) {
  if (pts.length < 5) return null;
  const cFit = fitCircleKasa(pts);
  const tol = Number(opts.arcFitTol) || 0.08;
  const minSweepDeg = Number(opts.minArcSweepDeg) || 20;
  if (!cFit || cFit.maxErr > tol) return null;

  // Compute monotonic unwrapped angular sweep from pts[0] -> pts[n-1]
  const angles = pts.map((p) => Math.atan2(p.y - cFit.cy, p.x - cFit.cx));
  let totalDelta = 0, direction=0;
  for (let i = 1; i < angles.length; i++) {
    let d = angles[i] - angles[i - 1];
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    if(Math.abs(d)>64*Number.EPSILON){if(direction&&Math.sign(d)!==direction)return null;direction=Math.sign(d);}
    totalDelta += d;
  }
  const sweepDeg = Math.abs(totalDelta) * 180 / Math.PI;
  if (sweepDeg < minSweepDeg || sweepDeg >= 350) return null;

  const a0 = ((angles[0] * 180) / Math.PI + 360) % 360;
  const a1 = ((angles[angles.length - 1] * 180) / Math.PI + 360) % 360;
  return {
    cx: cFit.cx, cy: cFit.cy, z: cFit.z, r: cFit.r,
    startAngle: totalDelta >= 0 ? a0 : a1,
    endAngle: totalDelta >= 0 ? a1 : a0,
    maxErr: cFit.maxErr,
    rmsErr: cFit.rmsErr,
  };
}

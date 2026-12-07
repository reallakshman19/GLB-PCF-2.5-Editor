/**
 * core/geometry/ocr-reconstruct/dedup-and-snap.js
 *
 * Spatial endpoint clustering and overlapping collinear segment coalescing.
 * Pure JS: zero DOM, Three.js, or CEG dependencies.
 */

const TAU = Math.PI * 2;

export function ptDist2D(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0));
}

function quantKey(ix, iy) {
  return `${ix}_${iy}`;
}

/**
 * Snap nearby endpoints within `gapTol` onto deterministic cluster centroids.
 * Removes degenerate zero-length fragments shorter than `minLen`.
 */
export function snapAndFilterLines(entities, options = {}) {
  const gapTol = Math.max(1e-5, Number(options.endpointGapTol) || 0.05);
  const minLen = Math.max(1e-5, Number(options.minSegmentLen) || Math.min(gapTol * 0.3, 0.01));

  const raw = [];
  for (const ent of entities || []) {
    if (!ent || ent.state?.deleted || ent.type !== 'LINE') continue;
    const s = ent.geometry?.start;
    const e = ent.geometry?.end;
    if (!s || !e || !Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;
    if (ptDist2D(s, e) < minLen) continue;
    raw.push({
      entity: ent,
      id: ent.id,
      s: { x: s.x, y: s.y, z: s.z || 0 },
      e: { x: e.x, y: e.y, z: e.z || 0 },
    });
  }
  if (!raw.length) return { segments: [], removedIds: [] };

  const cell = Math.max(gapTol, 1e-4);
  const grid = new Map();
  const points = [];
  for (let i = 0; i < raw.length; i++) {
    points.push({ segIdx: i, end: 's', x: raw[i].s.x, y: raw[i].s.y, z: raw[i].s.z, cluster: -1 });
    points.push({ segIdx: i, end: 'e', x: raw[i].e.x, y: raw[i].e.y, z: raw[i].e.z, cluster: -1 });
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const k = quantKey(Math.floor(p.x / cell), Math.floor(p.y / cell));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }

  const clusters = [];
  const halfGap = gapTol * 0.5;
  for (let i = 0; i < points.length; i++) {
    if (points[i].cluster >= 0) continue;
    const cid = clusters.length;
    const stack = [i];
    points[i].cluster = cid;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    while (stack.length) {
      const idx = stack.pop();
      const p = points[idx];
      sx += p.x; sy += p.y; sz += p.z; cnt++;
      const gx = Math.floor(p.x / cell), gy = Math.floor(p.y / cell);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const bucket = grid.get(quantKey(gx + dx, gy + dy));
          if (!bucket) continue;
          for (const nb of bucket) {
            if (points[nb].cluster >= 0) continue;
            if (Math.hypot(points[nb].x - p.x, points[nb].y - p.y) <= halfGap) {
              points[nb].cluster = cid;
              stack.push(nb);
            }
          }
        }
      }
    }
    clusters.push({ id: cid, x: sx / cnt, y: sy / cnt, z: sz / cnt });
  }

  const snapped = [];
  const removedIds = [];
  for (let i = 0; i < raw.length; i++) {
    const cS = clusters[points[i * 2].cluster];
    const cE = clusters[points[i * 2 + 1].cluster];
    if (cS.id === cE.id || Math.hypot(cE.x - cS.x, cE.y - cS.y) < minLen) {
      removedIds.push(raw[i].id);
      continue;
    }
    snapped.push({
      id: raw[i].id,
      entity: raw[i].entity,
      sourceIds: [raw[i].id],
      s: { x: cS.x, y: cS.y, z: cS.z },
      e: { x: cE.x, y: cE.y, z: cE.z },
      ns: cS.id,
      ne: cE.id,
    });
  }
  return { segments: snapped, removedIds };
}

function lineParams(seg) {
  const dx = seg.e.x - seg.s.x;
  const dy = seg.e.y - seg.s.y;
  const len = Math.hypot(dx, dy);
  let nx = dx / len, ny = dy / len;
  if (nx < -1e-9 || (Math.abs(nx) <= 1e-9 && ny < 0)) { nx = -nx; ny = -ny; }
  const angle = (Math.atan2(ny, nx) + TAU) % Math.PI;
  const perp = -ny * seg.s.x + nx * seg.s.y;
  const ts = nx * seg.s.x + ny * seg.s.y;
  const te = nx * seg.e.x + ny * seg.e.y;
  return { nx, ny, angle, perp, ts, te, tMin: Math.min(ts, te), tMax: Math.max(ts, te), len };
}

/**
 * Coalesce identical duplicate lines and truly overlapping collinear sub-segments
 * (requiring significant positive overlap so end-to-end segments stay intact for graph tracing).
 */
export function coalesceOverlappingSegments(segments, options = {}) {
  const dedupTol = Math.max(1e-4, Number(options.overlapDedupTol) || 0.03);
  const angleTolRad = ((Number(options.collinearAngleTolDeg) || 1.5) * Math.PI) / 180;
  if (!segments.length) return { segments: [], coalescedCount: 0 };

  const meta = segments.map((seg, idx) => ({ seg, idx, ...lineParams(seg), alive: true }));
  const angleBinSize = Math.max(angleTolRad * 2, 0.04);
  const perpBinSize = Math.max(dedupTol * 2, 0.02);
  const bins = new Map();

  for (let i = 0; i < meta.length; i++) {
    const m = meta[i];
    const key = `${Math.floor(m.angle / angleBinSize)}_${Math.floor(m.perp / perpBinSize)}`;
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(i);
  }

  let coalescedCount = 0;
  const numAngleBins = Math.ceil(Math.PI / angleBinSize);

  for (let i = 0; i < meta.length; i++) {
    const a = meta[i];
    if (!a.alive) continue;
    const ab = Math.floor(a.angle / angleBinSize);
    const pb = Math.floor(a.perp / perpBinSize);

    let mergedAny = true;
    while (mergedAny) {
      mergedAny = false;
      for (let da = -1; da <= 1; da++) {
        const nab = ((ab + da) % numAngleBins + numAngleBins) % numAngleBins;
        for (let dp = -1; dp <= 1; dp++) {
          const list = bins.get(`${nab}_${pb + dp}`);
          if (!list) continue;
          for (const j of list) {
            if (j === i || !meta[j].alive) continue;
            const b = meta[j];
            const exactSamePair = (a.seg.ns === b.seg.ns && a.seg.ne === b.seg.ne) || (a.seg.ns === b.seg.ne && a.seg.ne === b.seg.ns);
            if (!exactSamePair) {
              const angDiff = Math.min(Math.abs(a.angle - b.angle), Math.PI - Math.abs(a.angle - b.angle));
              if (angDiff > angleTolRad) continue;
              const d1 = Math.abs(-a.ny * (b.seg.s.x - a.seg.s.x) + a.nx * (b.seg.s.y - a.seg.s.y));
              const d2 = Math.abs(-a.ny * (b.seg.e.x - a.seg.s.x) + a.nx * (b.seg.e.y - a.seg.s.y));
              if (Math.max(d1, d2) > dedupTol) continue;
            }

            const tbs = a.nx * b.seg.s.x + a.ny * b.seg.s.y;
            const tbe = a.nx * b.seg.e.x + a.ny * b.seg.e.y;
            const bMin = Math.min(tbs, tbe), bMax = Math.max(tbs, tbe);
            const overlap = Math.min(a.tMax, bMax) - Math.max(a.tMin, bMin);
            const minOverlapRequired = Math.max(dedupTol * 0.5, Math.min(a.len, b.len) * 0.2);
            if (!exactSamePair && overlap <= minOverlapRequired) continue;

            // Preserve exact node & coordinate pairs at the extreme endpoints [tMin, tMax]
            const endpoints = [
              { t: a.ts, pt: a.seg.s, n: a.seg.ns },
              { t: a.te, pt: a.seg.e, n: a.seg.ne },
              { t: tbs, pt: b.seg.s, n: b.seg.ns },
              { t: tbe, pt: b.seg.e, n: b.seg.ne },
            ].sort((u, v) => u.t - v.t);

            const lo = endpoints[0];
            const hi = endpoints[endpoints.length - 1];
            a.seg.s = lo.pt;
            a.seg.ns = lo.n;
            a.seg.e = hi.pt;
            a.seg.ne = hi.n;
            a.ts = lo.t;
            a.te = hi.t;
            a.tMin = lo.t;
            a.tMax = hi.t;
            a.len = Math.max(1e-6, hi.t - lo.t);
            a.seg.sourceIds.push(...b.seg.sourceIds);
            b.alive = false;
            coalescedCount++;
            mergedAny = true;
          }
        }
      }
    }
  }

  return { segments: meta.filter((m) => m.alive).map((m) => m.seg), coalescedCount };
}

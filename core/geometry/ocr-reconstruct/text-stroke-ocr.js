/**
 * core/geometry/ocr-reconstruct/text-stroke-ocr.js
 *
 * Offline baseline grouping and virtual 16x16 stroke-raster template OCR classifier
 * for CAD Simplex / vector glyph fragments (0-9, A-Z, +, -, ., /, (, ), :, Ø).
 * Pure JS: zero DOM, HTMLCanvas, Three.js, or CEG dependencies.
 */

const W = 16;
const H = 16;

// Normalized [x0, y0, x1, y1] strokes in [0..1] x [0..1] (y=0 bottom, y=1 top)
const GLYPH_STROKES = {
  '0': [[.2,0,.8,0],[.8,0,.8,1],[.8,1,.2,1],[.2,1,.2,0]],
  '1': [[.5,0,.5,1],[.3,.8,.5,1],[.2,0,.8,0]],
  '2': [[.2,.85,.4,1],[.4,1,.7,1],[.7,1,.8,.8],[.8,.8,.2,0],[.2,0,.8,0]],
  '3': [[.2,.9,.5,1],[.5,1,.8,.85],[.8,.85,.8,.6],[.8,.6,.45,.5],[.8,.6,.8,.15],[.8,.15,.5,0],[.5,0,.2,.1]],
  '4': [[.7,0,.7,1],[.7,1,.15,.35],[.15,.35,.9,.35]],
  '5': [[.8,1,.25,1],[.25,1,.2,.55],[.2,.55,.65,.55],[.65,.55,.8,.4],[.8,.4,.8,.15],[.8,.15,.5,0],[.5,0,.2,.1]],
  '6': [[.7,.95,.3,1],[.3,1,.2,.6],[.2,.6,.2,.15],[.2,.15,.5,0],[.5,0,.8,.15],[.8,.15,.8,.45],[.8,.45,.5,.55],[.5,.55,.2,.45]],
  '7': [[.15,1,.85,1],[.85,1,.35,0]],
  '8': [[.2,0,.8,0],[.8,0,.8,1],[.8,1,.2,1],[.2,1,.2,0],[.2,.5,.8,.5]],
  '9': [[.8,.1,.8,.85],[.8,.85,.5,1],[.5,1,.2,.85],[.2,.85,.2,.55],[.2,.55,.8,.55]],
  'A': [[.15,0,.5,1],[.5,1,.85,0],[.28,.38,.72,.38]],
  'B': [[.2,0,.2,1],[.2,1,.65,1],[.65,1,.8,.8],[.8,.8,.65,.52],[.2,.52,.7,.52],[.7,.52,.85,.25],[.85,.25,.65,0],[.65,0,.2,0]],
  'C': [[.8,.85,.5,1],[.5,1,.2,.85],[.2,.85,.2,.15],[.2,.15,.5,0],[.5,0,.8,.15]],
  'D': [[.2,0,.2,1],[.2,1,.6,1],[.6,1,.85,.7],[.85,.7,.85,.3],[.85,.3,.6,0],[.6,0,.2,0]],
  'E': [[.8,1,.2,1],[.2,1,.2,0],[.2,0,.8,0],[.2,.5,.68,.5]],
  'F': [[.8,1,.2,1],[.2,1,.2,0],[.2,.5,.68,.5]],
  'G': [[.8,.85,.5,1],[.5,1,.2,.85],[.2,.85,.2,.15],[.2,.15,.5,0],[.5,0,.8,.15],[.8,.15,.8,.45],[.8,.45,.5,.45]],
  'H': [[.2,0,.2,1],[.8,0,.8,1],[.2,.5,.8,.5]],
  'I': [[.5,0,.5,1],[.3,1,.7,1],[.3,0,.7,0]],
  'J': [[.75,1,.75,.2],[.75,.2,.5,0],[.5,0,.2,.2]],
  'K': [[.2,0,.2,1],[.8,1,.2,.45],[.2,.5,.8,0]],
  'L': [[.2,1,.2,0],[.2,0,.8,0]],
  'M': [[.15,0,.15,1],[.15,1,.5,.45],[.5,.45,.85,1],[.85,1,.85,0]],
  'N': [[.2,0,.2,1],[.2,1,.8,0],[.8,0,.8,1]],
  'O': [[.2,.15,.2,.85],[.2,.85,.5,1],[.5,1,.8,.85],[.8,.85,.8,.15],[.8,.15,.5,0],[.5,0,.2,.15]],
  'P': [[.2,0,.2,1],[.2,1,.7,1],[.7,1,.85,.75],[.85,.75,.7,.5],[.7,.5,.2,.5]],
  'Q': [[.2,.15,.2,.85],[.2,.85,.5,1],[.5,1,.8,.85],[.8,.85,.8,.15],[.8,.15,.5,0],[.5,0,.2,.15],[.55,.3,.9,0]],
  'R': [[.2,0,.2,1],[.2,1,.7,1],[.7,1,.85,.75],[.85,.75,.7,.5],[.7,.5,.2,.5],[.55,.5,.85,0]],
  'S': [[.8,.88,.5,1],[.5,1,.2,.85],[.2,.85,.2,.62],[.2,.62,.8,.38],[.8,.38,.8,.12],[.8,.12,.5,0],[.5,0,.2,.12]],
  'T': [[.15,1,.85,1],[.5,0,.5,1]],
  'U': [[.2,1,.2,.2],[.2,.2,.5,0],[.5,0,.8,.2],[.8,.2,.8,1]],
  'V': [[.15,1,.5,0],[.5,0,.85,1]],
  'W': [[.1,1,.3,0],[.3,0,.5,.55],[.5,.55,.7,0],[.7,0,.9,1]],
  'X': [[.15,1,.85,0],[.15,0,.85,1]],
  'Y': [[.15,1,.5,.5],[.85,1,.5,.5],[.5,.5,.5,0]],
  'Z': [[.15,1,.85,1],[.85,1,.15,0],[.15,0,.85,0]],
  '-': [[.2,.5,.8,.5]],
  '+': [[.2,.5,.8,.5],[.5,.2,.5,.8]],
  '.': [[.42,.05,.58,.05],[.58,.05,.58,.18],[.42,.05,.42,.18]],
  '/': [[.2,0,.8,1]],
  '(': [[.65,1,.35,.7],[.35,.7,.35,.3],[.35,.3,.65,0]],
  ')': [[.35,1,.65,.7],[.65,.7,.65,.3],[.65,.3,.35,0]],
  ':': [[.45,.75,.55,.75],[.45,.25,.55,.25]],
  'Ø': [[.2,.15,.2,.85],[.2,.85,.8,.85],[.8,.85,.8,.15],[.8,.15,.2,.15],[.1,0,.9,1]],
};

function rasterizeStrokes(strokes) {
  const grid = new Float32Array(W * H);
  const steps = 18;
  const mark = (gx, gy, weight = 1) => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = gx + dx, y = gy + dy;
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        const w = (dx === 0 && dy === 0) ? weight : weight * 0.45;
        const idx = y * W + x;
        if (w > grid[idx]) grid[idx] = w;
      }
    }
  };
  for (const [x0, y0, x1, y1] of strokes) {
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const gx = Math.max(0, Math.min(W - 1, Math.round((x0 + (x1 - x0) * t) * (W - 1))));
      const gy = Math.max(0, Math.min(H - 1, Math.round((1 - (y0 + (y1 - y0) * t)) * (H - 1))));
      mark(gx, gy, 1);
    }
  }
  return grid;
}

const TEMPLATES = Object.entries(GLYPH_STROKES).map(([ch, strokes]) => {
  const g = rasterizeStrokes(strokes);
  let norm = 0;
  for (let i = 0; i < g.length; i++) norm += g[i] * g[i];
  return { ch, grid: g, norm: Math.sqrt(norm) || 1 };
});

function matchGlyph(segmentsList, segIndices, box, rotRad = 0) {
  const cos = Math.cos(-rotRad), sin = Math.sin(-rotRad);
  const cx = (box.minX + box.maxX) * 0.5, cy = (box.minY + box.maxY) * 0.5;
  const localSegs = [];
  let lx0 = Infinity, ly0 = Infinity, lx1 = -Infinity, ly1 = -Infinity;
  for (const idx of segIndices) {
    const s = segmentsList[idx];
    const ax = (s.s.x - cx) * cos - (s.s.y - cy) * sin;
    const ay = (s.s.x - cx) * sin + (s.s.y - cy) * cos;
    const bx = (s.e.x - cx) * cos - (s.e.y - cy) * sin;
    const by = (s.e.x - cx) * sin + (s.e.y - cy) * cos;
    lx0 = Math.min(lx0, ax, bx); lx1 = Math.max(lx1, ax, bx);
    ly0 = Math.min(ly0, ay, by); ly1 = Math.max(ly1, ay, by);
    localSegs.push([ax, ay, bx, by]);
  }
  const w = Math.max(lx1 - lx0, 1e-4), h = Math.max(ly1 - ly0, 1e-4);
  const aspect = w / h;
  if (aspect < 0.25 && localSegs.length <= 3) return { ch: 'I', confidence: 0.72 };
  if (aspect > 2.2 && localSegs.length <= 2) return { ch: '-', confidence: 0.72 };

  const normStrokes = localSegs.map(([ax, ay, bx, by]) => [
    (ax - lx0) / w, (ay - ly0) / h, (bx - lx0) / w, (by - ly0) / h,
  ]);
  const grid = rasterizeStrokes(normStrokes);
  let gNorm = 0;
  for (let i = 0; i < grid.length; i++) gNorm += grid[i] * grid[i];
  gNorm = Math.sqrt(gNorm) || 1;

  let bestCh = '?', bestScore = -1;
  for (const tpl of TEMPLATES) {
    let dot = 0;
    for (let i = 0; i < grid.length; i++) dot += grid[i] * tpl.grid[i];
    const score = dot / (gNorm * tpl.norm);
    if (score > bestScore) { bestScore = score; bestCh = tpl.ch; }
  }
  return { ch: bestCh, confidence: Math.max(0, Math.min(1, bestScore)) };
}

/**
 * Group isolated glyph components into baseline text words and run optional stick-font OCR.
 */
export function groupAndRecognizeGlyphClusters(segments, glyphComps, opts = {}) {
  if (!glyphComps?.length) return [];

  // Sort by vertical center then horizontal X and cluster adjacent glyphs sharing similar height
  const enriched = glyphComps.map((g, i) => ({
    ...g,
    gid: i,
    cx: (g.bounds.minX + g.bounds.maxX) * 0.5,
    cy: (g.bounds.minY + g.bounds.maxY) * 0.5,
    h: Math.max(g.bounds.h, 0.4),
    used: false,
  }));

  const words = [];
  for (let i = 0; i < enriched.length; i++) {
    if (enriched[i].used) continue;
    const seed = enriched[i];
    seed.used = true;
    const group = [seed];
    let changed = true;
    while (changed) {
      changed = false;
      for (const cand of enriched) {
        if (cand.used) continue;
        const hRatio = Math.max(cand.h, seed.h) / Math.max(0.2, Math.min(cand.h, seed.h));
        if (hRatio > 1.9) continue;
        const dyMax = seed.h * 0.45;
        const dxGapMax = seed.h * 1.4;
        const hitsGroup = group.some((g) => (
          Math.abs(cand.cy - g.cy) <= dyMax &&
          Math.max(cand.bounds.minX - g.bounds.maxX, g.bounds.minX - cand.bounds.maxX, 0) <= dxGapMax
        ));
        if (hitsGroup) {
          cand.used = true;
          group.push(cand);
          changed = true;
        }
      }
    }

    // Require >= 2 characters or single high-confidence alphanumeric character
    group.sort((a, b) => a.cx - b.cx);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const allSegIndices = [];
    const chars = [];
    let confSum = 0;
    for (const g of group) {
      minX = Math.min(minX, g.bounds.minX); minY = Math.min(minY, g.bounds.minY);
      maxX = Math.max(maxX, g.bounds.maxX); maxY = Math.max(maxY, g.bounds.maxY);
      allSegIndices.push(...g.segIndices);
      const rec = matchGlyph(segments, g.segIndices, g.bounds, 0);
      chars.push(rec.ch);
      confSum += rec.confidence;
    }
    const text = chars.join('');
    const avgConf = confSum / group.length;
    const height = Math.max(maxY - minY, 0.8);
    if (group.length >= 2 || (group.length === 1 && avgConf >= (Number(opts.textConfidenceMin) || 0.62))) {
      words.push({
        text,
        confidence: avgConf,
        glyphCount: group.length,
        segIndices: allSegIndices,
        bounds: { minX, minY, maxX, maxY },
        position: { x: minX, y: maxY, z: segments[allSegIndices[0]]?.s?.z || 0 },
        height,
        rectWidth: Math.max(maxX - minX + height * 0.5, height * text.length * 0.8),
        rotationDeg: 0,
      });
    }
  }
  return words;
}

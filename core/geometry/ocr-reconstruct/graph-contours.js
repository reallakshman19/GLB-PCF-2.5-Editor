/**
 * core/geometry/ocr-reconstruct/graph-contours.js
 *
 * Graph decomposition for fragmented OCR LINE vectors:
 * 1. Glyph cluster pre-segregation (protects tiny text strokes from polyline merge)
 * 2. Pure degree-2 closed cycles + turning-angle smooth branch curve peeling
 * 3. Maximal straight & oblique collinear runs -> merged LINEs
 * 4. Contiguous remaining open/closed polylines
 *
 * Pure JS: zero DOM, Three.js, or CEG dependencies.
 */

const TAU = Math.PI * 2;

function segDir(seg, fromNode) {
  const dx = seg.ns === fromNode ? (seg.e.x - seg.s.x) : (seg.s.x - seg.e.x);
  const dy = seg.ns === fromNode ? (seg.e.y - seg.s.y) : (seg.s.y - seg.e.y);
  return { dx, dy, len: Math.hypot(dx, dy), angle: Math.atan2(dy, dx), nextNode: seg.ns === fromNode ? seg.ne : seg.ns };
}

function turnDelta(a1, a2) {
  let d = a2 - a1;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return Math.abs(d);
}

export function buildAdjacency(segments, includeNodePositions = true) {
  const adj = new Map();
  const nodePos = includeNodePositions ? new Map() : null;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!adj.has(seg.ns)) { adj.set(seg.ns, []); nodePos?.set(seg.ns, seg.s); }
    if (!adj.has(seg.ne)) { adj.set(seg.ne, []); nodePos?.set(seg.ne, seg.e); }
    adj.get(seg.ns).push(i);
    adj.get(seg.ne).push(i);
  }
  return { adj, nodePos };
}

/**
 * Partition connected components to identify compact text-glyph-sized stroke islands before curve tracing.
 */
export function partitionGlyphCandidates(segments, adj, opts = {}) {
  const minH = Number(opts.minTextHeightMm ?? 0.6);
  const maxH = Number(opts.maxTextHeightMm ?? 8.5);
  const maxStroke = maxH * 1.4;
  const maxGlyphW = maxH * 1.8;

  const visitedSeg = new Uint8Array(segments.length),visitedNodes=new Set();
  const glyphCompSegments = [];
  const glyphFlags = new Uint8Array(segments.length);

  for (let i = 0; i < segments.length; i++) {
    if (visitedSeg[i]) continue;
    const comp = [];
    const stack = [i];
    visitedSeg[i] = 1;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, maxSegLen = 0;

    while (stack.length) {
      const idx = stack.pop();
      comp.push(idx);
      const s = segments[idx];
      const len = Math.hypot(s.e.x - s.s.x, s.e.y - segStartY(s));
      if (len > maxSegLen) maxSegLen = len;
      minX = Math.min(minX, s.s.x, s.e.x); maxX = Math.max(maxX, s.s.x, s.e.x);
      minY = Math.min(minY, s.s.y, s.e.y); maxY = Math.max(maxY, s.s.y, s.e.y);
      for (const n of [s.ns, s.ne]) {
        if(visitedNodes.has(n))continue;visitedNodes.add(n);
        for (const nb of adj.get(n) || []) {
          if (!visitedSeg[nb]) { visitedSeg[nb] = 1; stack.push(nb); }
        }
      }
    }

    const w = maxX - minX, h = maxY - minY;
    const major = Math.max(w, h), minor = Math.min(w, h);
    // Exclude crisp closed 4-edge boxes >= 0.7mm or polygons likely to be mechanical symbols vs strokes
    const isTinyDot = major <= minH * 0.45 && comp.length <= 4;
    const isGlyphIsland =
      (h >= minH * 0.6 || w >= minH * 0.6 || isTinyDot)
      && major <= maxGlyphW
      && minor <= maxH * 1.25
      && maxSegLen <= maxStroke
      && comp.length <= 45;

    if (isGlyphIsland && (opts.selectedTextFrame===true || comp.length >= 2 || isTinyDot || minor > 0.05)) {
      // Avoid grabbing 16-48 edge circles/bolt holes even if under maxGlyphW when they form smooth closed loops!
      const nodesDeg = new Map();
      for (const idx of comp) {
        nodesDeg.set(segments[idx].ns, (nodesDeg.get(segments[idx].ns) || 0) + 1);
        nodesDeg.set(segments[idx].ne, (nodesDeg.get(segments[idx].ne) || 0) + 1);
      }
      const allDeg2 = [...nodesDeg.values()].every((d) => d === 2);
      if (allDeg2 && comp.length >= 10) continue; // Circle/ellipse -> keep for curve fitter!
      for (const idx of comp) glyphFlags[idx] = 1;
      glyphCompSegments.push({ segIndices: comp, bounds: { minX, minY, maxX, maxY, w, h } });
    }
  }
  return { glyphFlags, glyphCompSegments };
}

function segStartY(s) { return s.s.y; }

/**
 * Extract pure closed cycles, smooth junction curves, collinear straight runs, and residual polylines.
 */
export function extractGeometricPaths(segments, adj, reservedFlags, opts = {}, protectedNodes = new Set(), streamCollinear = false) {
  const used = new Uint8Array(reservedFlags);
  const collinearAngleRad = ((Number(opts.collinearAngleTolDeg) || 1.5) * Math.PI) / 180;
  const curveTurnRad = ((Number(opts.maxCurveTurnDeg) || 28) * Math.PI) / 180;

  const closedLoops = [];
  const openSmoothCurves = [];
  const polyChains = [];
  const branchNodes=new Set();
  for(const [node,incident] of adj)if(incident.length>2||protectedNodes.has(node))branchNodes.add(node);

  // 1. A failed degree-two walk cannot be a closed loop from another seed.
  // Remember it instead of rescanning the remaining open chain quadratically.
  const cycleVisited=new Uint8Array(segments.length);
  for (let i = 0; i < segments.length; i++) {
    if (used[i]||cycleVisited[i]) continue;
    const s0 = segments[i];
    if (branchNodes.has(s0.ns)||branchNodes.has(s0.ne)||(adj.get(s0.ns)?.length || 0) !== 2 || (adj.get(s0.ne)?.length || 0) !== 2) continue;

    const segList = [i];
    const pts = [s0.s, s0.e];
    used[i] = 1;
    let cur = s0.ne, prevSeg = i, closed = false;

    while (!branchNodes.has(cur)&&(adj.get(cur)?.length || 0) === 2) {
      const nextIdx = adj.get(cur).find((idx) => idx !== prevSeg);
      if (nextIdx == null) break;
      if (nextIdx === i) { closed = true; break; }
      if (used[nextIdx]||cycleVisited[nextIdx]) break;
      used[nextIdx] = 1;
      segList.push(nextIdx);
      const ns = segments[nextIdx];
      cur = ns.ns === cur ? ns.ne : ns.ns;
      pts.push(ns.ns === cur ? ns.s : ns.e);
      prevSeg = nextIdx;
    }

    if (closed && segList.length >= 3) {
      pts.pop();
      closedLoops.push({ segIndices: segList, pts });
    } else {
      for (const idx of segList) {used[idx] = 0;cycleVisited[idx]=1;}
    }
  }

  // 2a. Trace isolated open chains from their actual endpoints, independent
  // of fragment order. Never traverse an ambiguous junction in this pass.
  for(const [start,incident] of adj){
    if(incident.length!==1||used[incident[0]])continue;
    const seed=segments[incident[0]],other=seed.ns===start?seed.ne:seed.ns;
    if(branchNodes.has(other)||(adj.get(other)?.length||0)!==2)continue;
    let node=start,prev=-1,complete=false;
    const ids=[],seen=new Set(),pts=[];
    while(true){
      const edges=adj.get(node)||[];
      if(ids.length&&(edges.length!==2||branchNodes.has(node))){complete=edges.length===1;break;}
      const next=edges.find(i=>i!==prev&&!used[i]);
      if(next==null){complete=edges.length===1&&ids.length>0;break;}
      if(seen.has(next))break;
      const seg=segments[next],forward=seg.ns===node;
      if(!ids.length)pts.push(forward?seg.s:seg.e);
      pts.push(forward?seg.e:seg.s);ids.push(next);seen.add(next);
      prev=next;node=forward?seg.ne:seg.ns;
    }
    if(!complete||ids.length<2)continue;
    const angles=pts.slice(1).map((p,i)=>Math.atan2(p.y-pts[i].y,p.x-pts[i].x));
    if(angles.every(a=>turnDelta(angles[0],a)<=collinearAngleRad))continue;
    for(const i of ids)used[i]=1;
    openSmoothCurves.push({segIndices:ids,pts});
  }

  // Branches are explicit junction vertices, not degree-two continuation.
  // Do not guess a pairing at a many-way intersection or repeatedly scan
  // the entire incidence list for each spoke. Paths can end at the junction.

  // 2b. Smooth curvature-peeling walk across junctions for touching ellipses/circles/arcs
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    const s0 = segments[i];
    if(branchNodes.has(s0.ne)&&branchNodes.has(s0.ns))continue;
    const dir0 = segDir(s0, s0.ns);
    if (dir0.len > (Number(opts.maxCurveChordLen) || 4.0)) continue; // Curves in OCR DXFs consist of short chords

    const pathSegs = [i];
    const pts = [s0.s, s0.e];
    used[i] = 1;
    let curNode = dir0.nextNode, curAngle = dir0.angle, prevLen = dir0.len;
    let closed = false;

    for (let step = 0; step < 600; step++) {
      if(branchNodes.has(curNode))break;
      const cands = (adj.get(curNode) || []).filter((idx) => idx !== pathSegs[pathSegs.length - 1] && (!used[idx] || idx === i));
      let bestIdx = -1, bestScore = Infinity, bestInfo = null;
      for (const cIdx of cands) {
        const info = segDir(segments[cIdx], curNode);
        const dt = turnDelta(curAngle, info.angle);
        if (dt > curveTurnRad || dt < 0.004) continue; // Must curve smoothly, not straight or sharp corner
        const lenRatio = Math.max(info.len, prevLen) / Math.max(1e-6, Math.min(info.len, prevLen));
        if (lenRatio > 2.4) continue;
        const score = dt + Math.abs(1 - lenRatio) * 0.25;
        if (score < bestScore) { bestScore = score; bestIdx = cIdx; bestInfo = info; }
      }
      if (bestIdx < 0) break;
      if (bestIdx === i) { closed = true; break; }
      used[bestIdx] = 1;
      pathSegs.push(bestIdx);
      curNode = bestInfo.nextNode;
      curAngle = bestInfo.angle;
      prevLen = bestInfo.len;
      pts.push(segments[bestIdx].ns === curNode ? segments[bestIdx].s : segments[bestIdx].e);
    }

    if (closed && pathSegs.length >= 10) {
      pts.pop();
      closedLoops.push({ segIndices: pathSegs, pts });
    } else if (!closed && pathSegs.length >= 6) {
      openSmoothCurves.push({ segIndices: pathSegs, pts });
    } else {
      for (const idx of pathSegs) used[idx] = 0;
    }
  }

  // 3. Yield in the original order; analysis can verify each run and
  // release its path immediately instead of retaining all fallback paths.
  function* collinear(){
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    const s0 = segments[i];
    used[i] = 1;
    const chainSegs = [i],frontSegs=[];
    const pts = [s0.s, s0.e],frontPts=[];
    const baseAngle = Math.atan2(s0.e.y - s0.s.y, s0.e.x - s0.s.x);

    const extendEnd = (fromEndNode, refAngle, pushFront) => {
      let cur = fromEndNode;
      while (true) {
        if(branchNodes.has(cur))break;
        const cands = (adj.get(cur) || []).filter((idx) => !used[idx]);
        let hit = -1, hitNextNode = -1;
        for (const cIdx of cands) {
          const info = segDir(segments[cIdx], cur);
          if (turnDelta(refAngle, info.angle) <= collinearAngleRad) {
            hit = cIdx; hitNextNode = info.nextNode; break;
          }
        }
        if (hit < 0) break;
        used[hit] = 1;
        if (pushFront) {
          frontSegs.push(hit);
          frontPts.push(segments[hit].ns === hitNextNode ? segments[hit].s : segments[hit].e);
        } else {
          chainSegs.push(hit);
          pts.push(segments[hit].ns === hitNextNode ? segments[hit].s : segments[hit].e);
        }
        cur = hitNextNode;
      }
    };

    extendEnd(s0.ne, baseAngle, false);
    extendEnd(s0.ns, (baseAngle + Math.PI) % TAU, true);
    yield { segIndices: frontSegs.length?frontSegs.reverse().concat(chainSegs):chainSegs, pts: frontPts.length?frontPts.reverse().concat(pts):pts };
  }

  }
  const collinearRuns=streamCollinear?collinear():[...collinear()];
  // Anything else already consumed -> check polyChains placeholder for future non-collinear unmerged open runs
  return { closedLoops, openSmoothCurves, collinearRuns, polyChains };
}

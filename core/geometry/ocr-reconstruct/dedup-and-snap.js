/**
 * core/geometry/ocr-reconstruct/dedup-and-snap.js
 *
 * Spatial endpoint clustering and overlapping collinear segment coalescing.
 * Pure JS: zero DOM, Three.js, or CEG dependencies.
 */

import {OverlapSpatialIndex} from './overlap-spatial-index.js';
import {adaptiveGap,chordLength} from './adaptive-tolerances.js';
import {planarPartitionKey} from './source-partition.js';
import {authoredPointKey} from './document-topology-context.js';
import {preserveNativeSource} from './native-source-policy.js';
import {EndpointClusterIndex,endpointHeading,cardinalDirection,cardinalCompleteLink,updateCardinalCertificate} from './endpoint-cluster-index.js';
import {CompleteLinkIndex} from './complete-link-index.js';
const TAU = Math.PI * 2;

export function ptDist2D(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0));
}

/**
 * Snap nearby endpoints within `gapTol` onto deterministic cluster centroids.
 * Removes degenerate zero-length fragments shorter than `minLen`.
 */
export function snapAndFilterLines(entities, options = {}, preserveJunctions = true) {
  const gapTol = Math.max(1e-5, Number(options.endpointGapTol) || 0.05);
  const minLen = Math.max(1e-5, Number(options.minSegmentLen) || Math.min(gapTol * 0.3, 0.01));

  const raw = [], exact=new Map();
  for (const ent of entities || []) {
    if (!ent || ent.state?.deleted || ent.type !== 'LINE') continue;
    const s = ent.geometry?.start;
    const e = ent.geometry?.end;
    if (!s || !e || !Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;
    if (ptDist2D(s, e) < minLen) continue;
    // Exact undirected duplicates within the same native partition have
    // identical compatibility tests. Keep a weighted representative and
    // every original ID instead of repeating complete-link comparisons.
    const a=JSON.stringify([s.x,s.y,s.z??0]),b=JSON.stringify([e.x,e.y,e.z??0]);
    const key=preserveNativeSource(ent)?null:JSON.stringify([planarPartitionKey(ent,s.z??0),a<b?a:b,a<b?b:a]);
    const prior=key===null?null:exact.get(key);
    if(prior){prior.sourceIds.push(ent.id);for(const p of ent.ocrContextAnchors||[]){if(!prior.anchors)prior.anchors=new Set();prior.anchors.add(authoredPointKey(p));}continue;}
    const row={
      entity: ent,
      sourceIds:[ent.id],anchors:ent.ocrContextAnchors?.length?new Set(ent.ocrContextAnchors.map(authoredPointKey)):null,
      localGap:options.toleranceMode==='local'?adaptiveGap(options,chordLength(ent)):gapTol,
      id: ent.id,
      s: { x: s.x, y: s.y, z: s.z || 0 },
      e: { x: e.x, y: e.y, z: e.z || 0 },
    };
    raw.push(row);if(key!==null)exact.set(key,row);
  }
  exact.clear();
  if (!raw.length) return { segments: [], removedIds: [] };

  const cell = Math.max(gapTol, 1e-4);
  const points = [];
  for (let i = 0; i < raw.length; i++) {
    points.push({ segIdx: i, end: 's', x: raw[i].s.x, y: raw[i].s.y, z: raw[i].s.z, cluster: -1 });
    points.push({ segIdx: i, end: 'e', x: raw[i].e.x, y: raw[i].e.y, z: raw[i].e.z, cluster: -1 });
  }
  // A three-or-more-way exactly authored endpoint is an existing
  // connection, not a noisy gap to be averaged away. Do not move it (or
  // absorb a distinct nearby endpoint) merely because it is within gapTol.
  const exactCounts=new Map(),pointKey=p=>JSON.stringify([p.x,p.y,p.z]);
  const contextKeys=new Set();for(const r of raw)for(const k of r.anchors||[])contextKeys.add(k);
  for(const p of points){const k=pointKey(p);exactCounts.set(k,(exactCounts.get(k)||0)+1);}
  // Complete-link clusters: every original endpoint pair must fit the
  // configured gap. Stable spatial order removes input-order drift.
  // Distinct overlapping parallel tracks are not interchangeable endpoints.
  const clusters = [], clusterGrid=new EndpointClusterIndex(raw,cell,(Number(options.collinearAngleTolDeg)||1.5)*Math.PI/180,points);
  const completeLink=new CompleteLinkIndex(points,raw,gapTol,(Number(options.collinearAngleTolDeg)||1.5)*Math.PI/180);
  let pairChecks=0,avoidedJunctionSnaps=0;
  const direction=p=>{const r=raw[p.segIdx],q=p.end==='s'?r.e:r.s;return {x:q.x-p.x,y:q.y-p.y};};
  const compatible=(p,q)=>{
    pairChecks++;
    const distance=Math.hypot(p.x-q.x,p.y-q.y);
    if(distance>Math.min(gapTol,raw[p.segIdx].localGap,raw[q.segIdx].localGap))return false;
    if(p.segIdx===q.segIdx)return distance===0;
    const u=direction(p),v=direction(q),a=Math.hypot(u.x,u.y),b=Math.hypot(v.x,v.y);
    const dot=(u.x*v.x+u.y*v.y)/(a*b),cross=Math.abs(u.x*v.y-u.y*v.x)/(a*b);
    const numeric=64*Number.EPSILON*Math.max(1,Math.abs(p.x),Math.abs(p.y),Math.abs(q.x),Math.abs(q.y),a,b);
    if(cross<=Math.sin((Number(options.collinearAngleTolDeg)||1.5)*Math.PI/180)&&dot>0){
      const offset=Math.abs(u.x*(q.y-p.y)-u.y*(q.x-p.x))/a;
      if(offset>numeric)return false;
       // Near-parallel overlapping tracks with displaced endpoints must not collapse.
       if(distance>numeric&&cross>64*Number.EPSILON)return false;
    }
    return true;
  };
  const order=points.map((_,i)=>i).sort((i,j)=>points[i].x-points[j].x||points[i].y-points[j].y||String(raw[points[i].segIdx].id).localeCompare(String(raw[points[j].segIdx].id))||points[i].end.localeCompare(points[j].end));
  for(const i of order){
    const p=points[i],d=clusterGrid.safe?cardinalDirection(p,raw):null,heading=clusterGrid.safe?endpointHeading(p,raw):null,localGap=raw[p.segIdx].localGap;
    const anchored=preserveJunctions&&(exactCounts.get(pointKey(p))>=3||contextKeys.has(pointKey(p)));
    let best=null,bestDistance=Infinity;
    for(const c of clusterGrid.candidates(p,d,heading,anchored)){
      const distance=Math.hypot(p.x-c.x,p.y-c.y);
      const coincident=c.uniform&&p.x===c.firstX&&p.y===c.firstY;
      if((anchored||c.anchored)&&!coincident){if(distance<=gapTol)avoidedJunctionSnaps++;continue;}
      if(distance>gapTol||distance>bestDistance||(!coincident&&!cardinalCompleteLink(c,p,d,Math.min(gapTol,localGap))&&!completeLink.accepts(c,p,i,compatible)))continue;
      if(distance<bestDistance||!best||c.id<best.id){best=c;bestDistance=distance;}
    }
    if(!best){best={id:clusters.length,x:p.x,y:p.y,z:p.z,firstX:p.x,firstY:p.y,uniform:true,anchored,weight:0,members:[]};clusters.push(best);clusterGrid.add(best,p,d,heading);}
    updateCardinalCertificate(best,p,d,localGap);
    const weight=raw[p.segIdx].sourceIds.length,total=best.weight+weight;
    best.x+=(p.x-best.x)*weight/total;best.y+=(p.y-best.y)*weight/total;
    best.weight=total;best.uniform=best.uniform&&p.x===best.firstX&&p.y===best.firstY;
    completeLink.add(best,p,i);clusterGrid.update(best,p);best.members.push(i);p.cluster=best.id;
  }

  const snapped = [];
  const removedIds = [];
  for (let i = 0; i < raw.length; i++) {
    const cS = clusters[points[i * 2].cluster];
    const cE = clusters[points[i * 2 + 1].cluster];
    if (cS.id === cE.id || Math.hypot(cE.x - cS.x, cE.y - cS.y) < minLen) {
      for(const id of raw[i].sourceIds)removedIds.push(id);
      continue;
    }
    snapped.push({
      id: raw[i].id,
      entity: raw[i].entity,
      sourceIds: raw[i].sourceIds,
      s: { x: cS.x, y: cS.y, z: cS.z },
      e: { x: cE.x, y: cE.y, z: cE.z },
      ns: cS.id,
      ne: cE.id,contextNodes:[...(contextKeys.has(pointKey(cS))?[cS.id]:[]),...(contextKeys.has(pointKey(cE))?[cE.id]:[])],
    });
  }
  return { segments: snapped, removedIds, endpointCandidateVisits:clusterGrid.visits, endpointPairChecks:pairChecks,completeLinkCertificates:completeLink.certificates,angularRejects:completeLink.angularRejects,mixedPruned:clusterGrid.mixedPruned,avoidedJunctionSnaps };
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
export function coalesceOverlappingSegments(segments, options = {}, preserveJunctions = true) {
  const dedupTol = Math.max(1e-4, Number(options.overlapDedupTol) || 0.03);
  const angleTolRad = ((Number(options.collinearAngleTolDeg) || 1.5) * Math.PI) / 180;
  if (!segments.length) return { segments: [], coalescedCount: 0,overlapCandidates:0,overlapIndexVisits:0 };

  const meta = segments.map((seg, idx) => ({ seg, idx, ...lineParams(seg), alive: true }));
  const index=new OverlapSpatialIndex(meta);
  // Preserve explicit attachment to any third live segment at an endpoint
  // that overlap union would otherwise erase from the graph.
  const incident=new Map();
  const attach=(node,id)=>{const prior=incident.get(node);if(prior===undefined)incident.set(node,id);else if(typeof prior==='number'){if(prior!==id)incident.set(node,new Set([prior,id]));}else prior.add(id);};
  const detach=(node,id)=>{const prior=incident.get(node);if(typeof prior==='number'){if(prior===id)incident.delete(node);}else if(prior){prior.delete(id);if(!prior.size)incident.delete(node);}};
  const incidentIds=node=>{const row=incident.get(node);return typeof row==='number'?[row]:row||[];};
  for(const m of meta){attach(m.seg.ns,m.idx);attach(m.seg.ne,m.idx);}
  let retainedJunctionOverlaps=0;const protectedJunctionNodes=new Set(preserveJunctions?segments.flatMap(s=>s.contextNodes||[]):[]);
  let coalescedCount=segments.reduce((n,s)=>n+s.sourceIds.length-1,0);
  for(let i=0;i<meta.length;i++){
    const a=meta[i];if(!a.alive)continue;
    let mergedAny=true;
    while(mergedAny){
      mergedAny=false;
      const candidates=index.query(i,dedupTol);
      for(const j of candidates){
        if(!meta[j].alive)continue;
        const b=meta[j];
            // Snap coincidence alone is not evidence of duplicate original tracks.
            const exactSamePair = (a.seg.ns === b.seg.ns && a.seg.ne === b.seg.ne) || (a.seg.ns === b.seg.ne && a.seg.ne === b.seg.ns);
            const original=a.seg.entity.geometry,other=b.seg.entity.geometry;
            const ox=original.end.x-original.start.x,oy=original.end.y-original.start.y,L=Math.hypot(ox,oy);
            const roundoff=64*Number.EPSILON*Math.max(1,L,Math.abs(original.start.x),Math.abs(original.start.y),Math.abs(other.start.x),Math.abs(other.start.y),Math.abs(other.end.x),Math.abs(other.end.y));
            const originalOffset=p=>Math.abs(ox*(p.y-original.start.y)-oy*(p.x-original.start.x))/L;
            if(Math.max(originalOffset(other.start),originalOffset(other.end))>Math.min(dedupTol,roundoff))continue;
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
            const oldNodes=[a.seg.ns,a.seg.ne,b.seg.ns,b.seg.ne];
            const lostNodes=oldNodes.filter(n=>{
              if(n===lo.n||n===hi.n)return false;
              if(protectedJunctionNodes.has(n))return true;
              // Other fragments of the same original straight track do
              // not form a branch. Keep consolidation for overlapping
              // stroke runs; protect genuine non-collinear attachment.
              for(const id of incidentIds(n)){
                if(id===i||id===j)continue;
                const g=meta[id].seg.entity.geometry;
                const eps=64*Number.EPSILON*Math.max(1,L,Math.abs(original.start.x),Math.abs(original.start.y),Math.abs(g.start.x),Math.abs(g.start.y),Math.abs(g.end.x),Math.abs(g.end.y));
                if(Math.max(originalOffset(g.start),originalOffset(g.end))>Math.min(dedupTol,eps))return true;
              }
              return false;
            });
            if(preserveJunctions&&lostNodes.length){for(const n of lostNodes)protectedJunctionNodes.add(n);retainedJunctionOverlaps++;continue;}
            for(const n of [a.seg.ns,a.seg.ne])detach(n,i);
            for(const n of [b.seg.ns,b.seg.ne])detach(n,j);
            attach(lo.n,i);attach(hi.n,i);
            a.seg.s = lo.pt;
            a.seg.ns = lo.n;
            a.seg.e = hi.pt;
            a.seg.ne = hi.n;
            a.ts = lo.t;
            a.te = hi.t;
            a.tMin = lo.t;
            a.tMax = hi.t;
            a.len = Math.max(1e-6, hi.t - lo.t);
            for(const id of b.seg.sourceIds)a.seg.sourceIds.push(id);
            b.alive = false;
            index.refresh(j);index.refresh(i);
            coalescedCount++;
            mergedAny = true;
      }
    }
  }
  return {segments:meta.filter(m=>m.alive).map(m=>m.seg),coalescedCount,overlapCandidates:index.candidates,overlapIndexVisits:index.visits,retainedJunctionOverlaps,protectedJunctionNodes};
}

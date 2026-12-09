import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {snapAndFilterLines} from '../../core/geometry/ocr-reconstruct/dedup-and-snap.js';
import {analyzeOcrConversion,DEFAULT_OCR_OPTIONS} from '../../core/geometry/ocr-reconstruct/index.js';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';
import {captureOcrRecords} from '../../runtime/cad/ocr-analysis-protocol.js';
const opts={...DEFAULT_OCR_OPTIONS,textMode:'skip'};
const pt=(x,y)=>({x,y,z:0});
const line=(id,a,b)=>({id,type:'LINE',layerId:'0',geometry:{start:pt(...a),end:pt(...b)}});
function cloud(n,origin=0,reverse=false){return Array.from({length:n},(_,i)=>{const a=2*Math.PI*((i*.6180339887498949)%1),j=2*Math.PI*((i*.7548776662466927)%1),r=.021*Math.sqrt((i+.5)/n),p=[origin+r*Math.cos(j),origin+r*Math.sin(j)],q=[origin+1000*Math.cos(a),origin+1000*Math.sin(a)];return line('x'+i,reverse&&i%2?q:p,reverse&&i%2?p:q);});}
// Exhaustive unindexed comparator. No production index, certificate or
// candidate pruning. Includes local per-member gap and anchored controls.
function exhaustive(rows,o,preserve=true){
 const gap=Math.max(1e-5,Number(o.endpointGapTol)||.05),angle=Math.sin((Number(o.collinearAngleTolDeg)||1.5)*Math.PI/180);
 const points=rows.flatMap((e,i)=>['start','end'].map(end=>{const p=e.geometry[end],q=e.geometry[end==='start'?'end':'start'],len=Math.hypot(q.x-p.x,q.y-p.y);return {i,id:e.id,end,p,v:[q.x-p.x,q.y-p.y],len,g:o.toleranceMode==='local'?Math.min(gap,len*o.localScaleFraction):gap};}));
 const key=p=>JSON.stringify([p.x,p.y,p.z]),counts=new Map(),anchors=new Set(rows.flatMap(e=>(e.ocrContextAnchors||[]).map(key)));
 for(const p of points)counts.set(key(p.p),(counts.get(key(p.p))||0)+1);
 points.sort((a,b)=>a.p.x-b.p.x||a.p.y-b.p.y||a.id.localeCompare(b.id)||a.end.localeCompare(b.end));
 const clusters=[];
 function pair(a,b){const dx=b.p.x-a.p.x,dy=b.p.y-a.p.y,d=Math.hypot(dx,dy);if(d>Math.min(gap,a.g,b.g))return false;if(a.i===b.i)return d===0;const [ux,uy]=a.v,[vx,vy]=b.v,cross=Math.abs(ux*vy-uy*vx)/(a.len*b.len),dot=(ux*vx+uy*vy)/(a.len*b.len),eps=64*Number.EPSILON*Math.max(1,Math.abs(a.p.x),Math.abs(a.p.y),Math.abs(b.p.x),Math.abs(b.p.y),a.len,b.len);return !(cross<=angle&&dot>0&&(Math.abs(ux*dy-uy*dx)/a.len>eps||(d>eps&&cross>64*Number.EPSILON)));}
 for(const p of points){const anchored=preserve&&(counts.get(key(p.p))>=3||anchors.has(key(p.p)));let best=null,bestD=Infinity;
  for(const c of clusters){const d=Math.hypot(c.x-p.p.x,c.y-p.p.y),coincident=c.members.every(q=>q.p.x===p.p.x&&q.p.y===p.p.y);if((anchored||c.anchored)&&!coincident)continue;if(d>gap||d>=bestD)continue;if(coincident||c.members.every(q=>pair(p,q))){best=c;bestD=d;}}
  if(!best){best={x:p.p.x,y:p.p.y,anchored,members:[]};clusters.push(best);}const n=best.members.length+1;best.x+=(p.p.x-best.x)/n;best.y+=(p.p.y-best.y)/n;best.members.push(p);
 }
 return clusters.map(c=>({ids:c.members.map(p=>p.id+':'+p.end).sort().join('|'),x:c.x,y:c.y})).sort((a,b)=>a.ids.localeCompare(b.ids));
}
function actual(rows,o,preserve=true){const r=snapAndFilterLines(rows,o,preserve),groups=new Map();assert.equal(r.removedIds.length,0);for(const s of r.segments)for(const [id,end,p] of [[s.ns,'start',s.s],[s.ne,'end',s.e]]){if(!groups.has(id))groups.set(id,{ids:[],x:p.x,y:p.y});groups.get(id).ids.push(s.id+':'+end);}return {r,groups:[...groups.values()].map(c=>({...c,ids:c.ids.sort().join('|')})).sort((a,b)=>a.ids.localeCompare(b.ids))};}
test('R05E2 CF01 mixed cloud grouping and centroid exactly match exhaustive reference',()=>{
 for(const origin of [0,1e8])for(const reverse of [false,true]){const rows=cloud(650,origin,reverse),a=actual(rows,opts);assert.deepEqual(a.groups,exhaustive(rows,opts));}
 const rows=Array.from({length:220},(_,i)=>{const a=i*.00008,x=.005+i*.00004,y=.01+i*.00001;return line('packed'+i,[x,y],[x+10*Math.cos(a),y+10*Math.sin(a)]);});
 for(let i=0;i<40;i++){const a=i*.15,x=.025+i*.0001,y=.02;rows.push(line('mixed'+i,[x,y],[x+12*Math.cos(a),y+12*Math.sin(a)]));}
 const a=actual(rows,opts);assert.ok(a.r.mixedPruned>0);assert.deepEqual(a.groups,exhaustive(rows,opts));assert.ok(actual(cloud(1000),opts).r.completeLinkCertificates>0);
});
test('R05E2 CF02 heading seam, near-identical angle and coordinate exemptions preserve every compatible pair',()=>{
 const rows=Array.from({length:100},(_,i)=>{const a=Math.PI-i*.00008,x=.001+i*.00003,y=.01;return line('packed'+i,[x,y],[x+10*Math.cos(a),y+10*Math.sin(a)]);});for(let i=0;i<40;i++){const a=i%2?Math.PI-1e-14:-Math.PI+1e-14,x=.015+.003*(i%4),y=.01+.0002*Math.floor(i/4);rows.push(line('seam'+i,[x,y],[x+10*Math.cos(a),y+10*Math.sin(a)]));}
 // Same coordinates, distinct directions and same-direction collinear shifted endpoints.
 for(let i=0;i<6;i++)rows.push(line('co'+i,[.022,.01],[.022-(1+i),.01+.01*i]));
 rows.push(line('ex1',[.025,.012],[-20,.012]),line('ex2',[.026,.012],[-21,.012]));
 const a=actual(rows,opts,false);assert.ok(a.r.mixedPruned>0);assert.deepEqual(a.groups,exhaustive(rows,opts,false));
});
test('R05E2 CF03 local gap and non-transitive distance envelope remain authoritative',()=>{
 const rows=cloud(430);for(let i=0;i<30;i++){const a=i*.21;rows.push(line('short'+i,[.001*i,.01],[.001*i+.21*Math.cos(a),.01+.21*Math.sin(a)]));}
 const o={...opts,toleranceMode:'local',localScaleFraction:.08};assert.deepEqual(actual(rows,o,false).groups,exhaustive(rows,o,false));
});
test('R05E2 CF04 anchored junction and protected context unchanged amid mixed candidates',()=>{
 const rows=cloud(500);rows.push(...[line('a',[0,0],[1,0]),line('b',[0,0],[0,1]),line('c',[0,0],[-1,0]),line('external',[.003,.002],[2,2])]);rows.at(-1).ocrContextAnchors=[pt(.003,.002)];
 assert.deepEqual(actual(rows,opts).groups,exhaustive(rows,opts));
});
test('R05E2 GF01 sparse and rotated parallel tracks preserve exact native source geometry',()=>{
 for(const a of [0,.713,-Math.PI+1e-10]){const c=Math.cos(a),s=Math.sin(a),rows=Array.from({length:500},(_,i)=>{const off=.04*i/500;return line('p'+i,[-s*off,c*off],[12*c-s*off,12*s+c*off]);});const p=analyzeOcrConversion(rows,opts);assert.equal(p.sourceEntityIds.length,0);assert.equal(p.stats.outputEntityCount,rows.length);assert.equal(p.stats.overlapCandidates,0);assert.equal(p.stats.endpointCandidateVisits,0);}
});
test('R05E2 GF02 real worker 16k mixed cloud, lineage and finite proof',async()=>{
 const client=new OcrAnalysisClient(()=>new Worker(new URL('../fixtures/ocr-analysis-node-worker.mjs',import.meta.url),{type:'module'}));
 try{const rows=cloud(16000),{plan:p}=await client.run({records:captureOcrRecords(rows),options:opts});const ids=p.createdSpecs.flatMap(s=>s.sourceIds);assert.equal(ids.length,new Set(ids).size);assert.deepEqual(new Set(ids),new Set(p.sourceEntityIds));assert.ok(ids.every(id=>/^x\d+$/.test(id)&&Number(id.slice(1))<rows.length));assert.equal(p.stats.outputEntityCount,rows.length);assert.ok(p.createdSpecs.every(s=>s.continuousDeviation?.ok));assert.ok(p.stats.mixedPruned>0);console.log('OCR_R05E2_WORKER',JSON.stringify({n:rows.length,pruned:p.stats.mixedPruned,visits:p.stats.endpointCandidateVisits,pairChecks:p.stats.endpointPairChecks}));}finally{client.dispose();}
});

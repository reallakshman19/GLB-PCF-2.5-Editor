import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeOcrConversion} from '../../core/geometry/ocr-reconstruct/index.js';
import {snapAndFilterLines} from '../../core/geometry/ocr-reconstruct/dedup-and-snap.js';
let next=0;
const point=([x,y,z=0])=>({x,y,z});
const line=(a,b,extra={})=>({id:'l'+(++next),type:'LINE',layerId:'A',space:'model',geometry:{start:point(a),end:point(b)},...extra});
const opts={textMode:'skip',endpointGapTol:.1,overlapDedupTol:.03,collinearOffsetTol:.04};
const run=(entities,options={})=>analyzeOcrConversion(entities,{...opts,...options});
const ring=(a,b,n)=>Array.from({length:n},(_,i)=>{const p=j=>[a*Math.cos(j*2*Math.PI/n),b*Math.sin(j*2*Math.PI/n)];return line(p(i),p(i+1));});
test('R01 CF01 native ownership, style and plane boundaries are not merged',()=>{
 for(const extra of [{layerId:'B'},{space:'paper',layoutId:'layout1'},{ownerHandle:'A1'},{style:{lineType:'CONTINUOUS',colorIndex:3}}]){
  const r=run([line([0,0],[1,0]),line([1,0],[2,0],extra)]);
  assert.equal(r.stats.outputEntityCount,2);assert.equal(r.stats.partitionCount,2);
 }
 const r=run([line([0,0,0],[2,0,0]),line([0,0,10],[2,0,10]),line([0,0,0],[2,0,10])],{replaceMode:'archive-layer'});
 assert.equal(r.stats.outputEntityCount,3);assert.equal(r.stats.retainedNonPlanarCount,1);
 // Archive now moves only actual replacement sources, not unchanged native singletons.
 assert.equal(r.createdSpecs.length,0);assert.equal(r.sourceEntityIds.length,0);
});
test('R01 CF01b patterned source remains original rather than an eligible partition',()=>{
 const rows=[line([0,0],[1,0]),line([1,0],[2,0],{style:{lineType:'DASHED'}})],r=run(rows);
 assert.equal(r.stats.outputEntityCount,2);assert.equal(r.stats.partitionCount,1);
 assert.equal(r.stats.retainedAppearanceCount,1);assert.equal(r.sourceEntityIds.length,0);assert.equal(r.createdSpecs.length,0);
});
test('R01 CF02 parallel tracks stay distinct and complete-link clusters obey literal gap',()=>{
 const rows=Array.from({length:5},(_,i)=>line([i*.04,0],[i*.04,1]));
 const {segments}=snapAndFilterLines(rows,opts);assert.equal(new Set(segments.map(s=>s.ns)).size,5);
 assert.equal(run(rows).stats.outputEntityCount,5);
 assert.equal(run([line([0,0],[5,0]),line([0,.02],[5,.02])]).stats.outputEntityCount,2);
 const joined=run([line([0,0],[1,0]),line([1.075,0],[2,0])]);assert.equal(joined.stats.outputEntityCount,1);
});
test('R01 CF03 source endpoints and disabled LINE conversion',()=>{
 const rows=[line([0,0],[1,0]),line([1.04,0],[1.04,1])],r=run(rows);
 assert.equal(r.sourceEntityIds.length,2);assert.equal(r.createdSpecs.length,1);
 assert.equal(r.createdSpecs[0].type,'LWPOLYLINE');
 const v=r.createdSpecs[0].geometry.vertices;assert.equal(v.length,3);
 assert.ok(Math.abs(v[1].x-1.02)<1e-10&&Math.abs(v[1].y)<1e-10);
 assert.ok(r.stats.sourceDeviation.max<=.021);
 const dup=run([line([0,0],[1,0]),line([0,0],[1,0])],{enableLines:false});
 assert.equal(dup.sourceEntityIds.length,0);
});
test('R01 GF01 exact straight continuation and duplicate still compress',()=>{
 const r=run([line([0,0],[1,0]),line([1,0],[2,0]),line([0,0],[1,0])]);
 assert.equal(r.stats.outputEntityCount,1);assert.equal(r.stats.dedupSavedCount,1);
});
test('R01 GF02 analytic circles, ellipses and coarse hexagons remain native',()=>{
 const c=run(ring(10,10,32)),e=run(ring(10,5,32)),h=run(ring(10,10,6));
 assert.equal(c.stats.circles,1);assert.ok(Math.abs(c.createdSpecs[0].geometry.radius-10)<1e-9);
 assert.equal(e.stats.ellipses,1);assert.ok(Math.abs(e.createdSpecs[0].geometry.ratio-.5)<1e-9);
 assert.equal(h.stats.hexagons,1);
});

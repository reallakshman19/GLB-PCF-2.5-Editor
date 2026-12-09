import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeOcrConversion,DEFAULT_OCR_OPTIONS} from '../../core/geometry/ocr-reconstruct/index.js';
import {fitPartialEllipse} from '../../core/geometry/ocr-reconstruct/ordered-conic.js';
import {fitCircularArc} from '../../core/geometry/ocr-reconstruct/shape-fitters.js';
let n=0;
const p=(x,y,z=0)=>({x,y,z});
const line=(a,b)=>({id:'l'+(++n),type:'LINE',layerId:'0',geometry:{start:a,end:b}});
const point=v=>({id:'p'+(++n),type:'POINT',layerId:'0',geometry:{point:v}});
const opts={...DEFAULT_OCR_OPTIONS,textMode:'skip'};
const run=(es,o={})=>analyzeOcrConversion(es,{...opts,...o});
const path=(a,b,k,span=Math.PI)=>Array.from({length:k+1},(_,i)=>p(a*Math.cos(i*span/k),b*Math.sin(i*span/k)));
const lines=vs=>vs.slice(1).map((v,i)=>line(vs[i],v));
test('R02 CF01 half ellipse gives one native finite ellipse in either direction and shuffled fragment order',()=>{
 const vs=path(10,5,32),es=lines(vs);
 for(const input of [es,[...es].reverse(),[...es.slice(10),...es.slice(0,10)],lines([...vs].reverse())]){
  const r=run(input);assert.equal(r.stats.ellipses,1);assert.equal(r.createdSpecs.length,1);
  const g=r.createdSpecs[0].geometry;assert.ok(Math.abs(g.ratio-.5)<1e-6);assert.ok(Math.abs(g.endParam-g.startParam-Math.PI)<1e-6);
  assert.ok(r.stats.sourceDeviation.max<1e-6);
 }
});
test('R02 CF02 reject reversing conic traversal; selected POINT sets do not affect whole drawing or mix planes',()=>{
 const vs=path(10,5,32);assert.equal(fitPartialEllipse([...vs,...vs.slice(0,-1).reverse()],opts),null);
 const circle=path(10,10,32,2*Math.PI);assert.equal(fitCircularArc([...circle.slice(0,8),...circle.slice(1,7).reverse()],opts),null);
 const ps=path(10,5,32,2*Math.PI).slice(0,-1).map(point);
 assert.equal(run(ps).sourceEntityIds.length,0);
 const selected=run(ps,{selectedPointSet:true});assert.equal(selected.stats.ellipses,1);assert.equal(selected.stats.inputPointCount,32);assert.equal(selected.stats.outputEntityCount,1);
 ps[0].geometry.point.z=3;assert.equal(run(ps,{selectedPointSet:true}).sourceEntityIds.length,0);
});
test('R02 CF03 actual source endpoints measure snapping displacement and finite geometry',()=>{
 const a=line(p(0,0),p(1,0)),b=line(p(1.04,0),p(1.04,1));
 const r=run([a,b],{endpointGapTol:.1});assert.ok(r.stats.sourceDeviation.max>=.019);assert.equal(r.stats.sourceDeviation.sampleCount,4);
 assert.ok(r.createdSpecs.every(s=>s.sourceDeviation));
});
test('R02 GF01 angular isolated chains preserve open corners as native polylines',()=>{
 const r=run(lines([p(0,0),p(2,0),p(2,2)]));
 assert.equal(r.createdSpecs.length,1);assert.equal(r.createdSpecs[0].type,'LWPOLYLINE');assert.equal(r.createdSpecs[0].geometry.closed,false);assert.equal(r.createdSpecs[0].geometry.vertices.length,3);
});
test('R02 GF02 exact full circle and explicit point line retain analytic results',()=>{
 const r=run(lines(path(10,10,32,2*Math.PI)));assert.equal(r.stats.circles,1);
 const pts=[point(p(0,0)),point(p(3,0)),point(p(1,0))],q=run(pts,{selectedPointSet:true});
 assert.equal(q.stats.lines,1);assert.equal(q.stats.sourceDeviation.max,0);assert.equal(q.stats.outputEntityCount,1);
});

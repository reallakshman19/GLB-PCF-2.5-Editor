import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeOcrConversion,DEFAULT_OCR_OPTIONS} from '../../core/geometry/ocr-reconstruct/index.js';
import {assessConicSource,classifyOpenPath} from '../../core/geometry/ocr-reconstruct/open-path-classifier.js';
import {fitCircularArc} from '../../core/geometry/ocr-reconstruct/shape-fitters.js';
const p=(x,y)=>({x,y,z:0});
const opts={...DEFAULT_OCR_OPTIONS,textMode:'skip'};
let next=0;
const line=(a,b)=>({id:'L'+(++next),type:'LINE',layerId:'0',geometry:{start:a,end:b}});
const context=rows=>({meta:{sourceIds:rows.map(e=>e.id),layerId:'0'},byId:new Map(rows.map(e=>[e.id,e]))});
const chain=pts=>pts.slice(1).map((b,i)=>line(pts[i],b));
test('R04A CF01 snapped conic vertices cannot erase intermediate original straight chord samples',()=>{
 const pts=[p(1,0),p(0,1),p(-1,0),p(0,-1),p(Math.SQRT1_2,-Math.SQRT1_2)];
 const rows=pts.slice(1).flatMap((b,i)=>{const a=pts[i],m=p((a.x+b.x)/2,(a.y+b.y)/2);return [line(a,m),line(m,b)];});
 const {meta,byId}=context(rows);assert.ok(fitCircularArc(pts,opts));
 const {spec,reasons}=classifyOpenPath(pts,meta,byId,opts);
 assert.equal(spec.type,'LWPOLYLINE');assert.ok(reasons.includes('source-deviation'));assert.ok(spec.sourceDeviation.max<1e-12);
 assert.equal(spec.geometry.vertices.length,5);
});
test('R04A CF02 low endpoint error alone cannot justify a radial stroke as a curve chord',()=>{
 const rows=[line(p(1,0),p(1.02,.001))],{meta,byId}=context(rows);
 const spec={...meta,type:'ARC',geometry:{center:p(0,0),radius:1,startAngle:0,endAngle:90}};
 assert.equal(assessConicSource(spec,byId,opts),'chord-direction');assert.equal(spec.sourceDeviation.exceeded,false);
 assert.equal(assessConicSource(spec,byId,{...opts,curveChordAngleTolDeg:180}),null);
});
test('R04A CF03 original fragments remain when neither simplified nor full path is faithful',()=>{
 const pts=[p(0,0),p(1,0),p(1,1)],rows=[line(p(5,5),p(6,5))],{meta,byId}=context(rows);
 const result=classifyOpenPath(pts,meta,byId,opts);assert.equal(result.spec,null);assert.ok(result.reasons.includes('polyline-deviation'));
});
test('R04A GF01 fine arcs, reverse order and half ellipses remain analytic; coarse chords remain native polylines',()=>{
 const coarse=Array.from({length:5},(_,i)=>p(10*Math.cos(Math.PI*i/4),10*Math.sin(Math.PI*i/4)));
 assert.ok(10*(1-Math.cos(Math.PI/8))>opts.arcFitTol);
 for(const order of [coarse,[...coarse].reverse()]){const r=analyzeOcrConversion(chain(order),opts);assert.equal(r.createdSpecs.length,1);assert.equal(r.createdSpecs[0].type,'LWPOLYLINE');assert.ok(r.createdSpecs[0].continuousDeviation.upperBound<=opts.polygonFitTol);}
 for(const [a,b,n,type] of [[10,10,32,'ARC'],[10,5,32,'ELLIPSE']]){
  const pts=Array.from({length:n+1},(_,i)=>p(a*Math.cos(Math.PI*i/n),b*Math.sin(Math.PI*i/n)));
  for(const order of [pts,[...pts].reverse()]){const r=analyzeOcrConversion(chain(order),opts);assert.equal(r.createdSpecs.length,1);assert.equal(r.createdSpecs[0].type,type);assert.ok(r.stats.sourceDeviation.max<1e-8);assert.ok(r.createdSpecs[0].continuousDeviation.upperBound<=r.createdSpecs[0].continuousDeviation.tolerance);}
 }
});
test('R04A GF02 open angular native path and exact source accounting remain intact in all modes',()=>{
 const rows=chain([p(0,0),p(2,0),p(2,2),p(4,2)]);
 for(const toleranceMode of ['fixed','partition','local']){const r=analyzeOcrConversion(rows,{...opts,toleranceMode});assert.equal(r.createdSpecs.length,1);assert.equal(r.createdSpecs[0].type,'LWPOLYLINE');assert.equal(r.createdSpecs[0].geometry.vertices.length,4);assert.deepEqual([...r.sourceEntityIds].sort(),rows.map(e=>e.id).sort());assert.equal(r.stats.sourceDeviation.max,0);}
});

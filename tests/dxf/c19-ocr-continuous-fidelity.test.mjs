import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeOcrConversion} from '../../core/geometry/ocr-reconstruct/index.js';
import {verifyFiniteReplacement} from '../../core/geometry/ocr-reconstruct/finite-deviation.js';
import {captureOcrRecords} from '../../runtime/cad/ocr-analysis-protocol.js';
const p=(x,y,z=0)=>({x,y,z});
const l=(id,a,b,extra={})=>({id,type:'LINE',layerId:'0',space:'model',geometry:{start:a,end:b},...extra});
const opts={textMode:'skip',endpointGapTol:.05,overlapDedupTol:.03,collinearOffsetTol:.04,circleFitTol:.08};
const run=rows=>analyzeOcrConversion(rows,opts);
const ring=(r,n)=>Array.from({length:n},(_,i)=>{const q=j=>p(r*Math.cos(j*2*Math.PI/n),r*Math.sin(j*2*Math.PI/n));return l('r'+i,q(i),q(i+1));});
test('R05A CF01 closed 32-gon R100 cannot become circle beyond tolerance',()=>{
 const rows=ring(100,32),r=run(rows);
 assert.ok(100*(1-Math.cos(Math.PI/32))>.08);
 assert.equal(r.stats.circles,0);
 assert.equal(r.stats.ellipses,0);
 assert.ok(r.stats.outputEntityCount>=1);
 assert.ok(r.createdSpecs.every(s=>s.continuousDeviation.ok));
});
test('R05A CF02 seeded output extension fails reverse finite coverage',()=>{
 const s=l('s',p(0,0),p(1,0)),by=new Map([['s',s]]);
 const spec={type:'LINE',sourceIds:['s'],geometry:{start:p(0,0),end:p(100,0)}};
 assert.equal(verifyFiniteReplacement(spec,by,.04).ok,false);
});
test('R05A CF03 nearly parallel tracks retain distinct original endpoints',()=>{
 const r=run([l('a',p(0,0),p(10,0)),l('b',p(0,.02),p(10,.021))]);
 assert.equal(r.sourceEntityIds.length,0);
 assert.equal(r.stats.outputEntityCount,2);
});
test('R05A CF04 extrusion and raw semantic tags survive worker projection',()=>{
 const a=l('a',p(0,0),p(10,0)),b=l('b',p(0,0),p(10,0)),c=l('c',p(0,0),p(10,0));
 b.geometry.extrusion=p(0,1,0);c.source={rawTags:[{code:1001,value:'APP'}]};
 const r=run(captureOcrRecords([a,b,c]));
 assert.equal(r.stats.retainedProtectedCount,2);
 assert.equal(r.sourceEntityIds.length,0);
});
test('R05A GF01 fine ring remains native circle within continuous budget',()=>{
 const r=run(ring(10,32));
 assert.equal(r.stats.circles,1);
 assert.ok(r.createdSpecs[0].continuousDeviation.upperBound<=.08);
});
test('R05A GF02 exact duplicate and straight continuation retain valid compression',()=>{
 const r=run([l('a',p(0,0),p(5,0)),l('b',p(5,0),p(10,0)),l('c',p(5,0),p(0,0))]);
 assert.equal(r.stats.outputEntityCount,1);
 assert.equal(r.stats.continuousDeviation.maxUpperBound,0);
});
test('R05A GF03 genuine separated lines unchanged',()=>{
 const r=run([l('a',p(0,0),p(5,0)),l('b',p(0,1),p(5,1))]);
 assert.equal(r.sourceEntityIds.length,0);
});

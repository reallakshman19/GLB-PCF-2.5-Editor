import test from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {analyzeOcrConversion,DEFAULT_OCR_OPTIONS} from '../../core/geometry/ocr-reconstruct/index.js';
import {snapAndFilterLines,coalesceOverlappingSegments} from '../../core/geometry/ocr-reconstruct/dedup-and-snap.js';
import {OverlapSpatialIndex} from '../../core/geometry/ocr-reconstruct/overlap-spatial-index.js';
const p=(x,y=0,z=0)=>({x,y,z});
const line=(id,a,b,extra={})=>({id,type:'LINE',layerId:'0',geometry:{start:a,end:b},...extra});
const opts={...DEFAULT_OCR_OPTIONS,textMode:'skip',endpointGapTol:.1};
const run=(rows,mode='fixed')=>analyzeOcrConversion(rows,{...opts,toleranceMode:mode});
test('R03A CF01 adaptive endpoint caps prevent false joins of tiny fragments, but fixed and local retain larger valid joins',()=>{
 const small=[line('a',p(0),p(.2)),line('b',p(.27),p(.47))];
 assert.equal(run(small).stats.outputEntityCount,1);
 assert.equal(run(small,'partition').stats.outputEntityCount,2);
 assert.equal(run(small,'local').stats.outputEntityCount,2);
 const large=[line('a',p(0),p(2)),line('b',p(2.07),p(4))];
 for(const m of ['fixed','partition','local'])assert.equal(run(large,m).stats.outputEntityCount,1);
});
test('R03A CF02 spatial overlap index updates expanded and retired bounds, including reverse orientation',()=>{
 const rows=[{alive:true,seg:{s:p(0),e:p(2)}},{alive:true,seg:{s:p(3),e:p(4)}},{alive:true,seg:{s:p(10),e:p(11)}}];
 const index=new OverlapSpatialIndex(rows);assert.deepEqual(index.query(0,.05),[]);
 rows[0].seg.e=p(3.5);index.refresh(0);assert.deepEqual(index.query(0,.05),[1]);
 rows[1].alive=false;index.refresh(1);assert.deepEqual(index.query(0,.05),[]);
 const input=[line('a',p(0),p(3)),line('b',p(4),p(1)),line('c',p(2),p(5))];
 const r=run(input);assert.equal(r.stats.outputEntityCount,1);assert.equal(r.sourceEntityIds.length,3);assert.equal(r.stats.dedupSavedCount,2);
});
test('R03A CF03 parallel and ownership boundaries never merge under any strategy',()=>{
 const rows=[line('a',p(0),p(4)),line('b',p(0,.01),p(4,.01)),line('c',p(0,0,2),p(4,0,2)),line('d',p(0),p(4),{layerId:'other'})];
 for(const m of ['fixed','partition','local'])assert.equal(run(rows,m).stats.outputEntityCount,4);
});
test('R03A GF01 sparse same-axis intervals avoid quadratic candidate enumeration at 16k',()=>{
 const rows=Array.from({length:16000},(_,i)=>line('a'+i,p(i*3),p(i*3+1)));
 const t=performance.now(),r=coalesceOverlappingSegments(snapAndFilterLines(rows,opts).segments,opts);
 assert.equal(r.segments.length,16000);assert.equal(r.coalescedCount,0);assert.equal(r.overlapCandidates,0);
 console.log('OCR_OVERLAP_SCALE',JSON.stringify({n:rows.length,candidates:r.overlapCandidates,visits:r.overlapIndexVisits,elapsedMs:performance.now()-t}));
});
test('R03A GF02 adaptive shape fitting and actual tolerance metadata preserve analytic circle',()=>{
 const rows=Array.from({length:32},(_,i)=>{const at=j=>p(10*Math.cos(j*Math.PI/16),10*Math.sin(j*Math.PI/16));return line('c'+i,at(i),at(i+1));});
 for(const m of ['fixed','partition','local']){const r=run(rows,m);assert.equal(r.stats.circles,1);assert.ok(Math.abs(r.createdSpecs[0].geometry.radius-10)<1e-8);assert.ok(r.createdSpecs[0].sourceDeviation.tolerance<=opts.circleFitTol);}
});

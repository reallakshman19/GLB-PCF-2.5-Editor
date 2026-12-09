import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';
import {captureOcrRecords,runOcrRequest,ocrContext,sameOcrContext} from '../../runtime/cad/ocr-analysis-protocol.js';
import {DEFAULT_OCR_OPTIONS} from '../../core/geometry/ocr-reconstruct/index.js';
import {createCadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {CadOcrConvertController} from '../../js/renderer/cad-ocr-convert-controller.js';
import {DxfEntity} from '../../formats/dxf/model/dxf-entity.js';
import {AddEntityCommand} from '../../core/commands/cad/index.js';
const factory=()=>new Worker(new URL('../fixtures/ocr-analysis-node-worker.mjs',import.meta.url),{type:'module'});
const point=(x,y,z=0)=>({x,y,z});
const lines=n=>Array.from({length:n},(_,i)=>({id:'L'+i,type:'LINE',layerId:'0',geometry:{start:point(i%2,Math.floor(i/2)*3),end:point(i%2+1,Math.floor(i/2)*3)},source:{rawTags:[{code:999,value:'do not transfer'}]}}));
const req=n=>({records:captureOcrRecords(lines(n)),options:{...DEFAULT_OCR_OPTIONS,textMode:'skip'}});
test('R02B CF01 real worker supersession cancels expensive prior job and latest request completes',async()=>{
 const c=new OcrAnalysisClient(factory);
 try{
  const first=c.run(req(16000));const rejected=assert.rejects(first,{name:'AbortError'});
  const next=c.run(req(1000));await rejected;
  const result=await next;assert.equal(result.plan.stats.inputLineCount,1000);assert.equal(result.plan.stats.outputEntityCount,500);
 }finally{c.dispose();}
});
test('R02B CF02 source revision and selection contexts detect stale plans on real native session',()=>{
 const s=createCadDocumentSession();s.createBlankDocument('context.dxf');
 const before=ocrContext(s,'all');const e=new DxfEntity({type:'LINE',geometry:{start:point(0,0),end:point(1,0)}});
 s.executeCommand(new AddEntityCommand(e));assert.equal(sameOcrContext(before,ocrContext(s,'all')),false);
 assert.equal(sameOcrContext(ocrContext(s,'all'),ocrContext(s,'selection')),false);
 const prior=ocrContext(s,'all');s.createBlankDocument('other.dxf');assert.equal(sameOcrContext(prior,ocrContext(s,'all')),false);
});
test('R02B CF03 capture excludes raw tags and is detached from source mutation',()=>{
 const es=lines(2),r=captureOcrRecords(es);es[0].geometry.end.x=123;
 assert.equal(r[0].geometry.end.x,1);assert.equal('source' in r[0],false);
 assert.equal(runOcrRequest({records:r,options:{...DEFAULT_OCR_OPTIONS,textMode:'skip'}}).plan.stats.outputEntityCount,1);
});
test('R02B GF01 actual worker matches direct engine at 1k,16k,100k authored fragments',async()=>{
 const c=new OcrAnalysisClient(factory);
 try{
  for(const n of [1000,16000,100000]){
   const request=req(n),t=performance.now(),result=await c.run(request),elapsed=performance.now()-t;
   assert.equal(result.plan.stats.outputEntityCount,n/2);assert.equal(result.plan.stats.sourceDeviation.max,0);
   if(n===1000)assert.deepEqual(result,runOcrRequest(request));
   console.log('OCR_WORKER_SCALE',JSON.stringify({n,elapsedMs:elapsed,output:result.plan.stats.outputEntityCount,sourceSamples:result.plan.stats.sourceDeviation.sampleCount}));
  }
 }finally{c.dispose();}
});
test('R02B GF02 native controller applies acknowledged worker preview, undo and cancellation preserve document',async()=>{
 const s=createCadDocumentSession();s.createBlankDocument('worker.dxf');
 for(const r of lines(4))s.executeCommand(new AddEntityCommand(new DxfEntity(r)));
 const c=new CadOcrConvertController({cadSession:s,workerFactory:factory});
 try{
  assert.equal(c.activate({options:{textMode:'skip'}}),true);
  const preview=await c.pendingAnalysis;assert.equal(preview.stats.outputEntityCount,2);
  const worker=c.analysisClient.worker,revision=s.document.revision;
  const result=await c.applyConversion();assert.equal(result.ok,true);assert.equal(result.stats.outputEntityCount,2);
  assert.equal(s.document.entities.length,2);assert.ok(s.document.revision>revision);
  assert.ok(worker);s.undo();assert.equal(s.document.entities.length,4);
  c.activate({options:{textMode:'skip'}});const pending=c.pendingAnalysis;c.cancelTool();assert.equal(await pending,null);
  assert.equal(s.document.entities.length,4);assert.equal(c.analysisClient.worker,null);
 }finally{c.destroy();}
});

function handoffSession(){
 const s=createCadDocumentSession();s.createBlankDocument('handoff.dxf');
 for(const r of lines(4))s.executeCommand(new AddEntityCommand(new DxfEntity(r)));
 const c=new CadOcrConvertController({cadSession:s,workerFactory:factory});
 c.activate({options:{textMode:'skip'}});return {s,c};
}
test('G2-05 controller GF acknowledged Apply retires real worker before mutation and coalesces duplicate Apply',async()=>{
 const {s,c}=handoffSession();let unsubscribe;
 try{
  await c.pendingAnalysis;const worker=c.analysisClient.worker,revision=s.document.revision;let observed;
  unsubscribe=s.subscribe(({reason})=>{if(reason==='execute')observed={thread:worker.threadId,worker:c.analysisClient.worker};});
  const first=c.applyConversion();assert.equal(c.applyConversion(),first);assert.equal(c.analysisClient.worker,null);assert.equal(s.document.revision,revision);
  assert.equal((await first).ok,true);assert.deepEqual(observed,{thread:-1,worker:null});assert.equal(s.document.entities.length,2);s.undo();assert.equal(s.document.entities.length,4);s.redo();assert.equal(s.document.entities.length,2);
 }finally{unsubscribe?.();c.destroy();}
});
test('G2-05 controller CF Escape during actual asynchronous retirement cannot commit',async()=>{
 const {s,c}=handoffSession();
 try{
  await c.pendingAnalysis;const revision=s.document.revision,worker=c.analysisClient.worker,p=c.applyConversion();assert.equal(c.analysisClient.worker,null);
  c.cancelTool();assert.equal((await p).cancelled,true);assert.equal(s.document.revision,revision);assert.equal(s.document.entities.length,4);assert.equal(worker.threadId,-1);
  c.activate({options:{textMode:'skip'}});await c.pendingAnalysis;assert.notEqual(c.analysisClient.worker,worker);assert.equal((await c.applyConversion()).ok,true);
 }finally{c.destroy();}
});
test('G2-05 controller CF superseding preview cannot be consumed by retired plan',async()=>{
 const {s,c}=handoffSession();
 try{
  await c.pendingAnalysis;const old=c.analysisClient.worker,revision=s.document.revision,p=c.applyConversion(),next=c.analyzePreview();
  assert.notEqual(c.analysisClient.worker,old);assert.equal((await p).cancelled,true);assert.equal(s.document.revision,revision);
  assert.ok(await next);assert.equal((await c.applyConversion()).ok,true);assert.equal(s.document.entities.length,2);
 }finally{c.destroy();}
});
test('G2-05 controller CF document mutation during worker retirement invalidates old plan',async()=>{
 const {s,c}=handoffSession();
 try{
  await c.pendingAnalysis;const p=c.applyConversion();
  s.executeCommand(new AddEntityCommand(new DxfEntity({type:'LINE',geometry:{start:point(20,20),end:point(21,20)}})));
  const revision=s.document.revision;assert.equal((await p).cancelled,true);assert.equal(s.document.revision,revision);assert.equal(s.document.entities.length,5);
  await c.analyzePreview();assert.equal((await c.applyConversion()).ok,true);assert.equal(s.document.entities.length,3);
 }finally{c.destroy();}
});
test('G2-05 controller GF Apply during pending analysis waits then retires before mutation',async()=>{
 const {s,c}=handoffSession();let unsubscribe;
 try{
  const worker=c.analysisClient.worker;let observed;
  unsubscribe=s.subscribe(({reason})=>{if(reason==='execute')observed={thread:worker.threadId,worker:c.analysisClient.worker};});
  const p=c.applyConversion();assert.equal(c.applyConversion(),p);assert.equal((await p).ok,true);
  assert.deepEqual(observed,{thread:-1,worker:null});assert.equal(s.document.entities.length,2);
 }finally{unsubscribe?.();c.destroy();}
});

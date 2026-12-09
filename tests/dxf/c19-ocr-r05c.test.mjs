import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Worker} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {analyzeOcrConversion,DEFAULT_OCR_OPTIONS} from '../../core/geometry/ocr-reconstruct/index.js';
import {OverlapSpatialIndex,segmentBounds} from '../../core/geometry/ocr-reconstruct/overlap-spatial-index.js';
import {collectNativeInboundHandles} from '../../formats/dxf/model/native-reference-index.js';
import {captureOcrRecords} from '../../runtime/cad/ocr-analysis-protocol.js';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';
import {createCadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {DxfDocumentWriter} from '../../formats/dxf/writer/dxf-document-writer.js';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {ConvertOcrToNativeCommand} from '../../core/commands/cad/index.js';
import {executeCadMacroCommand} from '../../macro/macro-cad-bridge.js';
const factory=()=>new Worker(new URL('../fixtures/ocr-analysis-node-worker.mjs',import.meta.url),{type:'module'});
const opts={...DEFAULT_OCR_OPTIONS,textMode:'skip'};
const source=fs.readFileSync(new URL('../fixtures/dxf/ocr-inbound-reference-fixture.dxf',import.meta.url));
const session=()=>{const s=createCadDocumentSession();s.loadDxf(source,'references.dxf');return s;};
const line=(id,a,b)=>({id,type:'LINE',layerId:'0',geometry:{start:{x:a[0],y:a[1],z:0},end:{x:b[0],y:b[1],z:0}}});
const byX=(doc,x)=>doc.entities.filter(e=>e.type==='LINE'&&e.geometry.start.x===x);
const tags=e=>e.source.rawTags.map(t=>[t.code,t.value]);
const nativeRecord=e=>JSON.stringify({id:e.id,handle:e.handle,layer:e.layerId,geometry:e.geometry,raw:tags(e),state:e.state});
function familyTargets(doc){
 const group=doc.objects.find(o=>o.type==='GROUP');const g=group.rawTags.filter(t=>t.code===340).map(t=>t.value.trim());
 const hatch=doc.entities.find(e=>e.type==='HATCH');const refs=hatch.source.rawTags.filter(t=>t.code===330).map(t=>t.value.trim()).filter(h=>doc.entities.some(e=>e.handle===h));
 const xdata=doc.entities.find(e=>e.type==='CIRCLE').source.rawTags.filter(t=>t.code===1005).map(t=>t.value.trim());
 assert.equal(g.length,1);assert.equal(refs.length,4);assert.equal(xdata.length,1);return {group:g,hatch:refs,xdata};
}
for(const family of ['group','hatch','xdata'])test('R05C CF native '+family+' inbound handle retained outside selected scope',async()=>{
 const s=session(),doc=s.document,handles=familyTargets(doc)[family];const protectedRows=doc.entities.filter(e=>handles.includes(e.handle));
 const unrelated=doc.entities.filter(e=>e.type==='LINE'&&e.geometry.start.x>=80);const target=[...protectedRows,...unrelated];
 const before=protectedRows.map(nativeRecord);const worker=new OcrAnalysisClient(factory);
 try{const records=captureOcrRecords(target,doc);assert.equal(records.filter(e=>e.ocrReferencedSource).length,handles.length);
 const {plan}=await worker.run({records,options:opts});assert.equal(plan.stats.retainedReferencedCount,handles.length);assert.equal(plan.sourceEntityIds.length,2);assert.ok(protectedRows.every(e=>!plan.sourceEntityIds.includes(e.id)));
 for(const mode of ['replace','archive-layer']){
  s.executeCommand(new ConvertOcrToNativeCommand({sourceEntityIds:plan.sourceEntityIds,createdSpecs:plan.createdSpecs,replaceMode:mode}));
  assert.deepEqual(protectedRows.map(nativeRecord),before);const reopened=DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(doc));
  assert.ok(handles.every(h=>reopened.entities.some(e=>e.handle===h&&e.layerId==='0')));assert.deepEqual(familyTargets(reopened)[family],handles);
  s.undo();assert.deepEqual(protectedRows.map(nativeRecord),before);s.redo();assert.deepEqual(protectedRows.map(nativeRecord),before);s.undo();
 }
 }finally{worker.dispose();}
});
test('R05C CF stale direct command preserves entire referenced replacement and continues unrelated geometry',()=>{
 const s=session(),doc=s.document,targets=familyTargets(doc),protectedHandle=targets.xdata[0];const group=byX(doc,40),unrelated=doc.entities.filter(e=>e.type==='LINE'&&e.geometry.start.x>=80);
 // Intentional stale plan: incomplete scope lacks the XDATA referring entity.
 const stale=analyzeOcrConversion([...group,...unrelated],opts);assert.equal(stale.createdSpecs.length,2);
 const before=group.map(nativeRecord);const cmd=new ConvertOcrToNativeCommand({sourceEntityIds:stale.sourceEntityIds,createdSpecs:stale.createdSpecs});s.executeCommand(cmd);
 assert.equal(cmd.createdEntities.length,1);assert.equal(cmd.appliedSourceIds.length,2);assert.equal(cmd.retainedReferencedIds.length,1);assert.deepEqual(group.map(nativeRecord),before);
 assert.ok(doc.entities.some(e=>e.handle===protectedHandle));s.undo();assert.deepEqual(group.map(nativeRecord),before);
});
test('R05C GF direct document and selected macro use the same inbound reference protection',()=>{
 const s=session(),doc=s.document,targets=familyTargets(doc),all=Object.values(targets).flat();const handles=collectNativeInboundHandles(doc);assert.ok(all.every(h=>handles.has(h)));
 const direct=analyzeOcrConversion(doc,opts);assert.equal(direct.stats.retainedReferencedCount,6);assert.ok(direct.sourceEntityIds.every(id=>!all.includes(doc.getEntity(id).handle)));
 const selected=[...byX(doc,0),...doc.entities.filter(e=>e.type==='LINE'&&e.geometry.start.x>=80)];s.selectionManager.select(selected.map(e=>e.id));
 const r=executeCadMacroCommand('OCR_CONVERT',['SCOPE=SEL','TEXT=skip','GAP=.05','FIT=.08'],{cadSession:s});assert.equal(r.stats.retainedReferencedCount,1);assert.equal(r.cadEntities.length,1);assert.ok(doc.entities.some(e=>e.handle===targets.group[0]));
});
test('R05C GF actual worker six dense nonidentical workloads, no lost spokes or false crossing joins',async()=>{
 const worker=new OcrAnalysisClient(factory);
 try{for(const kind of ['star','crossing'])for(const n of [1000,16000,100000]){
  const rows=Array.from({length:n},(_,i)=>{const a=kind==='star'?2*Math.PI*i/n:Math.PI*(i+.1)/n;const x=10000*Math.cos(a),y=10000*Math.sin(a);return line('l'+i,kind==='star'?[0,0]:[-x,-y],[x,y]);});
  const t=performance.now(),{plan}=await worker.run({records:captureOcrRecords(rows),options:opts}),ms=performance.now()-t;
  assert.equal(plan.stats.outputEntityCount,n);assert.equal(plan.sourceEntityIds.length,0);assert.ok(plan.stats.overlapCandidates<=(kind==='star'?n:0));
  console.log('OCR_R05C_SCALE',JSON.stringify({kind,n,ms,output:plan.stats.outputEntityCount,overlapCandidates:plan.stats.overlapCandidates,indexVisits:plan.stats.overlapIndexVisits}));
 }}finally{worker.dispose();}
});
test('R05C GF original-axis seam and reverse direction retain actual collinear overlaps',()=>{
 for(const slope of [0,1e-12,-1e-12,.25]){
  const r=analyzeOcrConversion([line('a',[0,0],[10,10*slope]),line('b',[15,15*slope],[5,5*slope])],opts);assert.equal(r.stats.outputEntityCount,1);assert.equal(r.sourceEntityIds.length,2);assert.ok(r.createdSpecs[0].continuousDeviation.ok);
 }
});

test('R05C CF live native HATCH boundary reference introduced after parsing is protected',()=>{
 const s=session(),doc=s.document,unrelated=doc.entities.filter(e=>e.type==='LINE'&&e.geometry.start.x>=80);
 const hatch=doc.entities.find(e=>e.type==='HATCH');assert.ok(hatch.geometry.boundaries.length);
 hatch.geometry.boundaries[0].sourceHandles.push(unrelated[0].handle);hatch.markModified();
 const records=captureOcrRecords(unrelated,doc);assert.equal(records.filter(e=>e.ocrReferencedSource).length,1);
 const r=analyzeOcrConversion(records,opts);assert.equal(r.sourceEntityIds.length,0);assert.equal(r.stats.retainedReferencedCount,1);
});
test('R05C CF independent brute-force original-offset oracle does not lose angularly compatible candidates',()=>{
 for(const origin of [0,1e8]){
  const rows=[];const add=(a,b)=>{const entity=line('l'+rows.length,a,b);rows.push({alive:true,seg:{entity,s:entity.geometry.start,e:entity.geometry.end}});};
  for(let i=0;i<128;i++){const a=(i+.1)*Math.PI/128,c=Math.cos(a),s=Math.sin(a);add([origin-20*c,origin-20*s],[origin+20*c,origin+20*s]);}
  for(const slope of [0,1e-12,-1e-12,.25]){add([origin,origin],[origin+10,origin+10*slope]);add([origin+15,origin+15*slope],[origin+5,origin+5*slope]);}
  const index=new OverlapSpatialIndex(rows),pad=.03;
  for(let i=0;i<rows.length;i++){
   const a=rows[i].seg.entity.geometry,box=segmentBounds(rows[i].seg),dx=a.end.x-a.start.x,dy=a.end.y-a.start.y,L=Math.hypot(dx,dy);const found=new Set(index.query(i,pad));
   for(let j=0;j<rows.length;j++)if(i!==j){const b=rows[j].seg.entity.geometry,q=segmentBounds(rows[j].seg);
    if(box[0]>q[2]+pad||box[2]<q[0]-pad||box[1]>q[3]+pad||box[3]<q[1]-pad)continue;
    const eps=64*Number.EPSILON*Math.max(1,L,Math.abs(a.start.x),Math.abs(a.start.y),Math.abs(b.start.x),Math.abs(b.start.y),Math.abs(b.end.x),Math.abs(b.end.y));
    const off=p=>Math.abs(dx*(p.y-a.start.y)-dy*(p.x-a.start.x))/L;
    if(Math.max(off(b.start),off(b.end))<=Math.min(pad,eps))assert.ok(found.has(j),'necessary collinear candidate omitted');
   }
  }
  assert.ok(index.candidates<rows.length*(rows.length-1)/10);
 }
});

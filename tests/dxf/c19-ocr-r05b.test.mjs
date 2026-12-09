import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {analyzeOcrConversion,DEFAULT_OCR_OPTIONS} from '../../core/geometry/ocr-reconstruct/index.js';
import {snapAndFilterLines} from '../../core/geometry/ocr-reconstruct/dedup-and-snap.js';
import {captureOcrRecords} from '../../runtime/cad/ocr-analysis-protocol.js';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';
import {createCadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {CadOcrConvertController} from '../../js/renderer/cad-ocr-convert-controller.js';
import {DxfEntity} from '../../formats/dxf/model/dxf-entity.js';
import {AddEntityCommand,ConvertOcrToNativeCommand} from '../../core/commands/cad/index.js';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter} from '../../formats/dxf/writer/dxf-document-writer.js';
import {executeCadMacroCommand} from '../../macro/macro-cad-bridge.js';
import {formatToolMacroPreview,buildCadToolViewSpec} from '../../hud/hud-cad-schema.js';
const factory=()=>new Worker(new URL('../fixtures/ocr-analysis-node-worker.mjs',import.meta.url),{type:'module'});
const p=(x,y,z=0)=>({x,y,z});
const l=(id,x,y,X,Y,extra={})=>({id,type:'LINE',layerId:'0',geometry:{start:p(x,y),end:p(X,Y)},...extra});
const opts={...DEFAULT_OCR_OPTIONS,textMode:'skip'};
const selected={...DEFAULT_OCR_OPTIONS,textMode:'ocr-labels',selectedTextSet:true};
const word=()=>[l('L1',0,3,0,0),l('L2',0,0,2,0),l('V1',3,3,4,0),l('V2',4,0,5,3)];
const disconnected=()=>[l('h1',0,0,0,3),l('h2',2,0,2,3),l('h3',0,1.5,2,1.5),l('l1',3,3,3,0),l('l2',3,0,5,0)];
const box=(x,k)=>[l(k+'a',x,0,x+2,0),l(k+'b',x+2,0,x+2,3),l(k+'c',x+2,3,x,3),l(k+'d',x,3,x,0)];
const rot=(e,deg)=>{const a=deg*Math.PI/180,q=v=>p(v.x*Math.cos(a)-v.y*Math.sin(a)+100,v.x*Math.sin(a)+v.y*Math.cos(a)-50,v.z);return {...e,geometry:{start:q(e.geometry.start),end:q(e.geometry.end)}};};
function session(rows){const s=createCadDocumentSession();s.createBlankDocument('r05b.dxf');for(const e of rows)s.executeCommand(new AddEntityCommand(new DxfEntity(e)));return s;}
test('R05B1 CF01 exact duplicates preserve every source ID, weighted snapping and reversed orientation',()=>{
 const rows=[l('a',0,0,1,0),l('b',1,0,0,0),l('c',0,0,1,0),l('d',1.04,0,1.04,1)];
 const {segments}=snapAndFilterLines(rows,opts);assert.equal(segments.length,2);
 const a=segments.find(s=>s.sourceIds.length===3);assert.deepEqual([...a.sourceIds].sort(),['a','b','c']);
 assert.ok(Math.abs(a.e.x-1.01)<1e-12);assert.ok(Math.abs(a.e.y)<1e-12);
 const r=analyzeOcrConversion(rows,opts);assert.equal(new Set(r.sourceEntityIds).size,r.sourceEntityIds.length);assert.ok(r.createdSpecs.every(s=>s.continuousDeviation.ok));
});
test('R05B1 CF02 native owner/style/protected attributes and near-parallel geometry remain distinct',()=>{
 const rows=[l('a',0,0,10,0),l('b',0,0,10,0,{ownerHandle:'A'}),l('c',0,0,10,0,{style:{colorIndex:1}}),l('d',0,.02,10,.021),l('e',0,0,10,0,{attributes:{thickness:1}})];
 const r=analyzeOcrConversion(captureOcrRecords(rows),opts);assert.equal(r.stats.outputEntityCount,5);assert.equal(r.sourceEntityIds.length,0);assert.equal(r.stats.retainedProtectedCount,1);
});
test('R05B1 CF03 coarse conic and extended finite LINE proof not bypassed by exact dedup',()=>{
 const rows=Array.from({length:32},(_,i)=>{const q=j=>p(100*Math.cos(j*Math.PI/16),100*Math.sin(j*Math.PI/16));return {id:'r'+i,type:'LINE',geometry:{start:q(i),end:q(i+1)}};});
 const doubled=rows.flatMap(e=>[e,{...e,id:e.id+'r',geometry:{start:e.geometry.end,end:e.geometry.start}}]);
 const r=analyzeOcrConversion(doubled,opts);assert.equal(r.stats.circles,0);assert.equal(r.stats.ellipses,0);assert.equal(r.sourceEntityIds.length,64);assert.ok(r.createdSpecs[0].continuousDeviation.upperBound<1e-9);
});
test('R05B1 GF01 real worker six sparse/dense workloads at 1k,16k,100k; exact source accounting',async()=>{
 const worker=new OcrAnalysisClient(factory);
 try{for(const kind of ['sparse','dense'])for(const n of [1000,16000,100000]){
  const rows=Array.from({length:n},(_,i)=>kind==='dense'?(i%2?l('l'+i,0,0,1,0):l('l'+i,1,0,0,0)):l('l'+i,i*3,0,i*3+1,0));
  const request={records:captureOcrRecords(rows),options:opts},t=performance.now();const {plan}=await worker.run(request),ms=performance.now()-t;
  assert.equal(plan.stats.outputEntityCount,kind==='dense'?1:n);assert.equal(plan.sourceEntityIds.length,kind==='dense'?n:0);assert.equal(new Set(plan.sourceEntityIds).size,plan.sourceEntityIds.length);
  if(kind==='dense'){assert.equal(plan.stats.dedupSavedCount,n-1);assert.equal(plan.stats.continuousDeviation.maxUpperBound,0);assert.equal(plan.createdSpecs[0].sourceIds.length,n);}
  console.log('OCR_R05B_SCALE',JSON.stringify({kind,n,ms,output:plan.stats.outputEntityCount,sourceIds:plan.sourceEntityIds.length,dedup:plan.stats.dedupSavedCount}));
 }}finally{worker.dispose();}
});
test('R05B1 GF02 non-identical collinear overlaps still merge within finite budget',()=>{
 const rows=Array.from({length:1000},(_,i)=>l('x'+i,i/1000,0,2+i/1000,0));const r=analyzeOcrConversion(rows,opts);
 assert.equal(r.stats.outputEntityCount,1);assert.equal(new Set(r.sourceEntityIds).size,1000);assert.ok(r.createdSpecs[0].continuousDeviation.upperBound<=opts.collinearOffsetTol);
});
test('R05B2 CF01 selected mechanical lookalikes never become text from scores alone',()=>{
 const rows=[...box(0,'a'),...box(3,'b')];const r=analyzeOcrConversion(rows,selected);
 assert.equal(r.textCandidates[0].text,'00');assert.equal(r.sourceEntityIds.length,0);assert.equal(r.stats.retainedTextSourceCount,8);assert.equal(r.stats.textLabels,0);
});
test('R05B2 CF02 selection change, revision change and no-op Apply cannot reuse an old transcription',async()=>{
 const s=session([...word(),...box(20,'a')]),c=new CadOcrConvertController({cadSession:s,workerFactory:factory});
 try{s.selectionManager.select(s.document.entities.slice(0,4).map(e=>e.id));c.activate({scope:'selection',options:{textMode:'ocr-labels'}});await c.pendingAnalysis;
  c.setOption('textTranscription','LV');await c.analyzePreview();assert.equal(c.plan.stats.textLabels,1);
  s.selectionManager.select(s.document.entities.slice(4).map(e=>e.id));c.onSelectionChanged();assert.equal(c.options.textTranscription,'');
  const r=await c.applyConversion();assert.equal(r.noChange,true);assert.equal(s.document.entities.length,8);assert.equal(c.isToolActive(),true);
  c.setOption('textTranscription','00');s.executeCommand(new AddEntityCommand(new DxfEntity(l('new',50,0,51,0))));assert.equal(c.options.textTranscription,'');
  c.cancelTool();assert.equal(c.isToolActive(),false);
 }finally{c.destroy();}
});
test('R05B2 CF03 empty macro selection never expands to drawing and mixed native partitions stay intact',()=>{
 const s=session([...word(),l('a',10,0,11,0),l('b',10,0,11,0)]);const before=s.document.entities.length;
 const r=executeCadMacroCommand('OCR_CONVERT',['SCOPE=SEL','TEXT=skip'],{cadSession:s});assert.equal(r.cadEntities.length,0);assert.equal(s.document.entities.length,before);
 const mixed=word();mixed[0].ownerHandle='B';const p=analyzeOcrConversion(mixed,{...selected,textTranscription:'LV'});assert.equal(p.sourceEntityIds.length,0);
});
test('R05B2 GF01 actual rotated LV and disconnected HL suggestions, user transcription and native direction roundtrip',()=>{
 for(const [rows,label] of [[word(),'LV'],[disconnected(),'HL']])for(const angle of [0,30,90]){
  const transformed=rows.map(e=>rot(e,angle)),s=session(transformed);const original=s.document.entities.map(e=>({id:e.id,geometry:e.geometry}));
  const r=analyzeOcrConversion(s.document.entities,{...selected,textRotationDeg:angle});assert.equal(r.textCandidates[0].text,label);assert.equal(r.sourceEntityIds.length,0);
  const plan=analyzeOcrConversion(s.document.entities,{...selected,textRotationDeg:angle,textTranscription:label});assert.equal(plan.stats.textLabels,1);assert.equal(plan.createdSpecs[0].semanticBasis,'user-transcription');
  s.executeCommand(new ConvertOcrToNativeCommand({sourceEntityIds:plan.sourceEntityIds,createdSpecs:plan.createdSpecs}));
  const reopened=DxfDocumentParser.parse(DxfDocumentWriter.write(s.document)).entities[0];assert.equal(reopened.type,'MTEXT');assert.equal(reopened.attributes.text,label);
  const d=reopened.geometry.directionVector;assert.ok(Math.abs(d.x-Math.cos(angle*Math.PI/180))<1e-6);assert.ok(Math.abs(d.y-Math.sin(angle*Math.PI/180))<1e-6);
  s.undo();assert.deepEqual(s.document.entities.map(e=>({id:e.id,geometry:e.geometry})),original);s.redo();assert.equal(s.document.entities[0].type,'MTEXT');
 }
});
test('R05B2 GF02 HUD macro preview reproduces selected user transcription and rotation',()=>{
 const s=session(word().map(e=>rot(e,30)));s.selectionManager.select(s.document.entities.map(e=>e.id));
 const snap={family:'convert',tool:'OCR_CONVERT',inputs:{scope:'Sel',textMode:'ocr-labels',textTranscription:'LV 01',textRotationDeg:30,toleranceMode:'local',shapeFilter:'ALL'},ocrStats:{continuousDeviation:{maxUpperBound:.04,verifiedCount:2},retainedProtectedCount:1},ocrSuggestion:'LV'};
 const spec=buildCadToolViewSpec(snap);assert.ok(spec.info.includes('Bound / verified'));assert.ok(spec.info.includes('LV'));
 const command=formatToolMacroPreview(snap);assert.ok(command.includes('SCOPE=SEL'));assert.ok(command.includes('TRANSCRIPT=LV%2001'));
 const r=executeCadMacroCommand('OCR_CONVERT',command.split(' ').slice(1),{cadSession:s});assert.equal(r.cadEntities.length,1);assert.equal(r.cadEntities[0].attributes.text,'LV 01');assert.ok(Math.abs(r.cadEntities[0].geometry.directionVector.y-.5)<1e-10);
});

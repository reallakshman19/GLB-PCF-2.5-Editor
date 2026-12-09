import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {createCadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {CadOcrConvertController} from '../../js/renderer/cad-ocr-convert-controller.js';
import {CadLayerManager} from '../../js/ui/cad/cad-layer-manager.js';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter} from '../../formats/dxf/writer/dxf-document-writer.js';
import {executeCadMacroCommand} from '../../macro/macro-cad-bridge.js';
import {analyzeOcrConversion,DEFAULT_OCR_OPTIONS} from '../../core/geometry/ocr-reconstruct/index.js';
import {captureOcrRecords} from '../../runtime/cad/ocr-analysis-protocol.js';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';
import {ConvertOcrToNativeCommand} from '../../core/commands/cad/index.js';
import {buildCadToolViewSpec,formatToolMacroPreview} from '../../hud/hud-cad-schema.js';
import {fmtNum} from '../../formats/dxf/writer/entity-writers/writer-utils.js';

const line=(a,b,layer='0',style={})=>({a,b,layer,style});
const opts={...DEFAULT_OCR_OPTIONS,textMode:'skip',endpointGapTol:.05,circleFitTol:.08,polygonFitTol:.08};
const factory=()=>new Worker(new URL('../fixtures/ocr-analysis-node-worker.mjs',import.meta.url),{type:'module'});
// Actual DXF ASCII records (not a substitute document model). Handles and
// layer definitions are owned by the imported file and parsed by production.
function source(rows,{version='AC1024',layers={},groupIndex=null}={}){
 const all=new Set(['0',...Object.keys(layers),...rows.map(r=>r.layer)]);const modern=Number(version.slice(2))>=1012;
 const tags=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,version,9,'$HANDSEED',5,'FFFF',0,'ENDSEC',0,'SECTION',2,'TABLES',0,'TABLE',2,'LTYPE',70,1,0,'LTYPE',5,'1',2,'CONTINUOUS',70,0,3,'Solid line',72,65,73,0,40,0,0,'ENDTAB',0,'TABLE',2,'LAYER',70,all.size];
 [...all].forEach((n,i)=>{const f=layers[n]||{};tags.push(0,'LAYER',5,(10+i).toString(16).toUpperCase(),...(modern?[100,'AcDbSymbolTableRecord',100,'AcDbLayerTableRecord']:[]),2,n,70,(f.frozen?1:0)|(f.locked?4:0),62,f.off?-7:7,6,'CONTINUOUS');});
 tags.push(0,'ENDTAB',0,'ENDSEC',0,'SECTION',2,'ENTITIES');
 rows.forEach((r,i)=>tags.push(0,'LINE',5,(256+i).toString(16).toUpperCase(),...(modern?[100,'AcDbEntity']:[]),8,r.layer,...(r.style.color?[62,r.style.color]:[]),...(modern?[100,'AcDbLine']:[]),10,r.a[0],20,r.a[1],30,r.a[2]??0,11,r.b[0],21,r.b[1],31,r.b[2]??0));
 tags.push(0,'ENDSEC');if(groupIndex!==null)tags.push(0,'SECTION',2,'OBJECTS',0,'GROUP',5,'D00',100,'AcDbGroup',300,'Native branch',70,0,71,1,340,(256+groupIndex).toString(16).toUpperCase(),0,'ENDSEC');
 tags.push(0,'EOF','');return tags.join('\n');
}
function session(rows,config={}){const s=createCadDocumentSession();s.loadDxf(source(rows,config),'r05e.dxf');assert.equal(s.document.entities.length,rows.length);return s;}
const macro=(s,args=[])=>executeCadMacroCommand('OCR_CONVERT',['TEXT=skip','GAP=.05','FIT=.08',...args],{cadSession:s});
const saved=s=>DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(s.document));
const signature=d=>d.entities.map(e=>JSON.stringify([e.id,e.handle,e.type,e.layerId,e.geometry,e.attributes,e.source.seqendHandle,e.state]));
function rays(d,x,y,z=0){
 const set=new Set();const add=(a,b)=>{if(a.x!==x||a.y!==y||(a.z??0)!==z)return;const v=[b.x-x,b.y-y,(b.z??0)-z],l=Math.hypot(...v);if(l)set.add(v.map(t=>Math.round(t/l*1e9)).join(','));};
 for(const e of d.entities){if(e.type==='LINE'){const {start:a,end:b}=e.geometry;add(a,b);add(b,a);}else if(['LWPOLYLINE','POLYLINE'].includes(e.type)){const vs=e.geometry.vertices.map(v=>({...v,z:e.geometry.elevation??v.z??0}));for(let i=0;i<(e.geometry.closed?vs.length:vs.length-1);i++){add(vs[i],vs[(i+1)%vs.length]);add(vs[(i+1)%vs.length],vs[i]);}}}
 return set;
}
const branch=(layer='0',z=0)=>[line([0,0],[10,0]),line([10,0],[20,0]),line([10,0,z],[10,10,z],layer)];
for(const kind of ['same','cross-layer','cross-style','unselected','locked','frozen','referenced','different-z'])test('R05E1 CF native document context '+kind,async()=>{
 const rows=branch(['cross-layer','locked','frozen'].includes(kind)?'BRANCH':'0',kind==='different-z'?10:0);if(kind==='cross-style')rows[2].style={color:3};
 const s=session(rows,{layers:kind==='locked'?{BRANCH:{locked:true}}:kind==='frozen'?{BRANCH:{frozen:true}}:{},groupIndex:kind==='referenced'?2:null});
 if(kind==='unselected')s.selectionManager.select(s.document.entities.slice(0,2).map(e=>e.id));
 const expected=rays(s.document,10,0);assert.equal(expected.size,kind==='different-z'?2:3);
 const before=signature(s.document),r=macro(s,kind==='unselected'?['SCOPE=SEL']:[]),out=saved(s);
 if(kind==='different-z'){assert.equal(out.entities.length,2);assert.equal(r.cadEntities.length,1);assert.ok(out.entities.some(e=>e.geometry.start?.z===10));}
 else{assert.deepEqual(rays(out,10,0),expected);assert.equal(out.entities.length,3);assert.deepEqual(signature(s.document),before);}
});
test('R05E1 CF real worker snapshot includes unselected native branch and preserves exact incidence',async()=>{
 const s=session(branch()),worker=new OcrAnalysisClient(factory);try{
 const {plan}=await worker.run({records:captureOcrRecords(s.document.entities.slice(0,2),s.document),options:opts});assert.equal(plan.createdSpecs.length,0);
 }finally{worker.dispose();}
});
test('R05E1 CF stale direct proposal cannot erase outside-scope junction; independent run proceeds',()=>{
 const s=session([...branch(),line([0,30],[10,30]),line([10,30],[20,30])]);const e=s.document.entities;
 const r=analyzeOcrConversion([e[0],e[1],e[3],e[4]],opts);assert.equal(r.createdSpecs.length,2);
 const cmd=new ConvertOcrToNativeCommand({sourceEntityIds:r.sourceEntityIds,createdSpecs:r.createdSpecs});s.executeCommand(cmd);assert.equal(cmd.createdEntities.length,1);assert.equal(cmd.retainedBoundaryCount,2);assert.equal(rays(saved(s),10,0).size,3);
});
const ring=(z=0)=>Array.from({length:32},(_,i)=>{const q=j=>[100*Math.cos((j%32)*Math.PI/16),100*Math.sin((j%32)*Math.PI/16),z];return line(q(i),q(i+1));});
for(const [version,z] of [['AC1009',0],['AC1009',7],['AC1015',7],['AC1024',0]])test('R05E1 CF version-safe normal native save and compound history '+version+' z='+z,()=>{
 const s=session(ring(z),{version}),before=signature(s.document);const r=macro(s),d=s.document;
 assert.equal(r.cadEntities.length,1);const e=d.entities[0],type=version==='AC1009'?'POLYLINE':'LWPOLYLINE';assert.equal(e.type,type);const after=signature(d);
 if(type==='POLYLINE'){assert.equal(e.attributes.subEntities.length,32);assert.equal(new Set(e.attributes.subEntities.map(c=>c.handle)).size,32);assert.ok(d.handles.has(e.source.seqendHandle));assert.ok(e.attributes.subEntities.every(c=>c.ownerHandle===e.handle));}
 const out=saved(s);assert.equal(out.source.acadVersion,version);assert.equal(out.entities.length,1);assert.equal(out.entities[0].type,type);assert.equal(out.entities[0].geometry.elevation,z);assert.equal(out.entities[0].geometry.vertices.length,32);
 s.undo();assert.deepEqual(signature(d),before);s.redo();assert.deepEqual(signature(d),after);assert.equal(saved(s).entities[0].type,type);
});
for(const kind of ['absent','hidden','visible'])test('R05E1 CF archive destination '+kind+' preserves user layer and exact history',()=>{
 const rows=[line([0,0],[10,0]),line([10,0],[20,0])];if(kind!=='absent')rows.push(line([100,0],[110,0],'_OCR_RAW'));
 const s=session(rows,{layers:kind==='hidden'?{_OCR_RAW:{off:true,frozen:true}}:{}}),d=s.document,prior=d.getLayer('_OCR_RAW'),before=signature(d);
 const priorState=prior&&[prior.off,prior.frozen,prior.locked];const r=macro(s,['MODE=archive-layer']);const name=kind==='absent'?'_OCR_RAW':'_OCR_RAW_1';assert.equal(r.cadEntities.length,1);assert.match(r.message,new RegExp('Archive: '+name));
 const archive=d.getLayer(name);assert.ok(archive.off&&archive.frozen&&archive.locked);if(prior)assert.deepEqual([prior.off,prior.frozen,prior.locked],priorState);
 const out=saved(s);assert.equal(out.entities.filter(e=>!out.getLayer(e.layerId)?.off&&!out.getLayer(e.layerId)?.frozen).length,kind==='visible'?2:1);
 assert.equal(out.entities.filter(e=>e.layerId===name).length,2);if(prior)assert.equal(out.entities.filter(e=>e.layerId==='_OCR_RAW').length,1);
 const after=signature(d);s.undo();assert.deepEqual(signature(d),before);assert.equal(d.getLayer(name),null);s.redo();assert.deepEqual(signature(d),after);assert.ok(saved(s).getLayer(name).locked);s.undo();assert.deepEqual(signature(d),before);assert.equal(d.getLayer(name),null);s.redo();assert.deepEqual(signature(d),after);
 const reopened=createCadDocumentSession();reopened.loadDxf(DxfDocumentWriter.writeBytes(d),'archive.dxf');assert.equal(macro(reopened,['MODE=archive-layer']).cadEntities.length,0);assert.equal(reopened.document.entities.length,out.entities.length);
});
for(const kind of ['locked','frozen'])test('R05E1 CF actual layer manager invalidates active '+kind+' preview and converts other run',async()=>{
 const s=session([line([0,0],[10,0],'RUN'),line([10,0],[20,0],'RUN'),line([0,20],[10,20]),line([10,20],[20,20])]),c=new CadOcrConvertController({cadSession:s,workerFactory:factory}),lm=new CadLayerManager({cadSession:s});
 try{c.activate({scope:'all',options:opts});await c.pendingAnalysis;assert.equal(c.plan.createdSpecs.length,2);
 if(kind==='locked')lm.setLayerLocked('RUN',true);else lm.setLayerFrozen('RUN',true);assert.equal(c.plan,null);
 const r=await c.applyConversion();assert.equal(r.ok,true);assert.equal(r.createdEntities.length,1);assert.equal(s.document.entities.filter(e=>e.layerId==='RUN').length,2);assert.equal(saved(s).entities.length,3);
 }finally{c.destroy();}
});
test('R05E1 GF direct document layer setter invalidates cached eligibility on Apply',async()=>{
 const s=session([line([0,0],[10,0],'RUN'),line([10,0],[20,0],'RUN'),line([0,20],[10,20]),line([10,20],[20,20])]),c=new CadOcrConvertController({cadSession:s,workerFactory:null});try{c.activate({scope:'all',options:opts});assert.equal(c.plan.createdSpecs.length,2);s.document.setLayerLocked('RUN',true);const r=await c.applyConversion();assert.equal(r.createdEntities.length,1);}finally{c.destroy();}
});
test('R05E1 CF exact writer roundtrip preserves authored endpoint and small finite values',()=>{
 const x=20.1234567891234,s=session([line([0,0],[10,0]),line([10,0],[x,0]),line([x,0],[40,0]),line([x,0],[x,10])]);const old=rays(s.document,x,0);assert.equal(old.size,3);assert.equal(macro(s).cadEntities.length,1);assert.deepEqual(rays(saved(s),x,0),old);
 for(const v of [x,-x,1e-13,-1e-40,1e17,Number.MIN_VALUE,1.0000000000000002])assert.equal(Number(fmtNum(v)),v);
});
const word=[line([0,3],[0,0]),line([0,0],[2,0]),line([3,3],[4,0]),line([4,0],[5,3])];
for(const [version,transcript] of [['AC1024','LV'],['AC1024',null],['AC1009','LV']])test('R05E1 CF selected transcription scope '+version+' '+transcript,()=>{
 const s=session([...word,line([0,-10],[100,-10])],{version});const ids=s.document.entities.map(e=>e.id);s.selectionManager.select(ids);
 const args=['SCOPE=SEL','TEXT=ocr-labels',...(transcript?['TRANSCRIPT='+transcript]:[])];
 const r=executeCadMacroCommand('OCR_CONVERT',args,{cadSession:s});const out=saved(s);const shouldConvert=version==='AC1024'&&!!transcript;assert.equal(out.entities.length,shouldConvert?2:5);assert.ok(out.entities.some(e=>e.type==='LINE'&&e.geometry.end.x===100));
 if(shouldConvert){assert.equal(r.stats.retainedTextSourceCount,1);assert.equal(out.entities.find(e=>e.type==='MTEXT').attributes.text,'LV');}else assert.equal(r.cadEntities.length,0);
});
test('R05E1 GF archive destination is editable and HUD macro uses the same resource allocation',()=>{
 const s=session([line([0,0],[10,0]),line([10,0],[20,0]),line([100,0],[110,0],'CUSTOM BACKUP')]);const snap={family:'convert',tool:'OCR_CONVERT',inputs:{replaceMode:'Archive',archiveLayerName:'CUSTOM BACKUP',scope:'All',textMode:'skip'},ocrArchiveDestination:'CUSTOM BACKUP_1',ocrStats:{retainedBoundarySourceCount:2}};
 const ui=buildCadToolViewSpec(snap);assert.ok(ui.info.includes('CUSTOM BACKUP_1'));const cmd=formatToolMacroPreview(snap);assert.ok(cmd.includes('ARCHIVENAME=CUSTOM%20BACKUP'));const r=executeCadMacroCommand('OCR_CONVERT',cmd.split(' ').slice(1),{cadSession:s});assert.equal(r.cadEntities.length,1);assert.ok(saved(s).getLayer('CUSTOM BACKUP_1').off);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {createCadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {ConvertOcrToNativeCommand,MoveEntitiesCommand,DeleteEntitiesCommand} from '../../core/commands/cad/index.js';
import {analyzeOcrConversion,DEFAULT_OCR_OPTIONS} from '../../core/geometry/ocr-reconstruct/index.js';
import {DxfDocumentWriter} from '../../formats/dxf/writer/dxf-document-writer.js';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';
import {captureOcrRecords} from '../../runtime/cad/ocr-analysis-protocol.js';
import {CadOcrConvertController} from '../../js/renderer/cad-ocr-convert-controller.js';
const opts={...DEFAULT_OCR_OPTIONS,textMode:'skip',endpointGapTol:.05};
const sig=d=>JSON.stringify(d.entities.map(e=>[e.id,e.handle,e.type,e.layerId,e.space,e.layoutId,e.ownerHandle,e.style,e.geometry,e.attributes,e.state,e.source.rawTags.map(t=>[t.code,t.value])]));
function source(rows){const tags=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1024',9,'$HANDSEED',5,'FFFFFF',0,'ENDSEC',0,'SECTION',2,'TABLES',0,'TABLE',2,'LTYPE',5,'F0',70,1,0,'LTYPE',5,'1',2,'CONTINUOUS',70,0,3,'Solid line',72,65,73,0,40,0,0,'ENDTAB',0,'TABLE',2,'LAYER',5,'F1',70,1,0,'LAYER',5,'10',100,'AcDbSymbolTableRecord',100,'AcDbLayerTableRecord',2,'0',70,0,62,7,6,'CONTINUOUS',0,'ENDTAB',0,'ENDSEC',0,'SECTION',2,'ENTITIES'];for(let i=0;i<rows.length;i++){const [a,b]=rows[i];tags.push(0,'LINE',5,(256+i).toString(16).toUpperCase(),100,'AcDbEntity',8,'0',100,'AcDbLine',10,a[0],20,a[1],30,a[2]||0,11,b[0],21,b[1],31,b[2]||0);}tags.push(0,'ENDSEC',0,'EOF','');return tags.join('\n');}
function rows(n){return Array.from({length:n},(_,i)=>[[10*(i%2),Math.floor(i/2)*4,0],[10*(i%2+1),Math.floor(i/2)*4,0]]);}

function session(n=4){const s=createCadDocumentSession();s.loadDxf(source(rows(n)),'g.dxf');return s;}
const reopen=d=>DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(d));
const cmdFor=(p,extra={})=>new ConvertOcrToNativeCommand({sourceEntityIds:p.sourceEntityIds,createdSpecs:p.createdSpecs,...extra});
const factory=()=>new Worker(new URL('../fixtures/ocr-analysis-node-worker.mjs',import.meta.url),{type:'module'});
for(const mode of ['replace','archive-layer']){
 test('R05G CF stale MOVE '+mode+' preserves affected group and processes independent run',()=>{
  const s=session(),d=s.document,p=analyzeOcrConversion(d,opts);const ids=d.entities.slice(0,2).map(e=>e.id);
  s.executeCommand(new MoveEntitiesCommand([ids[0]],0,10,0));const before=sig(d);const cmd=cmdFor(p,{replaceMode:mode});const r=s.executeCommand(cmd);
  assert.equal(cmd.retainedStaleCount,2);assert.equal(cmd.createdEntities.length,1);assert.ok(r.changeSet.diagnostics.some(x=>x.code==='OCR_SOURCE_CHANGED_RETAINED'));assert.ok(d.getEntity(ids[0]).geometry.start.y===10);assert.ok(d.getEntity(ids[1]));
  assert.equal(reopen(d).entities.length,mode==='replace'?3:5);const after=sig(d);s.undo();assert.equal(sig(d),before);s.redo();assert.equal(sig(d),after);
 });
 test('R05G CF duplicate group '+mode+' retains both claimants and independent run proceeds',()=>{
  const s=session(),d=s.document,p=analyzeOcrConversion(d,opts),before=sig(d);const cmd=cmdFor(p,{replaceMode:mode,createdSpecs:[...p.createdSpecs,p.createdSpecs[0]]});
  const r=s.executeCommand(cmd);assert.equal(cmd.retainedDuplicateCount,2);assert.equal(cmd.createdEntities.length,1);assert.ok(r.changeSet.diagnostics.some(x=>x.code==='OCR_DUPLICATE_CLAIMS_RETAINED'));assert.equal(reopen(d).entities.length,mode==='replace'?3:5);const after=sig(d);s.undo();assert.equal(sig(d),before);s.redo();assert.equal(sig(d),after);
 });
}
for(const kind of ['missing','style','lock','unsigned','within-tolerance','intra-spec-duplicate'])test('R05G CF '+kind+' affects only its source group',()=>{
 const s=session(),d=s.document,p=analyzeOcrConversion(d,opts),id=p.createdSpecs[0].sourceIds[0],e=d.getEntity(id);
 if(kind==='missing')s.executeCommand(new DeleteEntitiesCommand([id]));
 if(kind==='style'){e.style.colorIndex=3;e.markModified();}
 if(kind==='lock'){// use separate real layer for first group; changed layer is protected
   // The test uses native layer ownership through the existing model.
   const layer=d.getLayer('0');layer.locked=true;const cmd=cmdFor(p);s.executeCommand(cmd);assert.equal(cmd.createdEntities.length,0);assert.equal(cmd.retainedStaleCount,4);return;
 }
 if(kind==='unsigned')delete p.createdSpecs[0].sourceBasis;
 if(kind==='within-tolerance')s.executeCommand(new MoveEntitiesCommand([id],0,.00001,0));
 if(kind==='intra-spec-duplicate'){p.createdSpecs[0].sourceIds.push(id);p.createdSpecs[0].sourceBasis.push(p.createdSpecs[0].sourceBasis[0]);}
 const before=sig(d),cmd=cmdFor(p);s.executeCommand(cmd);assert.equal(cmd.createdEntities.length,1);assert.equal(kind==='intra-spec-duplicate'?cmd.retainedDuplicateCount:cmd.retainedStaleCount,2);assert.equal(cmd.appliedSourceIds.length,2);const after=sig(d);s.undo();assert.equal(sig(d),before);s.redo();assert.equal(sig(d),after);
});
test('R05G GF ordered native history retains interleaved nonselected roots and layer/space indexes',()=>{
 const s=session(12),d=s.document;const before=sig(d),roots=d.entities.slice(),selected=roots.filter((_,i)=>Math.floor(i/2)%2===0),p=analyzeOcrConversion(selected,opts),cmd=cmdFor(p);s.executeCommand(cmd);assert.equal(cmd.createdEntities.length,3);assert.equal(cmd.createdSpecs.length,0,'committed fitting plan released');const after=sig(d);for(let i=0;i<3;i++){s.undo();assert.equal(sig(d),before);assert.deepEqual(d.entities,roots);assert.deepEqual(d.modelSpace,d.entities);assert.equal(d.layerEntityIndex.get('0').size,12);s.redo();assert.equal(sig(d),after);assert.deepEqual(d.modelSpace,d.entities);assert.equal(d.layerEntityIndex.get('0').size,9);}
});
test('R05G GF compact worker basis survives actual controller apply and exact native history',async()=>{
 const s=session(2600),d=s.document,before=sig(d),c=new CadOcrConvertController({cadSession:s,workerFactory:factory});try{c.activate({scope:'all',options:opts});const p=await c.pendingAnalysis;assert.equal(p.createdSpecs.length,1300);assert.ok(p.createdSpecs.every(x=>x.sourceBasis.length===x.sourceIds.length));const r=await c.applyConversion();assert.equal(r.createdEntities.length,1300);const after=sig(d);assert.equal(reopen(d).entities.length,1300);s.undo();assert.equal(sig(d),before);s.redo();assert.equal(sig(d),after);}finally{c.destroy();}
});

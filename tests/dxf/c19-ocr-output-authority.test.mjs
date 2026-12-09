import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter} from '../../formats/dxf/writer/dxf-document-writer.js';
import {CommandHistory} from '../../core/commands/cad/command-history.js';
import {ConvertOcrToNativeCommand} from '../../core/commands/cad/edit-commands/convert-ocr-native-command.js';
import {analyzeOcrConversion} from '../../core/geometry/ocr-reconstruct/index.js';
import {verifyFiniteReplacement} from '../../core/geometry/ocr-reconstruct/finite-deviation.js';
import {captureOcrRecords,runOcrRequest} from '../../runtime/cad/ocr-analysis-protocol.js';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';

const options={textMode:'skip',endpointGapTol:.05,toleranceMode:'fixed'};
const signature=d=>JSON.stringify(d.entities.map(e=>[e.id,e.handle,e.ownerHandle,e.layerId,e.type,e.space,e.geometry,e.attributes,e.style,e.state,e.source.rawTags.map(t=>[t.code,t.value])]));
function fixture(n=6){
 const tags=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1024',9,'$HANDSEED',5,'FFFFFF',0,'ENDSEC',0,'SECTION',2,'TABLES',0,'TABLE',2,'LTYPE',5,'F0',70,1,0,'LTYPE',5,'1',2,'CONTINUOUS',70,0,3,'Solid line',72,65,73,0,40,0,0,'ENDTAB',0,'TABLE',2,'LAYER',5,'F1',70,3];
 for(const [i,name] of ['0','A','B'].entries())tags.push(0,'LAYER',5,(16+i).toString(16),100,'AcDbSymbolTableRecord',100,'AcDbLayerTableRecord',2,name,70,0,62,7,6,'CONTINUOUS');
 tags.push(0,'ENDTAB',0,'ENDSEC',0,'SECTION',2,'ENTITIES');
 for(let i=0;i<n;i++){
  const x=10*(Math.floor(i/2)%3),y=20*Math.floor(i/6)+10*(i%2),layer=i%2?'B':'A';
  tags.push(0,'LINE',5,(256+i).toString(16),100,'AcDbEntity',8,layer,100,'AcDbLine',10,x,20,y,30,0,11,x+10,21,y,31,0);
 }
 tags.push(0,'ENDSEC',0,'EOF','');return DxfDocumentParser.parse(tags.join('\n'));
}
function execute(d,p,mode){
 const cmd=new ConvertOcrToNativeCommand({...p,replaceMode:mode}),history=new CommandHistory(),before=signature(d),roots=d.entities.slice();
 const changes=history.execute(cmd,d),after=signature(d),bytes=DxfDocumentWriter.writeBytes(d),reopened=DxfDocumentParser.parse(bytes);
 assert.equal(reopened.entities.length,d.entities.length);assert.equal(reopened.readOnly,false);
 if(changes.hasChanges()){
  history.undo(d);assert.equal(signature(d),before);assert.deepEqual(d.entities,roots);
  history.redo(d);assert.equal(signature(d),after);assert.deepEqual(DxfDocumentWriter.writeBytes(d),bytes);
 }else assert.equal(after,before);
 return {cmd,changes,reopened};
}
for(const mode of ['replace','archive-layer']){
 for(const kind of ['geometry','layer','semantic','detached','proof','forged-source','stale','valid'])test(`OCR proposal authority ${mode} ${kind}`,()=>{
  const d=fixture(),p=analyzeOcrConversion(d,options),s=p.createdSpecs.find(x=>x.layerId==='A'),other=p.createdSpecs.find(x=>x.layerId==='B');
  assert.equal(p.createdSpecs.length,2);const ids=s.sourceIds.slice(),roots=ids.map(id=>d.getEntity(id));
  if(kind==='geometry'){s.geometry={start:{...s.geometry.start,y:1000},end:{...s.geometry.end,y:1000}};assert.equal(verifyFiniteReplacement(s,d.entityIndex,s.fitTolerance).ok,false);}
  if(kind==='layer')s.layerId='B';
  if(kind==='semantic'){s.type='MTEXT';s.category='TEXT';s.geometry={insertionPoint:{x:0,y:0,z:0},directionVector:{x:1,y:0,z:0}};s.attributes={text:'WRONG',height:1,rectWidth:10,attachmentPoint:1,drawingDir:1,styleName:'STANDARD'};s.semanticBasis='user-transcription';}
  if(kind==='detached')p.createdSpecs[p.createdSpecs.indexOf(s)]=structuredClone(s);
  if(kind==='proof'){s.fitTolerance*=1000;s.continuousDeviation={ok:true,upperBound:0,tolerance:s.fitTolerance};}
  if(kind==='forged-source'){const e=roots[0];e.geometry.start.x+=.01;e.markModified();s.sourceBasis[0]=JSON.stringify([[e.geometry.start.x,e.geometry.start.y,e.geometry.start.z??0],[e.geometry.end.x,e.geometry.end.y,e.geometry.end.z??0]]);}
  if(kind==='stale'){roots[0].geometry.start.x+=1e-8;roots[0].markModified();}
  const {cmd,changes,reopened}=execute(d,p,mode);const valid=kind==='valid';
  assert.ok(other.sourceIds.every(id=>cmd.appliedSourceIds.includes(id)));assert.equal(cmd.createdEntities.length,valid?2:1);
  assert.equal(cmd.retainedUnverifiedCount,valid||kind==='stale'?0:3);assert.equal(cmd.retainedStaleCount,kind==='stale'?3:0);
  if(!valid){assert.ok(roots.every(e=>d.getEntity(e.id)===e&&e.layerId==='A'));assert.ok(reopened.entities.filter(e=>e.layerId==='A').length===3);}
  if(!valid&&kind!=='stale')assert.ok(changes.diagnostics.some(x=>x.code==='OCR_OUTPUT_AUTHORITY_RETAINED'));
 });
 test(`OCR proposal authority ${mode} detached complete plan is a warning-only no-op`,()=>{
  const d=fixture(),p=structuredClone(analyzeOcrConversion(d,options)),revision=d.revision;
  const {cmd,changes}=execute(d,p,mode);assert.equal(cmd.retainedUnverifiedCount,6);assert.equal(cmd.createdEntities.length,0);assert.equal(changes.hasChanges(),false);assert.equal(d.revision,revision);assert.equal(d.getLayer('_OCR_RAW'),null);
 });
}

test('OCR proposal authority real compact worker handoff and per-group mutation',async()=>{
 const d=fixture(3300),request={records:captureOcrRecords(d.entities,d),options},client=new OcrAnalysisClient(()=>new Worker(new URL('../fixtures/ocr-analysis-node-worker.mjs',import.meta.url),{type:'module'}));
 try{
  const result=await client.run(request);assert.deepEqual(result,runOcrRequest(request));assert.equal(result.plan.createdSpecs.length,1100);
  const bad=result.plan.createdSpecs[0],badIds=bad.sourceIds.slice();bad.geometry.start={...bad.geometry.start,y:bad.geometry.start.y+1000};
  const {cmd}=execute(d,result.plan,'replace');assert.equal(cmd.createdEntities.length,1099);assert.equal(cmd.retainedUnverifiedCount,3);assert.ok(badIds.every(id=>d.getEntity(id)));
 }finally{client.dispose();}
});

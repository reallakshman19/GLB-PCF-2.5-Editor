import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {DxfDocumentParser as Parser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as Writer} from '../../formats/dxf/writer/dxf-document-writer.js';
import {CommandHistory} from '../../core/commands/cad/command-history.js';
import {ConvertOcrToNativeCommand} from '../../core/commands/cad/edit-commands/convert-ocr-native-command.js';
import {captureOcrRecords,runOcrRequest} from '../../runtime/cad/ocr-analysis-protocol.js';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';
const factory=()=>new Worker(new URL('../fixtures/ocr-analysis-node-worker.mjs',import.meta.url),{type:'module'});
const options={textMode:'skip',endpointGapTol:.05};
function fixture(n=6){
 const tags=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1024',9,'$HANDSEED',5,'FFFFFF',0,'ENDSEC',0,'SECTION',2,'TABLES',0,'TABLE',2,'LTYPE',5,'F0',70,1,0,'LTYPE',5,'1',2,'CONTINUOUS',70,0,3,'Solid line',72,65,73,0,40,0,0,'ENDTAB',0,'TABLE',2,'LAYER',5,'F1',70,1,0,'LAYER',5,'10',100,'AcDbSymbolTableRecord',100,'AcDbLayerTableRecord',2,'0',70,0,62,7,6,'CONTINUOUS',0,'ENDTAB',0,'ENDSEC',0,'SECTION',2,'ENTITIES'];
 for(let i=0;i<n;i++){const x=10*(Math.floor(i/2)%3),y=20*Math.floor(i/6)+10*(i%2);tags.push(0,'LINE',5,(256+i).toString(16),100,'AcDbEntity',8,'0',100,'AcDbLine',10,x,20,y,30,0,11,x+10,21,y,31,0);}
 tags.push(0,'ENDSEC',0,'EOF','');return Parser.parse(tags.join('\n'));
}
const request=d=>({records:captureOcrRecords(d.entities,d),options});
test('G2-05 CF01 idle retirement does not cancel a pending real worker request; supersession still aborts',async()=>{
 const c=new OcrAnalysisClient(factory),d=fixture(3600),r=request(d);
 try{const pending=c.run(r),worker=c.worker;assert.equal(c.retireIdle(),undefined);assert.equal(c.worker,worker);
  const rejected=assert.rejects(pending,{name:'AbortError'}),next=c.run(request(fixture()));await rejected;
  assert.notEqual(c.worker,worker);assert.equal((await next).plan.createdSpecs.length,2);await c.retireIdle();assert.equal(c.worker,null);
 }finally{c.dispose();}
});
test('G2-05 CF02 actual worker exit during preview rejects request and retry creates a fresh worker',async()=>{
 const c=new OcrAnalysisClient(factory),d=fixture(3600);
 try{const pending=c.run(request(d)),worker=c.worker,rejected=assert.rejects(pending,/OCR worker exited/);await worker.terminate();await rejected;
  const retry=await c.run(request(fixture()));assert.equal(retry.plan.createdSpecs.length,2);assert.notEqual(c.worker,worker);await c.retireIdle();
 }finally{c.dispose();}
});
for(const mode of ['replace','archive-layer'])test(`G2-05 CF03 ${mode} stale source and altered proposal remain retained after worker retirement`,async()=>{
 const c=new OcrAnalysisClient(factory),d=fixture(12);
 try{const {plan}=await c.run(request(d));assert.equal(plan.createdSpecs.length,4);const retirement=c.retireIdle();assert.equal(c.worker,null);await retirement;
  const [stale,bad]=plan.createdSpecs,ids=[...stale.sourceIds,...bad.sourceIds];d.getEntity(stale.sourceIds[0]).geometry.start.x+=.001;d.getEntity(stale.sourceIds[0]).markModified();bad.geometry.start.y+=1000;
  const cmd=new ConvertOcrToNativeCommand({...plan,replaceMode:mode}),h=new CommandHistory();h.execute(cmd,d);
  assert.equal(cmd.createdEntities.length,2);assert.equal(cmd.retainedStaleCount,3);assert.equal(cmd.retainedUnverifiedCount,3);assert.ok(ids.every(id=>d.getEntity(id)?.layerId==='0'));
 }finally{c.dispose();}
});
test('G2-05 GF01 repeated previews reuse idle worker; retirement and reactivation recreate it',async()=>{
 const c=new OcrAnalysisClient(factory),r=request(fixture());
 try{const first=await c.run(r),worker=c.worker;assert.deepEqual(await c.run(r),first);assert.equal(c.worker,worker);
  const done=c.retireIdle();assert.equal(c.worker,null);assert.equal(c.pending,null);await done;assert.equal(worker.threadId,-1);assert.deepEqual(await c.run(r),first);assert.notEqual(c.worker,worker);await c.retireIdle();
 }finally{c.dispose();}
});
for(const mode of ['replace','archive-layer'])test(`G2-05 GF02 ${mode} acknowledged compact proposal survives worker exit and exact native history`,async()=>{
 const c=new OcrAnalysisClient(factory),d=fixture(3300),r=request(d);
 try{const first=await c.run(r);assert.deepEqual(first,runOcrRequest(r));assert.equal(first.plan.createdSpecs.length,1100);
  const worker=c.worker,done=c.retireIdle();assert.equal(c.worker,null);await done;assert.equal(worker.threadId,-1);
  const h=new CommandHistory(),before=Writer.writeBytes(d),cmd=new ConvertOcrToNativeCommand({...first.plan,replaceMode:mode});h.execute(cmd,d);assert.equal(cmd.createdEntities.length,1100);assert.equal(cmd.appliedSourceIds.length,3300);const after=Writer.writeBytes(d);assert.equal(Parser.parse(after).readOnly,false);
  h.undo(d);assert.deepEqual(Writer.writeBytes(d),before);h.redo(d);assert.deepEqual(Writer.writeBytes(d),after);
 }finally{c.dispose();}
});

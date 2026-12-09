import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {DxfDocumentParser as Parser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as Writer} from '../../formats/dxf/writer/dxf-document-writer.js';
import {CommandHistory} from '../../core/commands/cad/command-history.js';
import {ConvertOcrToNativeCommand} from '../../core/commands/cad/edit-commands/convert-ocr-native-command.js';
import {analyzeOcrConversion} from '../../core/geometry/ocr-reconstruct/index.js';
import {captureOcrRecords,runOcrRequest,ocrContext,sameOcrContext} from '../../runtime/cad/ocr-analysis-protocol.js';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';
import {resolveEntityStyle} from '../../formats/dxf/render/dxf-style-resolver.js';
const options={textMode:'skip',endpointGapTol:.05};
const sig=d=>JSON.stringify(d.entities.map(e=>[e.id,e.handle,e.layerId,e.space,e.ownerHandle,e.geometry,e.attributes,e.style,e.state,e.source.rawTags.map(t=>[t.code,t.value])]));
function fixture(pattern,explicit='BYLAYER',scale=1,n=3){
 const tags=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1024',9,'$HANDSEED',5,'FFFFFF',9,'$LTSCALE',40,1,0,'ENDSEC',0,'SECTION',2,'TABLES',0,'TABLE',2,'LTYPE',5,'F0',70,3];
 for(const [i,name,elements] of [[1,'CONTINUOUS',[]],[2,'REVIEW_DASH',[1,-1]],[3,'REVIEW_CENTER',[2,-.5,1,-.5]]]){
  tags.push(0,'LTYPE',5,String(i),2,name,70,0,3,name,72,65,73,elements.length,40,elements.reduce((s,v)=>s+Math.abs(v),0));for(const v of elements)tags.push(49,v,74,0);
 }
 tags.push(0,'ENDTAB',0,'TABLE',2,'LAYER',5,'F1',70,3);
 for(const [i,name,type] of [[16,'0','CONTINUOUS'],[17,'A',pattern],[18,'B','CONTINUOUS']])tags.push(0,'LAYER',5,i.toString(16),100,'AcDbSymbolTableRecord',100,'AcDbLayerTableRecord',2,name,70,0,62,7,6,type);
 tags.push(0,'ENDTAB',0,'ENDSEC',0,'SECTION',2,'ENTITIES');
 for(let i=0;i<n*2;i++){
  const a=i%2===0,j=Math.floor(i/2),x=10*(j%3),y=20*Math.floor(j/3)+(a?0:10);
  tags.push(0,'LINE',5,(256+i).toString(16),100,'AcDbEntity',8,a?'A':'B',6,a?explicit:'BYLAYER',48,a?scale:1,100,'AcDbLine',10,x,20,y,30,0,11,x+10,21,y,31,0);
 }
 tags.push(0,'ENDSEC',0,'EOF','');return Parser.parse(tags.join('\n'));
}
function execute(d,p,mode,expected,retained){
 const original=d.entities.filter(e=>e.layerId==='A'),before=sig(d),roots=d.entities.slice(),h=new CommandHistory(),c=new ConvertOcrToNativeCommand({...p,replaceMode:mode});
 const changes=h.execute(c,d);assert.equal(c.createdEntities.length,expected);
 if(retained)assert.ok(original.every(e=>d.getEntity(e.id)===e&&e.layerId==='A'));
 const after=sig(d),bytes=Writer.writeBytes(d),reopened=Parser.parse(bytes);assert.equal(reopened.readOnly,false);assert.equal(reopened.entities.length,d.entities.length);
 h.undo(d);assert.equal(sig(d),before);assert.deepEqual(d.entities,roots);h.redo(d);assert.equal(sig(d),after);assert.deepEqual(Writer.writeBytes(d),bytes);return {c,changes};
}
for(const mode of ['replace','archive-layer']){
 for(const [label,layer,explicit,scale] of [['inherited dash','REVIEW_DASH','BYLAYER',1],['explicit center','CONTINUOUS','REVIEW_CENTER',1],['unresolved custom','CONTINUOUS','UNDEFINED_PATTERN',1],['BYBLOCK','CONTINUOUS','BYBLOCK',1],['scaled dash','REVIEW_DASH','BYLAYER',2]])test(`G2-03 CF ${mode} ${label} retains patterned sources`,()=>{
  const d=fixture(layer,explicit,scale),p=analyzeOcrConversion(d,options);assert.equal(p.stats.retainedAppearanceCount,3);assert.equal(p.createdSpecs.length,1);assert.ok(p.warnings.some(w=>w.includes('native stroke')));
  assert.deepEqual(runOcrRequest({records:captureOcrRecords(d.entities,d),options}).plan,p);execute(d,p,mode,1,true);
 });
 test(`G2-03 CF ${mode} live inherited layer changes after preview`,()=>{
  const d=fixture('CONTINUOUS'),p=analyzeOcrConversion(d,options);assert.equal(p.createdSpecs.length,2);const session={document:d},ctx=ocrContext(session,'all');d.getLayer('A').lineType='REVIEW_DASH';assert.equal(sameOcrContext(ctx,ocrContext(session,'all')),false);
  const {c,changes}=execute(d,p,mode,1,true);assert.equal(c.retainedAppearanceCount,3);assert.ok(changes.diagnostics.some(x=>x.code==='OCR_STROKE_APPEARANCE_RETAINED'));
 });
 test(`G2-03 CF ${mode} detached inherited array cannot override native layer`,()=>{
  const d=fixture('REVIEW_DASH'),p=analyzeOcrConversion(d.entities,options);assert.equal(p.createdSpecs.length,2);const {c}=execute(d,p,mode,1,true);assert.equal(c.retainedAppearanceCount,3);
 });
 test(`G2-03 GF ${mode} continuous and explicit continuous override remain usable`,()=>{
  const d=fixture('REVIEW_DASH','CONTINUOUS'),p=analyzeOcrConversion(d,options);assert.equal(p.stats.retainedAppearanceCount,0);assert.equal(resolveEntityStyle(d.entities[0],d).lineType,'CONTINUOUS');execute(d,p,mode,2,false);
 });
 test(`G2-03 GF ${mode} worker transport retains appearance and valid groups`,async()=>{
  const d=fixture('REVIEW_DASH','BYLAYER',1,1800),request={records:captureOcrRecords(d.entities,d),options};
  const client=new OcrAnalysisClient(()=>new Worker(new URL('../fixtures/ocr-analysis-node-worker.mjs',import.meta.url),{type:'module'}));
  try{const result=await client.run(request);assert.deepEqual(result,runOcrRequest(request));assert.equal(result.plan.stats.retainedAppearanceCount,1800);assert.equal(result.plan.createdSpecs.length,600);execute(d,result.plan,mode,600,true);}finally{client.dispose();}
 });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {Worker} from 'node:worker_threads';
import {createCadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter} from '../../formats/dxf/writer/dxf-document-writer.js';
import {executeCadMacroCommand} from '../../macro/macro-cad-bridge.js';
import {analyzeOcrConversion,DEFAULT_OCR_OPTIONS} from '../../core/geometry/ocr-reconstruct/index.js';
import {captureOcrRecords} from '../../runtime/cad/ocr-analysis-protocol.js';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';
import {ConvertOcrToNativeCommand} from '../../core/commands/cad/index.js';
import {externalEndpointAnchors} from '../../core/geometry/ocr-reconstruct/document-topology-context.js';

const opts={...DEFAULT_OCR_OPTIONS,textMode:'skip',endpointGapTol:.05};
const q=[15,5,0],v=(code,p)=>[code,p[0],code+10,p[1],code+20,p[2]??0];
const normal=(p)=>v(210,p);
const arc=(c=[10,5,0],start=0,end=90,n=[0,0,1])=>[100,'AcDbCircle',...v(10,c),40,5,...normal(n),100,'AcDbArc',50,start,51,end];
const ellipse=(c=[10,5,0],major=[5,0,0],start=0,end=Math.PI/2,n=[0,0,1])=>[100,'AcDbEllipse',...v(10,c),...v(11,major),...normal(n),40,.5,41,start,42,end];
const spline=({cp=[[15,5,0],[15,6,0],[13,8,0],[12,9,0]],knots=[0,0,0,0,1,1,1,1],degree=3,weights=[],flags=0}={})=>[100,'AcDbSpline',70,flags|(weights.length?4:0),71,degree,72,knots.length,73,cp.length,74,0,...knots.flatMap(k=>[40,k]),...weights.flatMap(w=>[41,w]),...cp.flatMap(p=>v(10,p))];
const cases=[
 {name:'arc',type:'ARC',tags:arc(),keep:true},
 {name:'arc-cross-layer',type:'ARC',tags:arc(),layer:'BRANCH',keep:true},
 {name:'arc-unselected',type:'ARC',tags:arc(),selected:true,keep:true},
 {name:'arc-locked',type:'ARC',tags:arc(),layer:'BRANCH',locked:true,keep:true},
 {name:'arc-wrapped-end',type:'ARC',tags:arc([10,5,0],270,0),keep:true},
 // OCS axes for normal (0,1,0) are (-1,0,0),(0,0,1),(0,1,0).
 // At 180 degrees the WCS endpoint is (15,5,3), not the OCS center.
 {name:'arc-tilted-ocs',type:'ARC',tags:arc([-10,3,5],180,270,[0,1,0]),point:[15,5,3],keep:true},
 {name:'arc-reversed-ocs',type:'ARC',tags:arc([-10,5,0],180,270,[0,0,-1]),keep:true},
 {name:'ellipse',type:'ELLIPSE',tags:ellipse(),keep:true},
 {name:'ellipse-tilted-minor-axis',type:'ELLIPSE',tags:ellipse([15,5,2.5],[5,0,0],Math.PI/2,Math.PI,[0,1,0]),keep:true},
 {name:'spline-clamped',type:'SPLINE',tags:spline(),keep:true},
 {name:'spline-clamped-rational',type:'SPLINE',tags:spline({weights:[3,2,1,4]}),keep:true},
 // At the open knot-domain start u=2, the two nonzero basis terms
 // are 1/2 and 1/2. Weighted first controls (12,2),(16,6), weights 1,3
 // produce (15,5), not the first control (12,2).
 {name:'spline-unclamped-rational',type:'SPLINE',tags:spline({cp:[[12,2,0],[16,6,0],[18,9,0],[22,11,0]],knots:[0,1,2,3,4,5,6],degree:2,weights:[1,3,1,2]}),keep:true},
 {name:'spline-unclamped-control-not-endpoint',type:'SPLINE',tags:spline({cp:[[15,5,0],[16,6,0],[18,9,0],[22,11,0]],knots:[0,1,2,3,4,5,6],degree:2,weights:[1,3,1,2]}),keep:false},
 {name:'arc-different-z',type:'ARC',tags:arc([10,5,10]),keep:false},
 {name:'arc-different-tiny-z',type:'ARC',tags:arc([10,5,1e-13]),keep:false},
 {name:'arc-distinct-near-endpoint',type:'ARC',tags:arc([10.000001,5,0]),keep:false},
 {name:'arc-interior-not-endpoint',type:'ARC',tags:arc([10,5,0],270,90),keep:false},
 {name:'ellipse-full',type:'ELLIPSE',tags:ellipse([10,5,0],[5,0,0],0,2*Math.PI),keep:false},
 {name:'circle-no-open-end',type:'CIRCLE',tags:[100,'AcDbCircle',...v(10,[10,5,0]),40,5],keep:false},
 {name:'spline-closed',type:'SPLINE',tags:spline({cp:[[15,5,0],[15,6,0],[13,8,0],[15,5,0]],flags:1}),keep:false},
];
function source(c,{independent=false,curve=true}={}){
 const p=c.point||q,layer=c.layer||'0';
 const tags=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1024',9,'$HANDSEED',5,'FFFF',0,'ENDSEC',0,'SECTION',2,'TABLES',0,'TABLE',2,'LTYPE',5,'F0',70,1,0,'LTYPE',5,'1',2,'CONTINUOUS',70,0,3,'Solid line',72,65,73,0,40,0,0,'ENDTAB',0,'TABLE',2,'LAYER',5,'F1',70,2];
 for(const [i,n] of ['0','BRANCH'].entries())tags.push(0,'LAYER',5,(10+i).toString(16),100,'AcDbSymbolTableRecord',100,'AcDbLayerTableRecord',2,n,70,n==='BRANCH'&&c.locked?4:0,62,7,6,'CONTINUOUS');
 tags.push(0,'ENDTAB',0,'ENDSEC',0,'SECTION',2,'ENTITIES');
 const line=(h,a,b)=>tags.push(0,'LINE',5,h,100,'AcDbEntity',8,'0',100,'AcDbLine',...v(10,a),...v(11,b));
 line('100',[0,p[1],p[2]],p);line('101',p,[30,p[1],p[2]]);
 if(curve)tags.push(0,c.type,5,'102',100,'AcDbEntity',8,layer,...c.tags);
 if(independent){line('103',[0,50,0],[10,50,0]);line('104',[10,50,0],[20,50,0]);}
 tags.push(0,'ENDSEC',0,'EOF','');return tags.join('\n');
}
function session(c,o){const s=createCadDocumentSession();s.loadDxf(source(c,o),c.name+'.dxf');return s;}
const macro=(s,args=[])=>executeCadMacroCommand('OCR_CONVERT',['TEXT=skip','GAP=.05','FIT=.08',...args],{cadSession:s});
const sig=e=>JSON.stringify([e.handle,e.type,e.layerId,e.ownerHandle,e.space,e.layoutId,e.geometry,e.attributes,e.source?.rawTags?.map(t=>[t.code,t.value]),e.state]);
const snapshot=d=>d.entities.map(sig);
function straightIncidence(doc,p){
 let count=0;
 for(const e of doc.entities){if(e.type!=='LINE')continue;for(const a of [e.geometry.start,e.geometry.end])if(a.x===p[0]&&a.y===p[1]&&(a.z??0)===(p[2]??0))count++;}
 return count;
}
const writeEvidence=(c,s,bytes)=>{const dir=process.env.OCR_CURVE_EVIDENCE_DIR;if(!dir)return;fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,c.name+'-input.dxf'),source(c,{independent:true}));fs.writeFileSync(path.join(dir,c.name+'-output.dxf'),bytes);fs.appendFileSync(path.join(dir,'cases.jsonl'),JSON.stringify({name:c.name,type:c.type,keep:c.keep,point:c.point||q})+'\n');};
for(const c of cases)test(`R05E3-C ${c.keep?'CF':'GF'} native ${c.name} endpoint authority`,()=>{
 const s=session(c,{independent:true}),d=s.document,p=c.point||q,before=snapshot(d),native=d.entities.find(e=>e.type===c.type&&e.handle==='102');assert.ok(native);const originalCurve=sig(native);
 if(c.selected)s.selectionManager.select(d.entities.filter(e=>e.type==='LINE').map(e=>e.id));
 assert.equal(straightIncidence(d,p),2);const r=macro(s,c.selected?['SCOPE=SEL']:[]),bytes=DxfDocumentWriter.writeBytes(d),out=DxfDocumentParser.parse(bytes);
 assert.equal(r.cadEntities.length,c.keep?1:2);assert.equal(straightIncidence(out,p),c.keep?2:0);
 assert.equal(out.entities.length,c.keep?4:3);assert.equal(sig(d.getEntity(native.id)),originalCurve);
 const reopened=out.entities.find(e=>e.handle==='102');assert.equal(reopened.type,c.type);assert.deepEqual(reopened.geometry,native.geometry);
 const after=snapshot(d);s.undo();assert.deepEqual(snapshot(d),before);s.redo();assert.deepEqual(snapshot(d),after);
 writeEvidence(c,s,bytes);
});
test('R05E3-C CF real worker keeps unselected curved attachment; independent run proceeds',async()=>{
 const s=session(cases[0],{independent:true}),worker=new OcrAnalysisClient(()=>new Worker(new URL('../fixtures/ocr-analysis-node-worker.mjs',import.meta.url),{type:'module'}));
 try{const {plan}=await worker.run({records:captureOcrRecords(s.document.entities.filter(e=>e.type==='LINE'),s.document),options:opts});assert.equal(plan.createdSpecs.length,1);assert.equal(plan.sourceEntityIds.length,2);assert.ok(plan.createdSpecs[0].geometry.start.y===50);}
 finally{worker.dispose();}
});
test('R05E3-C CF stale direct plan cannot erase newly observed native curve endpoint',()=>{
 const s=session(cases[0],{independent:true}),d=s.document,lines=d.entities.filter(e=>e.type==='LINE');const plan=analyzeOcrConversion(lines,opts);assert.equal(plan.createdSpecs.length,2);
 const cmd=new ConvertOcrToNativeCommand({sourceEntityIds:plan.sourceEntityIds,createdSpecs:plan.createdSpecs});s.executeCommand(cmd);assert.equal(cmd.createdEntities.length,1);assert.equal(cmd.retainedBoundaryCount,2);assert.equal(straightIncidence(DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(d)),q),2);
});
test('R05E3-C GF native scope and invalid spline do not create inferred anchors',()=>{
 const s=session(cases[0]),[a,b,c]=s.document.entities;
 for(const changes of [{space:'paper'},{layoutId:'Layout1'},{ownerHandle:'ABCD'},{state:{deleted:true}}])assert.equal(externalEndpointAnchors([a,b],[a,b,{...c,...changes}]).size,0);
 const invalid={...c,type:'SPLINE',geometry:{degree:3,controlPoints:[{x:15,y:5,z:0}],knots:[0],fitPoints:[{x:15,y:5,z:0}]}};
 assert.equal(externalEndpointAnchors([a,b],[a,b,invalid]).size,0);
 assert.equal(externalEndpointAnchors([a,b],[a,b,c]).size,2);
});

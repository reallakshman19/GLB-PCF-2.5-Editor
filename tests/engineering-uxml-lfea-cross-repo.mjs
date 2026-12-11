// Reproducible actual receiver check. Run against a pinned LFEA checkout,
// not a copy of its implementation or reconstructed benchmark geometry.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {uxmlToCeg,uxmlBlobToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {serializeEngineeringUxmlFile} from '../formats/engineering/export-uxml.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
const receiver=resolve(process.argv[2]),dest=resolve(process.argv[3]);
await mkdir(dest,{recursive:true});
const {convertUxmlToInputXml}=await import(pathToFileURL(join(receiver,'src/core/geometry/adapters/uxml-to-inputxml.js')).href);
const {readUxmlDocument}=await import(pathToFileURL(join(receiver,'src/core/geometry/adapters/uxml-reader.js')).href);
const {uxmlSupportRestraints}=await import(pathToFileURL(join(receiver,'src/core/geometry/adapters/uxml-restraints.js')).href);
const fixtures=[
 ['editor-components-L.uxml','a832ec741a71544a2deb2b045cc73a3556fc65ec'],
 ['editor-components-tee-reducer.uxml','3b85e02486972bb6197fa5e6f16595f3b8c98fd9'],
 ['editor-route-L.uxml','a62a12d04d7fc2a7ce3170d64c8836d87ceaf1ed']
];
const pointError=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const linkKeys=g=>[...new Set((g.topologyLinks||[]).map(l=>JSON.stringify([...l.anchorIds].sort())))].sort();
const counts=r=>Object.fromEntries(['components','supports','elements','bends','rigids','reducers','tees','olets','restraints'].map(k=>[k,r[k]]));
const cases=[];
for(const [name,blob] of fixtures){
 const source=await readFile(join(receiver,'benchmarks/LFEA/UXML',name),'utf8'),row={name,blob,cycles:[],status:'PENDING'},engine=createRouteEngine();
 try{
  assert.equal(createHash('sha1').update('blob '+Buffer.byteLength(source)+'\0').update(source).digest('hex'),blob,'pinned source blob');
  const sourceImport=uxmlToCeg(source,{skipCatalogueEnrichment:true}),sourceGraph=sourceImport.ceg,baseline=convertUxmlToInputXml(source,{fileName:name});row.baseline=counts(baseline.report);
  engine.replaceProject(hydrateEditableUxml(sourceImport,name).project);const pipe=engine.getRoutes().find(r=>r.segments.length);assert.ok(pipe,'editable source pipe');
  const sourceId=pipe.segments[0].uxmlSourceId;row.editedComponent=sourceId;
  engine.execute(createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:pipe.id,segmentId:pipe.segments[0].id,key:'temperature1C',value:123}));
  engine.execute(createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:pipe.id,segmentId:pipe.segments[0].id,key:'pressure1KPa',value:987}));
  const rest=readUxmlDocument(source).components.find(c=>c.type==='SUPPORT'&&c.attributes['SUPPORT-KIND']==='REST');assert.ok(rest,'actual REST-only source support');row.editedSupport=rest.id;
  const hosted=engine.getRoutes().find(r=>r.engineering?.some(e=>e.id===rest.id)),inline=engine.getInlineComponents().find(c=>c.id===rest.id);assert.ok(hosted||inline,'editable actual support');
  engine.execute(createCommand(hosted?CommandTypes.SET_SUPPORT_RESTRAINT:CommandTypes.SET_INLINE_SUPPORT_RESTRAINT,{id:rest.id,...(hosted?{routeId:hosted.id}:{}),index:0,fields:{unilateral:false}}));
  let model=engine.getState().model;for(let i=1;i<=2;i++){
   const file=serializeEngineeringUxmlFile({model}).blob,xml=await file.text(),output=await uxmlBlobToCeg(file,{skipCatalogueEnrichment:true}),graph=output.ceg;
   await writeFile(join(dest,name+'.cycle'+i+'.uxml'),xml);
   const record={cycle:i,components:Object.keys(graph.components).length,anchors:Object.keys(graph.anchors).length,missingAnchors:[],extraAnchors:[],maxPointErrorMm:0,sourceLinks:linkKeys(sourceGraph).length,outputLinks:linkKeys(graph).length};
   for(const [id,a] of Object.entries(sourceGraph.anchors)){const b=graph.anchors[id];if(!b||a.role!==b.role)record.missingAnchors.push(id);else record.maxPointErrorMm=Math.max(record.maxPointErrorMm,pointError(a.point,b.point));}
   record.extraAnchors=Object.keys(graph.anchors).filter(id=>!Object.hasOwn(sourceGraph.anchors,id));
   row.cycles.push(record);
   const receivingSupport=readUxmlDocument(xml).components.find(c=>c.id===rest.id);record.receivingSupport=uxmlSupportRestraints(receivingSupport);assert.deepEqual(record.receivingSupport,['Y'],'actual receiver consumes edited bilateral rest');
   const converted=convertUxmlToInputXml(xml,{fileName:name});record.receiver=counts(converted.report);record.deterministic=converted.content===convertUxmlToInputXml(xml,{fileName:name}).content;
   await writeFile(join(dest,name+'.cycle'+i+'.inputxml'),converted.content);
   const restraintTag=rest.attributes['SUPPORT-NAME']||rest.id;const receivingRows=[...converted.content.matchAll(/<RESTRAINT\b[^>]*>/g)].map(x=>Object.fromEntries([...x[0].matchAll(/([\w_]+)="([^"]*)"/g)].map(v=>[v[1],v[2]]))).filter(a=>a.TAG===restraintTag);record.serializedRestraints=receivingRows.map(a=>({type:a.TYPE,tag:a.TAG,node:a.NODE}));assert.ok(receivingRows.some(a=>a.TYPE==='Y'),'serialized receiver restraint matches edited bilateral support');
   assert.deepEqual(Object.keys(graph.components).sort(),Object.keys(sourceGraph.components).sort(),'component identities');
   assert.deepEqual(record.missingAnchors,[],'source anchor IDs and roles');assert.deepEqual(record.extraAnchors,[],'no synthetic extra anchors');assert.ok(record.maxPointErrorMm<=1e-6,'source coordinates');assert.deepEqual(linkKeys(graph),linkKeys(sourceGraph),'explicit topology');
   assert.equal(graph.components[sourceId].attributes['TEMPERATURE-1'],123);assert.equal(graph.components[sourceId].attributes['PRESSURE-1'],987);
   const editedRows=[...converted.content.matchAll(/<PIPINGELEMENT\b[^>]*>/g)].map(x=>Object.fromEntries([...x[0].matchAll(/([\w_]+)="([^"]*)"/g)].map(v=>[v[1],v[2]]))).filter(a=>a.NAME===sourceId);record.editedReceiverRows=editedRows.map(a=>({t1:a.TEMP_EXP_C1,p1:a.PRESSURE1}));assert.ok(editedRows.length>0,'edited component must be represented by receiver');assert.ok(editedRows.every(a=>a.TEMP_EXP_C1==='123.000000'&&a.PRESSURE1==='987.000000'),'every edited receiver element must receive current T1/P1');
   assert.deepEqual(record.receiver,row.baseline,'receiver topology counts');assert.ok(record.deterministic,'deterministic receiver output');
   model=hydrateEditableUxml(output,name).project.model;
  }
  row.status='PASS';
 }catch(e){row.status='FAIL';row.error=String(e).slice(0,500);row.stack=e.stack?.slice(0,900);}
 finally{engine.dispose();cases.push(row);console.log('UXML_LFEA_CASE '+JSON.stringify(row));}
}
await writeFile(join(dest,'results.json'),JSON.stringify(cases,null,2));
const passed=cases.filter(x=>x.status==='PASS').length;console.log('UXML_LFEA_SUMMARY '+JSON.stringify({passed,total:cases.length,cycles:cases.reduce((n,x)=>n+x.cycles.length,0)}));
if(passed!==cases.length)process.exitCode=1;

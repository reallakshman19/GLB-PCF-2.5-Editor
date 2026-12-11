// Actual second receiver source at pinned LAFEA PR63. Analytic feature graph
// and native kernel recipe plan, not a claim of OCCT boolean/FE completion.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createAuthoredEquipmentShell,createAuthoredNozzle,bindAuthoredNozzle} from '../core/engineering/authored-nozzle.js';
import {serializeEngineeringUxml,serializeEngineeringUxmlFile} from '../formats/engineering/export-uxml.js';
import {uxmlToCeg,uxmlBlobToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {buildLafeaModel} from '../formats/engineering/export-lafea.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
const receiver=resolve(process.argv[2]),dest=resolve(process.argv[3]);await mkdir(dest,{recursive:true});
const load=p=>import(pathToFileURL(join(receiver,'src/app/modeller',p)).href);
const [{restoreDocument,createEvaluator,transact},{operations},{kernelPlan,visibleBodies}]=await Promise.all(['document.js','analytic-operations.js','solid-operations.js'].map(load));
const out=[];
for(const [name,axis,axial,tangent] of [['radial-X',0,0,0],['inclined-Y',1,60,0],['oblique-Z',2,-50,35]]){
 const result={name,status:'FAIL',cycles:[]},engine=createRouteEngine();
 try{
  const point=(a,b,c)=>{const p=[0,0,0];p[axis]=a;p[(axis+1)%3]=b;p[(axis+2)%3]=c;return {x:p[0],y:p[1],z:p[2]};};
  const shell=createAuthoredEquipmentShell({id:'S',equipment:'V-1',start:point(0,0,0),end:point(3000,0,0),odMm:1000,wallThicknessMm:20});
  const nozzle=createAuthoredNozzle({id:'N',equipment:'V-1',tag:'N1',root:point(1000,500,0),face:point(1000+axial,700,tangent),odMm:100,wallThicknessMm:5,shell,attachmentMode:'inclined'});
  const root=nozzle.geometry.ep1,face=nozzle.geometry.ep2,d={x:face.x-root.x,y:face.y-root.y,z:face.z-root.z},len=Math.hypot(d.x,d.y,d.z),end={x:face.x+d.x/len*500,y:face.y+d.y/len*500,z:face.z+d.z/len*500};
  const rid=engine.createPolyline([face,end],{size:'100',odMm:100,wallThicknessMm:5}),r=engine.getRoutes().find(x=>x.id===rid),bound=bindAuthoredNozzle(nozzle,{routeId:rid,nodeId:r.nodes[0].id});
  const input=serializeEngineeringUxml({model:{routes:[r],components:[shell,bound],guides:[],connections:[]}}).text,originalPipe=Object.values(uxmlToCeg(input,{skipCatalogueEnrichment:true}).ceg.components).find(c=>c.type==='PIPE').id;
  engine.replaceProject(hydrateEditableUxml(uxmlToCeg(input,{skipCatalogueEnrichment:true})).project);
  engine.execute(createCommand(CommandTypes.EDIT_AUTHORED_EQUIPMENT,{id:'S',operation:'dimensions',odMm:1100,wallThicknessMm:20}));
  let model=engine.getState().model;
  for(let cycle=1;cycle<=2;cycle++){
   const file=serializeEngineeringUxmlFile({model}).blob,xml=await file.text();model=hydrateEditableUxml(await uxmlBlobToCeg(file,{skipCatalogueEnrichment:true})).project.model;
   const exported=buildLafeaModel({model,revision:cycle,scope:'all'});assert.deepEqual(exported.warnings,[]);assert.deepEqual(exported.exported.sort(),['N','S']);
   const text=JSON.stringify(exported.document),doc=restoreDocument(text),evaluated=createEvaluator(operations).evaluate(doc),plan=kernelPlan(doc,evaluated.values),visible=[...visibleBodies(plan,false)].sort();
   const observation={cycle,features:doc.features.length,computed:evaluated.computed,diagnostics:[...evaluated.diagnostics],visible,hostVolume:evaluated.values.get('shell:S:host')?.volume};result.cycles.push(observation);
   await writeFile(join(dest,name+'-'+cycle+'.uxml'),xml);await writeFile(join(dest,name+'-'+cycle+'.json'),text);
   assert.equal(evaluated.diagnostics.size,0);assert.deepEqual(visible,['shell:S:nozzle:N:world','shell:S:world']);assert.ok(Math.abs(observation.hostVolume-Math.PI*(550**2-530**2)*3000)<1e-6*observation.hostVolume);
   const n=model.components.find(c=>c.id==='N'),s=model.components.find(c=>c.id==='S');assert.equal(s.geometry.odMm,1100);assert.deepEqual(n.geometry.ep2,nozzle.geometry.ep2);
   // Actual receiver transaction, not just schema acceptance: change an
   // independent source annulus dimension and confirm dependent recomputation.
   const section=doc.features.find(f=>f.id==='shell:S:section'),revision=transact(doc,[{type:'put',feature:{...section,params:{...section.params,thickness:21}}}]),revised=createEvaluator(operations).evaluate(revision);
   assert.equal(revised.diagnostics.size,0);assert.ok(Math.abs(revised.values.get('shell:S:host').volume-Math.PI*(550**2-529**2)*3000)<1e-6*observation.hostVolume);
   observation.receiverEditable=true;
   const local=buildLafeaModel({model,revision:cycle,scope:'local',selectedId:'N'});assert.deepEqual(local.warnings,[]);assert.equal(local.exported.length,3);const localDoc=restoreDocument(JSON.stringify(local.document)),localEval=createEvaluator(operations).evaluate(localDoc),localPlan=kernelPlan(localDoc,localEval.values);assert.equal(localEval.diagnostics.size,0);
   const pipe=localDoc.features.find(f=>f.id.startsWith('pipe:')&&f.id.endsWith(':section')),prefix=pipe.id.slice(0,-8);assert.equal(pipe.params.outerRadius,50);assert.equal(pipe.params.thickness,5);assert.ok(Math.abs(localDoc.features.find(f=>f.id===prefix+':axis').params.length-500)<1e-6);assert.ok(Math.abs(localEval.values.get(prefix+':tube').volume-Math.PI*(50**2-45**2)*500)<1e-5);assert.ok(visibleBodies(localPlan,false).has(prefix+':world'));assert.equal(pipe.params.dxFSource.componentId,originalPipe,'native occurrence ID rather than internal route projection');observation.localPipe={features:localDoc.features.length,volume:localEval.values.get(prefix+':tube').volume,source:pipe.params.dxFSource.componentId};await writeFile(join(dest,name+'-'+cycle+'-local.json'),JSON.stringify(local.document));
  }result.status='PASS';
 }catch(e){result.error=String(e).slice(0,500);}finally{engine.dispose();out.push(result);console.log('UXML_LAFEA_CASE '+JSON.stringify(result));}
}
await writeFile(join(dest,'results.json'),JSON.stringify(out,null,2));const passed=out.filter(r=>r.status==='PASS').length;console.log('UXML_LAFEA_SUMMARY '+JSON.stringify({passed,total:out.length,cycles:out.reduce((n,r)=>n+r.cycles.length,0)}));if(passed!==out.length)process.exitCode=1;

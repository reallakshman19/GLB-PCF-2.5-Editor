import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject,parseProject,projectChangeSet,assembleProject} from '../core/engineering/project-format.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {EngineeringProjectClient} from '../runtime/engineering/project-client.js';
test('authored project round trip retains ports, support restraints and typed custom fields',()=>{
 const route={id:'r',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:0,y:0,z:100}],segments:[{id:'s',from:'a',to:'b'}],spec:{custom:{tag:'A',load:0,enabled:false}},engineering:[{id:'S',type:'SUPPORT',anchor:{segmentId:'s',fraction:0.5},restraints:[{kind:'REST',gap:3}]}]};
 const state={model:{routes:[route],components:[],guides:[]},selection:{activeRouteId:'r',ids:['r']}};
 const project=createProject(state),result=parseProject(JSON.stringify(project));assert.deepEqual(result.project,project);
 const e=createRouteEngine();try{e.replaceProject(result.project);assert.deepEqual(e.getActiveRoute(),route);assert.equal(e.undo(),false);}finally{e.dispose();}
 const changed=structuredClone(route);changed.nodes[1].z=200;
 const d=projectChangeSet(state.model,{...state.model,routes:[changed]});assert.equal(d.changes.length,1);
 const recovered=assembleProject({...d,name:'Recovered',selection:state.selection},d.changes);
 assert.equal(recovered.project.model.routes[0].nodes[1].z,200);
});
test('bad topology is rejected before replacing current project; unresolved support is warned',()=>{
 const project=createProject({model:{routes:[{id:'r',nodes:[],segments:[{id:'s',from:'x',to:'y'}]}]}});
 assert.throws(()=>parseProject(JSON.stringify(project)),/Missing segment endpoint/);
 project.model.routes[0].segments=[];project.model.routes[0].engineering=[{id:'S',anchor:{segmentId:'missing',fraction:0.5}}];
 assert.equal(parseProject(JSON.stringify(project)).warnings.length,1);
});
test('recovery client coalesces edits while write pending; failed storage preserves export',async()=>{
 const messages=[],worker={postMessage:m=>messages.push(m),terminate(){}};
 const c=new EngineeringProjectClient({workerFactory:()=>worker,timeoutMs:1000});
 const make=z=>({model:{routes:[{id:'r',nodes:[{id:'a',x:0,y:0,z}],segments:[]}],components:[],guides:[]},selection:{ids:[]}});
 c.sync(make(0));c.sync(make(1));c.sync(make(2));assert.equal(messages.length,1);
 worker.onmessage({data:{id:messages[0].id,result:{revision:1}}});await new Promise(r=>setTimeout(r,0));
 assert.equal(messages[1].changes[0].value.nodes[0].z,2);assert.equal(messages[1].baseRevision,1);
 worker.onmessage({data:{id:messages[1].id,error:'storage full'}});await new Promise(r=>setTimeout(r,0));assert.equal(c.failed,true);
 const p=c.serialize(make(2));worker.onmessage({data:{id:messages[2].id,error:'worker unavailable'}});
 assert.equal(JSON.parse(await p).model.routes[0].nodes[0].z,2);c.dispose();
});

import {selectInsertionCandidate,selectInsertionField,candidateOptions} from '../hud/engineering-elevation-selection.js';
import {RoutePreparationClient} from '../runtime/engineering/route-preparation-client.js';
test('elevation stack chooses actual riser and exact station',()=>{
 const route={id:'r',nodes:[{id:'a',x:1,y:2,z:3000},{id:'b',x:1,y:2,z:0}],segments:[{id:'s',from:'a',to:'b'}],spec:{size:'150',schedule:'40'}};
 const shell={getRouteEngine:()=>({getRoutes:()=>[route]})};
 const hit={routeId:'r',segmentId:'s',station:1500,elevationMin:0,elevationMax:3000,elevationAmbiguous:true};
 const ctx=selectInsertionCandidate({component:'VALVE',candidates:[hit]},hit,shell);
 assert.equal(ctx.point.z,1500);assert.equal(ctx.schedule,'40');
 const exact=selectInsertionField(ctx,'elevationMm',2200,shell);
 assert.equal(exact.stationMm,800);assert.equal(exact.point.z,2200);
 assert.equal(candidateOptions([hit]).length,1);
});
test('preparation transport reuses only acknowledged exact route object',async()=>{
 const messages=[],worker={postMessage:m=>messages.push(m),terminate(){}};
 const c=new RoutePreparationClient({workerFactory:()=>worker});
 const first=c.prepare({id:'r',original:null,commands:[]});
 const route={id:'r',nodes:[],segments:[]};
 worker.onmessage({data:{id:messages[0].id,result:{id:'r',route},cacheToken:messages[0].id}});
 const published=await first;
 const second=c.prepare({id:'r',original:published.route,commands:[]});
 assert.equal(messages[1].capture.original,null);assert.equal(messages[1].reuseToken,messages[0].id);
 worker.onmessage({data:{id:messages[1].id,result:{id:'r',route},cacheToken:messages[1].id}});await second;
 const third=c.prepare({id:'r',original:structuredClone(route),commands:[]});
 assert.equal(messages[2].reuseToken,null);
 worker.onmessage({data:{id:messages[2].id,result:{id:'r',route}}});await third;c.dispose();
});

import {buildEngineeringExportGraph,serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {pcfComponentsToCeg} from '../formats/pcf/pcf-to-ceg.js';
test('engineering conversion retains imported graph and authored vertical geometry without mutating source',()=>{
 const source=pcfComponentsToCeg([{id:'existing',type:'PIPE',geometry:{ep1:{x:10,y:0,z:0},ep2:{x:20,y:0,z:0}},attributes:{SIZE:'80'}}]).graph;
 const route={id:'r',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:0,y:0,z:3000}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],spec:{size:'150',schedule:'40',custom:{CUSTOM:'A'}},engineering:[{id:'S',type:'SUPPORT',payload:{id:'S',component:'SUPPORT',subtype:'REST+GUIDE',supportName:'S101'},anchor:{segmentId:'s',fraction:0.5},restraints:[{kind:'REST'},{kind:'GUIDE'}]}]};
 const snap={sourceGraph:source,sourceComponents:[],model:{routes:[route]}};
 const graph=buildEngineeringExportGraph(snap);
 assert.equal(Object.keys(source.components).length,1);assert.equal(Object.keys(graph.components).length,3);
 assert.equal(graph.components['route:r:seg:s'].attributes.CUSTOM,'A');
 assert.match(graph.components.S.attributes['ENGINEERING-RESTRAINTS'],/GUIDE/);
 const u=serializeEngineeringExport('uxml',snap);assert.match(u.text,/ENGINEERING-RESTRAINTS/);assert.match(u.text,/existing/);
 const d=serializeEngineeringExport('dxf',snap);assert.match(d.text,/POINT/);assert.match(d.text,/S101/);assert.match(d.text,/31\n3000/);
});

import {inspectConnections} from '../core/engineering/network-transaction.js';
test('separate route endpoints link and move together in an atomic undoable network transaction',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:()=>{throw Error('unavailable');}}});try{
 const a=e.startRoute({x:0,y:0,z:0});e.addToPoint(a,{x:0,y:0,z:100});
 const b=e.startRoute({x:0,y:0,z:100});e.addToPoint(b,{x:100,y:0,z:100});
 const unrelated=e.startRoute({x:1000,y:0,z:0});const old=e.getActiveRoute();
 const ra=e.getRoutes()[0],rb=e.getRoutes()[1];
 await e.executeNetwork({type:'link',a:{routeId:a,nodeId:ra.nodes[1].id},b:{routeId:b,nodeId:rb.nodes[0].id}});
 assert.equal(e.getState().model.connections.length,1);
 await e.executeNetwork({type:'translate',routeId:a,dx:10,dy:20,dz:30});
 assert.equal(e.getRoutes()[0].nodes[1].z,130);assert.equal(e.getRoutes()[1].nodes[0].z,130);
 assert.equal(e.getRoutes().find(r=>r.id===unrelated),old);
 assert.equal(inspectConnections(e.getRoutes(),e.getState().model.connections)[0].gap,0);
 assert.equal(e.undo(),true);assert.equal(e.getRoutes()[0],ra);
 const restored=parseProject(JSON.stringify(createProject(e.getState())));assert.equal(restored.project.model.connections.length,1);
 }finally{e.dispose();}
});

import {EngineeringInventory} from '../core/engineering/inventory.js';
import {EngineeringInventoryClient} from '../runtime/engineering/inventory-client.js';
import {Worker} from 'node:worker_threads';
function inventoryWorker(){
 const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL('../runtime/engineering/inventory-worker.js',import.meta.url).href}});
 const a={postMessage:m=>w.postMessage(m),terminate:()=>w.terminate()};w.on('message',data=>a.onmessage?.({data}));w.on('error',e=>a.onerror?.(e));return a;
}
test('real inventory worker retains route contributions and processes changed routes',async()=>{
 const c=new EngineeringInventoryClient({workerFactory:inventoryWorker});
 const make=(id,z)=>({id,nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:0,y:0,z}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],spec:{size:'150',schedule:'40'}});
 const a=make('a',1000),b=make('b',2000),inline=[];
 try{
 const first=await c.report({routes:[a,b],components:inline});assert.equal(first.source,'worker');assert.equal(first.pipeLengthMm,3000);
 const next=await c.report({routes:[a,make('b',3000)],components:inline});assert.equal(next.pipeLengthMm,4000);
 const last=await c.report({routes:[a],components:inline});assert.equal(last.pipeLengthMm,1000);assert.equal(last.componentCount,1);
 }finally{c.dispose();}
});
test('bulk connected-route property preserves local overrides unless explicitly cleared',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:()=>{throw Error('unavailable');}}});try{
 const a=e.startRoute({x:0,y:0,z:0},{schedule:'20'});e.addToPoint(a,{x:0,y:0,z:100});
 const b=e.startRoute({x:0,y:0,z:100},{schedule:'40'});e.addToPoint(b,{x:100,y:0,z:100});
 const ra=e.getRoutes()[0],rb=e.getRoutes()[1];
 await e.executeNetwork({type:'link',a:{routeId:a,nodeId:ra.nodes[1].id},b:{routeId:b,nodeId:rb.nodes[0].id}});
 await e.executePrepared([{type:'SET_ENGINEERING_PROPERTY',payload:{routeId:a,segmentId:ra.segments[0].id,key:'schedule',value:'80'}}]);
 await e.executeNetwork({type:'bulkProperty',routeId:b,key:'schedule',value:'60'});
 assert.equal(e.getRoutes()[0].spec.schedule,'60');assert.equal(e.getRoutes()[0].segments[0].properties.schedule,'80');
 await e.executeNetwork({type:'bulkProperty',routeId:a,key:'schedule',value:'100',overwriteLocal:true});
 assert.equal(e.getRoutes()[0].segments[0].properties.schedule,undefined);assert.equal(e.getRoutes()[1].spec.schedule,'100');
 }finally{e.dispose();}
});

import {buildEngineeringExportGraph as irExportGraph} from '../formats/engineering/export-snapshot.js';
import {cegToUxmlXml as irToXml,uxmlToCeg as irFromXml} from '../formats/uxml/ceg-uxml-bridge.js';
test('IR UXML roundtrip retains explicit connection identity, coincident disconnected pipe and typed properties',()=>{
 const route=(id)=>({id,spec:{size:'150',odMm:168.3,wallThicknessMm:7.11,custom:{'TEST-COUNT':42}},nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:1000,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}],engineering:[]});
 const model={routes:[route('r1'),route('r2'),route('r3')],connections:[{id:'L1',a:{routeId:'r1',nodeId:'b'},b:{routeId:'r2',nodeId:'a'}}]};
 const graph=irExportGraph({model});assert.equal(graph.topologyLinks.length,1);const link=graph.topologyLinks[0];assert.equal(link.metadata.connectionId,'L1');
 const result=irFromXml(irToXml(graph),{idNamespace:'import'});assert.equal(result.ceg.topologyLinks.length,1);
 const restored=result.ceg.topologyLinks[0];assert.equal(restored.metadata.connectionId,'L1');assert.equal(restored.anchorIds.length,2);assert.ok(restored.anchorIds.every(id=>id.startsWith('import:')&&Object.hasOwn(result.ceg.anchors,id)));
 assert.ok(restored.anchorIds.every(id=>!id.includes('r3')));
 const c=result.components.find(c=>c.id.includes('r1'));assert.equal(c.attributes['TEST-COUNT'],42);assert.equal(c.geometry.odMm,168.3);assert.equal(c.geometry.wallThicknessMm,7.11);
});

import {packMeshChanges,hydrateMeshRecords} from '../core/engineering/project-mesh-assets.js';
test('D02 asset ownership deduplicates equal geometry across component and immutable history and detects corrupted bytes',async()=>{
 const mesh={version:1,operation:'union',operands:['a','b'],positionsMm:[0,0,0,1,0,0,0,1,0,0,0,1],indices:[0,2,1,0,1,3,1,2,3,0,3,2],basis:'authored'};
 const c={id:'m',type:'DERIVED-SOLID',geometry:{origin:{x:0,y:0,z:0},solidMesh:mesh}},h={id:'h',patch:{model:{components:[{id:'m',before:null,after:{i:0,v:structuredClone(c)}}]}}};
 const source=[{kind:'components',id:'m',value:c},{kind:'history',id:'h',value:h}],packed=await packMeshChanges(source);
 assert.equal(packed.assets.size,1);assert.deepEqual(packed.changes[0].assetIds,packed.changes[1].assetIds);assert.equal(packed.changes[0].value.geometry.solidMesh.positionsMm,undefined);
 const assets=[...packed.assets].map(([id,bytes])=>({id,bytes})),restored=await hydrateMeshRecords(packed.changes,assets);assert.deepEqual(restored.records.map(r=>r.value),source.map(r=>r.value));assert.equal(restored.records[0].value.geometry.solidMesh.positionsMm,restored.records[1].value.patch.model.components[0].after.v.geometry.solidMesh.positionsMm);
 const damaged=assets[0].bytes.slice(0);new Uint8Array(damaged)[10]^=1;const bad=await hydrateMeshRecords(packed.changes,[{id:assets[0].id,bytes:damaged}]);assert.equal(bad.records.length,1);assert.equal(bad.records[0].value.id,'m');assert.equal(bad.warnings.length,1);
});

import {cegToUxmlXml,uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {DxfDocumentParser} from '../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter} from '../formats/dxf/writer/dxf-document-writer.js';
import {meshMetrics,meshTopology} from '../geometry/cad/native-mesh.js';
test('D01/D04 native DXF MESH and UXML preserve derived geometry and support metadata',()=>{
 const m={version:1,operation:'intersection',operands:['source-a','source-b'],positionsMm:[0,0,0,100,0,0,0,100,0,0,0,100],indices:[0,2,1,0,1,3,1,2,3,0,3,2],basis:'derived tetrahedron'};
 const c={id:'solid',type:'DERIVED-SOLID',geometry:{origin:{x:12345,y:67,z:89},solidMesh:m},attributes:{'BOOLEAN-OPERANDS':JSON.stringify(m.operands)}};
 const support={id:'source-a',type:'SUPPORT',geometry:{origin:{x:1,y:2,z:3},supportProfile:'BOX_ASSEMBLY',supportPlateAzimuthDeg:0,supportAssemblySections:'0,0,0,100,200,10'},attributes:{},metadata:{restraints:[{kind:'REST',gap:0,load:-50}],attachment:{segmentId:'host',fraction:.25}}};
 const snapshot={model:{routes:[],components:[c,support],guides:[]}},graph=buildEngineeringExportGraph(snapshot),xml=cegToUxmlXml(graph),round=uxmlToCeg(xml,{idNamespace:'import'});
 const solid=round.components.find(x=>x.id==='import:solid'),s=round.components.find(x=>x.id==='import:source-a');
 assert.equal(solid.type,c.type);assert.deepEqual(solid.geometry.origin,c.geometry.origin);assert.deepEqual(solid.geometry.solidMesh,{...m,operands:['import:source-a','source-b']});assert.deepEqual(s.metadata.restraints,support.metadata.restraints);assert.deepEqual(s.metadata.attachment,support.metadata.attachment);
 const d=serializeEngineeringExport('dxf',snapshot),native=DxfDocumentParser.parse(d.text),entity=native.entities.find(x=>x.type==='MESH');assert.ok(entity);assert.equal(native.units.insunits,4);assert.equal(entity.geometry.faces.length,4);assert.deepEqual(entity.geometry.vertices[0],c.geometry.origin);assert.equal(meshMetrics(meshTopology(entity)).closed,true);
 const parsed=DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(native)),copy=parsed.entities.find(x=>x.type==='MESH');assert.deepEqual(copy.geometry,entity.geometry);
});

import {RecoveryTransfer as MeshRecoveryTransfer,recoveryTransferPackets as meshRecoveryPackets} from '../runtime/engineering/recovery-transfer.js';
import {meshTransferRequired} from '../runtime/engineering/recovery-mesh-transfer.js';
import {binaryGlbReference,glbReferenceBytes} from '../core/engineering/glb-reference.js';
import {serializeProject as serializePortableProject} from '../core/engineering/project-format.js';
test('D03 bounded mesh transfer preserves shared arrays and rejects truncated or out-of-order packets',()=>{
 const m={version:1,operation:'union',operands:['a','b'],basis:'test',positionsMm:Array.from({length:300},(_,i)=>i*.01),indices:Array.from({length:300},(_,i)=>i%100)},c={id:'s',geometry:{solidMesh:m}};
 const changes=[{kind:'components',id:'s',value:c},{kind:'history',id:'h',value:{id:'h',patch:{model:{components:[{id:'s',before:null,after:{i:0,v:c}}]}}}}],header={changeCount:2,projectId:'p'};
 assert.equal(meshTransferRequired(changes,128),true);
 const packets=[...meshRecoveryPackets(changes,100,128)];assert.equal(packets.filter(p=>p.kind==='meshBegin').length,1);assert.ok(packets.filter(p=>p.kind==='meshValues').every(p=>p.values.length<=128));
 const receive=new MeshRecoveryTransfer(header);for(const p of packets)receive.accept(structuredClone(p));const actual=receive.finish().changes;assert.deepEqual(actual,changes);assert.equal(actual[0].value.geometry.solidMesh.positionsMm,actual[1].value.patch.model.components[0].after.v.geometry.solidMesh.positionsMm);
 const partial=new MeshRecoveryTransfer(header);partial.accept(packets[0]);assert.throws(()=>partial.finish(),/Incomplete/);
 const wrong=new MeshRecoveryTransfer(header);wrong.accept(packets[0]);assert.throws(()=>wrong.accept({...packets[1],offset:1}),/Invalid recovery mesh packet/);
});
test('D03 portable project keeps historical GLB bytes when the current reference differs',()=>{
 const make=n=>{const b=new ArrayBuffer(24),v=new DataView(b);v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,24,true);v.setUint32(20,n,true);return binaryGlbReference('reference-'+n,b);};
 const first=make(1),second=make(2),model={routes:[],components:[],guides:[],reference:second},history={undoStack:[{id:'ref-edit',meta:{deltaFormat:1},patch:{model:{},values:{reference:{before:first,after:second}},selection:{before:{ids:[]},after:{ids:[]}}}}],redoStack:[]};
 const restored=parseProject(serializePortableProject(createProject({model,selection:{ids:[]},history}))).project;
 assert.deepEqual(glbReferenceBytes(restored.model.reference),glbReferenceBytes(second));assert.deepEqual(glbReferenceBytes(restored.history.undoStack[0].patch.values.reference.before),glbReferenceBytes(first));assert.deepEqual(glbReferenceBytes(restored.history.undoStack[0].patch.values.reference.after),glbReferenceBytes(second));
});

test('D04 optional native physical DXF retains authored fitting and support boundaries, missing walls stay centerlines',()=>{
 const source=[{id:'wall',type:'PIPE',geometry:{ep1:{x:1e9,y:0,z:0},ep2:{x:1e9+1000,y:0,z:0},odMm:100,wallThicknessMm:5}},{id:'unknown',type:'PIPE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:1000,y:0,z:0},odMm:100}},{id:'plate',type:'SUPPORT',geometry:{origin:{x:0,y:0,z:0},supportProfile:'RECTANGULAR_PLATE',supportPlateLengthMm:100,supportPlateWidthMm:50,supportPlateThicknessMm:10,supportPlateOffsetMm:-20,supportPlateAzimuthDeg:0}}];
 const snap={model:{routes:[],components:source,guides:[]}},original=serializeEngineeringExport('dxf',snap);assert.equal(original.metrics.meshes,0);
 const result=serializeEngineeringExport('dxf',{...snap,policy:{exportDxfPipeMeshes:1,exportDxfFittingMeshes:1,exportDxfPipeRadialSegments:24}}),doc=DxfDocumentParser.parse(result.text);
 assert.equal(result.metrics.meshes,2);assert.equal(result.metrics.unresolved,1);assert.match(result.warnings[0],/unknown/);assert.equal(doc.entities.filter(e=>e.type==='LINE').length,1);
 for(const e of doc.entities.filter(e=>e.type==='MESH'))assert.equal(meshMetrics(meshTopology(e)).closed,true);
 const wall=doc.entities.find(e=>e.type==='MESH'&&e.geometry.vertices.length>8);assert.ok(Math.abs(Math.max(...wall.geometry.vertices.map(v=>v.x))-1e9-1000)<1e-4);
});

test('D04 DXF retains non-manifold support mesh with explicit warning and reports omitted components',()=>{
 const c={id:'edge',type:'SUPPORT',geometry:{origin:{x:0,y:0,z:0},supportProfile:'BOX_ASSEMBLY',supportPlateAzimuthDeg:0,supportAssemblySections:'0,0,0,10,10,10;10,10,0,10,10,10'}};
 const result=serializeEngineeringExport('dxf',{model:{routes:[],components:[c,{id:'unsupported',type:'UNSUPPORTED',geometry:{origin:{x:0,y:0,z:0}}}],guides:[]},policy:{exportDxfFittingMeshes:1}});
 assert.equal(result.metrics.meshes,1);assert.equal(result.metrics.omitted,1);assert.ok(result.warnings.some(w=>/non-manifold/.test(w)));assert.ok(result.warnings.some(w=>/unsupported/.test(w)));
 assert.equal(DxfDocumentParser.parse(result.text).entities.filter(e=>e.type==='MESH').length,1);
});

import {publishedModelDelta,applyPublishedModelDelta} from '../editor/published-model-delta.js';
test('E02 derived translation sends only anchor and preserves mesh identity in the UI replica',()=>{
 const m={version:1,operation:'union',operands:['a','b'],positionsMm:Array.from({length:30000},(_,i)=>i*.01),indices:[0,1,2,0,2,3],basis:'fixture'},c={id:'mesh',type:'DERIVED-SOLID',geometry:{origin:{x:0,y:0,z:0},solidMesh:m}};
 const before={model:{components:[c]},selection:{ids:[]}},after={...before,model:{components:[{...c,geometry:{...c.geometry,origin:{x:10,y:20,z:30}}}]}};
 const receipt=publishedModelDelta(before,after),bytes=JSON.stringify(receipt).length,full=JSON.stringify(after.model.components[0]).length;
 assert.ok(bytes<500);assert.ok(full/bytes>100);const result=applyPublishedModelDelta(before,structuredClone(receipt));assert.equal(result.model.components[0].geometry.solidMesh,m);assert.deepEqual(result.model,after.model);
 const rotate={...after,model:{components:[{...c,geometry:{...c.geometry,solidMesh:{...m,positionsMm:m.positionsMm.map(v=>v+1)}}}]}};
 assert.ok(publishedModelDelta(before,rotate).collections.components[0].value);
});
test('E02 full history command audit mesh is deduplicated with its patch and restored without payload loss',async()=>{
 const m={version:1,operation:'union',operands:['a','b'],positionsMm:[0,0,0,1,0,0,0,1,0,0,0,1],indices:[0,2,1,0,1,3,1,2,3,0,3,2],basis:'authored'},c={id:'m',type:'DERIVED-SOLID',geometry:{origin:{x:0,y:0,z:0},solidMesh:m}};
 const h={id:'h',command:{type:'ADD_AUTHORED_COMPONENTS',payload:{components:[structuredClone(c)]}},patch:{model:{components:[{id:'m',before:null,after:{i:0,v:c}}]}}};
 const source=[{kind:'components',id:'m',value:c},{kind:'history',id:'h',value:h}],packed=await packMeshChanges(source);assert.equal(packed.assets.size,1);
 const record=packed.changes[1];assert.equal(record.assetIds.length,1);assert.equal(record.value.command.payload.components[0].geometry.solidMesh.positionsMm,undefined);
 const recovered=await hydrateMeshRecords(packed.changes,[...packed.assets].map(([id,bytes])=>({id,bytes})));assert.deepEqual(recovered.records.map(r=>r.value),source.map(r=>r.value));
 assert.equal(recovered.records[1].value.command.payload.components[0].geometry.solidMesh.positionsMm,recovered.records[0].value.geometry.solidMesh.positionsMm);
});

test('E02 compact portable project stores one mesh payload, preserves exact audit and replay, and supports legacy files',async()=>{
 const e=createRouteEngine();try{
 const m={version:1,operation:'union',operands:['a','b'],positionsMm:[],indices:[],basis:'fixture'};
 for(let i=0;i<500;i++){const x=i*300,k=i*4;m.positionsMm.push(x,0,0,x+100,0,0,x,100,0,x,0,100);m.indices.push(...[0,2,1,0,1,3,1,2,3,0,3,2].map(j=>j+k));}
 const id=e.createPolyline(Array.from({length:1001},(_,i)=>({x:100*i,y:0,z:0})),{size:'100'}),r=e.getActiveRoute();
 await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:id,nodeId:r.nodes[500].id,dz:15}}]);
 await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[{id:'m',type:'DERIVED-SOLID',geometry:{origin:{x:0,y:0,z:0},solidMesh:m}}]}});
 await e.executeAsync({type:'TRANSFORM_DERIVED_SOLID',payload:{id:'m',operation:'translate',delta:{x:1,y:2,z:3}}});
 const project=createProject(e.getState()),legacy=serializePortableProject(project),compact=serializePortableProject(project,{compact:true}),raw=JSON.parse(compact);
 assert.equal(raw.version,2);assert.equal(raw.meshAssets.length,1);assert.ok(compact.length<legacy.length*.6);
 const decoded=parseProject(compact);assert.deepEqual(decoded.warnings,[]);assert.deepEqual(decoded.project,parseProject(legacy).project);
 const broken=JSON.parse(compact);broken.meshAssets=[];const damaged=parseProject(JSON.stringify(broken));assert.equal(damaged.project.model.components.length,1);assert.equal(damaged.project.history,undefined);assert.ok(damaged.warnings.some(w=>/mesh/i.test(w)));
 e.replaceProject(decoded.project);assert.equal(await e.undoAsync(),true);assert.equal(e.getInlineComponents()[0].geometry.origin.x,0);assert.equal(await e.redoAsync(),true);assert.equal(e.getInlineComponents()[0].geometry.origin.x,1);
 console.log('E02_PORTABLE_SIZE '+JSON.stringify({legacyBytes:Buffer.byteLength(legacy),compactBytes:Buffer.byteLength(compact),assets:raw.meshAssets.length,nodes:1001,vertices:m.positionsMm.length/3}));
 }finally{e.dispose();}
});

import {reconcileEngineeringSelection} from '../js/renderer/engineering-selection-reconcile.js';
test('E01 selection reconciliation reads only changed records and distinguishes update, deletion and unrelated edit',()=>{
 const c={id:'selected',geometry:{origin:{x:0,y:0,z:0}}},moved={...c,geometry:{origin:{x:1,y:2,z:3}}},calls=[],actions={update:v=>calls.push(v),remove:()=>calls.push(null)};
 assert.equal(reconcileEngineeringSelection({updated:[{id:'other'}]},c,actions),false);
 assert.equal(reconcileEngineeringSelection({updated:[moved]},c,actions),true);
 assert.equal(reconcileEngineeringSelection({updated:[moved]},moved,actions),true);
 assert.equal(reconcileEngineeringSelection({removedIds:['selected']},moved,actions),true);assert.deepEqual(calls,[moved,null]);
});

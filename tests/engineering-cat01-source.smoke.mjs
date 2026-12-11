import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PCD_REVISION,PCD_FAMILIES} from '../data/catalogue/source-pin.js';
import {createCatalogueLibrary,createDesignerCatalogueResolver} from '../data/catalogue/library.js';
import {createMasterDbStore} from '../data/masterdb-store.js';
import {applyResolverResult,buildInsertPayload} from '../hud/hud-component-insert.js';
const url=new URL('../data/catalogue/snapshot/',import.meta.url);
const bytes=name=>readFile(new URL(name,url));
const read=async name=>JSON.parse(await bytes(name));
const lib=createCatalogueLibrary({read});
const resolver=createDesignerCatalogueResolver(createMasterDbStore(),lib);
const m=await lib.manifest();
const all=new Map();
test('snapshot pinned; reconcile both actual upstream indexes',()=>{
 assert.equal(m.revision,PCD_REVISION);assert.deepEqual(m.families.map(f=>f.family),PCD_FAMILIES);
 assert.equal(m.families.reduce((n,f)=>n+f.rowCount,0),m.rows);
 assert.equal(m.rows-m.runtimeOnly,m.publicUnique-m.publicOnly);
 assert.equal(m.publicEntries-m.publicUnique,m.publicDuplicateEntries);
 assert.equal(m.publicOnlyIds.length,m.publicOnly);
});
for(const f of m.families){
 const rows=await lib.loadFamily(f.family);
 all.set(f.family,rows);
 test(f.family+' actual pack and identity coverage',async()=>{
  assert.equal(rows.length,f.rowCount);assert.equal(f.rowCount,f.advertisedRows);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  assert.equal(createHash('sha256').update(await bytes(f.file)).digest('hex'),f.sha256);
  for(const r of rows){assert.ok(r.id);assert.equal(r.revision,PCD_REVISION);assert.ok(lib.raw(r.id));}
 });
}
const pipe=all.get('PIPE').find(r=>r.size==='150'&&r.schedule==='40'&&r.odMm!==null&&r.wallThicknessMm!==null&&!lib.hasConflict(r.id));
assert.ok(pipe,'source-backed DN150 SCH40 pipe not found');
const identity=r=>Object.fromEntries(['component','subtype','size','rating','schedule','endType','facing','angle','branchSize'].filter(k=>r[k]!==null&&r[k]!==undefined&&r[k]!=='').map(k=>[k,r[k]]));
test('DN and explicitly prefixed NPS select same source pipe; wrong DN never resolves',()=>{
 const q={...identity(pipe),recordId:pipe.id};
 const dn=resolver.resolveComponent({...q,size:'DN '+pipe.size}),nps=resolver.resolveComponent({...q,size:'NPS '+pipe.nominalNps});
 assert.ok(dn.ok);assert.ok(nps.ok);assert.equal(dn.resolved.id,nps.resolved.id);
 assert.equal(dn.resolved.odMm,pipe.odMm);assert.equal(dn.resolved.wallThicknessMm,pipe.wallThicknessMm);
 assert.equal(resolver.resolveComponent({...q,size:'DN 9999'}).resolved,null);
});
test('partial source row never manufactures wall or mass',()=>{
 const partial=all.get('PIPE').find(r=>r.wallThicknessMm===null&&r.size&&r.schedule);
 assert.ok(partial);const hit=resolver.resolveComponent({...identity(partial),recordId:partial.id});
 assert.ok(hit.ok);assert.equal(hit.resolved.wallThicknessMm,null);
 assert.equal(hit.resolved.weightKgPerM,partial.weightKgPerM);
 assert.ok(hit.warnings.includes('CATALOGUE_PARTIAL_DATA'));
});
const candidates=[...all.get('FITTING'),...all.get('VALVE'),...all.get('FLANGE'),...all.get('REDUCER')].filter(r=>r.size&&r.source&&r.dataStatus&&['VALVE','FLANGE','ELBOW','TEE','REDUCER'].includes(r.component));
for(const [i,r] of candidates.filter((_,i)=>i%Math.max(1,Math.floor(candidates.length/60))===0).slice(0,60).entries()){
 test('source-backed explicit record '+i+' '+r.component,()=>{
  const hit=resolver.resolveComponent({...identity(r),recordId:r.id});
  assert.equal(hit.ok,true);assert.equal(hit.resolved.id,r.id);
  assert.equal(hit.resolved.source,r.source);assert.equal(hit.source,'pipe-component-data');
  const ctx=applyResolverResult({component:r.component,manualFields:{}},hit);
  const payload=buildInsertPayload(ctx,{});
  assert.equal(payload.catalogueRecordId,r.id);assert.equal(payload.catalogueSource,r.source);
  assert.equal(resolver.resolveComponent({...identity(r),recordId:r.id,size:'DN 9999'}).resolved,null);
 });
}
test('unloaded family is advisory, no legacy seed dimension fallback',()=>{
 const fresh=createDesignerCatalogueResolver(createMasterDbStore(),createCatalogueLibrary({read}));
 const hit=fresh.resolveComponent({component:'ELBOW',subtype:'LR',size:'100',angle:90,rating:'STD'});
 assert.equal(hit.resolved,null);assert.ok(hit.warnings.includes('CATALOGUE_NOT_LOADED'));
});
test('resolved source identity cleared on miss and manual values survive',()=>{
 const hit=resolver.resolveComponent({...identity(pipe),recordId:pipe.id});
 const ctx=applyResolverResult({component:'PIPE',manualFields:{length:123}},hit);
 const miss=resolver.resolveComponent({...identity(pipe),recordId:pipe.id,size:'9999'});
 const next=applyResolverResult(ctx,miss);
 assert.equal(next.catalogueRecordId,null);assert.equal(next.odMm,undefined);assert.equal(next.length,123);
});
console.log('CATALOGUE_TEST_INVENTORY '+JSON.stringify({rows:m.rows,publicEntries:m.publicEntries,publicUnique:m.publicUnique,publicDuplicateEntries:m.publicDuplicateEntries,publicOnlyIds:m.publicOnlyIds,runtimeOnly:m.runtimeOnly,publicOnly:m.publicOnly,families:m.families.map(({family,rowCount,conflictingIds})=>({family,rowCount,conflictingIds}))}));

import {enrichCegFromCatalogue} from '../data/catalogue/ceg-enrichment.js';
test('import preserves authored dimensions and ports, adds only missing source fields',async()=>{
 const c={id:'import-1',type:'PIPE',attributes:{NPS:pipe.nominalNps,SCHEDULE:pipe.schedule,'CATALOGUE-RECORD-ID':pipe.id},ports:[{id:'end',point:[1,2,3]}],derived:{dimensions:{odMm:167.9}}};
 const g={components:{'import-1':c}};const hit=await enrichCegFromCatalogue(g,resolver);const out=hit.ceg.components['import-1'];assert.equal(hit.enriched,1);assert.equal(out.derived.dimensions.odMm,167.9);assert.equal(out.derived.dimensions.wallMm,pipe.wallThicknessMm);assert.deepEqual(out.ports,c.ports);assert.equal(out.derived.pipeData.fieldSources.wallMm.recordId,pipe.id);assert.equal(c.derived.dimensions.wallMm,undefined);
});
test('import retains existing revision rather than mixing engineering sources',async()=>{const c={id:'old',type:'PIPE',attributes:{NPS:pipe.nominalNps,SCHEDULE:pipe.schedule,'CATALOGUE-RECORD-ID':pipe.id},derived:{dimensions:{odMm:167.9},pipeData:{revision:'older-source',catalogueRecordId:pipe.id}}};const out=await enrichCegFromCatalogue({components:{old:c}},resolver);assert.equal(out.enriched,0);assert.deepEqual(out.ceg.components.old.derived,c.derived);assert.ok(out.ceg.components.old.diagnostics.some(d=>d.code==='CATALOGUE_EXISTING_SOURCE_RETAINED'));});

import {catalogueCornerQuery,catalogueBendFromResolution} from '../hud/catalogue-corner.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
test('IR23 pinned source elbow routes through atomic physical append and undo',async()=>{
 const row=all.get('FITTING').find(r=>r.component==='ELBOW'&&r.angle===90&&r.centerToEnd>0&&r.odMm>0&&r.size&&!lib.hasConflict(r.id));assert.ok(row);
 const hit=resolver.resolveComponent({...identity(row),recordId:row.id});assert.ok(hit.ok);
 const e=createRouteEngine(),rid=e.createPolyline([{x:0,y:0,z:3000},{x:3000,y:0,z:3000}],{size:row.size,schedule:row.schedule,odMm:row.odMm});const before=e.getRoutes()[0],target={x:3000,y:0,z:6000},query=catalogueCornerQuery(before,before.nodes.at(-1),target,{cornerMode:'catalogue',elbowSubtype:row.subtype,elbowEndType:row.endType});assert.equal(query.angle,90);const bend=catalogueBendFromResolution(query,hit);assert.equal(bend.source.id,row.id);
 await e.executePrepared([createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId:rid,to:target,bend})]);const after=e.getRoutes()[0],f=after.engineering.at(-1);assert.ok(f.ports,f.warning);assert.equal(f.payload.catalogueRecordId,row.id);assert.equal(f.payload.wallThicknessMm,row.wallThicknessMm??null);assert.ok(Math.abs(f.payload.centerToEnd-row.centerToEnd)<1e-6);assert.deepEqual(after.nodes.at(-1).z,6000);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getRoutes()[0],before);
});
test('IR23 unavailable exact elbow preserves corner without fabricated radius',async()=>{
 const e=createRouteEngine(),rid=e.createPolyline([{x:0,y:0,z:3000},{x:1000,y:0,z:3000}],{size:'99999'}),r=e.getRoutes()[0],target={x:1000,y:0,z:4000},query=catalogueCornerQuery(r,r.nodes.at(-1),target,{cornerMode:'catalogue',elbowSubtype:'LR',elbowEndType:'BW'}),bend=catalogueBendFromResolution(query,resolver.resolveComponent(query));assert.ok(bend.sourceWarning);
 await e.executePrepared([createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId:rid,to:target,bend})]);const after=e.getRoutes()[0],f=after.engineering.at(-1);assert.equal(f.payload.radiusMm,null);assert.equal(f.ports,undefined);assert.match(f.warning,/original centerline retained/);assert.deepEqual(after.segments[0],r.segments[0]);
});

import {planCatalogueRiser,riserCommands} from '../hud/catalogue-riser.js';
for(const rise of [3000,-3000])test('IR24 exact source parallel riser and atomic undo '+rise,async()=>{
 const row=all.get('FITTING').find(r=>r.component==='ELBOW'&&r.angle===90&&r.centerToEnd>0&&r.centerToEnd<1000&&r.odMm>0&&r.size&&!lib.hasConflict(r.id));assert.ok(row);
 const hit=resolver.resolveComponent({...identity(row),recordId:row.id});assert.ok(hit.ok);
 const e=createRouteEngine(),id=e.createPolyline([{x:0,y:0,z:3000},{x:3000,y:0,z:3000}],{size:row.size,schedule:row.schedule,odMm:row.odMm});
 const before=e.getRoutes()[0],plan=planCatalogueRiser(before,{riseMm:rise,runMm:3000,cornerMode:'catalogue',elbowRecordId:row.id,elbowSubtype:row.subtype,elbowEndType:row.endType});
 await e.executePrepared(riserCommands(before,plan,hit));
 const after=e.getRoutes()[0];assert.equal(after.engineering.length,2);assert.ok(after.engineering.every(f=>f.ports&&f.payload.catalogueRecordId===row.id),JSON.stringify(after.engineering));assert.equal(after.nodes.at(-1).z,3000+rise);assert.equal(after.nodes.at(-1).x,6000);
 const mid=after.segments[1],a=after.nodes.find(n=>n.id===mid.from),b=after.nodes.find(n=>n.id===mid.to);assert.ok(Math.abs(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)-(Math.abs(rise)-2*row.centerToEnd))<1e-6);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getRoutes()[0],before);e.dispose();
});
test('IR24 overlapping two-corner takeouts retain unresolved centreline and no fabricated radius',async()=>{
 const row=all.get('FITTING').find(r=>r.component==='ELBOW'&&r.angle===90&&r.centerToEnd>0&&r.centerToEnd<1000&&r.odMm>0&&r.size&&!lib.hasConflict(r.id));assert.ok(row);
 const hit=resolver.resolveComponent({...identity(row),recordId:row.id}),e=createRouteEngine();e.createPolyline([{x:0,y:0,z:0},{x:3000,y:0,z:0}],{size:row.size,schedule:row.schedule,odMm:row.odMm});
 const r=e.getRoutes()[0],plan=planCatalogueRiser(r,{riseMm:row.centerToEnd,runMm:3000,cornerMode:'catalogue'});
 await e.executePrepared(riserCommands(r,plan,hit));const result=e.getRoutes()[0];assert.equal(result.engineering.length,2);assert.ok(result.engineering.every(f=>!f.ports&&f.payload.radiusMm===null));e.dispose();
});
test('IR24 source elbow tangent nodes retain unresolved elevation provenance',async()=>{
 const row=all.get('FITTING').find(r=>r.component==='ELBOW'&&r.angle===90&&r.centerToEnd>0&&r.centerToEnd<1000&&r.odMm>0&&r.size&&!lib.hasConflict(r.id));assert.ok(row);
 const hit=resolver.resolveComponent({...identity(row),recordId:row.id}),e=createRouteEngine();e.createPolyline([{x:0,y:0,z:0,elevationBasis:'UNRESOLVED'},{x:3000,y:0,z:0,elevationBasis:'UNRESOLVED'}],{size:row.size,schedule:row.schedule,odMm:row.odMm});
 const r=e.getRoutes()[0],plan=planCatalogueRiser(r,{riseMm:3000,runMm:3000,cornerMode:'catalogue'});
 await e.executePrepared(riserCommands(r,plan,hit));const next=e.getRoutes()[0];assert.ok(next.engineering.every(f=>f.ports));assert.ok(next.nodes.every(n=>n.elevationBasis==='UNRESOLVED'));e.dispose();
});

import {eligibleConnectedNetwork,translateConnectedNetwork} from '../formats/dxf/connected-network-occurrence.js';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {readEngineeringDxfProject} from '../formats/dxf/engineering-project-record.js';
for(const [rise,lateral] of [[3000,4000],[-3000,-4000],[0,5000]])test('IR25 true spatial perpendicular offset '+rise+','+lateral,async()=>{
 const row=all.get('FITTING').find(r=>r.component==='ELBOW'&&r.angle===90&&r.centerToEnd>0&&r.centerToEnd<1000&&r.odMm>0&&r.size&&!lib.hasConflict(r.id));assert.ok(row);
 const hit=resolver.resolveComponent({...identity(row),recordId:row.id});assert.ok(hit.ok);
 const e=createRouteEngine();e.createPolyline([{x:0,y:0,z:3000},{x:3000,y:0,z:3000}],{size:row.size,schedule:row.schedule,odMm:row.odMm});
 const before=e.getRoutes()[0],plan=planCatalogueRiser(before,{riseMm:rise,lateralMm:lateral,runMm:3000,cornerMode:'catalogue',elbowRecordId:row.id});
 await e.executePrepared(riserCommands(before,plan,hit));const after=e.getRoutes()[0];assert.equal(after.engineering.length,2);assert.ok(after.engineering.every(f=>f.ports&&f.payload.catalogueRecordId===row.id));
 assert.equal(after.nodes.at(-1).x,6000);assert.equal(after.nodes.at(-1).y,lateral);assert.equal(after.nodes.at(-1).z,3000+rise);
 const mid=after.segments[1],a=after.nodes.find(n=>n.id===mid.from),b=after.nodes.find(n=>n.id===mid.to);assert.ok(Math.abs(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)-(5000-2*row.centerToEnd))<1e-6);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getRoutes()[0],before);e.dispose();
});
test('IR25 authored source elbow network translation preserves ports, tangent and identity',async()=>{
 const row=all.get('FITTING').find(r=>r.component==='ELBOW'&&r.angle===90&&r.centerToEnd>0&&r.centerToEnd<1000&&r.odMm>0&&r.size&&!lib.hasConflict(r.id));assert.ok(row);
 const hit=resolver.resolveComponent({...identity(row),recordId:row.id}),e=createRouteEngine();e.createPolyline([{x:0,y:0,z:3000},{x:3000,y:0,z:3000}],{size:row.size,schedule:row.schedule,odMm:row.odMm});
 const before=e.getRoutes()[0],plan=planCatalogueRiser(before,{riseMm:3000,runMm:3000,cornerMode:'catalogue',elbowRecordId:row.id});
 await e.executePrepared(riserCommands(before,plan,hit));const first=e.getRoutes()[0],end=first.nodes.at(-1);
 const next={id:'continued',nodes:[{id:'a',x:end.x,y:end.y,z:end.z},{id:'b',x:end.x+3000,y:end.y,z:end.z}],segments:[{id:'p',from:'a',to:'b',kind:'PIPE'}],spec:first.spec};
 const model={routes:[first,next],components:[],guides:[],connections:[{id:'AB',a:{routeId:first.id,nodeId:end.id},b:{routeId:next.id,nodeId:'a'}}]};
 assert.equal(eligibleConnectedNetwork(model),true,JSON.stringify(first.engineering));
 const x=serializeEngineeringExport('dxf',{model,policy:{exportDxfConnectedNetworkBlock:1}});assert.match(x.text,/GLBPCF_CONNECTED_NETWORK/);assert.deepEqual(readEngineeringDxfProject(x.text).project.model,model);
 const t=translateConnectedNetwork({model},{x:25,y:-50,z:100}).model;assert.deepEqual(t.connections,model.connections);assert.deepEqual(t.routes[0].engineering[0].ports,first.engineering[0].ports);assert.deepEqual(t.routes[0].engineering[0].payload,first.engineering[0].payload);assert.equal(t.routes[0].engineering[0].lastPoint.z,first.engineering[0].lastPoint.z+100);
 for(const edit of [m=>m.routes[0].engineering[0].warning='unresolved',m=>m.routes[0].engineering[0].payload.centerToEnd++,m=>delete m.routes[0].engineering[0].payload.angle,m=>m.routes[0].segments.push({id:'false-corner',from:m.routes[0].engineering[0].ports.center,to:m.routes[0].engineering[0].ports.runOut,kind:'PIPE'}),m=>m.routes[0].nodes.push({id:'island',x:500,y:500,z:500})]){const copy=structuredClone(model);edit(copy);assert.equal(eligibleConnectedNetwork(copy),false);}
 e.dispose();
});

test('IR26 source-backed 45-degree rolling offset to a fixed XYZ destination and undo',async()=>{
 const row=all.get('FITTING').find(r=>r.component==='ELBOW'&&r.angle===45&&r.centerToEnd>0&&r.centerToEnd<1000&&r.odMm>0&&r.size&&!lib.hasConflict(r.id));assert.ok(row,'45-degree catalogue source');
 const hit=resolver.resolveComponent({...identity(row),recordId:row.id});assert.ok(hit.ok);
 const e=createRouteEngine();e.createPolyline([{x:0,y:0,z:3000},{x:3000,y:0,z:3000}],{size:row.size,schedule:row.schedule,odMm:row.odMm});
 const before=e.getRoutes()[0],draft={offsetAngle:45,offsetMode:'target',targetX:11000,targetY:4000,targetZ:6000,cornerMode:'catalogue',elbowRecordId:row.id};
 const plan=planCatalogueRiser(before,draft);assert.equal(plan.advance,5000);assert.equal(plan.run,3000);assert.equal(plan.query.angle,45);assert.ok(Math.abs(plan.diagonal-Math.sqrt(2)*5000)<1e-8);
 assert.throws(()=>planCatalogueRiser(before,{...draft,targetX:7000}),/positive parallel/);
 await e.executePrepared(riserCommands(before,plan,hit));const r=e.getRoutes()[0];assert.equal(r.engineering.length,2);assert.ok(r.engineering.every(f=>f.ports&&f.payload.catalogueRecordId===row.id),JSON.stringify(r.engineering));assert.deepEqual([r.nodes.at(-1).x,r.nodes.at(-1).y,r.nodes.at(-1).z],[11000,4000,6000]);const middle=r.segments[1],a=r.nodes.find(n=>n.id===middle.from),b=r.nodes.find(n=>n.id===middle.to);assert.ok(Math.abs(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)-(Math.sqrt(2)*5000-2*row.centerToEnd))<1e-6);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getRoutes()[0],before);e.dispose();
});

import {planTerminalRoute,terminalRouteQueries} from '../core/engineering/terminal-route-plan.js';
import {catalogueBendFromResolution as terminalBend} from '../hud/catalogue-corner.js';
test('IR27 actual source-backed 45-degree terminal route reaches fixed destination and links atomically',async()=>{
 const row=all.get('FITTING').find(r=>r.component==='ELBOW'&&r.angle===45&&r.centerToEnd>0&&r.centerToEnd<1000&&r.odMm>0&&r.size&&!lib.hasConflict(r.id));assert.ok(row);
 const hit=resolver.resolveComponent({...identity(row),recordId:row.id});assert.ok(hit.ok);
 const e=createRouteEngine(),spec={size:row.size,schedule:row.schedule,odMm:row.odMm};
 const a=e.createPolyline([{x:0,y:0,z:3000},{x:3000,y:0,z:3000}],spec),b=e.createPolyline([{x:11000,y:4000,z:6000},{x:14000,y:4000,z:6000}],spec);
 const [r,s]=e.getRoutes(),cmd={type:'routeToPort',routeId:a,a:{routeId:a,nodeId:r.nodes.at(-1).id},b:{routeId:b,nodeId:s.nodes[0].id},offsetAngle:45};
 const before=structuredClone(e.getState().model),plan=planTerminalRoute(before,cmd),q=terminalRouteQueries(plan,{subtype:row.subtype,endType:row.endType,rating:row.rating})[0];
 const result=await e.executeNetwork({...cmd,bends:{45:terminalBend(q,hit)}});assert.equal(result.connections.length,1,result.warnings.join('; '));
 const out=e.getRoutes().find(x=>x.id===a);assert.equal(out.engineering.length,2);assert.ok(out.engineering.every(x=>x.ports&&x.payload.catalogueRecordId===row.id));assert.deepEqual([out.nodes.at(-1).x,out.nodes.at(-1).y,out.nodes.at(-1).z],[11000,4000,6000]);assert.deepEqual(e.getRoutes().find(x=>x.id===b),s);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);e.dispose();
});

import {createAuthoredNozzle,nozzleBindingWarning} from '../core/engineering/authored-nozzle.js';
for(const [angle,face,root,expected] of [
 [90,{x:5000,y:3500,z:3000},{x:5000,y:4000,z:3000},1],
 [45,{x:15000,y:4000,z:6000},{x:15500,y:4000,z:6000},2],
 [90,{x:15000,y:-4000,z:0},{x:15500,y:-4000,z:0},2]
])test('IR28 physical catalogue nozzle routing '+angle+' '+expected+' bends '+face.y,async()=>{
 const row=all.get('FITTING').find(r=>r.component==='ELBOW'&&r.angle===angle&&r.centerToEnd>0&&r.centerToEnd<1000&&r.odMm>0&&r.size&&!lib.hasConflict(r.id));assert.ok(row);
 const hit=resolver.resolveComponent({...identity(row),recordId:row.id});assert.ok(hit.ok);
 const e=createRouteEngine(),spec={size:row.size,schedule:row.schedule,odMm:row.odMm},rid=e.createPolyline([{x:0,y:0,z:3000},{x:3000,y:0,z:3000}],spec),r=e.getRoutes()[0];
 const nozzle=createAuthoredNozzle({id:'fixed-nozzle',equipment:'E-28',tag:'N1',root,face,odMm:row.odMm,size:row.size});
 await e.executeAsync(createCommand(CommandTypes.ADD_AUTHORED_COMPONENTS,{components:[nozzle]}));
 const before=structuredClone(e.getState().model),cmd={type:'routeToPort',routeId:rid,a:{routeId:rid,nodeId:r.nodes.at(-1).id},nozzleId:nozzle.id,offsetAngle:angle,leadMm:1500};
 const plan=planTerminalRoute(before,cmd),q=terminalRouteQueries(plan,{subtype:row.subtype,endType:row.endType,rating:row.rating})[0],prepared={...cmd,bends:{[angle]:terminalBend(q,hit)}};
 const preview=await e.previewNetwork(prepared);assert.ok(preview.components.some(c=>c.id===nozzle.id&&c.metadata.portRefs?.EP2),preview.warnings.join('; '));assert.deepEqual(e.getState().model,before);
 const result=await e.executeNetwork(prepared),out=e.getRoutes()[0],bound=e.getState().model.components.find(c=>c.id===nozzle.id);assert.ok(bound.metadata.portRefs?.EP2,result.warnings.join('; '));
 assert.equal(out.engineering.length,expected);assert.ok(out.engineering.every(x=>x.ports&&x.payload.catalogueRecordId===row.id));assert.deepEqual(bound.geometry,nozzle.geometry);assert.equal(nozzleBindingWarning(bound,out),null);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);e.dispose();
});

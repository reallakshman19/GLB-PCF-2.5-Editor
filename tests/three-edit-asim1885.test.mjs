import {readAsimFixture} from './three-edit-asim-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readStagedSjson} from '../formats/sjson/staged-sjson-import.js';
import {createRouteEngine} from '../editor/route-engine.js';
const bytes=readAsimFixture();
const roots=JSON.parse(bytes),rows=[];function walk(n){rows.push(n);for(const c of n.children||[])walk(c);}roots.forEach(walk);
const id=n=>String(n.attributes?.REF||n.enrichedAttributes?.nodeId||n.attributes?.NAME||n.name);
let h;function model(){return (h??=readStagedSjson(roots,'ASIM 1885')).project.model;}
test('actual ASIM bytes and independent source inventory',()=>{assert.equal(bytes.length,1785455);assert.equal(rows.length,279);assert.equal(roots.length,13);assert.equal(new Set(rows.map(id)).size,279);});
test('source refs preserve all 139 support occurrences, not assembly display identity',()=>{const m=model(),i=m.uxmlSource.graph.document.sjsonInventory;assert.equal(i.rows.length,279);assert.equal(new Set(i.rows.map(r=>r.id)).size,279);assert.equal(i.counts.SUPPORT,139);assert.equal(i.counts.PIPE,43);assert.equal(i.diagnostics,208);assert.equal(i.branches.length,13);assert.equal(Object.values(m.uxmlSource.graph.components).filter(c=>c.type==='SUPPORT').length,139);});
test('all source pipe endpoints exact and physical source data retained',()=>{const m=model();for(const n of rows.filter(r=>r.type==='PIPE')){const rid='uxml:'+encodeURIComponent(id(n)),r=m.routes.find(r=>r.id===rid);assert.ok(r,rid);for(const [i,p] of [n.attributes.APOS,n.attributes.LPOS].entries())for(const k of ['x','y','z'])assert.equal(r.nodes[i][k],p[k]);const c=m.uxmlSource.graph.components[id(n)];assert.equal(c.rawAttributes.enrichedAttributes.pipeOdMm,n.enrichedAttributes.pipeOdMm);assert.equal(c.rawAttributes.enrichedAttributes.wallThicknessMm,n.enrichedAttributes.wallThicknessMm);}});
test('only explicit ordered coincident branch port links are published',()=>{const g=model().uxmlSource.graph;assert.equal(g.topologyLinks.filter(l=>l.metadata.source==='STAGED-SJSON_BRANCH_ORDER').length,111);for(const l of g.topologyLinks){assert.ok(['STAGED-SJSON_BRANCH_ORDER','STAGED-SJSON_EXPLICIT_BRANCH_REFERENCE'].includes(l.metadata.source));assert.equal(l.anchorIds.length,2);const [a,b]=l.anchorIds.map(id=>g.anchors[id].point);assert.ok(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=1e-6);}});
test('unresolved CREF and original diagnostics remain in source graph',()=>{const g=model().uxmlSource.graph;for(const n of rows.filter(n=>n.attributes?.CREF)){const c=g.components[id(n)];assert.equal(c.rawAttributes.attributes.CREF,n.attributes.CREF);}for(const n of rows.filter(n=>n.type!=='BRANCH'&&n.diagnostics?.length))assert.deepEqual(g.components[id(n)].rawAttributes.diagnostics,n.diagnostics);});
test('actual route engine accepts imported authority and publishes native source components',()=>{const m=model(),e=createRouteEngine();try{e.replaceProject(h.project,{takeUxmlSourceOwnership:true});assert.equal(e.getRoutes().flatMap(r=>r.segments).filter(s=>s.kind==='PIPE').length,43);assert.ok(e.getDerivedComponents().length>=139);assert.equal(e.getState().model.uxmlSource.graph.document.sjsonInventory.rows.length,279);}finally{e.dispose();}});
test('raw branch links and support grouping retain every support occurrence',()=>{const i=model().uxmlSource.graph.document.sjsonInventory;assert.ok(i.relations.length>0);assert.ok(i.relations.some(r=>r.status==='outside-source-scope'));assert.equal(i.supportGroups.flatMap(g=>g.sourceIds).length,139);assert.equal(new Set(i.supportGroups.flatMap(g=>g.sourceIds)).size,139);});
test('source re-ingestion deterministic without mutating fixture',()=>{const before=JSON.stringify(roots),m=model(),again=readStagedSjson(roots,'ASIM 1885').project.model;assert.deepEqual(again.uxmlSource.graph.document.sjsonInventory,m.uxmlSource.graph.document.sjsonInventory);assert.equal(JSON.stringify(roots),before);});

test('reciprocal branch links use exact original ports; no out-of-scope stubs',()=>{const g=model().uxmlSource.graph,i=g.document.sjsonInventory,added=g.topologyLinks.filter(l=>l.metadata.source==='STAGED-SJSON_EXPLICIT_BRANCH_REFERENCE');assert.ok(added.length>=5);assert.equal(i.explicitBranchLinks.length,added.length);for(const l of added){const [a,b]=l.anchorIds.map(k=>g.anchors[k]);assert.deepEqual(a.point,b.point);}assert.ok(i.derivedPorts.length>=3);for(const p of i.derivedPorts){const b=roots.find(x=>x.name===p.branchId);assert.deepEqual(p.point,b.attributes.HPOS);assert.equal(b.attributes.HREF,p.componentId);}});
test('support station observations preserve all 139 records and 37 physical sites',()=>{const i=model().uxmlSource.graph.document.sjsonInventory,s=i.supportStations;assert.equal(s.observations.length,139);assert.equal(s.sites.length,37);assert.equal(s.sites.flatMap(x=>x.sourceIds).length,139);assert.equal(i.supportGroups.length,39);for(const o of s.observations)assert.ok(['unique-geometric-candidate','ambiguous','no-exact-pipe-host','missing-coordinate'].includes(o.status));});

test('real ASIM endpoint preview, connected geometry transaction and undo',async()=>{const {findAsimEndpointEdit}=await import('./three-edit-asim-edit-journey.mjs');model();const e=createRouteEngine();try{e.replaceProject(h.project,{takeUxmlSourceOwnership:true});const before=e.getState().model,c=await findAsimEndpointEdit(e,e.getDerivedComponents());console.log('R06_ASIM_ENDPOINT_CANDIDATE '+JSON.stringify(c));assert.ok(c.command,'No feasible actual source endpoint extension');assert.equal(e.getState().model,before);const result=await e.executeNetwork(c.command);assert.ok(result.routes.length);const n=e.getRoutes().find(r=>r.id===c.routeId).nodes.find(n=>n.id===c.nodeId);assert.ok(Math.hypot(n.x-c.point.x,n.y-c.point.y,n.z-c.point.z)<1e-6);assert.equal(e.getState().model.uxmlSource.graph.document.sjsonInventory.rows.length,279);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);}finally{e.dispose();}});

import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {readEngineeringDxfProject} from '../formats/dxf/engineering-project-record.js';
test('R07 actual ASIM original, edited and undone DXF project reimports preserve source inventory',async()=>{const {findAsimEndpointEdit}=await import('./three-edit-asim-edit-journey.mjs');model();const e=createRouteEngine();try{e.replaceProject(h.project,{takeUxmlSourceOwnership:true});const before=e.getState().model;const verify=(label)=>{const current=e.getState().model,out=serializeEngineeringExport('dxf',{model:current,sourceGraph:current.uxmlSource.graph});assert.equal(out.metrics.projectMetadata,1,JSON.stringify(out.warnings));const restored=readEngineeringDxfProject(out.text);assert.ok(restored.project,JSON.stringify(restored.warnings));const m=restored.project.model;assert.deepEqual(m.uxmlSource.graph.document.sjsonInventory,current.uxmlSource.graph.document.sjsonInventory);assert.deepEqual(m.routes,current.routes);assert.deepEqual(m.connections,current.connections);assert.deepEqual(m.uxmlSource.graph.topologyLinks,current.uxmlSource.graph.topologyLinks);assert.deepEqual(Object.keys(m.uxmlSource.graph.components).sort(),Object.keys(current.uxmlSource.graph.components).sort());for(const [id,c] of Object.entries(current.uxmlSource.graph.components)){assert.deepEqual(m.uxmlSource.graph.components[id].rawAttributes,c.rawAttributes);assert.deepEqual(m.uxmlSource.graph.components[id].sourceRef,c.sourceRef);}assert.deepEqual(m.uxmlSource.graph.anchors,current.uxmlSource.graph.anchors);const inventory=m.uxmlSource.graph.document.sjsonInventory;assert.equal(inventory.rows.length,279);assert.equal(inventory.counts.SUPPORT,139);assert.equal(inventory.supportStations.sites.length,37);assert.equal(new Set(inventory.supportStations.sites.flatMap(s=>s.sourceIds)).size,139);assert.equal(new Set(inventory.rows.map(r=>r.id)).size,279);assert.deepEqual(inventory.supportStations,current.uxmlSource.graph.document.sjsonInventory.supportStations);console.log('R07_ASIM_DXF_REOPEN '+label+' '+out.text.length);};verify('original');const c=await findAsimEndpointEdit(e,e.getDerivedComponents());assert.ok(c.command);await e.executeNetwork(c.command);verify('edited');const edited=e.getState().model;assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);verify('undo');assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model,edited);verify('redo');assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);}finally{e.dispose();}});

import {createAuthoredPortIndex,engineeringNodeKey,contactConnectionPredicate,createContactTopology} from '../core/engineering/authored-port-index.js';
import {routeModelToComponents} from '../editor/route-engine-utils.js';
import {EngineeringDiagnostics} from '../core/engineering/network-diagnostics.js';
import {buildEngineeringExportGraph} from '../formats/engineering/export-graph.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {graphToGenericComponents} from '../core/geometry/geometry-view.js';
import {cegToUxmlXml,uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
const gapMm=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
function verifyGasketAuthority(m){
 const source=m.uxmlSource.graph,report=source.document.sjsonInventory.gasketConnectivity,bySource=new Map(m.uxmlSource.projectionIds.map(([live,id])=>[id,live])),components=new Map(routeModelToComponents(m.routes,m.components,m.guides).map(c=>[c.id,c])),index=createAuthoredPortIndex(m),nodes=new Map(m.routes.map(r=>[r.id,new Map(r.nodes.map(n=>[n.id,n]))])),refs=(id,role)=>index.refsFor(components.get(bySource.get(id))).find(r=>r.role===role),point=r=>nodes.get(r.routeId)?.get(r.nodeId);
 assert.equal(report.gaskets.length,22);assert.equal(report.gaskets.filter(g=>g.previousId&&g.nextId).length,17);assert.equal(report.terminal.length,5);assert.deepEqual(report.adjacent,{pairs:114,coincident:111,missing:0});assert.deepEqual(report.gaps.map(g=>Math.round(g.gapMm*1000)/1000).sort((a,b)=>a-b),[400,424.264,610]);
 const topology=createContactTopology(m),connected=contactConnectionPredicate(topology.connectionPairs),portEntity=(id,role)=>{const ref=refs(id,role);assert.ok(ref,id+'/'+role);return {type:components.get(bySource.get(id)).type,portNodeKeys:[engineeringNodeKey(ref.routeId,ref.nodeId)]};};
 for(const g of report.gaskets){const c=components.get(bySource.get(g.id)),a=refs(g.id,'EP1'),b=refs(g.id,'EP2');assert.ok(c&&a&&b,g.id);assert.notDeepEqual(a,b);assert.ok(Math.abs(gapMm(point(a),point(b))-3.2)<1e-6,g.id);assert.ok(Math.abs(gapMm(c.geometry.ep1,c.geometry.ep2)-3.2)<1e-6,g.id);
  if(g.previousId){assert.equal(g.headGapMm,0);assert.ok(connected(portEntity(g.previousId,'EP2'),portEntity(g.id,'EP1')),g.id+' head');}
  if(g.nextId){assert.equal(g.tailGapMm,0);assert.ok(connected(portEntity(g.id,'EP2'),portEntity(g.nextId,'EP1')),g.id+' tail');}
 }
 for(const g of report.gaps)assert.equal(connected(portEntity(g.from,'EP2'),portEntity(g.to,'EP1')),false,'genuine gap must not be linked');
 const managed=new Set(m.uxmlSource.managedLinks);for(const [i,l] of source.topologyLinks.entries())if(l.metadata?.source?.startsWith('STAGED-SJSON'))assert.ok(managed.has(i),'source link missing editable ownership '+l.id);
 const terminalCounts=Object.fromEntries([...new Set(report.terminal.map(t=>t.status))].map(s=>[s,report.terminal.filter(t=>t.status===s).length]));assert.deepEqual(terminalCounts,{'explicit-source-link':1,'outside-source-scope':3,'unspecified-terminal':1});
 return {gaskets:report.gaskets.length,internal:17,terminalCounts,sourceLinks:source.topologyLinks.length,managedLinks:managed.size,routeCount:m.routes.length,connections:m.connections.length,genuineGaps:report.gaps.map(g=>g.gapMm)};
}
test('R28-GASK actual 1885 all 22 gasket bodies, 17 internal interfaces, 5 terminals and 3 real gaps',async()=>{
 const m=model(),before=JSON.stringify(m),summary=verifyGasketAuthority(m);console.log('R28_GASKET_EDITABLE '+JSON.stringify(summary));assert.equal(JSON.stringify(m),before);
 const d=new EngineeringDiagnostics();for(const r of m.routes)d.updateRoute(r);d.updateConnections(m.connections);d.updateInline(m.components);const diagnostic=await d.result();console.log('R28_GASKET_DIAGNOSTICS '+JSON.stringify({counts:diagnostic.counts,networkCount:diagnostic.networkCount,pipeCount:diagnostic.pipeCount}));assert.equal(diagnostic.counts.CONNECTION_GAP??0,0);assert.equal(diagnostic.counts.BROKEN_LINK??0,0);assert.equal(diagnostic.counts.ISOLATED_NODE??0,0);
 const out=buildEngineeringExportGraph({model:m}),reopened=hydrateEditableUxml({ceg:out,components:graphToGenericComponents(out)},'gasket source exchange',{takeOwnership:true}).project.model;verifyGasketAuthority(reopened);
 const native=uxmlToCeg(cegToUxmlXml(out),{skipCatalogueEnrichment:true,deferGeometry:false}),nativeModel=hydrateEditableUxml(native,'gasket native exchange',{takeOwnership:true}).project.model;verifyGasketAuthority(nativeModel);console.log('R28_GASKET_NATIVE_EXCHANGE '+JSON.stringify({gaskets:22,sourceLinks:nativeModel.uxmlSource.graph.topologyLinks.length,managedLinks:nativeModel.uxmlSource.managedLinks.length}));
 assert.equal(m.uxmlSource.graph.document.sjsonInventory.rows.length,279);assert.equal(m.uxmlSource.graph.document.sjsonInventory.counts.SUPPORT,139);
});

import {inspectTopoFix,topofixPortModel,portCompatibility} from '../core/engineering/topofix-port-audit.js';
test('TopoFix actual 1885 source distinguishes gasket body from joint and retains genuine gaps',()=>{
 const m=model(),snapshot=JSON.stringify(m),p=topofixPortModel(m),a=inspectTopoFix(m,25),gaskets=[...p.byId.values()].filter(c=>c.type==='GASKET');assert.equal(gaskets.length,22);
 for(const g of gaskets){assert.equal(g.ports.length,2);assert.ok(Math.abs(gapMm(g.ports[0].point,g.ports[1].point)-3.2)<1e-6);assert.ok(!a.eligible.some(x=>x.a===g.ports[0].key&&x.b===g.ports[1].key||x.b===g.ports[0].key&&x.a===g.ports[1].key));}
 assert.ok(a.review.filter(x=>[400,424.264,610].includes(Math.round(x.gapMm*1000)/1000)).length>=3);assert.ok(a.eligible.every(x=>x.gapMm<=25+1e-9));assert.equal(JSON.stringify(m),snapshot);assert.throws(()=>inspectTopoFix(m,25.0001));console.log('R28_TOPOFIX_1885 '+JSON.stringify({ports:a.ports,existing:a.existing.length,eligible:a.eligible.length,review:a.review.length,unmatched:a.unmatched.length,unresolved:a.unresolved.length}));
});

import {inspectShortElements} from '../core/engineering/topofix-short-elements.js';
test('TopoFix B actual source short owners and declared junction inventory are read only',()=>{
 const m=model(),before=JSON.stringify(m),p=topofixPortModel(m),rows=inspectShortElements(m,6),gaskets=rows.filter(r=>r.type==='GASKET');
 assert.equal(gaskets.length,22);assert.ok(gaskets.every(r=>Math.abs(r.lengthMm-3.2)<1e-6));assert.ok(gaskets.filter(r=>r.eligible).length<=17);assert.equal(inspectShortElements(m,3.199).filter(r=>r.type==='GASKET').length,0);assert.throws(()=>inspectShortElements(m,6.001));assert.equal(JSON.stringify(m),before);console.log('TOPOFIX_B_1885 '+JSON.stringify({gaskets:gaskets.length,eligible:gaskets.filter(r=>r.eligible).length,declared:p.declared.size,review:gaskets.filter(r=>!r.eligible).map(r=>({id:r.sourceId,reason:r.reason}))}));
});

import {inspectGeneratedDuplicates} from '../core/engineering/topofix-generated-duplicates.js';
test('TopoFix C actual 1885 generated duplicates: 3 exact source witnesses, native removal and reconnection, original support custody, undo/redo and export',async()=>{
 model();const e=createRouteEngine();try{e.replaceProject(h.project,{takeUxmlSourceOwnership:true});const initial=e.getState().model,diag=async m=>{const d=new EngineeringDiagnostics();for(const r of m.routes)d.updateRoute(r);d.updateConnections(m.connections);d.updateInline(m.components);return d.result();},before=await diag(initial),candidates=inspectGeneratedDuplicates(initial,topofixPortModel(initial));
 assert.equal(candidates.length,3);assert.ok(candidates.every(x=>x.eligible),JSON.stringify(candidates));assert.deepEqual(candidates.map(c=>Math.round(c.lengthMm*1000)/1000).sort((a,b)=>a-b),[400,424.264,610]);
 for(const c of candidates){const current=e.getState().model,command={type:'topoFixDuplicate',sourceId:c.id,retainedSourceId:c.retainedSourceId,limitMm:25},preview=await e.previewNetwork(command);assert.deepEqual(preview.warnings,[]);assert.equal(e.getState().model,current);const result=await e.executeNetwork(command);assert.deepEqual(result.warnings,[]);assert.equal(result.removedRouteIds.length,1);}
 const corrected=e.getState().model,after=await diag(corrected),audit=inspectTopoFix(corrected,25);assert.equal(audit.duplicates.length,0);assert.equal(audit.findings.filter(f=>[400,424.264,610].includes(Math.round(f.gapMm*1000)/1000)).length,0);assert.equal(after.pipeCount,40);assert.equal(corrected.uxmlSource.graph.document.topofixRemovals.length,3);assert.equal(corrected.uxmlSource.graph.document.sjsonInventory.rows.length,279);assert.equal(corrected.uxmlSource.graph.document.sjsonInventory.counts.SUPPORT,139);
 const live=routeModelToComponents(corrected.routes,corrected.components,corrected.guides);assert.equal(live.filter(c=>c.type==='GASKET').length,22);assert.equal(live.filter(c=>c.type==='SUPPORT').length,139);assert.ok(live.filter(c=>c.type==='GASKET').every(c=>Math.abs(gapMm(c.geometry.ep1,c.geometry.ep2)-3.2)<1e-6));
 const support=corrected.uxmlSource.graph.document.sjsonInventory.supportStations.observations.find(s=>s.id==='=1006649732/51254');assert.ok(support.historicalCandidates?.length);assert.equal(after.counts.BROKEN_LINK??0,0);assert.equal(after.counts.CONNECTION_GAP??0,0);assert.ok(after.networkCount<before.networkCount);
 const graph=buildEngineeringExportGraph({model:corrected});assert.equal(graph.document.topofixRemovals.length,3);assert.ok(candidates.every(c=>!graph.components[c.id]&&graph.components[c.retainedSourceId]));
 console.log('TOPOFIX_C_1885_BEFORE_AFTER '+JSON.stringify({before:{counts:before.counts,networks:before.networkCount,pipes:before.pipeCount},after:{counts:after.counts,networks:after.networkCount,pipes:after.pipeCount},duplicates:3,gaskets:22,supports:139,sourceInventory:279,links:corrected.connections.length}));
 for(let i=0;i<3;i++)assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,initial);for(let i=0;i<3;i++)assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model,corrected);
 }finally{e.dispose();}
});
test('TopoFix C 30 actual-source port policy variants: inclusive 25, OD/bore, facing and closure',()=>{
 const p=topofixPortModel(model()),pairs=[...p.adjacent.values()].filter(([a,b])=>!portCompatibility(a,b)).slice(0,5);assert.equal(pairs.length,5);
 for(const [a,b] of pairs){assert.equal(portCompatibility(a,b),null);assert.ok(portCompatibility(a,{...b,od:a.od+.5001}));assert.ok(portCompatibility(a,{...b,normal:a.normal}));assert.ok(portCompatibility(a,{...b,closed:true}));assert.ok(portCompatibility(a,{...b,normal:[0,0,0]}));assert.ok(portCompatibility(a,{...b,od:null}));}
});

import {finitePipeEnvelope} from '../core/engineering/finite-pipe-envelope.js';
test('TopoFix D actual 1885 envelope RCA preserves every screening witness',async()=>{
 const m=model(),d=new EngineeringDiagnostics();for(const r of m.routes)d.updateRoute(r);d.updateConnections(m.connections);d.updateInline(m.components);const result=await d.result(),a=result.pipeEnvelopeAssessment;
 assert.equal(a.capsuleCandidates,15);assert.equal(a.counts.FLAT_END_FACE_CONTACT,10);assert.equal(a.counts.SEPARATED_FLAT_ENVELOPES,5);assert.equal(result.counts.PIPE_OVERLAP??0,0);assert.equal(a.rows.length,15);assert.equal(a.rows.filter(r=>r.classification==='FLAT_END_FACE_CONTACT'&&r.connectionIntent==='SOURCE_JUNCTION').length,10);console.log('TOPOFIX_D_1885_ENVELOPES '+JSON.stringify(a));
});
test('TopoFix D finite pipe envelope 30 analytic translation/orientation witnesses',()=>{
 for(const axis of ['x','y','z'])for(const origin of [0,1000000])for(const [gap,classification] of [[-25,'POSITIVE_PARALLEL_ENVELOPE_OVERLAP'],[0,'FLAT_END_FACE_CONTACT'],[3.2,'SEPARATED_FLAT_ENVELOPES'],[25,'SEPARATED_FLAT_ENVELOPES'],[150,'SEPARATED_FLAT_ENVELOPES']]){
  const p=t=>({...{x:origin,y:-origin,z:origin},[axis]:origin+t}),a={a:p(0),b:p(100),radius:84.15},b={a:p(100+gap),b:p(200+gap),radius:84.15};
  assert.equal(finitePipeEnvelope(a,b).classification,classification);assert.equal(finitePipeEnvelope(b,a).classification,classification);
 }
 const a={a:{x:0,y:0,z:0},b:{x:100,y:0,z:0},radius:10},b={a:{x:50,y:-50,z:0},b:{x:50,y:50,z:0},radius:10};assert.equal(finitePipeEnvelope(a,b).classification,'UNRESOLVED_NONPARALLEL_ENVELOPE');
});

import {resolveViewportEndpoints} from '../editor/viewport-endpoint-intent.js';
test('R01 all 43 actual source pipes resolve exact editable identities',()=>{
 const m=model(),projected=routeModelToComponents(m.routes,m.components,m.guides),byId=new Map(projected.map(c=>[c.id,c])),mapping=new Map(m.uxmlSource.projectionIds.map(([live,source])=>[source,live]));
 const sourcePipes=m.uxmlSource.graph.document.sjsonInventory.rows.filter(r=>r.type==='PIPE');
 assert.equal(sourcePipes.length,43);
 for(const row of sourcePipes){const c=byId.get(mapping.get(row.id));assert.ok(c,row.id);const ctx=resolveViewportEndpoints(m,c);assert.ok(ctx,row.id);assert.equal(ctx.segment.uxmlSourceId,row.id);assert.deepEqual(resolveViewportEndpoints(m,{id:c.id}).nodes,ctx.nodes);}
});
test('R01 real ASIM copy has stable preview IDs, scoped delete removes obsolete links, undo restores source',async()=>{
 model();const e=createRouteEngine();try{
 e.replaceProject(h.project,{takeUxmlSourceOwnership:true});const before=e.getState().model;
 const c=e.getDerivedComponents().find(c=>c.type==='PIPE'&&resolveViewportEndpoints(before,c));assert.ok(c);
 const ctx=resolveViewportEndpoints(before,c),command={type:'copyNetwork',copyId:'r01-real-asim-copy',routeId:ctx.route.id,dx:2000,dy:0,dz:0};
 const p=await e.previewNetwork(command);assert.ok(p.routes.length);assert.equal(e.getState().model,before);
 const result=await e.executeNetwork(command);assert.deepEqual(result.routes.map(r=>r.id),p.routes.map(r=>r.id));assert.deepEqual(result.routes,p.routes);assert.ok(e.getRoutes().length>before.routes.length);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
 const deleteCommand={type:'deletePipeScope',routeId:ctx.route.id,segmentId:ctx.segment.id},d=await e.previewNetwork(deleteCommand);
 assert.ok(d.removedRouteIds.includes(ctx.route.id));const oldRefs=before.connections.filter(l=>l.a.routeId===ctx.route.id||l.b.routeId===ctx.route.id);
 await e.executeNetwork(deleteCommand);const after=e.getState().model;
 assert.ok(!after.routes.some(r=>r.id===ctx.route.id));assert.ok(after.connections.every(l=>l.a.routeId!==ctx.route.id&&l.b.routeId!==ctx.route.id));assert.equal(after.connections.length,before.connections.length-oldRefs.length);
 for(const v of after.components){assert.ok(Object.values(v.metadata?.portRefs||{}).every(r=>r?.routeId!==ctx.route.id));const old=before.components.find(x=>x.id===v.id);assert.deepEqual(v.geometry,old.geometry);}
 assert.equal(after.uxmlSource.graph.document.sjsonInventory.rows.length,279);
 const removedSource=before.uxmlSource.projectionIds.find(([live])=>live===c.id)?.[1];assert.ok(removedSource);const receipt=after.uxmlSource.graph.document.sourceEditReceipts.at(-1);assert.equal(receipt.sourceId,removedSource);assert.equal(receipt.removesSourceOwner,true);const graph=buildEngineeringExportGraph({model:after});assert.ok(!graph.components[removedSource]);assert.ok(graph.topologyLinks.every(l=>l.anchorIds.every(id=>Object.hasOwn(graph.anchors,id))));assert.equal(graph.document.sourceEditReceipts.at(-1).sourceId,removedSource);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model,after);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);
 }finally{e.dispose();}
});

import {createThreeEditIdentityIndex} from '../js/ui/three-edit-identity.js';
test('R02 full actual ASIM source identity and physical gasket inventory',()=>{
 const m=model(),components=routeModelToComponents(m.routes,m.components,m.guides),index=createThreeEditIdentityIndex(m,components),audit=index.audit();
 assert.equal(audit.total,279);assert.equal(audit.counts.BRANCH_METADATA,13);
 assert.equal(Object.values(audit.counts).reduce((s,n)=>s+n,0),279);
 assert.equal(audit.rows.filter(r=>r.type==='PIPE'&&r.state==='LIVE').length,43);
 assert.equal(audit.rows.filter(r=>r.type==='SUPPORT'&&r.state==='LIVE').length,139);
 for(const row of audit.rows.filter(r=>r.state==='LIVE')){assert.equal(index.resolve(row.liveIds[0]),row.liveIds[0]);assert.ok(index.match(row.liveIds[0],row.liveIds[0]));assert.ok(index.match(row.liveIds[0],row.id));}
 const report=inspectTopoFix(m,25);assert.equal(report.gasketBodies.length,22);assert.ok(report.gasketBodies.every(g=>g.state==='PHYSICAL_GASKET_BODY'&&Math.abs(g.thicknessMm-3.2)<1e-6));
 assert.ok(report.findings.every(f=>Number.isFinite(f.gapMm)&&((f.axialMm===null&&f.lateralMm===null)||Math.abs(Math.hypot(f.axialMm,f.lateralMm)-f.gapMm)<1e-6)));
 console.log('R02_ASIM_IDENTITY_GASKETS '+JSON.stringify({counts:audit.counts,gaskets:report.gasketBodies.length,duplicates:report.duplicates.length,connectedSeparations:report.existingSeparations.length}));
});

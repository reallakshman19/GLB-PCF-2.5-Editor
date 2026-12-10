import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {elevationUnresolved} from '../editor/route-elevation.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
const p=(x,y,z)=>({x,y,...(z===undefined?{}:{z})}),spec={size:'100',odMm:114.3,wallThicknessMm:6.02},warning=c=>c.attributes['ENGINEERING-ELEVATION-STATUS']==='UNRESOLVED';
const run=(e,type,payload)=>e.executePrepared([{type,payload}]);
test('IR19 spatial split preserves unresolved datum through both derived spans and project reopen',async()=>{
 const e=createRouteEngine(),rid=e.createPolyline([p(0,0),p(3000,0,4000)],spec),r=e.getRoutes()[0];
 await run(e,'ROUTE_SPLIT_SEGMENT',{routeId:rid,segmentId:r.segments[0].id,point:p(1500,0,2000),nodeId:'middle'});
 const next=e.getRoutes()[0],n=next.nodes.find(n=>n.id==='middle');assert.ok(elevationUnresolved(n));assert.equal(n.z,2000);
 assert.equal(e.getDerivedComponents().filter(c=>c.type==='PIPE'&&warning(c)).length,2);
 assert.deepEqual(parseProject(serializeProject(createProject(e.getState()))).project.model.routes[0],next);
 assert.equal(await e.undoAsync(),true);assert.equal(e.getRoutes()[0].segments.length,1);
});
test('IR19 oblique hosted valve trim and fitting projection retain provisional datum',async()=>{
 const e=createRouteEngine(),rid=e.createPolyline([p(0,0),p(3000,4000,1000)],spec),r=e.getRoutes()[0];
 await run(e,'INSERT_PIPE_ATTACHMENT',{routeId:rid,segmentId:r.segments[0].id,id:'valve',component:'VALVE',length:200,stationMm:1000});
 const next=e.getRoutes()[0],record=next.engineering[0];assert.ok(record.ports);for(const id of Object.values(record.ports))assert.ok(elevationUnresolved(next.nodes.find(n=>n.id===id)));
 assert.ok(warning(e.getDerivedComponents().find(c=>c.attributes.ENGINEERING_ATTACHMENT_ID==='valve')));
 assert.equal(await e.undoAsync(),true);assert.equal(e.getRoutes()[0].segments.length,1);
});
test('IR19 tee branch inherits datum but explicitly authored known route remains known',async()=>{
 const e=createRouteEngine(),rid=e.createPolyline([p(0,0),p(3000,0,0)],spec),r=e.getRoutes()[0];
 await run(e,'INSERT_PIPE_ATTACHMENT',{routeId:rid,segmentId:r.segments[0].id,id:'tee',component:'TEE',length:200,stationMm:1000,branchLength:300,branchDirection:{x:0,y:0,z:1},branchSize:'50',branchOdMm:60.3,branchWallThicknessMm:3.91});
 const a=e.getRoutes()[0].engineering[0];assert.ok(a.ports?.branch);
 await run(e,'EXTEND_TEE_BRANCH',{routeId:rid,id:'tee',dx:0,dy:0,dz:500,nodeId:'branch-end'});
 assert.ok(elevationUnresolved(e.getRoutes()[0].nodes.find(n=>n.id==='branch-end')));
 const known=e.createPolyline([p(0,2000,0),p(1000,2000,0)],spec);
 assert.ok(e.getDerivedComponents().filter(c=>c.attributes.ROUTE_ID===known).every(c=>!warning(c)));
});

import {createAuthoredNozzle,nozzleBindingWarning} from '../core/engineering/authored-nozzle.js';
import {planTerminalRoute} from '../core/engineering/terminal-route-plan.js';
import {planReplacementFit} from '../core/engineering/replacement-fit-plan.js';
import {physicalTerminalPreview} from '../js/ui/designer-terminal-preview.js';
const n28=(x,y=0,z=0)=>({x,y,z});
const nozzle28=(root,face,odMm=114.3)=>createAuthoredNozzle({id:'N28',equipment:'E28',tag:'N1',root,face,odMm,wallThicknessMm:6.02,size:'100'});
async function model28(root,face,od){const e=createRouteEngine(),rid=e.createPolyline([n28(0),n28(1000)],{size:'100',odMm:114.3,wallThicknessMm:6.02}),route=e.getRoutes()[0],nozzle=nozzle28(root,face,od);await e.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[nozzle]}});return {e,rid,route,nozzle,cmd:{type:'routeToPort',routeId:rid,a:{routeId:rid,nodeId:route.nodes.at(-1).id},nozzleId:nozzle.id}};}
test('IR28 straight fixed nozzle binding, actual prepared preview, reopen and atomic undo',async()=>{
 const {e,rid,nozzle,cmd}=await model28(n28(4000),n28(3500));const before=e.getState().model,preview=await e.previewNetwork(cmd);assert.equal(e.getState().model,before);
 assert.ok(physicalTerminalPreview(before,preview,rid).some(r=>r.kind==='pipe'));
 await e.executeNetwork(cmd);const model=e.getState().model,bound=model.components.find(c=>c.id===nozzle.id),route=e.getRoutes()[0];assert.deepEqual(bound.geometry,nozzle.geometry);assert.equal(nozzleBindingWarning(bound,route),null);assert.equal(bound.metadata.portRefs.EP2.nodeId,route.nodes.at(-1).id);
 assert.deepEqual(parseProject(serializeProject(createProject(e.getState()))).project.model.components,model.components);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);e.dispose();
});
test('IR28 incompatible nozzle OD or opposed approach retains original model',async()=>{
 for(const [root,face,od] of [[n28(4000),n28(3500),168.3],[n28(3000),n28(3500),114.3]]){const {e,cmd}=await model28(root,face,od),before=e.getState().model;const r=await e.executeNetwork(cmd);assert.equal(r.routes.length,0);assert.equal(e.getState().model,before);e.dispose();}
});
test('IR28 explicit nozzle frame supports one-elbow and parallel 45/90 plans without moving equipment',async()=>{
 for(const [root,face,angle,kind] of [[n28(3000,3000),n28(3000,2500),90,'single-elbow'],[n28(8000,3000),n28(7500,3000),45,'parallel-offset'],[n28(8000,3000,4000),n28(7500,3000,4000),90,'parallel-offset']]){const {e,cmd,nozzle}=await model28(root,face);const plan=planTerminalRoute(e.getState().model,{...cmd,offsetAngle:angle,leadMm:500});assert.equal(plan.kind,kind);assert.deepEqual(plan.steps.at(-1).point,nozzle.geometry.ep2);e.dispose();}
});
test('IR28 connected fixed nozzle cannot move with a pipe endpoint edit',async()=>{
 const {e,cmd,rid}=await model28(n28(4000),n28(3500));await e.executeNetwork(cmd);const before=e.getState().model,route=e.getRoutes()[0],end=route.nodes.at(-1);await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:rid,nodeId:end.id,absolute:n28(3600)}}]);assert.deepEqual(e.getState().model.routes,before.routes);assert.deepEqual(e.getState().model.components,before.components);e.dispose();
});
function tee28(){return {id:'T',spec:{size:'100',odMm:114.3},nodes:[{id:'l',...n28(-1000)},{id:'a',...n28(0)},{id:'b',...n28(200)},{id:'r',...n28(1200)},{id:'c',...n28(100,150)},{id:'d',...n28(100,1000),fixed:true}],segments:[{id:'s1',kind:'PIPE',from:'l',to:'a'},{id:'s2',kind:'PIPE',from:'b',to:'r'},{id:'s3',kind:'PIPE',from:'c',to:'d'}],engineering:[{id:'tee',type:'TEE',ports:{runIn:'a',runOut:'b',branch:'c'},payload:{size:'100',branchSize:'50',length:200,branchLength:150}}]};}
test('IR28 centre-fixed tee replacement adjusts physical branch length with remote fixed anchor retained',()=>{const r=tee28(),fit=planReplacementFit(r,r.engineering[0],{component:'TEE',size:'100',branchSize:'50',length:240,branchLength:250},{placementMode:'centre'});assert.ok(fit.ok,fit.reason);assert.equal(fit.nodes.find(n=>n.id==='a').x,-20);assert.equal(fit.nodes.find(n=>n.id==='b').x,220);assert.equal(fit.nodes.find(n=>n.id==='c').y,250);assert.deepEqual(fit.nodes.find(n=>n.id==='d'),r.nodes.at(-1));});
test('IR28 linked tee branch and noncollinear branch movement do not stretch existing geometry',()=>{const r=tee28(),payload={component:'TEE',size:'100',branchSize:'50',length:240,branchLength:250};for(const opts of [{placementMode:'centre',protectedPorts:['c']},{placementMode:'inlet'}]){const fit=planReplacementFit(r,r.engineering[0],payload,opts);assert.equal(fit.ok,false);assert.equal(fit.nodes,r.nodes);}});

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

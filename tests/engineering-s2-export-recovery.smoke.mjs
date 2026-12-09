import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
import {componentArc} from '../formats/dxf/ceg-native-entities.js';
import {conicBasis,conicPoint} from '../geometry/cad/affine3d.js';
const p=(x,y,z)=>({x,y,z});
const close=(a,b)=>assert.ok(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<1e-8);
test('IR-S2-C3 CF01 OCS native arc endpoints and sweep, three planes and signed XY traversal',()=>{
 for(const [a,c,b,n,clockwise] of [
  [p(110,20,30),p(10,20,30),p(10,120,30),p(0,0,1),false],
  [p(10,120,30),p(10,20,30),p(10,20,130),p(1,0,0),false],
  [p(110,20,30),p(10,20,30),p(10,20,130),p(0,-1,0),false],
  [p(110,20,30),p(10,20,30),p(10,120,30),p(0,0,1),true]
 ]){
  const arc=componentArc({anchorIds:['a','c','b'],derived:{extrusion:n,clockwise}}, {a:{point:a,role:'EP1'},c:{point:c,role:'CP'},b:{point:b,role:'EP2'}});
  assert.ok(arc);const basis=conicBasis({type:'ARC',geometry:arc.geometry});close(conicPoint(basis,basis.start),a);close(conicPoint(basis,basis.start+basis.sweep),b);
  assert.ok(Math.abs(basis.sweep-(clockwise?Math.PI*1.5:Math.PI/2))<1e-10);
 }
});
test('IR-S2-C3 GF01 native circle and GF02 invalid circular geometry',()=>{
 const anchors={a:{point:p(1,0,0)},c:{point:p(0,0,0)},b:{point:p(1,0,0)}};
 const circle=componentArc({anchorIds:['a','c','b'],derived:{closed:true,extrusion:p(0,0,1)}},anchors);
 assert.equal(circle.writer.type,'CIRCLE');assert.equal(circle.geometry.radius,1);
 assert.equal(componentArc({anchorIds:['a','c','b'],derived:{}},anchors),null);
 assert.equal(componentArc({anchorIds:['a','c','b'],derived:{}},{...anchors,b:{point:p(0,2,0)}}),null);
});
test('IR-S2-D actual authority + portable recovery preserves identity and exact model across 100 cycles',async()=>{
 const engine=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});
 try{
  const routeId=engine.createPolyline([p(0,0,0),p(1000,0,0),p(2000,0,0)],{size:'100'},{routeId:'recovery'});
  const nodeId=engine.getActiveRoute().nodes[1].id,otherId=engine.createPolyline([p(0,300,0),p(1000,300,0)],{}, {routeId:'unaffected'});
  const source=engine.getRoutes().find(r=>r.id===otherId),baseline=engine.getRoutes().find(r=>r.id===routeId);
  for(let i=1;i<=100;i++){
   const dz=i%3+1,command={type:'ROUTE_NODE_MOVE',payload:{routeId,nodeId,dz}};
   await engine.executePrepared([command]);const state=engine.getState(),route=engine.getRoutes().find(r=>r.id===routeId);
   assert.equal(route.nodes[1].z,dz);assert.deepEqual(engine.getRoutes().find(r=>r.id===otherId),source);
   const text=serializeProject(createProject(state,'IR-S2-D'),{compact:true}),recovered=parseProject(text);
   assert.deepEqual(recovered.project.model.routes,state.model.routes);assert.equal(recovered.warnings.length,0);
   assert.equal(await engine.undoAsync(),true);assert.deepEqual(engine.getRoutes().find(r=>r.id===routeId),baseline);
   assert.equal(await engine.redoAsync(),true);assert.deepEqual(engine.getRoutes().find(r=>r.id===routeId),route);
   // Restore the actual persisted representation in a fresh authority epoch,
   // then execute the recovered history rather than merely comparing JSON.
   engine.replaceProject(recovered.project);assert.equal(await engine.undoAsync(),true);assert.deepEqual(engine.getRoutes().find(r=>r.id===routeId),baseline);
  }
 }finally{engine.dispose();}
});

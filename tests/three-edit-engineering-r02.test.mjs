import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {resolveViewportEndpoints,viewportEndpointCommand} from '../editor/viewport-endpoint-intent.js';
const p=(x,y,z)=>({x,y,z});
for(const [label,d] of [['X',p(1000,0,0)],['Y',p(0,1000,0)],['Z',p(0,0,1000)]]){
 for(const factor of [0.75,1.25,1.5,2])test('3D Edit endpoint intent and real route transaction '+label+' '+factor,async()=>{
  const e=createRouteEngine();
  try{
   e.createPolyline([p(0,0,0),d],{size:'100',odMm:114.3,wallThicknessMm:6.02});
   const r=e.getRoutes()[0],model=e.getState().model,component={attributes:{ROUTE_ID:r.id,SEGMENT_ID:r.segments[0].id}},context=resolveViewportEndpoints(model,component);
   const target=p(d.x*factor,d.y*factor,d.z*factor),cmd=viewportEndpointCommand(context,1,target);
   const preview=await e.previewNetwork(cmd);assert.equal(e.getState().model,model);assert.ok(preview.routes.length);
   const result=await e.executeNetwork(cmd);assert.ok(result.routes.length);
   const updated=e.getRoutes()[0];assert.deepEqual(updated.nodes[0],r.nodes[0]);const n=updated.nodes.at(-1);
   assert.deepEqual(p(n.x,n.y,n.z),target);assert.equal(updated.spec.odMm,r.spec.odMm);assert.equal(updated.spec.wallThicknessMm,r.spec.wallThicknessMm);
   const committed=e.getState().model;assert.deepEqual(preview.routes,result.routes);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,model);assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model,committed);
  }finally{e.dispose();}
 });
}

for(const axis of ['x','y','z'])for(const displacement of [-250,-25,25,250])test('R10 connected translation '+axis+' '+displacement,async()=>{const e=createRouteEngine();try{const start=p(0,0,0),joint=p(1000,0,0),end=p(2000,0,0),a=e.createPolyline([start,joint],{size:'100',odMm:114.3,wallThicknessMm:6.02}),b=e.createPolyline([joint,end],{size:'100',odMm:114.3,wallThicknessMm:6.02}),[r,s]=e.getRoutes();await e.executeNetwork({type:'routeToPort',routeId:a,a:{routeId:a,nodeId:r.nodes.at(-1).id},b:{routeId:b,nodeId:s.nodes[0].id},offsetAngle:''});const before=e.getState().model,delta={dx:0,dy:0,dz:0};delta['d'+axis]=displacement;const cmd={type:'translate',routeId:a,...delta},preview=await e.previewNetwork(cmd);assert.equal(e.getState().model,before);assert.equal(preview.routes.length,2);const result=await e.executeNetwork(cmd);assert.deepEqual(preview.routes,result.routes);for(const route of e.getRoutes()){const old=before.routes.find(x=>x.id===route.id);for(const n of route.nodes){const orig=old.nodes.find(x=>x.id===n.id);for(const k of ['x','y','z'])assert.equal(n[k],orig[k]+(k===axis?displacement:0));}}assert.deepEqual(e.getState().model.connections,before.connections);const after=e.getState().model;assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);assert.equal(await e.redoAsync(),true);assert.deepEqual(e.getState().model,after);}finally{e.dispose();}});

import {IndependentRouteProjection} from '../js/renderer/independent-route-projection.js';
test('R12 independent projection retains unaffected rows, matches authoritative geometry through edit undo redo and structure',async()=>{const e=createRouteEngine();try{const ids=[];for(let i=0;i<10;i++)ids.push(e.createPolyline([p(0,i*2000,0),p(1000,i*2000,0)],{size:'100',odMm:114.3,wallThicknessMm:6.02}));const source=[],projection=new IndependentRouteProjection(),read=()=>e.getDerivedComponents();projection.reset(e.getState().model,source,read());const unchanged=projection.rows.find(c=>c.attributes.ROUTE_ID===ids[9]),route=e.getRoutes()[0],cmd={type:'translate',routeId:route.id,dx:0,dy:0,dz:25};let materializations=0;const observe=()=>projection.update(e.getState().model,source,()=>{materializations++;return read();});await e.executeNetwork(cmd);let next=observe();assert.equal(next.full,false);assert.equal(next.changes.length,1);assert.equal(materializations,0);assert.equal(next.rows.find(c=>c.id===unchanged.id),unchanged);assert.deepEqual(next.rows,read());await e.undoAsync();assert.deepEqual(observe().rows,read());await e.redoAsync();assert.deepEqual(observe().rows,read());assert.equal(materializations,0);e.createPolyline([p(0,30000,0),p(1000,30000,0)],{size:'100',odMm:114.3,wallThicknessMm:6.02});assert.equal(observe().full,true);assert.deepEqual(projection.rows,read());assert.equal(materializations,1);}finally{e.dispose();}});

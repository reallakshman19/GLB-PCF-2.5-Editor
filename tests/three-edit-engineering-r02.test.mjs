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

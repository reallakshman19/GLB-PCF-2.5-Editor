import test from 'node:test';
import assert from 'node:assert/strict';
import {propagateConnectedNodes} from '../core/engineering/connected-node-edit.js';
const route=(id,x=0,z=0)=>({id,nodes:[{id:'n',x,y:0,z,elevationBasis:'UNRESOLVED'}],segments:[],engineering:[]});
const link=(a,b)=>({id:a+b,a:{routeId:a,nodeId:'n'},b:{routeId:b,nodeId:'n'}});
const resolved=(r,z=r.nodes[0].z)=>({...r,nodes:[{id:'n',x:r.nodes[0].x,y:0,z}]});
test('IR20 explicit same-coordinate datum resolution crosses link without displacement',()=>{const a=route('A'),b=route('B'),r=propagateConnectedNodes([a,b],[resolved(a),b],[link('A','B')]);assert.equal(r.routes[1].nodes[0].elevationBasis,undefined);assert.equal(r.routes[1].nodes[0].z,0);});
test('IR20 transitive explicitly linked datum follows resolved displacement',()=>{const a=route('A'),b=route('B'),c=route('C'),r=propagateConnectedNodes([a,b,c],[resolved(a,250),b,c],[link('A','B'),link('B','C')]);assert.ok(r.routes.every(x=>x.nodes[0].z===250&&!x.nodes[0].elevationBasis));});
test('IR20 noncoincident and unlinked nodes do not acquire datum',()=>{const a=route('A'),b=route('B',100),c=route('C'),r=propagateConnectedNodes([a,b,c],[resolved(a),b,c],[link('A','B')]);assert.ok(r.routes.slice(1).every(x=>x.nodes[0].elevationBasis==='UNRESOLVED'));});

import {createRouteEngine} from '../editor/route-engine.js';
import {planTerminalRoute} from '../core/engineering/terminal-route-plan.js';
const p=(x,y,z)=>({x,y,z});
const setup=({target=p(6000,0,0),direction=p(1000,0,0),spec={size:'100',odMm:114.3,wallThicknessMm:6.02},targetSpec=spec}={})=>{
 const e=createRouteEngine(),a=e.createPolyline([p(0,0,0),p(3000,0,0)],spec),b=e.createPolyline([target,p(target.x+direction.x,target.y+direction.y,target.z+direction.z)],targetSpec),[r,s]=e.getRoutes();
 return {e,r,s,cmd:{type:'routeToPort',routeId:a,a:{routeId:a,nodeId:r.nodes.at(-1).id},b:{routeId:b,nodeId:s.nodes[0].id},offsetAngle:45}};
};
test('IR27 direct authored terminal route and explicit link share atomic undo',async()=>{
 const {e,r,s,cmd}=setup(),before=structuredClone(e.getState().model);const result=await e.executeNetwork({...cmd,offsetAngle:''});
 assert.equal(result.connections.length,1);const out=e.getRoutes().find(x=>x.id===r.id);assert.deepEqual([out.nodes.at(-1).x,out.nodes.at(-1).y,out.nodes.at(-1).z],[6000,0,0]);assert.deepEqual(e.getRoutes().find(x=>x.id===s.id),s);
 assert.equal(result.connections[0].a.nodeId,out.nodes.at(-1).id);assert.equal(result.connections[0].b.nodeId,s.nodes[0].id);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);e.dispose();
});
test('IR27 incompatible OD and opposite facing terminals cannot acquire an automatic connection',async()=>{
 for(const options of [{targetSpec:{size:'80',odMm:88.9,wallThicknessMm:5.49}},{direction:p(-1000,0,0)}]){
  const {e,cmd}=setup(options),before=structuredClone(e.getState().model),result=await e.executeNetwork(cmd);assert.ok(result.warnings.length);assert.deepEqual(e.getState().model,before);e.dispose();
 }
});
test('IR27 missing physical elbow never creates a partial route or explicit link',async()=>{
 const {e,cmd}=setup({target:p(11000,4000,3000)}),before=structuredClone(e.getState().model),plan=planTerminalRoute(before,cmd);assert.equal(plan.steps.filter(x=>x.bendAngle).length,2);
 const result=await e.executeNetwork(cmd);assert.match(result.warnings.join(' '),/catalogue elbow missing/);assert.deepEqual(e.getState().model,before);e.dispose();
});
test('IR27 axial trim holds opposite endpoint and supports undo',async()=>{
 const {e,r}=setup(),before=structuredClone(e.getState().model);
 const result=await e.executeNetwork({type:'trimPipeEnd',routeId:r.id,segmentId:r.segments[0].id,nodeId:r.nodes.at(-1).id,lengthMm:2500});assert.equal(result.routes.length,1);assert.deepEqual(result.routes[0].nodes[0],r.nodes[0]);assert.equal(result.routes[0].nodes.at(-1).x,2500);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);e.dispose();
});

test('IR27 linked terminals refuse axial trim without model changes',async()=>{
 const {e,r,cmd}=setup({target:p(3000,0,0)});await e.executeNetwork(cmd);const before=structuredClone(e.getState().model);
 const result=await e.executeNetwork({type:'trimPipeEnd',routeId:r.id,segmentId:r.segments[0].id,nodeId:r.nodes.at(-1).id,lengthMm:2500});assert.match(result.warnings.join(' '),/connection/);assert.deepEqual(e.getState().model,before);e.dispose();
});

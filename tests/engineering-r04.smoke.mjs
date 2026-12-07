import test from 'node:test';
import assert from 'node:assert/strict';
import {EngineeringWorkScheduler} from '../runtime/engineering/work-scheduler.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {RouteGroupReconciler} from '../js/renderer/route-group-reconciler.js';
test('shared scheduler serializes jobs on constrained devices and prioritizes interactive jobs',()=>{
 const s=new EngineeringWorkScheduler({cores:2,memoryGB:2}),order=[];let release;
 s.acquire({priority:1},r=>{release=r;order.push('first');});
 s.acquire({priority:5,background:true},r=>{order.push('background');r();});
 s.acquire({priority:0},r=>{order.push('interactive');r();});
 assert.equal(s.snapshot().active,1);assert.equal(s.snapshot().queued,2);
 release();assert.deepEqual(order,['first','interactive','background']);assert.equal(s.snapshot().active,0);s.dispose();
});
test('route delta history undo/redo retains unrelated route identity and bounded history',()=>{
 const e=createRouteEngine({maxHistory:3});
 try{
 const a=e.startRoute({x:0,y:0,z:0});const untouched=e.getActiveRoute();
 const b=e.startRoute({x:10,y:0,z:0});e.addToPoint(b,{x:10,y:0,z:100});
 const changed=e.getActiveRoute();assert.equal(e.getState().history.undoStack.at(-1).patch.model.routes.length,1);
 assert.equal(e.undo(),true);assert.equal(e.getActiveRoute().nodes.length,1);assert.equal(e.getRoutes()[0],untouched);
 assert.equal(e.redo(),true);assert.equal(e.getActiveRoute(),changed);
 e.undo();e.addToPoint(b,{x:10,y:0,z:200});assert.equal(e.redo(),false);
 assert.equal(e.getState().history.undoStack.length,3);
 }finally{e.dispose();}
});
test('render group reconciles only changed route and guide deletion',()=>{
 const e=createRouteEngine();try{
 const a=e.startRoute({x:0,y:0,z:0});e.addToPoint(a,{x:0,y:0,z:100});
 const b=e.startRoute({x:10,y:0,z:0});e.addToPoint(b,{x:10,y:0,z:100});
 const r=new RouteGroupReconciler();r.reset(e.getState().model);const before=r.groups.get('route:'+a);
 e.addToPoint(b,{x:10,y:0,z:200});const delta=r.diff(e.getState().model);
 assert.equal(delta.added.length,1);assert.equal(r.groups.get('route:'+a),before);assert.equal(delta.updated.length,0);
 const g=e.createGuide([{x:0,y:0,z:0},{x:1,y:0,z:0}]);assert.equal(r.diff(e.getState().model).added[0].id,g);
 e.deleteGuide(g);assert.deepEqual(r.diff(e.getState().model).removedIds,[g]);
 }finally{e.dispose();}
});

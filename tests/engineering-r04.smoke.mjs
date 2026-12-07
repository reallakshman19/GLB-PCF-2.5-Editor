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

import {createCommand,CommandTypes} from '../editor/command-types.js';
test('tee branch shares real node, keeps run and can undo branch extension',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:()=>{throw Error('unavailable');}}});try{
 const routeId=e.startRoute({x:0,y:0,z:0},{size:'150'});e.addToPoint(routeId,{x:0,y:0,z:3000});
 const segmentId=e.getActiveRoute().segments[0].id;
 await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId,segmentId,id:'T',component:'TEE',stationMm:1500,length:200,branchLength:100,branchSize:'80',facing:'AUTO'})]);
 const port=e.getActiveRoute().engineering[0].ports.branch;
 await e.executePrepared([createCommand(CommandTypes.EXTEND_TEE_BRANCH,{routeId,id:'T',dx:500,dy:0,dz:0})]);
 const branch=e.getActiveRoute().segments.at(-1);assert.equal(branch.from,port);assert.equal(branch.properties.size,'80');
 assert.equal(e.undo(),true);assert.equal(e.getActiveRoute().segments.length,2);e.redo();assert.equal(e.getActiveRoute().segments.length,3);
 e.addSegment({routeId,dx:100,dy:0,dz:0});assert.equal(e.getActiveRoute().segments.at(-1).properties.size,'80');
 await assert.rejects(e.executePrepared([createCommand(CommandTypes.DELETE_PIPE_ATTACHMENT,{routeId,id:'T',heal:true})]),/Cannot heal/);
 }finally{e.dispose();}
});
test('straight valve healing preserves support location and undo',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:()=>{throw Error('unavailable');}}});try{
 const routeId=e.startRoute({x:0,y:0,z:0});e.addToPoint(routeId,{x:0,y:0,z:3000});const segmentId=e.getActiveRoute().segments[0].id;
 await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId,segmentId,id:'S',component:'SUPPORT',stationMm:500,subtype:'REST+GUIDE'})]);
 await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId,segmentId,id:'V',component:'VALVE',stationMm:1500,length:200})]);
 await e.executePrepared([createCommand(CommandTypes.SET_SUPPORT_RESTRAINT,{routeId,id:'S',index:0,field:'gap',value:3})]);
 assert.equal(e.getDerivedComponents().find(c=>c.id==='S').metadata.restraints[0].gap,3);
 await e.executePrepared([createCommand(CommandTypes.DELETE_PIPE_ATTACHMENT,{routeId,id:'V',heal:true})]);
 assert.equal(e.getActiveRoute().segments.length,1);assert.equal(e.getMetrics().totalLength,3000);assert.equal(e.getDerivedComponents().find(c=>c.id==='S').geometry.origin.z,500);
 e.undo();assert.equal(e.getActiveRoute().segments.length,2);
 }finally{e.dispose();}
});

test('reducer downstream continuation carries local pipe size',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:()=>{throw Error('unavailable');}}});try{
 const routeId=e.startRoute({x:0,y:0,z:0},{size:'150'});e.addToPoint(routeId,{x:0,y:0,z:3000});
 await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId,segmentId:e.getActiveRoute().segments[0].id,id:'R',component:'REDUCER',length:200,branchSize:'80',stationMm:1500})]);
 e.addSegment({routeId,dx:0,dy:0,dz:500});
 assert.equal(e.getActiveRoute().segments.at(-1).properties.size,'80');
 assert.equal(e.getDerivedComponents().find(c=>c.attributes?.SEGMENT_ID===e.getActiveRoute().segments.at(-1).id).attributes.SIZE,'80');
 }finally{e.dispose();}
});

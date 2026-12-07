import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {prepareRouteCommand} from '../editor/scoped-route-command.js';
import {routeRecordDelta} from '../core/engineering/route-record-delta.js';
test('local pipe edits share unaffected immutable records and undo restores original route',()=>{
 const e=createRouteEngine();try{
 const id=e.createPolyline([{x:0,y:0,z:0},{x:100,y:0,z:0},{x:200,y:0,z:0},{x:300,y:0,z:0}],{size:'150'});
 const prior=e.getActiveRoute();
 e.moveNode(id,prior.nodes[1].id,{dx:0,dy:0,dz:100});
 const moved=e.getActiveRoute();assert.equal(moved.nodes[0],prior.nodes[0]);assert.equal(moved.nodes[2],prior.nodes[2]);assert.equal(moved.segments[2],prior.segments[2]);assert.equal(prior.nodes[1].z,0);
 e.execute({type:'SET_ENGINEERING_PROPERTY',payload:{routeId:id,segmentId:moved.segments[2].id,key:'schedule',value:'80'}});
 const edited=e.getActiveRoute();assert.equal(edited.nodes,moved.nodes);assert.equal(edited.segments[0],moved.segments[0]);assert.equal(moved.segments[2].properties,undefined);
 e.undo();assert.equal(e.getActiveRoute(),moved);e.undo();assert.equal(e.getActiveRoute(),prior);
 }finally{e.dispose();}
});
test('prepared append avoids copying prior node/segment records',()=>{
 const original={id:'r',nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:100,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE',orientation:'HORIZONTAL'}],spec:{}};
 const {route}=prepareRouteCommand({id:'r',original,commands:[{type:'ROUTE_SEGMENT_ADD',payload:{routeId:'r',dx:100,dy:0,dz:0}}]});
 assert.equal(route.nodes[0],original.nodes[0]);assert.equal(route.segments[0],original.segments[0]);assert.equal(original.nodes.length,2);
 const d=routeRecordDelta(original,route);assert.equal(d.records.nodes.upserts.length,1);assert.equal(d.records.segments.upserts.length,1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {routeInputPoint,elevationUnresolved} from '../editor/route-elevation.js';
import {selectInsertionField} from '../hud/engineering-elevation-selection.js';
import {createProject,serializeProject,parseProject} from '../core/engineering/project-format.js';
for(const [label,raw,unknown,z] of [['missing',{x:0,y:0},true,0],['null',{x:0,y:0,z:null},true,0],['blank',{x:0,y:0,z:''},true,0],['invalid',{x:0,y:0,z:'bad'},true,0],['zero',{x:0,y:0,z:0},false,0],['negative',{x:0,y:0,z:-250},false,-250]]){
 test('route elevation '+label,()=>{
  const engine=createRouteEngine(),rid=engine.createPolyline([raw,{x:1000,y:0,z:0}],{size:'100'}),node=engine.getRoutes()[0].nodes[0];
  assert.equal(node.z,z);assert.equal(elevationUnresolved(node),unknown);
  const back=parseProject(serializeProject(createProject(engine.getState()))).project.model.routes[0].nodes[0];assert.deepEqual(back,node);
  engine.moveNode(rid,node.id,{x:node.x,y:node.y,z:125});assert.equal(elevationUnresolved(engine.getRoutes()[0].nodes[0]),false);assert.equal(engine.getRoutes()[0].nodes[0].z,125);
  assert.equal(engine.undo(),true);assert.equal(elevationUnresolved(engine.getRoutes()[0].nodes[0]),unknown);
 });
}
test('relative continuation preserves unresolved datum and route projection warning',()=>{
 const e=createRouteEngine(),r=e.startRoute({x:0,y:0},{size:'100'});e.addSegment({routeId:r,dx:1000,dz:200});
 const route=e.getRoutes()[0];assert.equal(route.nodes[1].z,200);assert.equal(elevationUnresolved(route.nodes[1]),true);
 assert.equal(e.getDerivedComponents().find(c=>c.type==='PIPE').attributes['ENGINEERING-ELEVATION-STATUS'],'UNRESOLVED');
});
test('horizontal mismatch, valid station, negative riser and invalid elevation preserve correct station',()=>{
 const e=createRouteEngine(),h=e.createPolyline([{x:0,y:0,z:100},{x:1000,y:0,z:100}]),v=e.createPolyline([{x:0,y:500,z:-1000},{x:0,y:500,z:1000}]);
 const ctx=r=>({routeId:r,segmentId:e.getRoutes().find(x=>x.id===r).segments[0].id,stationMm:200,point:{x:200,y:0,z:100},warnings:[]}),api={getRouteEngine:()=>e};
 const bad=selectInsertionField(ctx(h),'elevationMm','300',api);assert.equal(bad.stationMm,200);assert.match(bad.warnings.join(' '),/horizontal/);
 const good=selectInsertionField(ctx(h),'stationMm','300',api);assert.equal(good.point.x,300);assert.equal(good.point.z,100);
 const riser=selectInsertionField(ctx(v),'elevationMm','-250',api);assert.equal(riser.stationMm,750);assert.equal(riser.point.z,-250);
 const invalid=selectInsertionField(ctx(v),'elevationMm','',api);assert.equal(invalid.stationMm,200);assert.match(invalid.warnings.join(' '),/finite/);
});

import {parseHudLineCommand} from '../hud/hud-line-command-parser.js';
import {safeResolveLineDraftPreview} from '../hud/hud-line-professional.js';
import {endpointElevationCommand} from '../js/ui/designer-endpoint-elevation.js';
test('IR22 HUD relative and XY tokens retain provisional elevation; EL explicitly resolves endpoint',()=>{
 const start={x:100,y:200,z:300,elevationBasis:'UNRESOLVED'};
 for(const [token,z] of [['X1000',300],['Z250',550],['@3000,0,1500',1800],['500,600',300]]){
  const parsed=parseHudLineCommand(token,start,'X');assert.equal(parsed.toPoint.z,z);assert.ok(elevationUnresolved(parsed.toPoint));
 }
 const preview=safeResolveLineDraftPreview({anchorPoint:start,commandText:'Z250',axis:'Z'});
 assert.ok(elevationUnresolved(preview.anchorPoint));assert.ok(elevationUnresolved(preview.previewPoint));
 const absolute=parseHudLineCommand('EL4500',start,'X');assert.deepEqual(absolute.toPoint,{x:100,y:200,z:4500});assert.ok(elevationUnresolved(absolute.fromPoint));
});
test('IR22 prepared typed continuation retains numeric provisional rise and datum through undo',async()=>{
 const e=createRouteEngine(),rid=e.startRoute({x:100,y:200,z:300,elevationBasis:'UNRESOLVED'},{}),start=e.getRoutes()[0].nodes[0];
 const parsed=parseHudLineCommand('Z250',start,'Z');
 await e.executePrepared([{type:'ROUTE_SEGMENT_ADD',payload:{routeId:rid,to:parsed.toPoint}}]);
 const n=e.getRoutes()[0].nodes.at(-1);assert.equal(n.z,550);assert.ok(elevationUnresolved(n));assert.equal(await e.undoAsync(),true);assert.equal(e.getRoutes()[0].nodes.length,1);
});
test('IR22 endpoint inspector command changes CL only and undo restores datum',async()=>{
 const e=createRouteEngine(),rid=e.createPolyline([{x:100,y:200},{x:3100,y:200,z:4500}]),r=e.getRoutes()[0],n=r.nodes[0];
 assert.throws(()=>endpointElevationCommand(r,n.id,''),/finite/);
 await e.executePrepared([endpointElevationCommand(r,n.id,'3000')]);
 const next=e.getRoutes()[0];assert.deepEqual([next.nodes[0].x,next.nodes[0].y,next.nodes[0].z],[100,200,3000]);assert.ok(!elevationUnresolved(next.nodes[0]));assert.deepEqual(next.nodes[1],r.nodes[1]);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getRoutes()[0],r);
});

import {pipeEndpointDatums,solveEndpointCentreline} from '../core/engineering/pipe-elevation-datum.js';
test('IR26 slope-aware bare-pipe BOP/TOP derives actual OD and inverse endpoint CL',async()=>{
 const a={x:0,y:0,z:3000},b={x:3000,y:0,z:4500},od=168.3;
 const v=pipeEndpointDatums(a,b,od);assert.ok(Math.abs(v.BOP-(3000-84.15*3000/Math.hypot(3000,1500)))<1e-8);
 const z=solveEndpointCentreline(a,b,od,'TOP',3500);assert.ok(Math.abs(pipeEndpointDatums({...a,z},b,od).TOP-3500)<1e-8);
 assert.equal(pipeEndpointDatums(a,b,null).BOP,null);assert.equal(pipeEndpointDatums({...a,elevationBasis:'UNRESOLVED'},b,od).CL,null);
 assert.throws(()=>solveEndpointCentreline(a,{x:0,y:0,z:4500},od,'BOP',3500),/ambiguous/);
 const e=createRouteEngine();e.createPolyline([a,b],{odMm:od});const r=e.getRoutes()[0];
 await e.executePrepared([endpointElevationCommand(r,r.nodes[0].id,3500,{basis:'TOP',otherNodeId:r.nodes[1].id,od})]);const out=e.getRoutes()[0];assert.ok(Math.abs(pipeEndpointDatums(out.nodes[0],out.nodes[1],od).TOP-3500)<1e-8);assert.deepEqual(out.nodes[1],r.nodes[1]);assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getRoutes()[0],r);e.dispose();
});

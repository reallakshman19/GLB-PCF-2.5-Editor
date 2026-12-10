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

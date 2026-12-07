import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfSpatialIndex} from '../formats/dxf/spatial/dxf-spatial-index.js';
import {createRouteEngine} from '../editor/route-engine.js';

test('window uses complete bounds only when all occurrence paths are eligible',()=>{
 const s=new DxfSpatialIndex();
 const line=(sourceEntityId,x,visible=true)=>({sourceEntityId,type:'LINE',points:[{x,y:0,z:0},{x:x+1,y:1,z:0}],style:{visible}});
 s.loadFromRenderModel({primitives:[line('mixed',1),line('mixed',100,false),line('inside',2),line('outside',200),line('hidden',2,false)]});
 const q={minX:0,minY:-1,maxX:10,maxY:10};
 assert.deepEqual(s.searchWindow(q).sort(),['inside','mixed']);
 assert.deepEqual(s.searchWindow(q,{includeHidden:true}).sort(),['hidden','inside']);
 const item=s.itemMap.get('mixed');assert.ok(item.selectionPathBounds);
 // Re-evaluate visibility at query time, rather than freezing it in a cache.
 item.paths[1].visible=true;assert.deepEqual(s.searchWindow(q),['inside']);
});
test('splitting a reduced-size pipe retains both local property overrides',async()=>{
 const e=createRouteEngine();try{
 const id=e.startRoute({x:0,y:0,z:0},{size:'150'});e.addToPoint(id,{x:0,y:0,z:1000});
 const s=e.getActiveRoute().segments[0];
 e.execute({type:'SET_ENGINEERING_PROPERTY',payload:{routeId:id,segmentId:s.id,key:'size',value:'80'}});
 e.splitSegment(id,s.id,{x:0,y:0,z:500});
 assert.deepEqual(e.getActiveRoute().segments.map(s=>s.properties.size),['80','80']);
 }finally{e.dispose();}
});

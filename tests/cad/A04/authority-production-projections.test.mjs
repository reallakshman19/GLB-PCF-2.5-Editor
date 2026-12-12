import test from 'node:test';
import assert from 'node:assert/strict';
import {DocumentAuthority,DocumentSessionClient,DirectSessionTransport} from '../../../runtime/cad/index.js';
import {MoveEntitiesCommand} from '../../../core/commands/cad/index.js';
import {CadDocumentSession} from '../../../js/ui/cad/cad-document-session.js';
const input=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',9,'$HANDSEED',5,'FF',0,'ENDSEC',0,'SECTION',2,'ENTITIES',0,'LINE',5,'A1',8,'0',10,0,20,0,30,0,11,10,21,0,31,0,0,'ENDSEC',0,'EOF',''].join('\n');
test('authority native query cache, render delta, hit test and revisioned history',async()=>{
 const transport=new DirectSessionTransport(),c=new DocumentSessionClient({transport});
 try{await c.openDocument({source:input});const e=(await c.query('ENTITIES')).entities[0];
 assert.equal((await c.query('HIT_TEST',{x:5,y:0,tolerance:.1})).ids[0],e.id);
 await c.query('RENDER');await c.executeCommand(new MoveEntitiesCommand([e.id],0,10));
 const delta=await c.query('RENDER_DELTA',{fromRevision:0});assert.equal(delta.full,false);assert.deepEqual(delta.removedIds,[e.id]);assert.equal(delta.primitives[0].start.y,10);
 assert.equal((await c.query('HIT_TEST',{x:5,y:0,tolerance:.1})).ids.length,0);assert.equal((await c.query('HIT_TEST',{x:5,y:10,tolerance:.1})).ids[0],e.id);
 await c.undo();assert.equal((await c.query('ENTITIES')).entities[0].geometry.start.y,0);await c.redo();assert.equal((await c.query('ENTITIES')).entities[0].geometry.start.y,10);
 }finally{c.dispose();}
});
test('live synchronous editor uses one authority and existing command history',()=>{
 const s=new CadDocumentSession();s.loadDxf(input);assert.equal(s.document,s.authority.document);assert.equal(s.commandHistory,s.authority.commandHistory);
 const id=s.document.entities[0].id;s.executeCommand(new MoveEntitiesCommand([id],0,10));assert.equal(s.authority.sourceRevision,1);s.undo();assert.equal(s.document.entities[0].geometry.start.y,0);s.redo();assert.equal(s.document.entities[0].geometry.start.y,10);s.clear();assert.equal(s.authority.isReady,false);
});

import {DxfRenderAdapter} from '../../../formats/dxf/render/dxf-render-adapter.js';
test('R26 stable LINE slots preserve source order, layer indexes, shrinking bounds and history',()=>{
 const s=new CadDocumentSession(),lines=[0,'SECTION',2,'ENTITIES'];for(let i=0;i<300;i++)lines.push(0,'LINE',5,(i+32).toString(16),8,'0',10,i*10,20,0,30,0,11,i*10+5,21,5,31,0);lines.push(0,'ENDSEC',0,'EOF','');s.loadDxf(lines.join('\n'));
 const id=s.document.entities[0].id,stable=s.renderModel.primitives[1],index=s.renderModel.primitivesByEntityId;
 function compare(){const fresh=DxfRenderAdapter.buildRenderModel(s.document),m=s.renderModel;assert.deepEqual(m.primitives,fresh.primitives);assert.deepEqual(m.bounds,fresh.bounds);assert.deepEqual(m.primitivesByLayer,fresh.primitivesByLayer);assert.equal(m.primitivesByEntityId,index);assert.equal(m.primitives[1],stable);}
 for(let n=0;n<10;n++){s.executeCommand(new MoveEntitiesCommand([id],-5,0,5));compare();s.undo();compare();s.redo();compare();s.undo();compare();}s.clear();
});

import {PrimitiveBoundsIndex} from '../../../core/commands/cad/primitive-bounds-index.js';
test('R26 chunk extrema match full source projection with mixed geometry and extreme shrink',()=>{
 const s=new CadDocumentSession(),lines=[0,'SECTION',2,'ENTITIES'];for(let i=0;i<1000;i++)lines.push(0,'LINE',5,(i+32).toString(16),8,'0',10,i*10,20,0,30,0,11,i*10+5,21,5,31,0);lines.push(0,'CIRCLE',5,'FFFF',8,'0',10,-100,20,-100,30,3,40,25,0,'ENDSEC',0,'EOF','');s.loadDxf(lines.join('\n'));
 const rows=s.renderModel.primitives,index=new PrimitiveBoundsIndex(rows);assert.deepEqual(index.bounds(),s.renderModel.bounds);
 const id=s.document.entities[999].id;for(let i=0;i<10;i++){s.executeCommand(new MoveEntitiesCommand([id],-25,0,0));const fresh=DxfRenderAdapter.buildRenderModel(s.document);assert.deepEqual(s.renderModel.bounds,fresh.bounds);s.undo();assert.deepEqual(s.renderModel.bounds,index.bounds());}
 const copy=rows.slice(),a=copy[999];copy[999]={...a,start:{...a.start,x:0},end:{...a.end,x:0},points:[{...a.start,x:0},{...a.end,x:0}]};assert.equal(index.update(copy,[999]).max.x,9985);assert.equal(index.lastTouchedChunks,1);s.clear();
});

test('R26 plain LINE 100 exact history cycles retain source collection identity',()=>{
 const s=new CadDocumentSession();s.loadDxf(input);const d=s.document,id=d.entities[0].id,refs=[d.entities,d.modelSpace,d.entityIndex,d.layerEntityIndex,d.handles.knownHandles],point=structuredClone(d.entities[0].geometry);
 for(let i=0;i<100;i++){s.executeCommand(new MoveEntitiesCommand([id],3,-4,5));assert.equal(d.entities[0].geometry.start.z,5);s.undo();assert.deepEqual(d.entities[0].geometry,point);s.redo();assert.equal(d.entities[0].geometry.start.z,5);s.undo();assert.deepEqual(d.entities[0].geometry,point);assert.deepEqual([d.entities,d.modelSpace,d.entityIndex,d.layerEntityIndex,d.handles.knownHandles].map((v,j)=>v===refs[j]),[true,true,true,true,true]);}
 s.clear();
});

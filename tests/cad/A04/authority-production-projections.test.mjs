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

import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfDocumentParser as P} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {ScaleEntitiesCommand,CommandHistory} from '../../core/commands/cad/index.js';
import {createInsertTransform,projectBlockInstance,occurrenceWorldMatrix} from '../../formats/dxf/render/dxf-block-renderer.js';
const input=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',9,'$HANDSEED',5,'FF',0,'ENDSEC',0,'SECTION',2,'ENTITIES',0,'LWPOLYLINE',5,'A1',8,'0',90,2,70,0,10,0,20,0,40,2,41,4,42,1,10,4,20,0,0,'ENDSEC',0,'EOF',''].join('\n');
test('nonuniform finite-width affine SCALE retains native stroke in a block',()=>{
 const d=P.parse(input),h=new CommandHistory(),e=d.entities[0];h.execute(new ScaleEntitiesCommand([e.id],{x:7,y:9},{x:3,y:2,z:1}),d);
 assert.equal(e.type,'INSERT');assert.equal(e.handle,'A1');const block=d.getBlock(e.attributes.blockName);assert.equal(block.entities[0].geometry.vertices[0].startWidth,2);assert.equal(block.entities[0].geometry.vertices[0].endWidth,4);
 const bytes=W.writeBytes(d),q=P.parse(bytes),root=q.entities[0];assert.equal(root.type,'INSERT');assert.equal(q.getBlock(root.attributes.blockName).entities[0].geometry.vertices[0].bulge,1);
 h.undo(d);assert.equal(W.write(d),input);h.redo(d);assert.deepEqual(W.writeBytes(d),bytes);
});

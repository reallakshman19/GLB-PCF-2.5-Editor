import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfDocumentParser as P} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {ScaleEntitiesCommand,CommandHistory,MoveEntitiesCommand} from '../../core/commands/cad/index.js';
const input=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',9,'$HANDSEED',5,'FF',0,'ENDSEC',0,'SECTION',2,'BLOCKS',0,'BLOCK',5,'10',8,'0',2,'B',70,0,10,0,20,0,30,0,0,'ENDBLK',5,'12',8,'0',0,'ENDSEC',0,'SECTION',2,'ENTITIES',0,'INSERT',5,'A1',8,'0',2,'B',10,10,20,20,30,0,50,30,66,1,0,'ATTRIB',5,'A2',330,'A1',8,'0',10,10,20,20,30,0,40,2,1,'OLD',2,'TAG',70,0,0,'SEQEND',5,'A3',330,'A1',8,'0',0,'ENDSEC',0,'EOF',''].join('\n');
test('attributed INSERT affine wrap retains attribute and sequence, undo and replay',()=>{
 const d=P.parse(input),root=d.entities[0],old=root.attributes.attribs[0],h=new CommandHistory();
 h.execute(new ScaleEntitiesCommand([root.id],{x:0,y:0},{x:2,y:3,z:1}),d);
 const b=d.getBlock(root.attributes.blockName),child=b.entities[0],a=child.attributes.attribs[0];
 assert.equal(root.handle,'A1');assert.notEqual(a.handle,'A2');assert.equal(a.ownerHandle,child.handle);assert.equal(a.attributes.text,'OLD');assert.equal(d.entityIndex.has(old.id),false);
 const bytes=W.writeBytes(d),q=P.parse(bytes),c=q.getBlock(q.entities[0].attributes.blockName).entities[0];
 assert.equal(c.attributes.attribs[0].attributes.text,'OLD');assert.equal(c.attributes.attribs[0].ownerHandle,c.handle);
 h.undo(d);assert.equal(W.write(d),input);h.redo(d);assert.deepEqual(W.writeBytes(d),bytes);
});

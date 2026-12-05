import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfDocumentParser as P} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {EditInsertAttributesCommand,CommandHistory} from '../../core/commands/cad/index.js';
import {collectOccurrences} from '../../formats/dxf/render/dxf-occurrence.js';
const input=[0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',9,'$HANDSEED',5,'FF',0,'ENDSEC',0,'SECTION',2,'BLOCKS',0,'BLOCK',5,'10',8,'0',2,'B',70,2,10,0,20,0,30,0,0,'ATTDEF',5,'11',8,'0',10,0,20,0,30,0,40,2,1,'DEFAULT',3,'Tag prompt',2,'TAG',70,0,0,'ENDBLK',5,'12',8,'0',0,'ENDSEC',0,'SECTION',2,'ENTITIES',0,'INSERT',5,'A1',8,'0',2,'B',10,10,20,20,30,0,66,1,0,'ATTRIB',5,'A2',330,'A1',8,'0',10,10,20,20,30,0,40,2,1,'OLD',2,'TAG',70,0,0,'SEQEND',5,'A3',330,'A1',8,'0',0,'ENDSEC',0,'EOF',''].join('\n');
test('native ATTDEF and owned ATTRIB edit preserve handles and sequence',()=>{
 const d=P.parse(input),root=d.entities[0],h=new CommandHistory();
 assert.equal(d.getBlock('B').entities[0].type,'ATTDEF');assert.equal(d.getBlock('B').entities[0].attributes.prompt,'Tag prompt');
 assert.equal(collectOccurrences([root],d).rows.filter(r=>r.entity.type==='ATTRIB').length,1);
 h.execute(new EditInsertAttributesCommand(root.id,{TAG:'NEW'}),d);const bytes=W.writeBytes(d),q=P.parse(bytes);
 assert.equal(q.entities[0].attributes.attribs[0].handle,'A2');assert.equal(q.entities[0].attributes.attribs[0].attributes.text,'NEW');
 h.undo(d);assert.equal(W.write(d),input);h.redo(d);assert.deepEqual(W.writeBytes(d),bytes);
});

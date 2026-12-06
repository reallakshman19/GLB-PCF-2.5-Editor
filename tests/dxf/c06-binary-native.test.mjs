import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfTokenStream} from '../../formats/dxf/parser/dxf-token-stream.js';
import {DxfDocumentParser as P} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {BINARY_DXF_SIGNATURE,joinByteChunks} from '../../formats/dxf/dxf-binary-tags.js';
import {encodeNativeTagBlock} from '../../formats/dxf/writer/dxf-native-encoding.js';
const fixture=ver=>["0","SECTION","2","HEADER","9","$ACADVER","1",ver,"9","$HANDSEED","5","FF","0","ENDSEC","0","SECTION","2","ENTITIES","0","LINE","5","A1","8","0","10","1.25","20","-2.5","30","0","11","3.5","21","4.5","31","0","62","-7","1001","APP","1004","00FF80","1070","-123","1071","-100000","0","ENDSEC","0","EOF",""].join("\n");

for(const [width,ver] of [[1,'AC1009'],[2,'AC1027']])test('binary native parse/save/edit '+ver,()=>{
 const bytes=joinByteChunks([new TextEncoder().encode(BINARY_DXF_SIGNATURE),encodeNativeTagBlock(fixture(ver),{binary:true,binaryCodeWidth:width,encoding:'utf-8'})]);
 const doc=P.parse(bytes);assert.equal(doc.readOnly,false);assert.equal(doc.source.format,'binary');assert.equal(doc.entities.length,1);assert.deepEqual(W.writeBytes(doc),bytes);
 const ent=doc.entities[0];ent.geometry.start.x=9.75;ent.markModified();
 const updated=W.writeBytes(doc),reopened=P.parse(updated);assert.equal(reopened.entities[0].geometry.start.x,9.75);assert.equal(reopened.tokenStream.tokens.find(t=>t.code===1004).value,'00FF80');assert.equal(reopened.tokenStream.binaryCodeWidth,width);
 assert.equal(new DxfTokenStream(bytes.slice(0,-1)).diagnostics[0].code,'INVALID_BINARY_TAG');
});

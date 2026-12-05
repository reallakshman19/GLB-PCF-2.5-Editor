import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfDocumentParser as P} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {DxfTokenStream} from '../../formats/dxf/parser/dxf-token-stream.js';
import {convertDxfFormat} from '../../formats/dxf/writer/dxf-format-conversion.js';
for(const version of ['AC1009','AC1027'])test('same version ASCII/binary conversion preserves lexical groups '+version,()=>{
 const s=['0','SECTION','2','HEADER','9','$ACADVER','1',version,'0','ENDSEC','0','SECTION','2','ENTITIES','0','LINE','5','A1','8','0','10','1.25','20','-2.5','30','0','11','3.5','21','4.5','31','0','1001','APP','1004','00FF80','1070','-123','1071','-100000','0','ENDSEC','0','EOF',''].join('\n');
 const bytes=new TextEncoder().encode(s),b=convertDxfFormat(bytes,'binary'),t=new DxfTokenStream(b);
 assert.equal(t.binaryCodeWidth,version==='AC1009'?1:2);assert.equal(t.diagnostics.length,0);
 assert.deepEqual(t.tokens.map(x=>[x.code,x.value]),new DxfTokenStream(bytes).tokens.map(x=>[x.code,x.value]));
 assert.deepEqual(convertDxfFormat(b,'ascii'),bytes);const d=P.parse(bytes);assert.deepEqual(W.writeAsFormat(d,'binary'),b);assert.deepEqual(W.writeBytes(d),bytes);
});

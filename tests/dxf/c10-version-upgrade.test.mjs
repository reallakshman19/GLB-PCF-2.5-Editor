import test from 'node:test';
import assert from 'node:assert/strict';
import {upgradeDxfVersion} from '../../formats/dxf/writer/dxf-version-upgrade.js';
import {DxfTokenStream} from '../../formats/dxf/parser/dxf-token-stream.js';
const source='0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1018\n9\n$DWGCODEPAGE\n3\nANSI_1252\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nTEXT\n5\nA1\n1\ncaf'+String.fromCharCode(233)+'\n1001\nAPP\n1000\nXDATA\n0\nENDSEC\n0\nEOF\n';
const bytes=Uint8Array.from(source,c=>c.charCodeAt(0));
test('compatible version export transcodes legacy text, preserves handles and XDATA',()=>{
 for(const format of ['ascii','binary']){
  const output=upgradeDxfVersion(bytes,'AC1032',{format}),stream=new DxfTokenStream(output);
  assert.equal(stream.acadVersion,'AC1032');assert.equal(stream.binary,format==='binary');
  assert.ok(stream.tokens.some(t=>t.code===1&&t.value==='café'));
  assert.ok(stream.tokens.some(t=>t.code===5&&t.value==='A1'));
  assert.ok(stream.tokens.some(t=>t.code===1000&&t.value==='XDATA'));
  assert.equal(stream.diagnostics.length,0);
 }
 assert.equal(new DxfTokenStream(bytes).acadVersion,'AC1018');
});
test('unsupported downgrade does not relabel incompatible records',()=>{
 assert.throws(()=>upgradeDxfVersion(bytes,'AC1009'),/without downgrade/);
});

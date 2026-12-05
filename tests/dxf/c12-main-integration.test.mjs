import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeRecord} from '../../formats/dxf/writer/dxf-record-writer.js';
import {DxfDocumentParser as P} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfSpatialIndex} from '../../formats/dxf/spatial/dxf-spatial-index.js';
import {meshMetrics,meshTopology} from '../../geometry/cad/native-mesh.js';
const ent={"id":"D:handle:A1","documentId":"D","type":"POLYLINE","handle":"A1","layerId":"0","attributes":{"flags":64,"meshM":4,"meshN":1},"geometry":{"vertices":[{"x":0,"y":0,"z":0,"flags":192,"handle":"B1"},{"x":4,"y":0,"z":0,"flags":192,"handle":"B2"},{"x":4,"y":3,"z":0,"flags":192,"handle":"B3"},{"x":0,"y":3,"z":0,"flags":192,"handle":"B4"},{"x":0,"y":0,"z":0,"flags":128,"handle":"B5","faceIndices":[1,-2,3,4]}],"closed":false},"source":{"seqendHandle":"B6"},"style":{}};
test('generated legacy polyface preserves topology and signed face references',()=>{
 const doc={id:'D',handles:{has:()=>true},source:{acadVersion:'AC1027'},tokenStream:{encoding:'utf-8',binary:false}};
 const record=new TextDecoder().decode(encodeRecord(ent,doc,'\n'));
 assert.match(record,/100\nAcDbPolyFaceMesh\n/);assert.equal(record.match(/100\nAcDbPolyFaceMeshVertex\n/g).length,4);
 assert.match(record,/100\nAcDbFaceRecord\n/);assert.match(record,/72\n-2\n/);
 const d=P.parse('0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1027\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n'+record+'0\nENDSEC\n0\nEOF\n');
 const t=meshTopology(d.entities[0]);assert.deepEqual(t.faces,[[0,1,2,3]]);assert.equal(t.hidden[0][1],true);assert.equal(meshMetrics(t).area,12);
});
test('large mesh source paths do not exceed argument limits',()=>{
 const path={kind:'line',a:{x:0,y:0},b:{x:1,y:0}},item={id:'huge',paths:Array(150000).fill(path)};
 const index=new DxfSpatialIndex({searchPoint:()=>[item]});assert.deepEqual(index.searchPoint(0,0,1),['huge']);
});

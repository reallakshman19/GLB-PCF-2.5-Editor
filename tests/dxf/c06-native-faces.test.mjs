import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfDocumentParser as P} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {faceMetrics} from '../../geometry/cad/native-face.js';
import {computeEntityAreaAndPerimeter} from '../../core/geometry/cad-area-math.js';
const p=(x,y,z=0)=>({x,y,z}),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8);
test('face and trace native vertex order and tilted surface',()=>{const v=[p(0,0),p(4,0,3),p(4,2,3),p(0,2)];near(faceMetrics('3DFACE',v).area,10);near(faceMetrics('TRACE',[v[0],v[1],v[3],v[2]]).area,10);});
test('face edit retains invisible edges and native type',()=>{const input=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','0','ENDSEC','0','SECTION','2','ENTITIES','0','3DFACE','5','A1','8','0','10','0','20','0','30','0','11','4','21','0','31','3','12','4','22','2','32','3','13','0','23','2','33','0','70','5','0','ENDSEC','0','EOF',''].join('\n');const d=P.parse(input);assert.equal(d.entities[0].type,'3DFACE');near(computeEntityAreaAndPerimeter(d.entities[0]).areaMm2,10);assert.deepEqual(W.writeBytes(d),new TextEncoder().encode(input));d.entities[0].geometry.points[0].x=1;d.entities[0].markModified();const q=P.parse(W.writeBytes(d));assert.equal(q.entities[0].geometry.points[0].x,1);assert.equal(q.entities[0].attributes.invisibleEdges,5);});

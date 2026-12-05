import test from 'node:test';
import assert from 'node:assert/strict';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter} from '../../formats/dxf/writer/dxf-document-writer.js';
import {DxfSpatialIndex} from '../../formats/dxf/spatial/dxf-spatial-index.js';
import {DxfRenderAdapter} from '../../formats/dxf/render/dxf-render-adapter.js';
const source=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1027','0','ENDSEC','0','SECTION','2','ENTITIES','0','RAY','5','A1','8','0','10','0','20','0','30','0','11','1','21','0','31','0','0','XLINE','5','A2','8','0','10','0','20','10','30','0','11','1','21','0','31','0','0','ENDSEC','0','EOF',''].join('\n');
test('native construction lines preserve bytes and select beyond finite drawing bounds',()=>{
 const doc=DxfDocumentParser.parse(source),ray=doc.entities.find(e=>e.type==='RAY'),line=doc.entities.find(e=>e.type==='XLINE');
 assert.ok(ray&&line);assert.deepEqual(DxfDocumentWriter.writeBytes(doc),new TextEncoder().encode(source));
 const index=new DxfSpatialIndex();index.loadFromDocument(doc);
 assert.deepEqual(index.searchPoint(1000,0,.01),[ray.id]);assert.deepEqual(index.searchPoint(-1000,0,.01),[]);
 assert.deepEqual(index.searchPoint(-1000,10,.01),[line.id]);assert.deepEqual(index.searchCrossing({minX:999,minY:-1,maxX:1001,maxY:1}),[ray.id]);
 assert.deepEqual(index.searchWindow({minX:-1,minY:-1,maxX:1,maxY:11}),[]);
 const model=DxfRenderAdapter.buildRenderModel(doc);assert.equal(model.primitives.filter(p=>p.unbounded).length,2);
 assert.ok(model.primitives.filter(p=>p.unbounded).every(p=>p.points.length===2&&p.points.every(q=>Number.isFinite(q.x))));
});

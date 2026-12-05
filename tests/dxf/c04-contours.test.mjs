import test from 'node:test';
import assert from 'node:assert/strict';
import {reconstructContours,contourSegments,assembleContours} from '../../core/geometry/cad-contours.js';
import {offsetPolylineVertices} from '../../core/geometry/cad-offset-math.js';
import {bulgeArc} from '../../geometry/cad/native-curves.js';
import {computePolygonAreaAndPerimeter} from '../../core/geometry/cad-area-math.js';
import {intersectLineEllipse} from '../../core/geometry/cad-intersections.js';
import {DxfDocumentParser as P} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../../formats/dxf/writer/dxf-document-writer.js';
import {CommandHistory,TrimEntitiesCommand,ExtendEntitiesCommand,OffsetCommand} from '../../core/commands/cad/index.js';
const p=(x,y,z=0)=>({x,y,z}),line=(id,a,b)=>({id,type:'LINE',geometry:{start:a,end:b}}),circle=(id,x,y,r,z=0)=>({id,type:'CIRCLE',geometry:{center:p(x,y,z),radius:r}});
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
const square=[{"id":"a","type":"LINE","geometry":{"start":{"x":10,"y":10,"z":0},"end":{"x":10,"y":0,"z":0}}},{"id":"b","type":"LINE","geometry":{"start":{"x":0,"y":0,"z":0},"end":{"x":0,"y":10,"z":0}}},{"id":"c","type":"LINE","geometry":{"start":{"x":10,"y":0,"z":0},"end":{"x":0,"y":0,"z":0}}},{"id":"d","type":"LINE","geometry":{"start":{"x":0,"y":10,"z":0},"end":{"x":10,"y":10,"z":0}}}];
test('unordered exact contours, curved hole and island',()=>{const c=reconstructContours([...square,circle('h',5,5,2),circle('i',5,5,1)]);assert.equal(c.complete,true);near(c.areaMm2,100-3*Math.PI);near(c.perimeterMm,40+6*Math.PI);assert.equal(c.loops[1].role,'hole');});
test('open, branching and overlapping contours return advisory unavailable area',()=>{assert.equal(reconstructContours(square.slice(0,3)).areaMm2,null);assert.equal(reconstructContours([...square,line('b',p(0,0),p(-3,0))]).areaMm2,null);assert.equal(reconstructContours([circle('a',0,0,2),circle('b',3,0,2)]).areaMm2,null);});
test('finite elliptical boundary',()=>{const e={center:p(0,0),majorAxis:p(4,0),ratio:.5,startParam:0,endParam:Math.PI};near(intersectLineEllipse(p(-10,1),p(10,1),e)[1].point.x,Math.sqrt(12));assert.equal(intersectLineEllipse(p(-10,-1),p(10,-1),e).length,0);});
const wrap=tags=>['0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','9','$HANDSEED','5','FF','0','ENDSEC','0','SECTION','2','ENTITIES',...tags,'0','ENDSEC','0','EOF'].join('\n');
test('ARC middle trim retains two native arcs with undo and replay',()=>{const input=wrap(['0','ARC','5','A1','8','0','10','0','20','0','40','10','50','0','51','180','0','LINE','5','A2','8','0','10','-20','20','5','11','20','21','5']);const d=P.parse(input),h=new CommandHistory();h.execute(new TrimEntitiesCommand({entityId:d.entities[0].id,cuttingEdgeIds:[d.entities[1].id],clickPoint:p(0,10)}),d);const bytes=W.writeBytes(d),out=P.parse(bytes);assert.equal(out.entities.filter(e=>e.type==='ARC').length,2);near(out.entities[0].geometry.endAngle,30);h.undo(d);assert.equal(W.write(d),input);h.redo(d);assert.deepEqual(W.writeBytes(d),bytes);});
test('EXTEND line to nearest circular boundary',()=>{const d=P.parse(wrap(['0','LINE','5','A1','8','0','10','0','20','0','11','2','21','0','0','CIRCLE','5','A2','8','0','10','10','20','0','40','2'])),h=new CommandHistory();h.execute(new ExtendEntitiesCommand({entityId:d.entities[0].id,boundaryEdgeIds:[d.entities[1].id],pickPoint:p(2,0)}),d);near(P.parse(W.writeBytes(d)).entities[0].geometry.end.x,8);});

test('native mixed line/arc stadium offset retains exact radius and straight length',()=>{
 const v=[p(0,-2),{...p(10,-2),bulge:1},p(10,2),{...p(0,2),bulge:1}];
 const out=offsetPolylineVertices(v,true,1,p(5,5));
 const m=computePolygonAreaAndPerimeter(out,true);
 near(m.areaMm2,60+9*Math.PI);near(m.perimeterMm,20+6*Math.PI);
 near(bulgeArc(out[1],out[2],out[1].bulge).radius,3);
});
test('native curved OFFSET survives Save and undo/replay',()=>{
 const input=wrap(['0','LWPOLYLINE','5','A1','8','0','90','2','10','0','20','0','42','1','10','4','20','0']);
 const d=P.parse(input),h=new CommandHistory();h.execute(new OffsetCommand({entityId:d.entities[0].id,distance:1,sidePoint:p(2,-5)}),d);
 const bytes=W.writeBytes(d),out=P.parse(bytes).entities[1].geometry.vertices;near(bulgeArc(out[0],out[1],out[0].bulge).radius,3);
 h.undo(d);assert.equal(W.write(d),input);h.redo(d);assert.deepEqual(W.writeBytes(d),bytes);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DxfDocumentParser as P} from '../../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../../../formats/dxf/writer/dxf-document-writer.js';
import {CommandHistory,TrimEntitiesCommand,ExtendEntitiesCommand,BreakEntityCommand} from '../../../core/commands/cad/index.js';
import {evaluateSpline} from '../../../geometry/cad/native-curves.js';
const wrap=tags=>['0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','9','$HANDSEED','5','FF','0','ENDSEC','0','SECTION','2','ENTITIES',...tags,'0','ENDSEC','0','EOF'].join('\n');
const line=(handle,a,b)=>['0','LINE','5',handle,'8','0','10',a[0],'20',a[1],'30','5','11',b[0],'21',b[1],'31','5'];
const spline=['0','SPLINE','5','A1','8','0','70','12','71','2','72','6','73','3','74','0','40','2','40','2','40','2','40','4','40','4','40','4','41','1','41',String(Math.SQRT1_2),'41','1','10','1','20','0','30','5','10','1','20','1','30','5','10','0','20','1','30','5','12','0','22','1','32','0','13','-1','23','0','33','0'];
const near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b);
function reversible(input,create,inspect){
 const d=P.parse(input),h=new CommandHistory(),original=d.entities.find(e=>e.type==='SPLINE').geometry;
 h.execute(create(d),d);const bytes=W.writeBytes(d);inspect(P.parse(bytes),original);h.undo(d);assert.equal(W.write(d),input);h.redo(d);assert.deepEqual(W.writeBytes(d),bytes);
}
function verifyPieces(d,original){
 const pieces=d.entities.filter(e=>e.type==='SPLINE');assert.equal(pieces.length,2);
 for(const e of pieces){
  const g=e.geometry;assert.equal(g.weights.length,g.controlPoints.length);assert.equal(e.attributes.flags&3,0);
  assert.equal(e.source.rawTags.some(t=>t.code===12||t.code===13),false);
  const lo=g.knots[0],hi=g.knots.at(-1);
  for(let i=0;i<=20;i++){const u=lo+(hi-lo)*i/20,a=evaluateSpline(original,u),b=evaluateSpline(g,u);near(a.x,b.x);near(a.y,b.y);near(a.z,b.z);}
 }
}
test('native weighted SPLINE BREAK preserves curve through Save reopen Undo and Redo',()=>{
 reversible(wrap(spline),d=>new BreakEntityCommand({entityId:d.entities[0].id,point1:{x:Math.SQRT1_2,y:Math.SQRT1_2,z:5}}),verifyPieces);
});
test('native SPLINE middle TRIM against two lines retains exact rational fragments',()=>{
 reversible(wrap([...spline,...line('A2',[.9,-1],[.9,2]),...line('A3',[.3,-1],[.3,2])]),d=>new TrimEntitiesCommand({entityId:d.entities[0].id,cuttingEdgeIds:d.entities.slice(1).map(e=>e.id),clickPoint:{x:.707106781,y:.707106781}}),verifyPieces);
});
test('LINE EXTEND against finite rational SPLINE boundary retains elevation',()=>{
 reversible(wrap([...line('A2',[-3,.6],[-2,.6]),...spline]),d=>new ExtendEntitiesCommand({entityId:d.entities[0].id,boundaryEdgeIds:[d.entities[1].id],pickPoint:{x:-2,y:.6}}),d=>{near(d.entities[0].geometry.end.x,.8);near(d.entities[0].geometry.end.z,5);});
});

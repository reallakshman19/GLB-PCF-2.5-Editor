import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DxfDocumentParser as P} from '../../../formats/dxf/parser/dxf-document-parser.js';
import {DxfDocumentWriter as W} from '../../../formats/dxf/writer/dxf-document-writer.js';
import {CommandHistory,TrimEntitiesCommand,ExtendEntitiesCommand,BreakEntityCommand} from '../../../core/commands/cad/index.js';
const wrap=tags=>['0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','9','$HANDSEED','5','FF','0','ENDSEC','0','SECTION','2','ENTITIES',...tags,'0','ENDSEC','0','EOF'].join('\n');
const line=(handle,a,b)=>['0','LINE','5',handle,'8','0','10',a[0],'20',a[1],'30','5','11',b[0],'21',b[1],'31','5'];
const ellipse=(end=Math.PI)=>['0','ELLIPSE','5','A1','8','0','10','0','20','0','30','5','11','4','21','0','31','0','40','.5','41','0','42',String(end)];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8);
function reversible(input,create,inspect){
 const d=P.parse(input),h=new CommandHistory();
 h.execute(create(d),d);const bytes=W.writeBytes(d);inspect(P.parse(bytes));h.undo(d);assert.equal(W.write(d),input);h.redo(d);assert.deepEqual(W.writeBytes(d),bytes);
}
test('ellipse middle TRIM native Save/reopen Undo/Redo',()=>{
 const k=Math.sqrt(8),input=wrap([...ellipse(),...line('A2',[k,-4],[k,4]),...line('A3',[-k,-4],[-k,4])]);
 reversible(input,d=>new TrimEntitiesCommand({entityId:d.entities[0].id,cuttingEdgeIds:d.entities.slice(1).map(e=>e.id),clickPoint:{x:0,y:2}}),d=>{assert.equal(d.entities.filter(e=>e.type==='ELLIPSE').length,2);near(d.entities[0].geometry.endParam,Math.PI/4);});
});
test('ellipse BREAK native Save/reopen Undo/Redo',()=>{
 reversible(wrap(ellipse()),d=>new BreakEntityCommand({entityId:d.entities[0].id,point1:{x:0,y:2,z:5}}),d=>{assert.equal(d.entities.length,2);near(d.entities[0].geometry.endParam,Math.PI/2);});
});
test('line EXTEND to ellipse Save/reopen Undo/Redo',()=>{
 reversible(wrap([...line('A2',[-12,1],[-10,1]),...ellipse(2*Math.PI)]),d=>new ExtendEntitiesCommand({entityId:d.entities[0].id,boundaryEdgeIds:[d.entities[1].id],pickPoint:{x:-10,y:1}}),d=>{near(d.entities[0].geometry.end.x,-Math.sqrt(12));assert.equal(d.entities[0].geometry.end.z,5);});
});

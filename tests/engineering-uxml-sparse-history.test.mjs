import test from 'node:test';
import assert from 'node:assert/strict';
import {makeHistoryDelta,applyHistoryDelta} from '../editor/route-history-delta.js';
import {publishedModelDelta,applyPublishedModelDelta} from '../editor/published-model-delta.js';
const row=id=>({id,nodes:[],segments:[],engineering:[]});
const state=routes=>({model:{routes,components:[],guides:[],uxmlSource:{version:1}},selection:{ids:[]},diagnostics:{}});
function prove(a,b,expected){
 const before=state(a),after={...before,model:{...before.model,routes:b}},d=makeHistoryDelta(before,after);
 assert.equal(d.model.routes?.length||0,expected);
 assert.deepEqual(applyHistoryDelta(before,d,'after').model,after.model);assert.deepEqual(applyHistoryDelta(after,d,'before').model,before.model);
 const receipt=publishedModelDelta(before,after,d);assert.equal(receipt.collections.routes?.length||0,expected);
 assert.deepEqual(applyPublishedModelDelta(before,receipt).model,after.model);return d;
}
test('CF1 one industrial delete has one history and publication record, not shifted tail',()=>{
 const a=Array.from({length:100000},(_,i)=>row('P'+i)),b=a.filter((_,i)=>i!==2);prove(a,b,1);
});
test('CF2 insert and replace with shifted suffix preserves exact order in both directions',()=>{
 const a=['a','b','c','d','e'].map(row),b=[a[0],row('x'),{...a[1],spec:{material:'A106 B'}},a[2],a[4]];prove(a,b,3);
});
test('CF3 arbitrary reorder falls back to legacy positional changes',()=>{
 const a=['a','b','c','d'].map(row);prove(a,[a[3],a[1],a[0],a[2]],3);
});
test('GF1 identical relative order with multiple additions/deletions, retained records and undo redo',()=>{
 const a=['a','b','c','d','e','f'].map(row),b=[row('x'),a[1],a[3],row('y'),a[4],a[5]];const d=prove(a,b,4);
 assert.ok(d.model.routes.every(c=>!['b','d','e','f'].includes(c.id)));
});
test('GF2 existing positional history replay remains compatible',()=>{
 const a=['a','b','c'].map(row),b=[a[1],a[2]],legacy={model:{routes:[{id:'a',before:{i:0,v:a[0]},after:null},{id:'b',before:{i:1,v:a[1]},after:{i:0,v:a[1]}},{id:'c',before:{i:2,v:a[2]},after:{i:1,v:a[2]}}]},values:{},selection:{before:{ids:[]},after:{ids:[]}}};
 assert.deepEqual(applyHistoryDelta(state(a),legacy,'after').model.routes,b);assert.deepEqual(applyHistoryDelta(state(b),legacy,'before').model.routes,a);
});

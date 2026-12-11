import test from 'node:test';
import assert from 'node:assert/strict';
import {replaceFixedRecords} from '../editor/fixed-collection-change.js';
import {recoveryCollectionOrder,visitRecoveryCollectionChanges} from '../core/engineering/project-collection-delta.js';
import {projectChangeSet} from '../core/engineering/project-format.js';
import {createRuntimeSettings,RUNTIME_SETTINGS} from '../core/engineering/runtime-settings.js';
const changes=(a,b)=>{const out=[];visitRecoveryCollectionChanges(a,b,(id,old,value)=>out.push({id,old,value}));return out;};
test('CF1 100k immutable source route property delta only publishes changed occurrence and reuses exact order',()=>{
 const routes=Array.from({length:100000},(_,i)=>({id:'P'+i,nodes:[],segments:[],spec:{}})),source={version:1,graph:{components:{}}},before={routes,components:[],guides:[],uxmlSource:source};
 const initial=projectChangeSet(undefined,before),next=replaceFixedRecords(routes,[[50000,{...routes[50000],spec:{material:'A106 B'}}]]);
 const d=projectChangeSet(before,{...before,routes:next});
 assert.equal(d.changes.length,1);assert.equal(d.changes[0].id,'P50000');assert.equal(d.order.routes,initial.order.routes);assert.equal(d.extra.uxmlSource,undefined);
});
test('CF2 arbitrary reorder and deletion must not reuse stale order',()=>{
 const a=[{id:'P1'},{id:'P2'},{id:'P3'}],b=[a[2],a[0]];
 assert.deepEqual(recoveryCollectionOrder(a),['P1','P2','P3']);assert.deepEqual(recoveryCollectionOrder(b),['P3','P1']);
 assert.deepEqual(changes(a,b),[{id:'P2',old:a[1],value:null}]);
});
test('CF3 replacement with different identity cannot masquerade as fixed edit',()=>{
 const a=[{id:'P1'}];assert.throws(()=>replaceFixedRecords(a,[[0,{id:'P2'}]]),/Invalid fixed/);
 assert.deepEqual(changes(a,[{id:'P2'}]).map(c=>[c.id,c.value===null]),[['P2',false],['P1',true]]);
});
test('GF1 coalesced edits across multiple immutable predecessors retain all changes',()=>{
 const a=[{id:'A'},{id:'B'},{id:'C'}],b=replaceFixedRecords(a,[[0,{id:'A',value:1}]]),c=replaceFixedRecords(b,[[1,{id:'B',value:2}]]);
 assert.deepEqual(changes(a,c).map(v=>v.id),['A','B']);assert.deepEqual(recoveryCollectionOrder(c),['A','B','C']);
});
test('GF2 UXML file timeout is UI-configurable independently of other file jobs',()=>{
 const settings=createRuntimeSettings();assert.equal(settings.get().nativeUxmlTimeoutMs,RUNTIME_SETTINGS.nativeUxmlTimeoutMs.initial);assert.ok(settings.get().nativeUxmlTimeoutMs>20724);
 settings.update({nativeUxmlTimeoutMs:90000,ioTimeoutMs:5000});assert.equal(settings.get().nativeUxmlTimeoutMs,90000);assert.equal(settings.get().ioTimeoutMs,5000);
});

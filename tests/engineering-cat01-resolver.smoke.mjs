import test from 'node:test';
import assert from 'node:assert/strict';
import {createMasterDbStore} from '../data/masterdb-store.js';
import {createMasterDbResolver} from '../data/masterdb-resolver.js';
import {applyResolverResult} from '../hud/hud-component-insert.js';

const store=createMasterDbStore();
const resolver=createMasterDbResolver(store);
const rows=store.getRows();
const keys=['component','subtype','size','rating','schedule','endType','facing','angle','branchSize'];
const query=row=>Object.fromEntries(keys.filter(k=>row[k]!==null&&row[k]!==undefined&&row[k]!=='').map(k=>[k,row[k]]));
const unresolved=result=>{
  assert.equal(result.ok,false);
  assert.equal(result.resolved,null);
  assert.equal(result.matchKey,null);
  assert.equal(result.source,'manual');
  assert.ok(result.warnings.length);
};
// Use the application's actual persisted-store initialization and existing
// production seed records, not a fake resolver or invented component records.
for(const [index,row] of rows.entries()){
  test('exact existing catalogue row '+index+' '+row.component+' '+row.size,()=>{
    const result=resolver.resolveComponent(query(row));
    assert.equal(result.ok,true);
    assert.equal(result.resolved.id,row.id);
    assert.equal(result.resolved.length,row.length);
    assert.ok(result.matchKey.includes(row.id));
  });
  test('wrong size cannot inherit dimensions '+index,()=>{
    const result=resolver.resolveComponent({...query(row),size:'9999'});
    unresolved(result);
    assert.ok(result.alternatives.length);
    assert.ok(result.warnings.includes('SIZE_FALLBACK'));
  });
}
const elbow=rows.find(r=>r.component==='ELBOW'&&r.subtype==='LR'&&r.size==='100'&&r.angle===90);
const flange=rows.find(r=>r.component==='FLANGE'&&r.subtype==='WN'&&r.size==='100'&&r.rating==='150');
const tee=rows.find(r=>r.component==='TEE'&&r.subtype==='REDUCING');
for(const [row,key,value] of [[flange,'rating','9999'],[flange,'facing','RTJ'],[flange,'endType','THREADED'],[elbow,'angle',22.5],[elbow,'schedule','160'],[tee,'branchSize','9999']]){
  test('incompatible '+key+' remains a suggestion',()=>{
    const result=resolver.resolveComponent({...query(row),[key]:value});
    unresolved(result);
    assert.ok(result.alternatives.length);
  });
}
test('ambiguous elbow angle remains unresolved until explicitly selected',()=>{
  const q=query(elbow);delete q.angle;
  const result=resolver.resolveComponent(q);
  unresolved(result);assert.ok(result.warnings.includes('AMBIGUOUS_MATCH'));
  assert.equal(resolver.resolveComponent({...q,recordId:elbow.id}).resolved.id,elbow.id);
});
test('incomplete unique query is not authority',()=>{
  const q=query(tee);delete q.rating;
  unresolved(resolver.resolveComponent(q));
});
test('explicit row still cannot contradict requested physical identity',()=>{
  unresolved(resolver.resolveComponent({...query(elbow),recordId:elbow.id,angle:45}));
});
test('no match clears stale catalogue dimensions while keeping explicit manual values',()=>{
  const miss=resolver.resolveComponent({...query(elbow),size:'9999'});
  const prior={component:'ELBOW',provenance:'master-db',length:elbow.length,weight:elbow.weight,manualFields:{}};
  const next=applyResolverResult(prior,miss);
  assert.equal(next.length,'');assert.equal(next.weight,'');assert.equal(next.resolvedMatchKey,null);
  const manual=applyResolverResult({...prior,manualFields:{length:elbow.length}},miss);
  assert.equal(manual.length,elbow.length);assert.equal(manual.weight,'');
});
test('catalogue store replacement invalidates indexed records',()=>{
  const isolated=createMasterDbStore(),original=isolated.getRows(),target=original.find(r=>r.component==='ELBOW');
  const lookup=createMasterDbResolver(isolated);
  assert.equal(lookup.resolveComponent(query(target)).resolved.id,target.id);
  isolated.replaceRows(original.filter(r=>r.id!==target.id),{persist:false});
  unresolved(lookup.resolveComponent({...query(target),recordId:target.id}));
  isolated.replaceRows(original,{persist:false});
  assert.equal(lookup.resolveComponent({...query(target),recordId:target.id}).resolved.id,target.id);
});

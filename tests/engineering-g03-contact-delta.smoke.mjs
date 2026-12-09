import test from 'node:test';
import assert from 'node:assert/strict';
import {SnapshotDeltaEncoder,SnapshotDeltaStore} from '../core/engineering/solid-snapshot-delta.js';
import {SolidContactIndex} from '../core/engineering/solid-contact-index.js';
import {triangleDistanceSquared,segmentDistanceSquared} from '../core/engineering/mesh-clearance.js';
const g={positions:new Float64Array([0,0,0,1,0,0,0,1,0]),indices:new Uint32Array([0,1,2]),bounds:[0,0,0,1,1,0]};
const entity=(id,z=0,extra={})=>({id,type:'PIPE',volumeEligible:true,parts:[{geometry:0,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,z,1]}],...extra});
const snap=(entities,geometries=[g])=>({entities,geometries});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' != '+b);
test('G03E2 CF01 shared mesh once, unchanged scan sends zero bytes, changed transform only',()=>{
 const e=new SnapshotDeltaEncoder(),s=new SnapshotDeltaStore();
 const publish=x=>{const p=e.prepare(x),v=s.apply(p.delta);p.commit();return {p,v};};
 let {p}=publish(snap([entity('a'),entity('b')]));assert.equal(p.stats.newMeshes,1);assert.equal(p.stats.transferredBytes,84);
 ({p}=publish(snap([entity('a'),entity('b')])));assert.equal(p.stats.upserts,0);assert.equal(p.stats.transferredBytes,0);
 const next=publish(snap([entity('a'),entity('b',.025)]));assert.equal(next.p.stats.upserts,1);assert.equal(next.p.stats.transferredBytes,0);close(next.v.entities[1].parts[0].matrix[14],.025);
});
test('G03E2 CF02 revision mismatch, retirement and missing geometry do not corrupt snapshot store',()=>{
 const e=new SnapshotDeltaEncoder(),s=new SnapshotDeltaStore(),p=e.prepare(snap([entity('a')]));s.apply(p.delta);p.commit();
 assert.throws(()=>s.apply(p.delta),/revision/);assert.equal(s.entities.size,1);
 const q=e.prepare(snap([]));assert.throws(()=>s.apply({...q.delta,removed:[]}),/missing mesh/);assert.equal(s.revision,1);
 s.apply(q.delta);q.commit();assert.equal(s.entities.size,0);assert.equal(s.assets.size,0);
});
test('G03E2 CF03 exact physical clearance 25 mm, movement invalidates pair, elevation and search threshold',async()=>{
 const ix=new SolidContactIndex(2),opts={includePipePairs:true,clearance:.03,maxVolumePairs:0,maxEstimatePairs:0};
 let v=await ix.analyze(snap([entity('a'),entity('b',.025)]),opts);assert.equal(v.rows[0].code,'MESH_CLEARANCE');close(v.rows[0].clearanceM,.025);
 v=await ix.analyze(snap([entity('a'),entity('b',.025)]),opts);assert.equal(v.reusedPairs,1);
 v=await ix.analyze(snap([entity('a'),entity('b',.04)]),opts);assert.equal(v.rows.length,0);
 v=await ix.analyze(snap([entity('a'),entity('b',.01,{volumeEligible:false})]),opts);assert.equal(v.rows[0].code,'SCHEMATIC_ENVELOPE_CLEARANCE');close(v.rows[0].clearanceM,.01);
});
test('G03E2 GF01 separated edge-edge and face-face distance use geometric distance, not bounding boxes',()=>{
 close(segmentDistanceSquared([0,0,0],[2,0,0],[1,-1,.1],[1,1,.1]),.01);
 close(triangleDistanceSquared([[0,0,0],[1,0,0],[0,1,0]],[[0,0,.025],[1,0,.025],[0,1,.025]]),.025**2);
 close(triangleDistanceSquared([[0,0,0],[1,0,0],[0,1,0]],[[1,1,0],[2,1,0],[1,2,0]]),.5);
});
test('G03E2 GF02 geometry transfer never detaches capture-owned buffers; exact retirement after new asset',()=>{
 const e=new SnapshotDeltaEncoder(),s=new SnapshotDeltaStore(),p=e.prepare(snap([entity('a')]));const moved=structuredClone(p.delta,{transfer:p.transfer});s.apply(moved);p.commit();assert.equal(g.positions.byteLength,72);
 const replacement={...g,positions:new Float64Array(g.positions)};replacement.positions[3]=.5;
 const q=e.prepare(snap([entity('a')],[replacement]));s.apply(q.delta);q.commit();assert.equal(s.assets.size,1);assert.equal(q.delta.retired.length,1);assert.equal(s.entities.size,1);
});

test('G03E3 CF01 actual 10k occurrence worker registry scans one sparse change and never rematerializes full list',async()=>{
 const encoder=new SnapshotDeltaEncoder(),store=new SnapshotDeltaStore(),ix=new SolidContactIndex(2),options={includePipePairs:true,maxVolumePairs:0,maxEstimatePairs:0};
 const source=Array.from({length:10000},(_,i)=>entity('p'+i,i*3));
 const publish=async list=>{const packet=encoder.prepare(snap(list)),view=store.apply(packet.delta);packet.commit();return ix.analyze(view,options);};
 let result=await publish(source);assert.equal(result.objects,10000);assert.equal(result.scannedObjects,10000);assert.equal(store.work.entityMaterializations,1);
 result=await publish(source);assert.equal(result.scannedObjects,0);assert.equal(result.recomputedPairs,0);assert.equal(store.work.entityMaterializations,1);
 const next=source.slice();next[1]=entity('p1',.00000001);result=await publish(next);assert.equal(result.scannedObjects,1);assert.equal(result.changedObjects,1);assert.equal(result.rows.length,1);assert.equal(store.work.entityMaterializations,1);
 assert.equal(store.references.get('mesh-1'),10000);
});
test('G03E3 CF02 topology-only edit uses port incidence without scanning occurrence records',async()=>{
 const encoder=new SnapshotDeltaEncoder(),store=new SnapshotDeltaStore(),ix=new SolidContactIndex(2),options={includePipePairs:true,maxVolumePairs:0,maxEstimatePairs:0};
 const source=[entity('a',0,{portNodeKeys:['A']}),entity('b',0,{portNodeKeys:['B']}),entity('other',30,{portNodeKeys:['OTHER']})];
 const publish=async links=>{const packet=encoder.prepare({...snap(source),connectionPairs:links}),view=store.apply(packet.delta);packet.commit();return ix.analyze(view,options);};
 let result=await publish([]);assert.equal(result.rows[0].code,'MESH_SURFACE_CONTACT');
 result=await publish([['A','B']]);assert.equal(result.scannedObjects,0);assert.equal(result.changedObjects,2);assert.equal(result.recomputedPairs,1);assert.equal(result.rows[0].code,'CONNECTED_SURFACE_CONTACT');
 result=await publish([]);assert.equal(result.scannedObjects,0);assert.equal(result.rows[0].code,'MESH_SURFACE_CONTACT');assert.equal(store.work.entityMaterializations,1);
});
test('G03E3 CF03 shared asset retirement rejected atomically; valid deletion frees last reference',()=>{
 const encoder=new SnapshotDeltaEncoder(),store=new SnapshotDeltaStore(),first=encoder.prepare(snap([entity('a'),entity('b')]));
 const old=store.apply(first.delta);first.commit();assert.equal(store.references.get('mesh-1'),2);
 const second=encoder.prepare(snap([entity('b')]));assert.throws(()=>store.apply({...second.delta,retired:['mesh-1']}),/retired asset still in use/);
 assert.equal(store.revision,1);assert.equal(store.references.get('mesh-1'),2);assert.ok(old.findEntity('a'));
 const view=store.apply(second.delta);second.commit();assert.equal(store.references.get('mesh-1'),1);assert.equal(view.findEntity('a'),undefined);assert.throws(()=>old.findEntity('a'),/expired/);
 const last=encoder.prepare(snap([]));store.apply(last.delta);last.commit();assert.equal(store.assets.size,0);assert.equal(store.references.size,0);
});
test('G03E3 GF01 invalid new occurrence cannot mutate existing asset and topology registry',()=>{
 const encoder=new SnapshotDeltaEncoder(),store=new SnapshotDeltaStore(),p=encoder.prepare(snap([entity('a')]));store.apply(p.delta);p.commit();
 const q=encoder.prepare(snap([entity('a'),entity('b')]));q.delta.upserts[0].parts[0].geometry='not-present';
 assert.throws(()=>store.apply(q.delta),/missing mesh/);assert.equal(store.revision,1);assert.equal(store.entities.size,1);assert.equal(store.references.get('mesh-1'),1);
});
test('G03E3 GF02 force recalculation reuses worker registry and skipped revision triggers cold reconciliation',async()=>{
 const encoder=new SnapshotDeltaEncoder(),store=new SnapshotDeltaStore(),ix=new SolidContactIndex(2),opts={includePipePairs:true,maxVolumePairs:0,maxEstimatePairs:0};
 const publish=list=>{const p=encoder.prepare(snap(list)),v=store.apply(p.delta);p.commit();return v;},list=[entity('a'),entity('b')];
 let result=await ix.analyze(publish(list),opts);assert.equal(result.scannedObjects,2);assert.equal(result.rows.length,1);
 result=await ix.analyze(publish(list),{...opts,reset:true});assert.equal(result.scannedObjects,0);assert.equal(result.recomputedPairs,1);
 publish([entity('a'),entity('b',5)]);result=await ix.analyze(publish([entity('a'),entity('b',5)]),opts);assert.equal(result.scannedObjects,2);assert.equal(result.rows.length,0);
});

test('G03E4 CF01 direct sender partial occurrence delta retains untouched shared asset and retires only deleted occurrence',()=>{
 const encoder=new SnapshotDeltaEncoder(),store=new SnapshotDeltaStore(),first=encoder.prepare(snap([entity('a'),entity('b')]));store.apply(first.delta);first.commit();
 const update=encoder.prepare({...snap([entity('b',.025)]),canonicalDelta:true});const view=store.apply(update.delta);update.commit();assert.equal(update.stats.scannedOccurrences,1);assert.equal(update.stats.transferredBytes,0);assert.equal(view.findEntity('a').id,'a');assert.equal(store.references.get('mesh-1'),2);assert.equal(encoder.assets.get('mesh-1'),true);
 const last=encoder.prepare({...snap([]),canonicalDelta:true,removedEntityIds:['a']});store.apply(last.delta);last.commit();assert.equal(store.references.get('mesh-1'),1);assert.equal(store.entities.size,1);
});
test('G03E4 CF02 direct sender empty delta preserves all 10000 worker occurrences without sender scan',()=>{
 const encoder=new SnapshotDeltaEncoder(),store=new SnapshotDeltaStore(),source=Array.from({length:10000},(_,i)=>entity('p'+i,i*3)),first=encoder.prepare(snap(source));store.apply(first.delta);first.commit();
 const q=encoder.prepare({...snap([]),canonicalDelta:true});store.apply(q.delta);q.commit();assert.equal(q.stats.scannedOccurrences,0);assert.equal(q.stats.transferredBytes,0);assert.equal(store.entities.size,10000);assert.equal(store.references.get('mesh-1'),10000);
});

import {selectSolidContactPair} from '../core/engineering/solid-pair-snapshot.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
test('G03E4 GF02 released worker accepts direct recaptured pair Boolean without retaining full scene',async()=>{
 const make=(id,x)=>({id,type:'SUPPORT',volumeEligible:true,parts:[{geometry:0,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,x,0,0,1]}]});
 const points=new Float64Array([0,0,0,1,0,0,1,1,0,0,1,0,0,0,1,1,0,1,1,1,1,0,1,1]),indices=new Uint32Array([0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7]);
 const snapshot={geometries:[{positions:points,indices,bounds:[0,0,0,1,1,1]}],entities:[make('a',0),make('b',.5),make('other',5)]};
 const w=liveWorker('../runtime/engineering/solid-contact-worker.js'),send=m=>new Promise((resolve,reject)=>{w.onmessage=({data})=>resolve(data);w.onerror=reject;w.postMessage(m);});
 try{const analysis=await send({id:1,snapshot,retainedMeshBytes:0,options:{includePipePairs:true}});assert.equal(analysis.result.releaseWorker,true);assert.equal(analysis.result.workerMeshBytes,points.byteLength+indices.byteLength);
 const pair=selectSolidContactPair(snapshot,'a','b');assert.equal(pair.entities.length,2);assert.equal(pair.geometries.length,1);
 const b=await send({id:2,kind:'boolean',snapshot:pair,a:'a',b:'b',operation:'intersection'});assert.equal(b.error,undefined);assert.equal(b.warning,undefined);close(b.volumeM3,.5);assert.throws(()=>selectSolidContactPair(snapshot,'a','missing'),/no longer uniquely available/);
 }finally{w.terminate();}
});

test('G03E4 GF03 unused new mesh cannot bypass worker asset ownership or consume retained memory',()=>{
 const store=new SnapshotDeltaStore(),encoder=new SnapshotDeltaEncoder(),p=encoder.prepare(snap([entity('a')]));store.apply(p.delta);p.commit();
 const q=encoder.prepare({...snap([]),canonicalDelta:true});q.delta.addedAssets.push(['unowned',g]);
 assert.throws(()=>store.apply(q.delta),/Unreferenced new contact mesh/);assert.equal(store.revision,1);assert.equal(store.assets.size,1);
});

// A sender that forgets last-reference retirement must not accumulate orphan geometry.
test('G03E4 IR01 omitted retirement leaves revision and shared ownership unchanged',()=>{
 const store=new SnapshotDeltaStore(),encoder=new SnapshotDeltaEncoder(),p=encoder.prepare(snap([entity('a'),entity('b')]));store.apply(p.delta);p.commit();
 const q=encoder.prepare({...snap([]),canonicalDelta:true,removedEntityIds:['a','b']});assert.equal(q.delta.retired.length,1);
 assert.throws(()=>store.apply({...q.delta,retired:[]}),/must be retired/);assert.equal(store.revision,1);assert.equal(store.references.get('mesh-1'),2);assert.equal(store.assets.size,1);assert.equal(store.entities.size,2);
 store.apply(q.delta);q.commit();assert.equal(store.revision,2);assert.equal(store.assets.size,0);assert.equal(store.references.size,0);assert.equal(store.entities.size,0);
});

test('ROI-A mutable mesh coordinates, indices and bounds replace the acknowledged asset; unchanged repeats send no bytes',()=>{
 const g={positions:new Float64Array([0,0,0,1,0,0,0,1,0]),indices:new Uint32Array([0,1,2]),bounds:[0,0,0,1,1,0]};
 const encoder=new SnapshotDeltaEncoder(),store=new SnapshotDeltaStore(),publish=()=>{const p=encoder.prepare(snap([entity('a'),entity('b')],[g]));const v=store.apply(p.delta);p.commit();return {p,v};};
 publish();g.positions[3]=3;g.indices[1]=2;g.indices[2]=1;g.bounds[3]=3;
 const {p,v}=publish(),id=v.findEntity('a').parts[0].geometry;
 assert.equal(p.stats.upserts,2);assert.equal(p.stats.newMeshes,1);assert.equal(p.delta.retired.length,1);
 assert.equal(v.geometries[id].positions[3],3);assert.equal(v.geometries[id].indices[1],2);assert.equal(v.geometries[id].bounds[3],3);
 assert.equal(store.references.get(id),2);assert.equal(publish().p.stats.transferredBytes,0);
});

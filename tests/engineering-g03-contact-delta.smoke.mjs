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

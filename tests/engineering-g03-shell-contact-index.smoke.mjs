import test from 'node:test';
import assert from 'node:assert/strict';
import {solidMeshBoolean} from '../core/engineering/solid-mesh-boolean.js';
import {signedShellIntersectionVolume} from '../core/engineering/signed-shell-intersection.js';
import {SolidContactIndex,SolidContactGrid} from '../core/engineering/solid-contact-index.js';
import {analyzeMeshContacts} from '../core/engineering/mesh-surface-contact.js';
function box(x,y,z,X,Y,Z){const p=[[x,y,z],[X,y,z],[X,Y,z],[x,Y,z],[x,y,Z],[X,y,Z],[X,Y,Z],[x,Y,Z]],f=[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];return f.map(i=>({points:i.map(j=>p[j])}));}
const reverse=rows=>rows.map(r=>({points:r.points.slice().reverse()}));
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
test('G03DE CF01 overlapping sibling shells cannot double-count material; explicit union remains valid',async()=>{
 const a=box(0,0,0,2,2,2),b=box(1,1,1,3,3,3),c=box(5,0,0,6,1,1);
 const ambiguous=solidMeshBoolean([...a,...b],c,'union');assert.equal(ambiguous.complete,false);assert.match(ambiguous.warning,/shell boundaries/);
 assert.equal(await signedShellIntersectionVolume([...a,...b],a),null);
 const valid=solidMeshBoolean(a,b,'union');assert.equal(valid.complete,true,valid.warning);close(valid.volumeM3,15);
});
test('G03DE CF02 cavity winding and disjoint reversed exterior remain distinct; cavity is not material',()=>{
 const a=box(0,0,0,3,3,3),c=box(1,1,1,2,2,2),d=box(4,0,0,5,1,1),p=box(1.2,1.2,1.2,1.8,1.8,1.8);
 const rows=[...a,...reverse(c),...reverse(d)];
 const u=solidMeshBoolean(rows,box(6,0,0,7,1,1),'union');assert.equal(u.complete,true,u.warning);close(u.volumeM3,28);
 const inside=solidMeshBoolean(rows,p,'intersection');assert.equal(inside.complete,true,inside.warning);close(inside.volumeM3,0);
 assert.match(solidMeshBoolean([...a,...c],d,'union').warning,/cavity winding/);
});
const geometry={positions:new Float64Array([0,0,0,1,0,0,0,1,0]),indices:new Uint32Array([0,1,2]),bounds:[0,0,0,1,1,0]};
const entity=(id,x,z=0,extra={})=>({id,type:'VALVE',volumeEligible:false,parts:[{geometry:0,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,x,0,z,1]}],...extra});
const options={includePipePairs:true,maxVolumePairs:0,maxEstimatePairs:0,tolerance:1e-7};
const snap=(entities,connectionPairs=[],g=geometry)=>({entities,connectionPairs,geometries:[g]});
test('G03DE CF03 sparse edit and removal re-evaluate only affected candidates; results equal cold actual scan',async()=>{
 const ix=new SolidContactIndex(2),a=entity('a',0),b=entity('b',.2),c=entity('c',10),d=entity('d',10.2);
 let r=await ix.analyze(snap([a,b,c,d]),options);assert.equal(r.rows.length,2);assert.equal(r.recomputedPairs,2);
 r=await ix.analyze(snap([a,b,c,d]),options);assert.equal(r.reusedPairs,2);assert.equal(r.recomputedPairs,0);
 const updated=snap([a,entity('b',5),c,d]);r=await ix.analyze(updated,options);assert.equal(r.reusedPairs,1);assert.equal(r.recomputedPairs,0);assert.equal(r.rows.length,1);
 const cold=await analyzeMeshContacts(updated,options);assert.deepEqual(r.rows,cold.rows);assert.deepEqual(r.counts,cold.counts);
 r=await ix.analyze(snap([a,b,c]),options);assert.equal(r.rows.length,1);assert.equal(r.rows[0].otherId,'b');
});
test('G03DE GF01 link, exact changed vertex buffers and policy invalidate cached physical pair results',async()=>{
 const ix=new SolidContactIndex(2),a=entity('a',0,0,{portNodeKeys:['a'],volumeEligible:true}),b=entity('b',0,0,{portNodeKeys:['b'],volumeEligible:true});
 let r=await ix.analyze(snap([a,b]),options);assert.equal(r.rows[0].code,'MESH_SURFACE_CONTACT');
 r=await ix.analyze(snap([a,b],[['a','b']]),options);assert.equal(r.recomputedPairs,1);assert.equal(r.rows[0].code,'CONNECTED_SURFACE_CONTACT');
 const changed={...geometry,positions:new Float64Array([0,0,0,.5,0,0,0,1,0])};
 r=await ix.analyze(snap([a,b],[['a','b']],changed),options);assert.equal(r.recomputedPairs,1);
 r=await ix.analyze(snap([a,b],[['a','b']],changed),{...options,tolerance:1e-6});assert.equal(r.recomputedPairs,1);
});
test('G03DE GF02 3D overflow, partial scan recovery, schematic versus physical pipe pair',async()=>{
 const grid=new SolidContactGrid(1,4);grid.upsert('long',[-10,0,0,10,1,1]);grid.upsert('high',[0,0,9,1,1,10]);assert.deepEqual([...grid.query([0,0,0,1,1,1],0)],['long']);
 const ix=new SolidContactIndex(2),a=entity('a',0,0,{type:'PIPE',volumeEligible:true}),b=entity('b',0,0,{type:'PIPE',volumeEligible:false}),c=entity('c',0);
 let r=await ix.analyze(snap([a,b,c]),{...options,maxPairs:1});assert.equal(r.partial,true);
 r=await ix.analyze(snap([a,b,c]),options);assert.equal(r.partial,false);assert.equal(r.recomputedPairs,3);assert.equal(r.rows.find(x=>x.entityId==='a'&&x.otherId==='b').code,'SCHEMATIC_ENVELOPE_CONTACT');
});

test('G03E empty complete contact index does not dirty unchanged disconnected solids',async()=>{
 const ix=new SolidContactIndex(2),a=entity('a',0),b=entity('b',10);
 let r=await ix.analyze(snap([a,b]),options);assert.equal(r.changedObjects,2);assert.equal(r.pairs,0);
 r=await ix.analyze(snap([a,b]),options);assert.equal(r.changedObjects,0);assert.equal(r.recomputedPairs,0);
 r=await ix.analyze(snap([a,entity('b',.2)]),options);assert.equal(r.changedObjects,1);assert.equal(r.rows.length,1);
});

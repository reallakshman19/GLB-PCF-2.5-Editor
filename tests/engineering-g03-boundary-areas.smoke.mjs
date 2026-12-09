import test from 'node:test';
import assert from 'node:assert/strict';
import {solidMeshBoolean} from '../core/engineering/solid-mesh-boolean.js';
import {authoredShellGroups} from '../core/engineering/closed-shell-containment.js';
import {supportSolidAssembly} from '../geometry/support-solid-assembly.js';
import {componentQuantities} from '../core/engineering/engineering-quantities.js';
import {supportScheduleRecord} from '../core/engineering/support-schedule.js';
import {buildSolidGeometryPacket} from '../runtime/engineering/solid-geometry-packet.js';
import {pcfComponentsToCeg} from '../formats/pcf/pcf-to-ceg.js';
import {physicalDxfMesh} from '../formats/dxf/engineering-mesh-export.js';
import {EngineeringInventory} from '../core/engineering/inventory.js';
import {createDerivedSolid,derivedSolidVolume} from '../core/engineering/derived-solid.js';
const p=(x=0,y=0,z=0)=>({x,y,z}),close=(a,b,t=1e-9)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=t,a+' != '+b);
const faces=[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7];
const vertices=(x,y,z,d)=>[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]].map(v=>[x+(v[0]-.5)*d,y+(v[1]-.5)*d,z+(v[2]-.5)*d]);
const box=(x,d=1)=>{const v=vertices(x,0,0,d);return Array.from({length:12},(_,i)=>({points:faces.slice(i*3,i*3+3).map(j=>v[j])}));};
const rows=mesh=>Array.from({length:mesh.indices.length/3},(_,i)=>({points:Array.from(mesh.indices.slice(i*3,i*3+3),j=>Array.from(mesh.positions.slice(j*3,j*3+3)))}));
const part=(id,x=0)=>({id,outline:'0,0;1000,0;1000,1000;0,1000',depthMm:1000,offsetMm:0,originMm:p(x),normal:p(0,0,1),direction:p(1),material:'CS',densityKgM3:7850});
const assembly=(parts,toleranceUm=.1)=>({id:'boundary',type:'SUPPORT',geometry:{origin:p(),supportProfile:'SOLID_ASSEMBLY',supportPlateAzimuthDeg:0,supportUnionMaxWork:20000000,supportUnionToleranceUm:toleranceUm,supportSolidParts:JSON.stringify(parts)},attributes:{},metadata:{}});
function cavity(island=false){
 const sizes=island?[3000,1000,500]:[3000,1000],positionsMm=sizes.flatMap(d=>vertices(0,0,0,d).flat()),indices=sizes.flatMap((_,k)=>faces.map((v,i)=>(k===1?faces[Math.floor(i/3)*3+2-i%3]:v)+k*8));
 return {...part('cavity'),kind:'MESH',positionsMm,indices};
}
for(const tolerance of [1e-8,1e-7,1e-6])for(const factor of [-2,-.5,0,.5,2])test('G03RC signed gap '+tolerance+' '+factor,()=>{
 const gap=factor*tolerance,a=box(0),b=box(1+gap),r=solidMeshBoolean(a,b,'union',{tolerance,maxWork:20000000});
 assert.ok(r.complete,r.warning);close(r.volumeM3,2+Math.min(gap,0),1e-8);
 close(r.totalBoundaryAreaM2,gap>0?12:10+4*gap,1e-7);
 if(gap>0){close(r.exteriorAccessibleAreaM2,12);assert.equal(authoredShellGroups(rows(r),tolerance).length,2);assert.equal(solidMeshBoolean(a,b,'intersection',{tolerance}).volumeM3,0);}
 if(factor===-.5)assert.ok(r.boundaryWarnings.some(w=>w.includes('tolerance-sensitive')));
});
test('G03RC CF01 support quantity, schedule, native DXF and non-render packet preserve positive sub-tolerance separation',()=>{
 const c=assembly([part('a'),part('b',1000.00005)]),r=supportSolidAssembly(c,{mesh:true,precision:Float64Array}),q=componentQuantities(c,{solidAssembly:r}),s=supportScheduleRecord(c,{solidAssembly:r});
 assert.ok(r.closed,r.materialWarnings.join('; '));close(r.metalVolumeM3,2);close(r.externalAreaM2,12);close(q.supportExteriorAccessibleAreaM2,12);close(s.totalBoundaryAreaM2,12);close(s.enclosedCavityAreaM2,0);close(r.modeledMetalMassKg,15700);
 const packet=buildSolidGeometryPacket([c],{}, {render:false}).records[0],mesh=packet.geometries[0];assert.ok(mesh.positions instanceof Float64Array);assert.equal(authoredShellGroups(rows(mesh),1e-7).length,2);
 const graph=pcfComponentsToCeg([c]).graph,d=physicalDxfMesh(Object.values(graph.components)[0],graph,{});
 const native={positions:d.vertices.flatMap(v=>[v.x*.001,v.y*.001,v.z*.001]),indices:d.indices};assert.equal(authoredShellGroups(rows(native),1e-7).length,2);
 const derived=solidMeshBoolean(box(0),box(1.00000005),'union');close(derivedSolidVolume(createDerivedSolid(derived,{id:'d',a:'a',b:'b',operation:'union'}).geometry.solidMesh),2);
});
test('G03RC CF02 sealed cavity and nested island are not externally accessible',()=>{
 for(const island of [false,true]){
  const c=assembly([cavity(island)]),r=supportSolidAssembly(c),q=componentQuantities(c,{solidAssembly:r}),s=supportScheduleRecord(c,{solidAssembly:r});
  close(r.metalVolumeM3,island?26.125:26);close(r.totalBoundaryAreaM2,island?61.5:60);close(r.exteriorAccessibleAreaM2,54);close(r.enclosedCavityAreaM2,island?7.5:6);
  close(q.externalAreaM2,54);close(q.supportEnclosedCavityAreaM2,r.enclosedCavityAreaM2);close(s.exteriorAccessibleAreaM2,54);assert.equal(r.contactInterfaceAreaM2,null);
 }
});
test('G03RC CF03 sub-tolerance overlap is advisory and remains visible in quantity consumers',()=>{
 const c=assembly([part('a'),part('b',999.99995)]),r=supportSolidAssembly(c,{mesh:true}),s=supportScheduleRecord(c,{solidAssembly:r}),inv=new EngineeringInventory();inv.updateInline([c]);
 assert.ok(r.closed);assert.ok(r.positions.length);assert.match(s.warning,/tolerance-sensitive/);assert.equal(inv.result().unresolved,1);
 const b=buildSolidGeometryPacket([c],{}, {render:true}).records[0];assert.ok(b.volumeEligible);assert.ok(b.boundaryWarnings.some(w=>w.includes('tolerance-sensitive')));
});
test('G03RC GF01 rotated through-hole remains accessible and component order is invariant',()=>{
 const ring={...part('ring'),outline:'-1500,-1500;1500,-1500;1500,1500;-1500,1500',holes:'-500,-500;500,-500;500,500;-500,500',direction:p(Math.cos(Math.PI/6),Math.sin(Math.PI/6))},plug={...part('plug'),outline:'-250,-250;250,-250;250,250;-250,250',direction:ring.direction,material:'AL',densityKgM3:2700};
 const r=supportSolidAssembly(assembly([ring]));close(r.exteriorAccessibleAreaM2,32);close(r.enclosedCavityAreaM2,0);
 for(const order of [[ring,plug],[plug,ring]]){const r=supportSolidAssembly(assembly(order));close(r.metalVolumeM3,8.25);close(r.exteriorAccessibleAreaM2,34.5);close(r.enclosedCavityAreaM2,0);close(r.modeledMetalMassKg,63475);}
});
test('G03RC GF02 invalid source retains authored mesh without inventing area',()=>{
 const c=assembly([{...cavity(),indices:cavity().indices.slice(0,-3)}]),r=supportSolidAssembly(c,{mesh:true});assert.equal(r.closed,false);assert.ok(r.positions.length>0);assert.equal(r.externalAreaM2,null);assert.equal(r.totalBoundaryAreaM2,null);
 const q=componentQuantities({type:'PIPE',geometry:{ep1:p(),ep2:p(1000),odMm:100,wallThicknessMm:5},attributes:{}});close(q.pipingLateralAreaM2,Math.PI*.1);assert.equal(q.supportExteriorAccessibleAreaM2,null);
});

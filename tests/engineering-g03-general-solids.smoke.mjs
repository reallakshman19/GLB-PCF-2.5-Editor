import test from 'node:test';
import assert from 'node:assert/strict';
import {supportSolidAssembly} from '../geometry/support-solid-assembly.js';
import {componentQuantities} from '../core/engineering/engineering-quantities.js';
import {supportScheduleRecord} from '../core/engineering/support-schedule.js';
import {physicalDxfMesh} from '../formats/dxf/engineering-mesh-export.js';
import {pcfComponentsToCeg} from '../formats/pcf/pcf-to-ceg.js';
import {writeEngineeringPcf} from '../formats/pcf/engineering-pcf-writer.js';
import {parsePcf} from '../domains/piping/parser.js';
import {cegToUxmlXml,uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
const p=(x=0,y=0,z=0)=>({x,y,z}),close=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);
const part=(id,x,material='CS',densityKgM3=7850)=>({id,outline:'0,0;100,0;100,100;0,100',depthMm:20,offsetMm:0,originMm:p(x),normal:p(0,0,1),direction:p(1,0,0),material,densityKgM3});
const assembly=(parts,extra={})=>({id:'mixed',type:'SUPPORT',geometry:{origin:p(1000,2000,3000),supportProfile:'SOLID_ASSEMBLY',supportPlateAzimuthDeg:0,supportUnionMaxWork:20000000,supportUnionToleranceUm:0.1,supportSolidParts:JSON.stringify(parts),...extra},attributes:{'INSULATION-THICKNESS':0},metadata:{}});
test('G03D4 CF01 mixed-material overlap is owned once with explicit unresolved mass',()=>{
 const c=assembly([part('a',0),part('b',50,'AL',2700)]),a=supportSolidAssembly(c,{mesh:true}),q=componentQuantities(c);
 assert.ok(a.closed,a.materialWarnings.join('; '));close(a.metalVolumeM3,.0003);close(a.externalAreaM2,.04);close(a.conflictVolumeM3,.0001);close(a.knownMetalMassKg,1.055);assert.equal(q.dryMassKg,null);close(q.metalVolumeM3,.0003);assert.equal(supportScheduleRecord(c).physicalParts,2);
});
test('G03D4 CF02 same-material triple overlap is not double counted, permutation invariant',()=>{
 const parts=[part('a',0),part('b',50),part('c',75)];
 for(const order of [parts,[parts[2],parts[0],parts[1]]]){const a=supportSolidAssembly(assembly(order));assert.ok(a.metalVolumeM3!==null,a.materialWarnings.join('; '));close(a.metalVolumeM3,.00035);close(a.modeledMetalMassKg,2.7475);close(a.conflictVolumeM3,0);}
});
test('G03D4 CF03 conflicting triple overlap counts the physical region once',()=>{
 const a=supportSolidAssembly(assembly([part('a',0),part('b',25,'AL',2700),part('c',50,'SS',8000)]));assert.notEqual(a.metalVolumeM3,null,a.materialWarnings.join('; '));close(a.metalVolumeM3,.0003);close(a.conflictVolumeM3,.0002);close(a.knownMetalMassKg,.00005*(7850+8000));assert.equal(a.modeledMetalMassKg,null);
});
test('G03D4 GF01 authored work budget exhaustion retains display operands without false quantities',()=>{
 const c=assembly([part('a',0),part('b',50)],{supportUnionMaxWork:1}),a=supportSolidAssembly(c,{mesh:true});assert.equal(a.closed,false);assert.ok(a.positions.length>0);assert.equal(a.metalVolumeM3,null);assert.equal(componentQuantities(c).metalVolumeM3,null);assert.match(supportScheduleRecord(c).warning,/unresolved/);
});
test('G03D4 GF02 heterogeneous profile retains authored JSON through PCF/UXML and physical DXF',()=>{
 const c=assembly([part('a',0),part('b',50,'AL',2700)]),graph=pcfComponentsToCeg([c]).graph;
 const rows=parsePcf(writeEngineeringPcf(graph).text,{info(){},warn(){},error(){},count(){return 0;}});assert.equal(rows[0].geometry.supportSolidParts,c.geometry.supportSolidParts);
 const u=uxmlToCeg(cegToUxmlXml(graph)).components[0];assert.equal(u.geometry.supportSolidParts,c.geometry.supportSolidParts);close(componentQuantities(u).metalVolumeM3,.0003);
 const d=physicalDxfMesh(Object.values(graph.components)[0],graph,{});assert.ok(d?.indices.length&&!d.warning);
});

import {buildSolidGeometryPacket} from '../runtime/engineering/solid-geometry-packet.js';
test('G03D4 GF03 arbitrary indexed tetrahedral mesh part preserves winding-normalized material volume and disjoint prism union',()=>{
 const mesh={id:'tetra',kind:'MESH',positionsMm:[0,0,0,100,0,0,0,100,0,0,0,100],indices:[0,1,2,0,3,1,1,3,2,0,2,3],originMm:p(300),normal:p(0,0,1),direction:p(1,0,0),material:'AL',densityKgM3:2700};
 const c=assembly([part('a',0),mesh]),a=supportSolidAssembly(c,{mesh:true});assert.ok(a.closed,a.materialWarnings.join('; '));close(a.metalVolumeM3,.0002+1/6000);close(a.modeledMetalMassKg,1.57+.45);
 const invalid=assembly([part('a',0),{...mesh,indices:mesh.indices.slice(0,-3)}]),bad=supportSolidAssembly(invalid,{mesh:true});assert.equal(bad.closed,false);assert.equal(bad.metalVolumeM3,null);assert.ok(bad.positions.length>0);
});
test('G03D4 GF04 geometry packet uses actual solid assembly result, local origin and advisory unresolved source geometry',()=>{
 const c=assembly([part('a',0),part('b',50,'AL',2700)]),r=buildSolidGeometryPacket([c],{}, {render:true}).records[0],s=supportSolidAssembly(c,{mesh:true});
 assert.equal(r.volumeEligible,true);assert.deepEqual(r.geometries[0].positions,s.positions);assert.deepEqual(r.geometries[0].indices,s.indices);assert.deepEqual(r.parts[0].matrix.slice(12,15),[2,3,1]);
 const bad=buildSolidGeometryPacket([assembly([part('a',0),part('b',50)],{supportUnionMaxWork:1})],{}, {render:true}).records[0];assert.equal(bad.volumeEligible,false);assert.ok(bad.geometries[0].positions.length);
});

test('ROI-A support ownership retains contributors, counts overlap once and shares schedule/quantity result',()=>{
 const c=assembly([part('a',0),part('b',50,'AL',2700)]),a=supportSolidAssembly(c);
 assert.equal(a.closed,true);assert.equal(a.ownershipCells.length,3);
 close(a.ownershipCells.reduce((n,r)=>n+r.volumeM3,0),.0003);
 const overlap=a.ownershipCells.find(r=>r.partIds.length===2);assert.deepEqual(overlap.partIds,['a','b']);assert.equal(overlap.conflict,true);assert.equal(overlap.massKg,null);close(overlap.volumeM3,.0001);
 const s=supportScheduleRecord(c,{solidAssembly:a}),q=componentQuantities(c,{solidAssembly:a});
 assert.deepEqual(s.ownershipCells,a.ownershipCells);close(q.metalVolumeM3,a.metalVolumeM3);assert.equal(q.dryMassKg,null);
});

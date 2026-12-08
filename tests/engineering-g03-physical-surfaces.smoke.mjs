import test from 'node:test';
import assert from 'node:assert/strict';
import {teeBuffers} from '../geometry/annular-wall-kernel.js';
import {fittingInsulationBuffers} from '../geometry/fitting-insulation-kernel.js';
import {componentQuantities} from '../core/engineering/engineering-quantities.js';
import {eccentricLateralArea} from '../geometry/physical-junction-surfaces.js';
function meshVolume(mesh){let v=0;const p=mesh.positions,i=mesh.indices;for(let k=0;k<i.length;k+=3){const a=i[k]*3,b=i[k+1]*3,c=i[k+2]*3;v+=p[a]*(p[b+1]*p[c+2]-p[b+2]*p[c+1])+p[a+1]*(p[b+2]*p[c]-p[b]*p[c+2])+p[a+2]*(p[b]*p[c+1]-p[b+1]*p[c]);}return Math.abs(v/6);}
function closed(mesh){const edge=new Map();for(let k=0;k<mesh.indices.length;k+=3)for(let j=0;j<3;j++){const a=mesh.indices[k+j],b=mesh.indices[k+(j+1)%3],key=a<b?`${a},${b}`:`${b},${a}`;const x=edge.get(key)||[0,0];x[0]++;x[1]+=a<b?1:-1;edge.set(key,x);}return [...edge.values()].every(([n,d])=>n===2&&d===0);}
const pt=(x,y=0,z=0)=>({x,y,z});
const tee=(deg)=>({id:'T',type:'TEE',geometry:{ep1:pt(-400),ep2:pt(400),cp:pt(0),bp:pt(300*Math.cos(deg*Math.PI/180),300*Math.sin(deg*Math.PI/180)),odMm:200,wallThicknessMm:10,branchOdMm:100,branchWallThicknessMm:5},attributes:{'INSULATION-THICKNESS':20}});
const policy={teeRadialSegments:256};
const close=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<=t*Math.max(Math.abs(b),1e-9),`${a} != ${b}`);
test('G03D CF01 authored oblique tee oriented wall and jacket match physical volumes',()=>{
 for(const deg of [45,90,135]){const c=tee(deg),m=teeBuffers(c,policy),j=fittingInsulationBuffers(c,policy),q=componentQuantities(c);assert.ok(closed(m));assert.ok(closed(j));close(meshVolume(m),q.metalVolumeM3,.002);close(meshVolume(j),q.insulationVolumeM3,.002);assert.ok(q.externalAreaM2>0);}
});
test('G03D CF02 invalid CP and face inside junction do not become perpendicular walls',()=>{
 const c=tee(45);for(const g of [{...c.geometry,cp:pt(0,10)},{...c.geometry,bp:pt(30,30)},{...c.geometry,ep2:pt(50)}]){
  const bad={...c,geometry:g};assert.equal(teeBuffers(bad,policy),null);assert.equal(componentQuantities(bad).metalVolumeM3,null);assert.equal(fittingInsulationBuffers(bad,policy),null);
 }
});
test('G03D CF03 equal perpendicular tee exact external lateral area',()=>{
 const c=tee(90);c.geometry.branchOdMm=200;c.geometry.branchWallThicknessMm=10;close(componentQuantities(c).externalAreaM2,2*Math.PI*.1*(.8+.3)-8*.1*.1,1e-7);
});
test('G03D GF01 eccentric reducer uses authored offset',()=>{
 const c={type:'ECCENTRIC-REDUCER',geometry:{ep1:pt(0),ep2:pt(300,50),odMm:200,wallThicknessMm:10,reducerSmallOdMm:100,reducerSmallWallThicknessMm:5,reducerAxis:pt(1)}};
 const q=componentQuantities(c);close(q.externalAreaM2,eccentricLateralArea(.1,.05,.3,.05));assert.ok(q.externalAreaM2>Math.PI*.15*Math.hypot(.3,.05));
});
test('G03D GF02 elliptical valve area matches independent perimeter and clock invariance',()=>{
 const c={type:'VALVE',geometry:{ep1:pt(0),ep2:pt(300),faceToFaceMm:300,valveProfile:'ELLIPTICAL_SECTIONED',valveSections:'0,200,160,100,80;300,200,160,100,80',valveSectionClockDeg:0}};
 const a=.1,b=.08,k=((a-b)/(a+b))**2,expected=Math.PI*(a+b)*(1+3*k/(10+Math.sqrt(4-3*k)))*.3;
 close(componentQuantities(c).externalAreaM2,expected);c.geometry.valveSectionClockDeg=37;close(componentQuantities(c).externalAreaM2,expected);
});

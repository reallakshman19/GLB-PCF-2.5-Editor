import {authoredShellGroups} from './closed-shell-containment.js';
import {materialShells} from './material-shell-topology.js';
export const DERIVED_SOLID_TYPE='DERIVED-SOLID';
const operations=['union','difference','intersection'];
export function derivedMeshRecord(raw){
 if(!raw||raw.version!==1||!operations.includes(raw.operation)||!Array.isArray(raw.operands)||raw.operands.length!==2||raw.operands.some(x=>typeof x!=='string'))return null;
 const {positionsMm:p,indices:i}=raw;
 if(!Array.isArray(p)||p.length<12||p.length%3||!p.every(Number.isFinite)||!Array.isArray(i)||i.length<12||i.length%3||!i.every(v=>Number.isSafeInteger(v)&&v>=0&&v<p.length/3))return null;
 return {version:1,operation:raw.operation,operands:raw.operands.slice(),positionsMm:p,indices:i,basis:String(raw.basis||'captured tessellated Boolean boundary')};
}
export function derivedSolidVolume(record,tolerance=1e-7){
 const m=derivedMeshRecord(record);if(!m)return null;
 const rows=[];for(let i=0;i<m.indices.length;i+=3){const points=[];for(let j=0;j<3;j++){const k=m.indices[i+j]*3;points.push(m.positionsMm.slice(k,k+3).map(v=>v*.001));}rows.push({points});}
 const groups=authoredShellGroups(rows,tolerance);if(!groups)return null;
 try{return materialShells(groups,{eps:tolerance,consume(){}}).volume;}catch{return null;}
}
export function createDerivedSolid(result,{id,a,b,operation,tolerance=1e-7}){
 if(!result?.complete||!result.indices?.length||!result.positions?.length)return null;
 if(typeof id!=='string'||!id||typeof a!=='string'||typeof b!=='string'||!operations.includes(operation))throw Error('Derived solid identity or operands unavailable');
 // Store local model XYZ in mm; scene axes are Y,Z,X. A local anchor
 // avoids loss of small features in large world coordinates.
 const [x,y,z]=result.positions,origin={x:z*1000,y:x*1000,z:y*1000},positionsMm=[];
 for(let i=0;i<result.positions.length;i+=3)positionsMm.push((result.positions[i+2]-z)*1000,(result.positions[i]-x)*1000,(result.positions[i+1]-y)*1000);
 const solidMesh=derivedMeshRecord({version:1,operation,operands:[a,b],positionsMm,indices:Array.from(result.indices),basis:result.basis});
 const actual=derivedSolidVolume(solidMesh,tolerance);if(actual===null||Math.abs(actual-result.volumeM3)>Math.max(tolerance**3,Math.abs(result.volumeM3)*1e-7))throw Error('Derived boundary volume does not match the computed Boolean');
 return {id,type:DERIVED_SOLID_TYPE,label:'Boolean '+operation,geometry:{origin,solidMesh},attributes:{SOURCE:'solid-boolean','BOOLEAN-OPERATION':operation,'BOOLEAN-OPERANDS':JSON.stringify([a,b]),'ENGINEERING-WARNING':'Derived snapshot; operands retained. Excluded from piping material inventory.'},metadata:{source:{id},warnings:['Independent derived solid; source operands are not replaced',...(result.boundaryWarnings||[])]}};
}

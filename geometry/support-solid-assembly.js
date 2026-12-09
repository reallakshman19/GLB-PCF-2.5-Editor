import {supportPrism} from './support-polygon-prism.js';
import {plateDirections,finiteVector} from '../core/engineering/physical-frame-transform.js';
import {authoredShellGroups} from '../core/engineering/closed-shell-containment.js';
import {materialShells} from '../core/engineering/material-shell-topology.js';
import {indexMaterialBoundaries} from '../core/engineering/mesh-boolean-output.js';
import {solidMeshBoolean} from '../core/engineering/solid-mesh-boolean.js';
import {materialBoundaryAreas,measuredBoundaryAreas} from '../core/engineering/material-boundary-areas.js';
import {createAssemblyMaterialAccounting} from './support-assembly-materials.js';
// Explicit perforated prism or indexed closed mesh parts in assembly-local XYZ (mm).
// Boolean partition owns each material cell once, including triple overlap.
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const toRows=mesh=>Array.from({length:mesh.indices.length/3},(_,i)=>({points:Array.from(mesh.indices.slice(i*3,i*3+3),j=>Array.from(mesh.positions.slice(j*3,j*3+3)))}));
function meshPart(p){
 const vertices=p.positionsMm,indices=p.indices,frame=plateDirections({supportPlateNormal:p.normal,supportPlateLengthDirection:p.direction});
 if(!frame||!Array.isArray(vertices)||vertices.length<9||vertices.length%3||!vertices.every(Number.isFinite)||!Array.isArray(indices)||indices.length<3||indices.length%3||!indices.every(i=>Number.isSafeInteger(i)&&i>=0&&i<vertices.length/3))return null;
 const width=cross(frame.normal,frame.direction),axes=[frame.direction,width,frame.normal],positions=new Float64Array(vertices.length);
 for(let i=0;i<vertices.length;i+=3){const m=k=>axes.reduce((sum,v,j)=>sum+v[k]*vertices[i+j]*.001,0);positions[i]=m('y');positions[i+1]=m('z');positions[i+2]=m('x');}
 return {positions,indices:Uint32Array.from(indices),metalVolumeM3:null,closed:true};
}
function sourceParts(c){
 const g=c.geometry||{},frame=plateDirections(g),maxWork=Number(g.supportUnionMaxWork),tolerance=Number(g.supportUnionToleranceUm)*1e-6;
 if(c.type!=='SUPPORT'||g.supportProfile!=='SOLID_ASSEMBLY'||!frame||!finiteVector(g.origin)||!Number.isSafeInteger(maxWork)||maxWork<=0||!positive(tolerance))return null;
 let parts;try{parts=JSON.parse(g.supportSolidParts);}catch{return null;}
 if(!Array.isArray(parts)||!parts.length)return null;
 const used=new Set(),width=cross(frame.normal,frame.direction),axes=[frame.direction,width,frame.normal],records=[];
 for(const p of parts){
  if(!p||typeof p.id!=='string'||!p.id||used.has(p.id)||!finiteVector(p.originMm)||!finiteVector(p.normal)||!finiteVector(p.direction)||(!['PRISM','MESH'].includes(p.kind??'PRISM'))||p.kind!=='MESH'&&(!positive(p.depthMm)||typeof p.offsetMm!=='number'||!Number.isFinite(p.offsetMm))||typeof p.material!=='string'||!(p.densityKgM3===null||positive(p.densityKgM3)))return null;
  used.add(p.id);const b=p.kind==='MESH'?meshPart(p):supportPrism({type:'SUPPORT',geometry:{origin:{x:0,y:0,z:0},supportProfile:'POLYGON_PRISM',supportPrismVertices:p.outline,supportPrismHoles:p.holes,supportPlateThicknessMm:p.depthMm,supportPlateOffsetMm:p.offsetMm,supportPlateNormal:p.normal,supportPlateLengthDirection:p.direction},attributes:{}},{mesh:true,precision:Float64Array});
  if(!b?.closed)return null;
  const positions=new Float64Array(b.positions.length);
  for(let i=0;i<positions.length;i+=3){
   const local=[b.positions[i+2]+p.originMm.x*.001,b.positions[i]+p.originMm.y*.001,b.positions[i+1]+p.originMm.z*.001],m=k=>axes.reduce((n,v,j)=>n+v[k]*local[j],0);
   positions[i]=m('y');positions[i+1]=m('z');positions[i+2]=m('x');
  }
  const mesh={positions,indices:b.indices};records.push({id:p.id,material:p.material,density:p.densityKgM3,mesh,rows:toRows(mesh),volume:b.metalVolumeM3});
 }
 return {origin:g.origin,records,maxWork,tolerance};
}
function concatenate(records,precision){
 const positions=[],indices=[];for(const r of records){const start=positions.length/3;for(const v of r.mesh.positions)positions.push(v);for(const i of r.mesh.indices)indices.push(start+i);}
 return {positions:new precision(positions),indices:new Uint32Array(indices)};
}
function compute(p,precision){
 let remaining=p.maxWork;const boundaryWarnings=new Set();
 const run=(a,b,op)=>{
  if(remaining<=0)throw Error('Authored support union work budget exhausted');
  const v=solidMeshBoolean(a,b,op,{tolerance:p.tolerance,maxWork:remaining,measureBoundary:false});
  if(!v.complete)throw Error(v.warning);remaining-=Math.max(1,v.work);for(const w of v.boundaryWarnings)boundaryWarnings.add(w);
  return {...v,rows:toRows(v),volume:v.volumeM3};
 };
 const ctx={eps:p.tolerance,remaining:()=>remaining,consume(n){remaining-=n;if(remaining<0)throw Error('Authored support union work budget exhausted');}};
 const records=p.records.map(r=>{if(r.volume!==null)return r;const groups=authoredShellGroups(r.rows,p.tolerance);if(!groups)throw Error('Authored mesh part '+r.id+' has open or inconsistent shell');const material=materialShells(groups,ctx),mesh=indexMaterialBoundaries(material.boundaries,ctx);if(!(material.volume>p.tolerance**3))throw Error('Authored mesh part '+r.id+' has unresolved volume');return {...r,mesh:{positions:Float64Array.from(mesh.points.flat()),indices:Uint32Array.from(mesh.indices)},rows:material.rows,volume:material.volume,areas:materialBoundaryAreas(material.boundaries)};});
 let union=records[0],regions=[{...union,owners:[union]}];
 const eps=p.tolerance**3;
 for(const part of records.slice(1)){
  const next=[];let rest=part;
  for(const old of regions){
   if(!rest||rest.volume<=eps){next.push(old);continue;}
   const overlap=run(old.rows,rest.rows,'intersection');
   if(overlap.volume<=eps){next.push(old);continue;}
   const left=run(old.rows,rest.rows,'difference'),right=run(rest.rows,old.rows,'difference');
   if(left.volume>eps)next.push({...left,owners:old.owners});
   next.push({...overlap,owners:[...old.owners,part]});rest=right.volume>eps?right:null;
  }
  if(rest)next.push({...rest,owners:[part]});regions=next;
  union=run(union.rows,part.rows,'union');
 }
 const volume=regions.reduce((s,r)=>s+r.volume,0);
 if(Math.abs(volume-union.volume)>Math.max(eps,union.volume*1e-7))throw Error('Support material partition does not reconcile with union boundary');
 const accounting=createAssemblyMaterialAccounting(),ownership=new Map();
 for(const r of regions){
  accounting.add(r.owners,r.volume);
  const partIds=r.owners.map(o=>o.id).sort(),key=JSON.stringify(partIds),first=r.owners[0],conflict=r.owners.some(o=>o.material!==first.material||o.density!==first.density);
  let cell=ownership.get(key);if(!cell){cell={partIds,material:conflict?null:first.material,densityKgM3:conflict?null:first.density,conflict,volumeM3:0,massKg:conflict||first.density===null?null:0};ownership.set(key,cell);}
  cell.volumeM3+=r.volume;if(cell.massKg!==null)cell.massKg+=r.volume*cell.densityKgM3;
 }
 const mesh=union.mesh||union,areas=union.areas||measuredBoundaryAreas(union.rows,ctx),account=accounting.result();
 for(const w of areas.boundaryWarnings||[])boundaryWarnings.add(w);
 return {...areas,metalVolumeM3:union.volume,externalAreaM2:areas.exteriorAccessibleAreaM2,...account,materialWarnings:[...account.materialWarnings,...boundaryWarnings],boundaryWarnings:[...boundaryWarnings],boundaryToleranceM:p.tolerance,ownershipCells:[...ownership.values()].sort((a,b)=>JSON.stringify(a.partIds).localeCompare(JSON.stringify(b.partIds))),parts:p.records.length,work:p.maxWork-remaining,origin:p.origin,positions:new precision(mesh.positions),indices:new Uint32Array(mesh.indices),closed:true,basis:'authored heterogeneous prism and indexed mesh union; material partition owned once'};
}
export function supportSolidAssembly(c,{mesh=false,precision=Float32Array}={}){
 const p=sourceParts(c);if(!p)return null;
 try{const result=compute(p,precision);if(mesh)return result;const {positions,indices,...q}=result;return q;}
 catch(e){return {metalVolumeM3:null,externalAreaM2:null,totalBoundaryAreaM2:null,exteriorAccessibleAreaM2:null,enclosedCavityAreaM2:null,contactInterfaceAreaM2:null,boundaryToleranceM:p.tolerance,modeledMetalMassKg:null,materialBreakdown:[],ownershipCells:[],materialWarnings:[e.message+'; authored part geometry retained, physical union unresolved'],conflictVolumeM3:null,unknownDensityVolumeM3:null,parts:p.records.length,...(mesh?{...concatenate(p.records,precision),origin:p.origin,closed:false,basis:'unresolved support union; authored individual part geometry'}:{})};}
}

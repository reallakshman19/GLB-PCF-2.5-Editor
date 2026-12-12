import {figureEightBlankBuffers} from './figure-eight-blank.js';
import {supportSolidAssembly} from './support-solid-assembly.js';
import {parseValveSections,parseEllipticalValveSections,valveTrimFits} from './valve-section-profile.js';
import {hubFlangeBuffers,hubFlangeProfile} from './hub-flange-buffers.js';
import {radialEquipmentWallBuffers} from './radial-equipment-wall.js';
import {junctionFrame,junctionFits,junctionWallBuffers} from './physical-junction-surfaces.js';
import {componentOutsideDiameter,pipeInnerRatio} from '../core/engineering/physical-dimensions.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const add=(a,b,s)=>({x:a.x+b.x*s,y:a.y+b.y*s,z:a.z+b.z*s});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const length=a=>Math.sqrt(dot(a,a));
const unit=a=>{const l=length(a);return l>0&&Number.isFinite(l)?{x:a.x/l,y:a.y/l,z:a.z/l}:null;};
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const scene=p=>({x:p.y*.001,y:p.z*.001,z:p.x*.001});
export function fittingFrame(a,b,axis,reference=null){
 if(!finite(a)||!finite(b))return null;
 const d=sub(b,a),dir=unit(axis||d);
 if(!dir||dot(d,dir)<=0)return null;
 const ref=reference||(Math.abs(dir.x)<.9?{x:1,y:0,z:0}:{x:0,y:1,z:0}),u=finite(ref)&&unit(add(ref,dir,-dot(ref,dir)));
 return u?{dir,u,v:cross(dir,u),length:length(d)}:null;
}
export function annularSweepBuffers(rings,radialSegments){
 if(rings.length<2||!Number.isInteger(radialSegments)||radialSegments<3||rings.some(r=>!(r.outer>r.inner&&r.inner>0&&(r.outerV??r.outer)>(r.innerV??r.inner)&&(r.innerV??r.inner)>0)))return null;
 const positions=[],indices=[],n=radialSegments,m=rings.length;
 for(const r of rings){
  for(const [radius,radiusV] of [[r.outer,r.outerV??r.outer],[r.inner,r.innerV??r.inner]])for(let i=0;i<n;i++){
   const a=2*Math.PI*i/n,c=radius*Math.cos(a),s=radiusV*Math.sin(a);positions.push(...['x','y','z'].map(k=>r.center[k]+r.u[k]*c+r.v[k]*s));
  }
 }
 const idx=(j,inner,i)=>j*2*n+(inner?n:0)+i%n;
 for(let j=0;j<m-1;j++)for(let i=0;i<n;i++){
  const a=idx(j,0,i),b=idx(j,0,i+1),c=idx(j+1,0,i),d=idx(j+1,0,i+1);
  indices.push(a,b,c,b,d,c);
  const e=idx(j,1,i),f=idx(j,1,i+1),g=idx(j+1,1,i),h=idx(j+1,1,i+1);
  indices.push(e,g,f,f,g,h);
 }
 for(let i=0;i<n;i++){
  const a=idx(0,0,i),b=idx(0,0,i+1),c=idx(0,1,i),d=idx(0,1,i+1);
  indices.push(a,c,b,b,c,d);
  const e=idx(m-1,0,i),f=idx(m-1,0,i+1),g=idx(m-1,1,i),h=idx(m-1,1,i+1);
  indices.push(e,f,g,f,h,g);
 }
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices)};
}

export function taperedWallBuffers(a,b,outerA,innerA,outerB,innerB,n,axis=null){
 const f=fittingFrame(a,b,axis);if(!f)return null;
 return annularSweepBuffers([{center:a,u:f.u,v:f.v,outer:outerA,inner:innerA},{center:b,u:f.u,v:f.v,outer:outerB,inner:innerB}],n);
}
export function axialValveBuffers(a,b,p,n){
 const f=fittingFrame(a,b);if(!f)return null;
 const {body,bore,end,bodyLength,endLength,face}=p,transition=(f.length-bodyLength-2*endLength)/2;
 if(![body,bore,end,bodyLength,endLength,face].every(v=>Number.isFinite(v)&&v>0)||!(body>=end&&end>bore&&transition>1e-9)||Math.abs(face-f.length)>1e-6)return null;
 const stations=[0,endLength,endLength+transition,endLength+transition+bodyLength,f.length-endLength,f.length],radii=[end,end,body,body,end,end].map(v=>v/2);
 return annularSweepBuffers(stations.map((z,i)=>({center:add(a,f.dir,z),u:f.u,v:f.v,outer:radii[i],inner:bore/2})),n);
}
export function reducerProfile(comp){
 const g=comp.geometry||{},od=componentOutsideDiameter(comp),ratio=pipeInnerRatio(comp),small=Number(g.reducerSmallOdMm),wall=Number(g.reducerSmallWallThicknessMm),eccentric=['ECCENTRIC-REDUCER','REDUCER-ECCENTRIC'].includes(comp.type)||String(comp.attributes?.SUBTYPE||'').toUpperCase().includes('ECC');
 const axis=eccentric&&finite(g.reducerAxis)?scene(g.reducerAxis):null;
 if(!finite(g.ep1)||!finite(g.ep2)||od===null||ratio===null||!(small>0&&small<=od&&wall>0&&wall<small/2)||(eccentric&&!axis))return null;
 const a=scene(g.ep1),b=scene(g.ep2);
 if(eccentric){const direction=unit(axis);if(!direction)return null;const d=sub(b,a),radial=add(d,direction,-dot(d,direction));if(Math.abs(length(radial)-(od-small)/2*.001)>1e-6)return null;}
 const basis=fittingFrame(a,b,axis);if(!basis)return null;
 return {a,b,axis,outerA:od/2*.001,innerA:od/2*.001*ratio,outerB:small/2*.001,innerB:(small/2-wall)*.001,axialLength:dot(sub(b,a),basis.dir),eccentric};
}
export function reducerBuffers(comp,n){const r=reducerProfile(comp);if(!r)return null;const mesh=taperedWallBuffers(r.a,r.b,r.outerA,r.innerA,r.outerB,r.innerB,n,r.axis);if(mesh){let sources={};try{sources=JSON.parse(comp.attributes?.['CATALOGUE-FIELD-SOURCES']||'{}');}catch{}const mating=['wallThicknessMm','reducerSmallWallThicknessMm'].some(k=>sources[k]?.basis==='DESIGNER_SELECTED_MATCHING_PIPE_END_WALL');mesh.basis=mating?'Designer-selected mating-pipe end walls; tapered representation, not certified reducer manufacturing geometry':'Source-dimensioned tapered reducer wall';}return mesh;
}
// One physical section definition for body, jacket and quantity calculations.
export function valveBodyProfile(comp){
 const g=comp.geometry||{};if(!finite(g.ep1)||!finite(g.ep2))return null;
 const a=scene(g.ep1),b=scene(g.ep2),f=fittingFrame(a,b,null,g.fittingRadialReference?scene(g.fittingRadialReference):null),face=Number(g.faceToFaceMm);
 if(!f||!Number.isFinite(face)||Math.abs(face*.001-f.length)>1e-6)return null;
 const elliptical=g.valveProfile==='ELLIPTICAL_SECTIONED';let rows,u=f.u,v=f.v,trim=null;
 if(g.valveProfile==='AXISYMMETRIC'){
  const {valveBodyOdMm:B,valveBoreMm:I,valveEndOdMm:E,valveBodyLengthMm:L,valveEndLengthMm:S}=g,body=Number(B),id=Number(I),end=Number(E),l=Number(L),s=Number(S),transition=(face-l-2*s)/2;
  if(![body,id,end,l,s].every(n=>Number.isFinite(n)&&n>0)||!(body>=end&&end>id&&transition>1e-6))return null;
  rows=[0,s,s+transition,s+transition+l,face-s,face].map((station,j)=>({station,od:[end,end,body,body,end,end][j],id}));
 }else if(elliptical||g.valveProfile==='SECTIONED'){
  rows=elliptical?parseEllipticalValveSections(g.valveSections,face):parseValveSections(g.valveSections,face);
  if(!rows)return null;
 }else return null;
 if(elliptical){
  const raw=g.valveSectionClockDeg;if(raw===null||raw===undefined||raw===''||!Number.isFinite(Number(raw)))return null;
  const angle=Number(raw)*Math.PI/180;u=add(add({x:0,y:0,z:0},f.u,Math.cos(angle)),f.v,Math.sin(angle));v=cross(f.dir,u);
 }
 if(g.valveTrimSections!==undefined&&g.valveTrimSections!==null&&g.valveTrimSections!==''){
  if(g.valveProfile==='AXISYMMETRIC')return null;
  trim=parseValveSections(g.valveTrimSections,face,{partial:true});if(!trim||!valveTrimFits(rows,trim))return null;
 }
 return {a,dir:f.dir,u,v,rows,trim,elliptical,profile:g.valveProfile};
}
export function valveProfileRings(p,sections=p.rows){
 return sections.map(r=>({center:add(p.a,p.dir,r.station*.001),u:p.u,v:p.v,outer:r.od*.0005,inner:r.id*.0005,outerV:(r.odV??r.od)*.0005,innerV:(r.idV??r.id)*.0005}));
}
export function valveBuffers(comp,n){
 const p=valveBodyProfile(comp);if(!p)return null;
 const out=annularSweepBuffers(valveProfileRings(p),n);if(!out)return null;
 out.basis=p.elliptical?'explicit clocked elliptical axial section table: valve body and bore':p.profile==='SECTIONED'?'explicit axial section table: valve body and bore':'explicit axisymmetric through-bore valve body profile';
 if(p.trim){
  const sleeve=annularSweepBuffers(valveProfileRings(p,p.trim),n);if(!sleeve)return null;
  const positions=new Float32Array(out.positions.length+sleeve.positions.length),indices=new Uint32Array(out.indices.length+sleeve.indices.length),offset=out.positions.length/3;
  positions.set(out.positions);positions.set(sleeve.positions,out.positions.length);indices.set(out.indices);
  for(let i=0;i<sleeve.indices.length;i++)indices[out.indices.length+i]=sleeve.indices[i]+offset;
  return {positions,indices,basis:out.basis+'; separate authored through-bore internal sleeve; other internals not inferred'};
 }
 out.basis+=p.profile==='AXISYMMETRIC'?'; internal trim and actuator not modeled':' only; bonnet, actuator and trim not inferred';return out;
}
// Tangent intersection, not the circle center. Construct exact circular
// radial frames in the bend plane; tessellation is common to worker and UI.
export function bendBuffers(c,policy){
 const g=c.geometry||{},od=componentOutsideDiameter(c),ratio=pipeInnerRatio(c);
 if(!finite(g.ep1)||!finite(g.ep2)||!finite(g.cp)||od===null||ratio===null)return null;
 const a=scene(g.ep1),b=scene(g.ep2),cp=scene(g.cp),d1=sub(cp,a),d2=sub(b,cp),l1=length(d1),l2=length(d2),u=unit(d1),v=unit(d2);
 if(!u||!v||Math.abs(l1-l2)>1e-6*Math.max(l1,l2))return null;
 const angle=Math.acos(Math.max(-1,Math.min(1,dot(u,v)))),normal=unit(cross(u,v)),radius=l1/Math.tan(angle/2),outer=od*.0005;
 if(!normal||angle<1e-6||angle>Math.PI-1e-6||!(radius>outer))return null;
 const center=add(a,cross(normal,u),radius),radial=unit(sub(a,center)),tangent=cross(normal,radial);
 const rings=[],n=policy.bendLongitudinalSegments;
 for(let i=0;i<=n;i++){const t=angle*i/n,r=add(add({x:0,y:0,z:0},radial,Math.cos(t)),tangent,Math.sin(t));rings.push({center:add(center,r,radius),u:r,v:{x:-normal.x,y:-normal.y,z:-normal.z},outer,inner:outer*ratio});}
 if(length(sub(rings.at(-1).center,b))>1e-6*Math.max(1,l1))return null;
 const out=annularSweepBuffers(rings,policy.bendRadialSegments);if(out)out.basis='explicit circular tangent elbow wall';return out;
}
export function teePhysicalProfile(c){
 const g=c.geometry||{},od=componentOutsideDiameter(c),ratio=pipeInnerRatio(c),branch=Number(g.branchOdMm),wall=Number(g.branchWallThicknessMm);
 if(!finite(g.ep1)||!finite(g.ep2)||!finite(g.bp)||od===null||ratio===null||!(branch>0&&wall>0&&wall<branch/2))return null;
 if(g.cp!=null&&!finite(g.cp))return null;
 const a=scene(g.ep1),b=scene(g.ep2),p=scene(g.bp),frame=junctionFrame(a,b,p,g.cp==null?null:scene(g.cp)),R=od*.0005,r=branch*.0005,I=R*ratio,j=(branch/2-wall)*.001;
 if(!junctionFits(frame,R,r)||!junctionFits(frame,I,j))return null;
 return {a,b,p,R,r,I,j,L:frame.L,height:frame.h,frame};
}
export function teeBuffers(c,policy){
 const p=teePhysicalProfile(c);return p?junctionWallBuffers(p.frame,p.R,p.I,p.r,p.j,policy.teeRadialSegments):null;
}
export function flangePhysicalProfile(c){
 const g=c.geometry||{},od=Number(g.flangeOdMm),thickness=Number(g.flangeThicknessMm),blind=c.type==='BLIND-FLANGE'||String(c.attributes?.SUBTYPE||'').toUpperCase().includes('BLIND');
 const supplied=key=>g[key]!==undefined&&g[key]!==null&&g[key]!=='';
 const id=blind&&!supplied('flangeBoreMm')?0:Number(g.flangeBoreMm);
 if(!finite(g.ep1)||!finite(g.ep2)||!(od>id&&thickness>0)||(blind?id!==0:!(id>0)))return null;
 const a=scene(g.flangeMatingFace==='EP2'?g.ep2:g.ep1),b=scene(g.flangeMatingFace==='EP2'?g.ep1:g.ep2),hasHub=['flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm'].some(supplied),hasBolts=['flangeBoltCircleMm','flangeBoltHoleMm','flangeBoltCount','flangeBoltClockDeg'].some(supplied);
 if(blind&&hasHub)return null;
 const dimensions={od:od*.001,bore:id*.001,plate:thickness*.001,hubBase:Number(g.flangeHubBaseOdMm)*.001,hubEnd:Number(g.flangeHubEndOdMm)*.001,hubLength:Number(g.flangeHubLengthMm)*.001,boltCircle:Number(g.flangeBoltCircleMm)*.001,boltHole:Number(g.flangeBoltHoleMm)*.001,boltCount:Number(g.flangeBoltCount),clock:supplied('flangeBoltClockDeg')?Number(g.flangeBoltClockDeg):NaN,reference:g.fittingRadialReference?scene(g.fittingRadialReference):null};
 const options={flatPlate:!hasHub,blind,bolted:hasBolts},profile=hubFlangeProfile(a,b,dimensions,options);
 return profile?{...profile,a,b,dimensions,options}:null;
}
export function flangePlateBuffers(c,policy){
 const p=flangePhysicalProfile(c);if(!p)return null;
 if(p.blind||!p.flatPlate||p.bolted)return hubFlangeBuffers(p.a,p.b,p.dimensions,policy.flangeRadialSegments,p.options);
 const out=taperedWallBuffers(p.a,p.b,p.R,p.r,p.R,p.r,policy.flangeRadialSegments);
 if(out)out.basis='dimensioned annular flange plate; hub and bolt holes not inferred';return out;
}

const bends=new Set(['ELBOW','BEND']),tees=new Set(['TEE','EQUAL-TEE','REDUCING-TEE']),reducers=new Set(['REDUCER','CONCENTRIC-REDUCER','ECCENTRIC-REDUCER','REDUCER-CONCENTRIC','REDUCER-ECCENTRIC']),valves=new Set(['VALVE','CHECK-VALVE','CONTROL-VALVE','SAFETY-VALVE']);
export function gasketBuffers(c,n){const g=c.geometry||{},od=Number(g.gasketOdMm),id=Number(g.gasketBoreMm),t=Number(g.gasketThicknessMm);if(!finite(g.ep1)||!finite(g.ep2)||!(od>id&&id>0&&t>0))return null;const a=scene(g.ep1),b=scene(g.ep2);if(Math.abs(length(sub(b,a))-t*.001)>1e-6)return null;const out=taperedWallBuffers(a,b,od*.0005,id*.0005,od*.0005,id*.0005,n);if(out)out.basis='explicit annular gasket, installed thickness; no material or compression inferred';return out;}
const physicalEquipment=c=>['NOZZLE','EQUIPMENT-SHELL','PIPE','OLET'].includes(c.type)&&Boolean(c.geometry?.equipmentJoint||c.geometry?.equipmentJoints);
export const workerGeometryType=c=>physicalEquipment(c)||c.type==='LINE_BLANK'||c.type==='GASKET'||c.type==='SUPPORT'&&c.geometry?.supportProfile==='SOLID_ASSEMBLY'||bends.has(c.type)||tees.has(c.type)||reducers.has(c.type)||valves.has(c.type)||c.type==='FLANGE'||c.type==='BLIND-FLANGE';
export function componentWallBuffers(c,policy,{precision=Float32Array}={}){
 if(physicalEquipment(c)){const b=radialEquipmentWallBuffers(c,policy.equipmentJointRadialSegments);return b?{...b,origin:c.geometry.ep1}:null;}
 if(c.type==='SUPPORT'&&c.geometry?.supportProfile==='SOLID_ASSEMBLY')return supportSolidAssembly(c,{mesh:true,precision});
 if(c.type==='LINE_BLANK')return figureEightBlankBuffers(c,policy.flangeRadialSegments);
 if(c.type==='GASKET')return gasketBuffers(c,policy.flangeRadialSegments);
 if(bends.has(c.type))return bendBuffers(c,policy);
 if(tees.has(c.type))return teeBuffers(c,policy);
 if(reducers.has(c.type))return reducerBuffers(c,policy.reducerRadialSegments);
 if(c.type==='FLANGE'||c.type==='BLIND-FLANGE')return flangePlateBuffers(c,policy);
 if(valves.has(c.type)){const out=valveBuffers(c,policy.valveRadialSegments);if(out&&!out.basis)out.basis='explicit axisymmetric through-bore valve body profile; internal trim and actuator not modeled';return out;}
 return null;
}

import {lafeaLocalPipe} from './lafea-local-pipe.js';
import {deriveRadialEquipmentJoint,nonoverlappingEquipmentJoints,finitePoint,vectorSub,vectorDot,vectorCross,vectorScale,vectorNorm} from '../../core/engineering/equipment-joint-projection.js';

// Native LAFEA Local modeller document contract (PR63 df1bd90a). Geometry is
// authored in a host-local frame; only completed bodies are placed in world XYZ.
const xyz=(x,y,z)=>({x,y,z});
const unit=v=>vectorScale(v,1/vectorNorm(v));
const add=(a,b)=>xyz(a.x+b.x,a.y+b.y,a.z+b.z);
const basis=z=>{
 const seed=[xyz(1,0,0),xyz(0,1,0),xyz(0,0,1)].sort((a,b)=>Math.abs(vectorDot(a,z))-Math.abs(vectorDot(b,z)))[0];
 const x=unit(vectorSub(seed,vectorScale(z,vectorDot(seed,z))));
 return {x,y:vectorCross(z,x),z};
};
const frame=(o,x,z)=>({ox:o.x,oy:o.y,oz:o.z,ux:x.x,uy:x.y,uz:x.z,nx:z.x,ny:z.y,nz:z.z});
const local=(p,o,b)=>{const d=vectorSub(p,o);return xyz(vectorDot(d,b.x),vectorDot(d,b.y),vectorDot(d,b.z));};
const sourceId=c=>encodeURIComponent(String(c.id));
const validWall=(od,t)=>Number.isFinite(od)&&Number.isFinite(t)&&od>0&&t>0&&2*t<od;
const source=c=>({componentId:String(c.id),type:c.type,equipmentId:String(c.attributes?.['EQUIPMENT-ID']??''),nozzleTag:String(c.attributes?.['NOZZLE-TAG']??''),...(c.metadata?.source?.kind?{kind:String(c.metadata.source.kind)}:{}),...(c.metadata?.source?.routeId?{routeId:c.metadata.source.routeId,segmentId:c.metadata.source.segmentId,catalogueRecordId:c.metadata.source.catalogueRecordId??null,catalogueRevision:c.metadata.source.catalogueRevision??null,nozzleId:c.metadata.nozzleId}: {})});

// Find an inward starting plane wholly within the host bore and axial ends.
// The conservative disk bound is intentional: unresolved geometry is reported,
// not replaced by an arbitrary overlap or a through-cut of the far shell wall.
function penetrationStart(root,d,r,inner,L){
 const a=d.x*d.x+d.y*d.y,limit=inner-r;
 if(!(a>0&&limit>0))return null;
 const closest=(root.x*d.x+root.y*d.y)/a;
 const px=root.x-closest*d.x,py=root.y-closest*d.y;
 const delta=limit*limit-px*px-py*py;
 if(!(delta>0&&closest>0))return null;
 let lo=Math.max(0,closest-Math.sqrt(delta/a)),hi=closest;
 const axialDisk=r*Math.sqrt(Math.max(0,1-d.z*d.z));
 if(Math.abs(d.z)>1e-12){
  const a=(root.z-axialDisk)/d.z,b=(root.z-L+axialDisk)/d.z;
  lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
 }else if(!(root.z>axialDisk&&root.z<L-axialDisk))return null;
 return hi>lo?(lo+hi)/2:null;
}

export function buildLafeaModel({model,revision,selectedId,scope}){
 if(!Number.isSafeInteger(revision)||revision<0)throw Error('Explicit valid project revision required');
 if(!['selected','local','all'].includes(scope))throw Error('Choose selected equipment, local connected pipes or all equipment');
 const records=model?.components??[],features=[],warnings=[],exported=[];
 const ids=new Set(),pipeIds=new Set();
 const feature=(id,op,params={},inputs=[])=>{
  if(ids.has(id))throw Error('Duplicate source feature identity: '+id);
  ids.add(id);features.push({id,op,inputs,params});return id;
 };
 const selected=records.find(c=>c.id===selectedId);
 const shellId=selected?.type==='NOZZLE'?selected.metadata?.shellJoint?.shellId:selected?.id;
 const shells=records.filter(c=>c.type==='EQUIPMENT-SHELL'&&(scope==='all'||c.id===shellId));
 if(!shells.length)warnings.push('No selected authored cylindrical shell in export scope.');
 for(const shell of shells){
  const g=shell.geometry??{},o=g.ep1,end=g.ep2;
  if(!finitePoint(o)||!finitePoint(end)||[o,end].some(p=>p.elevationBasis==='UNRESOLVED')||!validWall(g.odMm,g.wallThicknessMm)||!(vectorNorm(vectorSub(end,o))>0)){
   warnings.push(shell.id+': unresolved shell axis or wall; no solid fabricated.');continue;
  }
  const L=vectorNorm(vectorSub(end,o)),b=basis(unit(vectorSub(end,o))),R=g.odMm/2,I=R-g.wallThicknessMm;
  const prefix='shell:'+sourceId(shell),src=source(shell);
  const section=feature(prefix+':section','annulus',{outerRadius:R,thickness:g.wallThicknessMm,dxFSource:src});
  const path=feature(prefix+':axis','line-path',{length:L});
  const host=feature(prefix+':host','sweep-annulus',{},[section,path]);let opened=host;
  const nozzles=records.filter(c=>c.type==='NOZZLE'&&c.metadata?.shellJoint?.shellId===shell.id);
  const candidates=nozzles.map(n=>deriveRadialEquipmentJoint(shell,n)),accepted=new Map(nonoverlappingEquipmentJoints(candidates).map(j=>[j.nozzleId,j]));
  for(const n of nozzles){
   const j=accepted.get(n.id),ng=n.geometry??{};
   if(!j){warnings.push(n.id+': unresolved physical joint or interacting opening; nozzle and bore not fabricated.');continue;}
   const root=local(ng.ep1,o,b),face=local(ng.ep2,o,b),v=vectorSub(face,root),rise=vectorNorm(v),d=unit(v),r=ng.odMm/2;
   const depth=penetrationStart(root,d,r,I,L);
   if(depth===null){warnings.push(n.id+': no conservative inward construction plane; nozzle and bore unresolved.');continue;}
   const start=add(root,vectorScale(d,-depth)),length=rise+depth,np=prefix+':nozzle:'+sourceId(n);
   const ns=feature(np+':section','annulus',{outerRadius:r,thickness:ng.wallThicknessMm,dxFSource:source(n)});
   const nl=feature(np+':axis','line-path',{length});
   const neck=feature(np+':neck','sweep-annulus',{},[ns,nl]);
   const bore=feature(np+':bore','solid-cylinder',{radius:r-ng.wallThicknessMm,length});
   // Radial placement uses the target native surface operation (including its
   // seam handling); inclined placement preserves the actual spatial axis.
   const meridional=Math.abs(j.tangentialSlope??0)<1e-12;
   const params=meridional?{station:start.z/L,azimuth:Math.atan2(root.y,root.x)*180/Math.PI,offset:-depth*Math.hypot(d.x,d.y),inclination:Math.atan2(d.z,Math.hypot(d.x,d.y))*180/Math.PI,roll:0}:frame(start,basis(d).x,d);
   const op=meridional?'place-on-surface':'place-in-frame',place=id=>meridional?[id,host]:[id];
   const positioned=feature(np+':placed',op,params,place(neck));
   const cutter=feature(np+':cutter',op,params,place(bore));
   const trim=feature(np+':saddle','trim-exterior',{},[positioned,host]);
   opened=feature(np+':opening','subtract',{},[opened,cutter]);
   const world=feature(np+':world','place-in-frame',{...frame(o,b.x,b.z),dxFSource:source(n)},[trim]);
   const material=n.attributes?.['MATERIAL-GRADE'];
   if(typeof material==='string'&&material.trim())feature(np+':material','engineering-assignment',{material,thickness:ng.wallThicknessMm},[world]);
   exported.push(n.id);
   if(scope==='local'){
    const attached=lafeaLocalPipe(model,n);if(attached.warning)warnings.push(attached.warning);
    const p=attached.pipe;
    if(p&&!pipeIds.has(p.id)){
     pipeIds.add(p.id);const g=p.geometry,d=vectorSub(g.ep2,g.ep1),length=vectorNorm(d);
     if(!(length>0)){warnings.push(p.id+': zero-length adjacent pipe omitted');}
     else{const pp='pipe:'+sourceId(p),f=basis(unit(d)),sec=feature(pp+':section','annulus',{outerRadius:g.odMm/2,thickness:g.wallThicknessMm,dxFSource:source(p)}),path=feature(pp+':axis','line-path',{length}),tube=feature(pp+':tube','sweep-annulus',{},[sec,path]),world=feature(pp+':world','place-in-frame',{...frame(g.ep1,f.x,f.z),dxFSource:source(p)},[tube]),material=p.attributes['MATERIAL-GRADE'];
      if(typeof material==='string'&&material.trim())feature(pp+':material','engineering-assignment',{material,thickness:g.wallThicknessMm},[world]);exported.push(p.id);}
    }
   }
  }
  const world=feature(prefix+':world','place-in-frame',{...frame(o,b.x,b.z),dxFSource:src},[opened]);
  const material=shell.attributes?.['MATERIAL-GRADE'];
  if(typeof material==='string'&&material.trim())feature(prefix+':material','engineering-assignment',{material,thickness:g.wallThicknessMm},[world]);
  exported.push(shell.id);
 }
 if(warnings.length&&features.length)features[0].params={...features[0].params,dxFExportWarnings:[...warnings]};
 return {document:{schema:'local-stress/1',revision,features},warnings,exported};
}

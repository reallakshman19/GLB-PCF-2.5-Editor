import {nozzleBindingWarning} from './authored-nozzle.js';
// Edits operate on authoritative equipment records, not derived display meshes.
import {projectEquipmentJoints} from './equipment-joint-projection.js';
export function equipmentEditScope(rows,p){
 const selected=rows.find(c=>c.id===p.id);
 if(!selected||!['EQUIPMENT-SHELL','NOZZLE'].includes(selected.type))return [];
 const shellId=selected.type==='EQUIPMENT-SHELL'?selected.id:selected.metadata?.shellJoint?.shellId;
 return rows.filter(c=>c.id===selected.id||Boolean(shellId&&(c.id===shellId||c.metadata?.shellJoint?.shellId===shellId)));
}
export function equipmentConnectionWarnings(rows,routes){
 const byId=new Map(routes.map(r=>[r.id,r])),warnings=[];
 for(const n of rows){if(n.type!=='NOZZLE'||!n.metadata?.portRefs?.EP2)continue;const ref=n.metadata.portRefs.EP2,warning=nozzleBindingWarning(n,byId.get(ref.routeId));if(warning)warnings.push(warning);}
 return warnings;
}
export function editEquipmentRecords(rows,p){
 const finite=v=>v&&[v.x,v.y,v.z].every(Number.isFinite)&&v.elevationBasis!=='UNRESOLVED';
 const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),scale=(a,k)=>({x:a.x*k,y:a.y*k,z:a.z*k}),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,mag=a=>Math.hypot(a.x,a.y,a.z),unit=a=>scale(a,1/mag(a));
 const changed=new Map(),warnings=[],selected=rows.find(c=>c.id===p.id);
 if(!selected||!['NOZZLE','EQUIPMENT-SHELL'].includes(selected.type)||selected.fixed!==true)throw Error('Select authored fixed equipment');
 const bound=c=>Object.keys(c.metadata?.portRefs||{}).length>0;
 const children=c=>rows.filter(n=>n.type==='NOZZLE'&&n.metadata?.shellJoint?.shellId===c.id);
 const valid=g=>finite(g.ep1)&&finite(g.ep2)&&mag(sub(g.ep2,g.ep1))>1e-6&&Number.isFinite(g.odMm)&&g.odMm>0&&(g.wallThicknessMm==null||Number.isFinite(g.wallThicknessMm)&&g.wallThicknessMm>0&&g.wallThicknessMm<g.odMm/2);
 function record(c,g,detach=false){
  if(!valid(g))throw Error('Enter distinct finite XYZ, actual OD and valid wall or leave wall unresolved');
  const geometry={...g,origin:c.type==='NOZZLE'?{...g.ep2}:scale(add(g.ep1,g.ep2),.5)};
  delete geometry.equipmentJoint;delete geometry.equipmentJoints;
  const metadata={...c.metadata};if(detach&&bound(c)){delete metadata.portRefs;warnings.push('Pipe connection explicitly released: '+c.id+'; existing pipe remains unchanged');}
  if(metadata.shellJoint)metadata.shellJoint={shellId:metadata.shellJoint.shellId,geometryStatus:'AUTHORED_AXIS',warnings:[]};
  const attributes={...c.attributes};delete attributes['ENGINEERING-WARNING'];
  changed.set(c.id,{...c,geometry,metadata,attributes,warnings:[]});
 }
 function reseat(shellGeometry,n){
  const ng=n.geometry;if(!valid(ng))return 'Nozzle '+n.id+' geometry unresolved; retained';
  const axis=unit(sub(shellGeometry.ep2,shellGeometry.ep1)),R=shellGeometry.odMm/2,dir=unit(sub(ng.ep2,ng.ep1)),base=sub(ng.ep2,shellGeometry.ep1),rad=sub(base,scale(axis,dot(base,axis))),v=sub(dir,scale(axis,dot(dir,axis))),A=dot(v,v),B=dot(rad,v),C=dot(rad,rad)-R*R,disc=B*B-A*C;
  const t=A>1e-12&&disc>=0?(B-Math.sqrt(disc))/A:NaN;if(!(t>1e-6))return 'Nozzle '+n.id+' cannot re-seat on edited shell without moving face; retained';
  const root=sub(ng.ep2,scale(dir,t)),station=dot(sub(root,shellGeometry.ep1),axis);if(!(station>0&&station<mag(sub(shellGeometry.ep2,shellGeometry.ep1))))return 'Nozzle '+n.id+' root falls outside edited shell; retained';
  record(n,{...ng,ep1:root},false);return null;
 }
 const g=selected.geometry;
 if(p.operation==='translate'){
  if(selected.type!=='EQUIPMENT-SHELL'||!finite(p.delta))throw Error('Enter explicit assembly XYZ displacement');
  const move=c=>record(c,{...c.geometry,ep1:add(c.geometry.ep1,p.delta),ep2:add(c.geometry.ep2,p.delta)},p.releasePipe===true);
  move(selected);
  for(const n of children(selected)){if(bound(n)&&p.releasePipe!==true){const warning=reseat(changed.get(selected.id).geometry,n);if(warning)warnings.push(warning);continue;}move(n);}
 }else if(p.operation==='dimensions'||p.operation==='shellAxis'){
  if(p.operation==='shellAxis'&&selected.type!=='EQUIPMENT-SHELL')throw Error('Select a cylindrical shell');
  const next=p.operation==='shellAxis'?{...g,ep1:p.start,ep2:p.end}:{...g,odMm:p.odMm,wallThicknessMm:p.wallThicknessMm};
  if(selected.type==='NOZZLE'&&bound(selected)&&p.releasePipe!==true&&(next.odMm!==g.odMm||next.wallThicknessMm!==g.wallThicknessMm)){
   warnings.push('Connected nozzle dimensions retained; explicitly release the pipe connection to change physical end compatibility');return {components:rows,warnings};
  }
  record(selected,next,p.releasePipe===true);
  if(selected.type==='EQUIPMENT-SHELL'){
   for(const n of children(selected)){const warning=reseat(next,n);if(warning)warnings.push(warning);}
  }
 }else if(p.operation==='reseatAllNozzles'){
  if(selected.type!=='EQUIPMENT-SHELL'||!valid(g))throw Error('Select a resolved cylindrical shell');
  const attached=children(selected);if(!attached.length)warnings.push('No authored nozzles reference this shell');
  for(const n of attached){const warning=reseat(g,n);if(warning)warnings.push(warning);}
 }else if(p.operation==='reseatNozzle'){
  if(selected.type!=='NOZZLE')throw Error('Select a nozzle to re-seat');
  const shell=rows.find(c=>c.type==='EQUIPMENT-SHELL'&&c.id===selected.metadata?.shellJoint?.shellId);
  if(!shell||!valid(shell.geometry)){warnings.push('Referenced shell unresolved; nozzle retained');return {components:rows,warnings};}
  const warning=reseat(shell.geometry,selected);if(warning){warnings.push(warning);return {components:rows,warnings};}
 }else if(p.operation==='nozzleAxis'){
  if(selected.type!=='NOZZLE'||!finite(p.root)||!finite(p.face))throw Error('Enter explicit nozzle root and face XYZ');
  const next={...g,ep1:p.root,ep2:p.face};
  if(bound(selected)&&p.releasePipe!==true){
   const old=unit(sub(g.ep2,g.ep1)),v=sub(p.face,p.root);
   if(mag(sub(p.face,g.ep2))>1e-6||!(mag(v)>1e-6)||mag(sub(unit(v),old))>1e-8){warnings.push('Connected fixed face and approach axis retained; release pipe connection to relocate nozzle');return {components:rows,warnings};}
  }
  record(selected,next,p.releasePipe===true);
 }else throw Error('Unknown equipment edit operation');
 const components=rows.map(c=>changed.get(c.id)||c),projected=projectEquipmentJoints(components);
 for(const c of projected)if(c.type==='NOZZLE'&&c.metadata?.shellJoint?.shellId&&!c.geometry.equipmentJoint){const diagnostic=(c.metadata?.warnings||[]).find(w=>String(w).startsWith('Physical joint unresolved')||String(w).startsWith('Referenced shell unavailable'));warnings.push('Physical shell trim unresolved for '+c.id+'; authored geometry retained'+(diagnostic?' ('+diagnostic+')':''));}
 return {components,warnings:[...new Set(warnings)]};
}

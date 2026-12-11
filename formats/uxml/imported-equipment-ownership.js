// Reuse fixed terminal and cylindrical-shell ownership. Typed EP1/EP2,
// actual OD and declared identity are required; no equipment is inferred
// from a nearby pipe or a name match.
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const text=v=>typeof v==='string'&&v.trim().length>0;
export function hydrateEquipmentRecord(c,typed){
 if(!['NOZZLE','EQUIPMENT-SHELL'].includes(c.type))return null;
 const g=c.geometry||{},a=c.attributes||{},roles=typed.map(x=>x.anchor.role),count=r=>roles.filter(x=>x===r).length;
 if(count('EP1')+count('RUN_IN')!==1||count('EP2')+count('RUN_OUT')!==1||!finite(g.ep1)||!finite(g.ep2)||dist(g.ep1,g.ep2)<=1e-6||!Number.isFinite(g.odMm)||g.odMm<=0||g.wallThicknessMm!=null&&(!(g.wallThicknessMm>0)||g.wallThicknessMm>=g.odMm/2)||!text(a['EQUIPMENT-ID'])||c.type==='NOZZLE'&&!text(a['NOZZLE-TAG']))return 'Equipment physical definition incomplete; original source retained';
 // This matches the existing authored equipment model: fixed is terminal
 // semantics, not an immutable object. Existing equipment commands edit it.
 c.fixed=true;
 if(c.type==='NOZZLE'){
  c.metadata.nozzleDefinition='face-axis-v1';
  c.geometry={...g,origin:{...g.ep2}};
 }
 return null;
}
export function restoreEquipmentShellOwnership(inline,warnings){
 const byId=new Map(inline.map(c=>[c.id,c]));
 for(const n of inline){
  if(n.type!=='NOZZLE'||!n.fixed)continue;
  const raw=n.attributes?.['ENGINEERING-SHELL-JOINT'];let declared;
  if(typeof raw==='string')try{declared=JSON.parse(raw);}catch{}
  // Geometry joint here has already been checked against both peer records
  // and explicit physical endpoints by native-equipment-authority.
  const validated=n.geometry?.equipmentJoint?.shellId;
  const requested=declared?.shellId??validated;
  if(raw!==undefined&&(!text(declared?.shellId)||validated&&validated!==declared.shellId)){
   warnings.push(n.id+': conflicting or invalid shell reference; source retained');continue;
  }
  if(!requested)continue;
  const shell=byId.get(requested);
  if(shell?.type!=='EQUIPMENT-SHELL'||!shell.fixed||shell.attributes?.['EQUIPMENT-ID']!==n.attributes?.['EQUIPMENT-ID']){
   warnings.push(n.id+': explicit shell identity unresolved; source retained');continue;
  }
  n.metadata.shellJoint={shellId:shell.id,geometryStatus:'AUTHORED_AXIS',warnings:[]};
 }
}
export function importedPortRole(c,role){
 if(c?.type==='NOZZLE')return c.fixed&&role==='EP2'?'EP2':null;
 if(c?.type==='EQUIPMENT-SHELL')return null;
 return {EP1:'ep1',EP2:'ep2',BRANCH_OUT:'bp'}[role]??null;
}

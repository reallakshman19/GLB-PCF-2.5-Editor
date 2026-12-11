import {radialFittingDirection,parseFittingDirection} from './fitting-direction.js';
const axes={X:{x:1,y:0,z:0},Y:{x:0,y:1,z:0},Z:{x:0,y:0,z:1}};
function unit(v){const m=v&&Math.hypot(v.x,v.y,v.z);return m>0&&Number.isFinite(m)?{x:v.x/m,y:v.y/m,z:v.z/m}:null;}
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const baseDirections=['X','Y','Z','AXIAL','LATERAL','LATERAL_2'];
export const RESTRAINT_DIRECTIONS=Object.freeze([...baseDirections,'CUSTOM',...baseDirections.flatMap(d=>[d+'+',d+'-'])]);
const directions=new Set(RESTRAINT_DIRECTIONS);
export const RESTRAINT_NUMERIC_FIELDS=Object.freeze([['gap','Gap (mm)'],['stiffness','Translational stiffness (N/mm)'],['load','Load (N)'],['frictionCoefficient','Friction coefficient μ'],['rotationalStiffnessNmPerRad','Rotational stiffness (N·m/rad)'],['springRateNPerMm','Spring rate (N/mm)'],['coldLoadN','Spring cold load (N)'],['displacementMm','Imposed translation (mm)'],['rotationDeg','Imposed rotation (deg)'],['bendStationDeg','Bend station angle (deg)']]);
const numericFields=new Set(RESTRAINT_NUMERIC_FIELDS.map(([k])=>k)),nonnegative=new Set(['gap','stiffness','frictionCoefficient','rotationalStiffnessNmPerRad','springRateNPerMm','bendStationDeg']);
export function supportRestraints(type){
 const tokens=String(type||'REST').toUpperCase().replaceAll(' ','').split('+');
 return tokens.map(kind=>({kind,frame:['GUIDE','LINESTOP','LIMITSTOP'].includes(kind)?'PIPE':'GLOBAL',
  direction:kind==='REST'||kind==='SPRING'?'Z':kind==='GUIDE'?'LATERAL':kind==='LINESTOP'?'AXIAL':null,
  unilateral:kind==='REST',gap:null,stiffness:null}));
}
function fieldValue(field,value){
 if(numericFields.has(field)){
  if(value!==null&&(typeof value!=='number'||!Number.isFinite(value)||(nonnegative.has(field)&&value<0)))throw Error('Invalid restraint '+field);return value;
 }
 if(field==='kind'){if(typeof value!=='string'||!value.trim())throw Error('Enter restraint kind');return value.trim().toUpperCase();}
 if(field==='frame'){if(!['GLOBAL','PIPE'].includes(value))throw Error('Choose GLOBAL or PIPE frame');return value;}
 if(field==='direction'){if(value!==null&&!directions.has(value))throw Error('Unknown restraint direction');return value;}
 if(field==='connectionTargetId'){if(value!==null&&(typeof value!=='string'||!value.trim()))throw Error('Enter explicit connection target identity');return value===null?null:value.trim();}
 if(field==='unilateral'){if(typeof value!=='boolean')throw Error('Expected Boolean restraint value');return value;}
 if(['reference','vector'].includes(field)){
  if(value===null)return null;
  const v=unit(parseFittingDirection(value));if(!v)throw Error('Enter a finite nonzero XYZ '+field);return v;
 }
 throw Error('Unknown restraint field '+field);
}
// Shared edit contract. Unknown extension data is preserved on existing rows.
export function editSupportRestraints(rows=[],{index,action='update',fields,field,value}){
 if(action==='remove'){
  if(!Number.isInteger(index)||!rows[index])throw Error('Restraint no longer exists');return rows.filter((_,i)=>i!==index);
 }
 if(!['add','update'].includes(action))throw Error('Unknown restraint operation');
 if(action==='update'&&(!Number.isInteger(index)||!rows[index]))throw Error('Restraint no longer exists');
 const patch=fields??{[field]:value},next=action==='add'?{}:{...rows[index]};
 for(const [k,v] of Object.entries(patch))next[k]=fieldValue(k,v);
 if(action==='add'&&(!next.kind||!next.frame))throw Error('Enter restraint kind and frame');
 return action==='add'?[...rows,next]:rows.map((v,i)=>i===index?next:v);
}
export function resolveRestraint(row,pipeAxis){
 let axis=null,warning=null;const raw=typeof row.direction==='string'?row.direction:'',sign=raw.endsWith('-')?-1:1,direction=raw.replace(/[+-]$/,'');
 if(row.frame==='GLOBAL'){
  axis=direction==='CUSTOM'?unit(row.vector):axes[direction]??null;
  if(!axis)warning='Global restraint direction unresolved';
 }else if(row.frame==='PIPE'){
  const run=unit(pipeAxis);
  if(!run)warning='Host pipe axis unresolved';
  else if(direction==='AXIAL')axis=run;
  else if(['LATERAL','LATERAL_2'].includes(direction)){
   const radial=radialFittingDirection(run,row.reference);
   if(radial)axis=direction==='LATERAL'?radial:unit(cross(run,radial));
   else warning='Pipe-local lateral reference missing or parallel to pipe';
  }else warning='Pipe-local restraint direction unresolved';
 }else warning='Restraint frame unresolved';
 return {...row,resolvedAxis:axis?{x:sign*axis.x||0,y:sign*axis.y||0,z:sign*axis.z||0}:null,directionWarning:warning};
}
export function rotatePipeRestraints(rows,vector){
 if(!Array.isArray(rows))return rows;
 return rows.map(r=>r.frame==='PIPE'&&r.reference&&unit(r.reference)?{...r,reference:vector(r.reference)}:r);
}

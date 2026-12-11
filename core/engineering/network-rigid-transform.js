import {rotatePipeRestraints} from './support-restraints.js';
import {transformPhysicalFields,rotateAttachmentProperties} from './physical-frame-transform.js';
import {resolvePipeAttachment,createAttachmentLookup} from './pipe-attachments.js';
import {classifySegmentOrientation} from '../../editor/route-metrics.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
export function rotationTransform(pivot,axis,angle){
 const a=typeof axis==='string'?({X:{x:1,y:0,z:0},Y:{x:0,y:1,z:0},Z:{x:0,y:0,z:1}}[axis.toUpperCase()]):axis;
 const length=finite(a)?Math.hypot(a.x,a.y,a.z):0;
 if(!finite(pivot)||!(length>0)||!Number.isFinite(angle))throw Error('Rotation requires finite XYZ pivot, nonzero axis and angle');
 const rad=angle*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad),u={x:a.x/length,y:a.y/length,z:a.z/length};
 const vector=p=>{
  if(!finite(p))return p;
  const {x,y,z}=p;
  const d=u.x*x+u.y*y+u.z*z;return {...p,x:x*c+(u.y*z-u.z*y)*s+u.x*d*(1-c),y:y*c+(u.z*x-u.x*z)*s+u.y*d*(1-c),z:z*c+(u.x*y-u.y*x)*s+u.z*d*(1-c)};
 };
 const point=p=>{
  if(!finite(p))return p;
  const v=vector({x:p.x-pivot.x,y:p.y-pivot.y,z:p.z-pivot.z});
  return {...p,x:v.x+pivot.x,y:v.y+pivot.y,z:v.z+pivot.z};
 };
 return {point,vector};
}

export function rotateNetwork(capture){
 const {command,originals,components,connections}=capture;
 const {point,vector}=rotationTransform(command.pivot,command.axis,Number(command.angle));
 const routes=originals.map(route=>{
  const r=structuredClone(route);r.nodes=r.nodes.map(point);
  const nodes=new Map(r.nodes.map(n=>[n.id,n]));
  r.segments=r.segments.map(s=>({...s,orientation:classifySegmentOrientation(nodes.get(s.from),nodes.get(s.to))}));
  const lookup=createAttachmentLookup(route);
  for(const [i,e] of (r.engineering||[]).entries()){
   const original=route.engineering[i],physical=rotateAttachmentProperties(route,original,resolvePipeAttachment(route,original,lookup),vector);
   e.lastPoint=point(e.lastPoint);if(e.anchor?.offsetMm)e.anchor.offsetMm=vector(e.anchor.offsetMm);e.branchDirection=vector(e.branchDirection);if(e.restraints)e.restraints=rotatePipeRestraints(e.restraints,vector);
   transformPhysicalFields(e.payload,point,vector);if(Object.keys(physical).length)e.properties={...e.properties,...physical};
  }
  return r;
 });
 const moved=components.map(c=>{
  const next=structuredClone(c),g=next.geometry||{};
  transformPhysicalFields(g,point,vector);transformPhysicalFields(next.metadata?.source,point,vector);if(next.metadata?.restraints)next.metadata.restraints=rotatePipeRestraints(next.metadata.restraints,vector);
  for(const key of ['squarePos','circleCoord'])if(next.metadata?.[key])next.metadata[key]=point(next.metadata[key]);
  return next;
 });
 return {kind:'network',routes,components:moved,connections,warnings:[]};
}

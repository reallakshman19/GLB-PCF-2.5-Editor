import {classifySegmentOrientation} from '../../editor/route-metrics.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
export function rotationTransform(pivot,axis,angle){
 if(!finite(pivot)||!['X','Y','Z'].includes(axis)||!Number.isFinite(angle))throw Error('Rotation requires finite XYZ pivot, X/Y/Z axis and angle');
 const rad=angle*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad);
 const vector=p=>{
  if(!finite(p))return p;
  const {x,y,z}=p;
  return {...p,...(axis==='X'?{x,y:y*c-z*s,z:y*s+z*c}:axis==='Y'?{x:x*c+z*s,y,z:-x*s+z*c}:{x:x*c-y*s,y:x*s+y*c,z})};
 };
 const point=p=>{
  if(!finite(p))return p;
  const v=vector({x:p.x-pivot.x,y:p.y-pivot.y,z:p.z-pivot.z});
  return {...p,x:v.x+pivot.x,y:v.y+pivot.y,z:v.z+pivot.z};
 };
 return {point,vector};
}
function transformFields(target,keys,fn){if(target)for(const k of keys)if(target[k])target[k]=fn(target[k]);}
const points=['origin','point','ep1','ep2','cp','bp','supportCoord','center'];
const directions=['pipeAxis','branchDirection','direction','normal','axisX','axisY','reducerAxis'];
export function rotateNetwork(capture){
 const {command,originals,components,connections}=capture;
 const {point,vector}=rotationTransform(command.pivot,String(command.axis).toUpperCase(),Number(command.angle));
 const routes=originals.map(route=>{
  const r=structuredClone(route);r.nodes=r.nodes.map(point);
  const nodes=new Map(r.nodes.map(n=>[n.id,n]));
  r.segments=r.segments.map(s=>({...s,orientation:classifySegmentOrientation(nodes.get(s.from),nodes.get(s.to))}));
  for(const e of r.engineering||[]){
   e.lastPoint=point(e.lastPoint);e.branchDirection=vector(e.branchDirection);
   transformFields(e.payload,points,point);transformFields(e.payload,directions,vector);
  }
  return r;
 });
 const moved=components.map(c=>{
  const next=structuredClone(c),g=next.geometry||{};
  transformFields(g,points,point);transformFields(g,directions,vector);
  if(Array.isArray(g.points))g.points=g.points.map(point);
  transformFields(next.metadata?.source,points,point);transformFields(next.metadata?.source,directions,vector);
  transformFields(next.metadata,['squarePos','circleCoord'],point);
  return next;
 });
 return {kind:'network',routes,components:moved,connections,warnings:[]};
}

import {sourcePlaneZ} from '../../../geometry/cad-source-plane.js';
import {planInsertExplosion} from './explode-occurrence.js';
/** Horizontal edit tools retain their existing working-plane semantics. */
export function planeZ(entity) {
 if(entity.type==='SPLINE'){const z=sourcePlaneZ(entity);if(z==null)throw Error('Nonplanar native edit is unsupported');return z;}
 const g=entity.geometry,n=g.extrusion;
 if(n && (n.x || n.y || n.z!==1))throw new Error('Tilted OCS edit is unsupported');
 const points=g.start ? [g.start,g.end] : g.center ? [g.center] : g.vertices?.map(p=>({...p,z:g.elevation ?? p.z ?? 0})) || [g.insertionPoint || g.point].filter(Boolean);
 const z=points[0]?.z ?? 0;
 if(points.some(p=>Math.abs((p.z ?? 0)-z)>1e-8))throw new Error('Nonplanar native edit is unsupported');
 return z;
}
function cleanClosure(e) {
 if(e.attributes.attribs?.length || e.source.rawTags.some(t=>[102,1001,1005].includes(t.code)))throw new Error('Owned or opaque edit closure requires explicit native policy');
}
export function validateEditing(command,entities,document) {
 const reads=(command.cuttingEdgeIds || command.boundaryEdgeIds || []).map(id=>{
   const e=document.getEntity(id);if(!e || e.state.deleted)throw new Error('Missing cutting/boundary source');return e;
 });
 if(command.name!=='EXPLODE'){
  const z=planeZ(entities[0]);
  for(const e of [...entities,...reads])if(Math.abs(planeZ(e)-z)>1e-8)throw new Error('Source operands are not coplanar');
 }
 if(command.name==='TRIM' && !['LINE','CIRCLE','ARC','ELLIPSE','SPLINE'].includes(entities[0].type))throw new Error('Unsupported Trim type');
 if(command.name==='EXTEND' && (entities[0].type!=='LINE' || reads.some(e=>!['LINE','CIRCLE','ARC','ELLIPSE','SPLINE','LWPOLYLINE','POLYLINE'].includes(e.type))))throw new Error('Unsupported Extend boundary');
 if(command.name==='OFFSET') {
   const e=entities[0],g=e.geometry;
   if(!(command.distance>0))throw new Error('Positive offset required');
   if(!['LINE','CIRCLE','ARC','LWPOLYLINE'].includes(e.type) || g.vertices?.some(v=>v.startWidth || v.endWidth) || g.constantWidth)throw new Error('Variable-width polyline Offset requires explicit conversion');
   if(e.attributes.attribs?.length || e.source.rawTags.some(t=>[102,1005].includes(t.code)))throw new Error('Unsupported offset reference closure');
 }
 if(command.name==='FILLET' && (command.radius<0 || entities.length!==2 || entities.some(e=>e.type!=='LINE')))throw new Error('Fillet requires two coplanar lines and nonnegative radius');
 if(command.name==='CHAMFER' && (command.dist1<0 || command.dist2<0 || entities.length!==2 || entities.some(e=>e.type!=='LINE')))throw new Error('Chamfer requires two coplanar lines and nonnegative distances');
 if(command.name==='JOIN') {
   const okPoly=e=>e.type==='LWPOLYLINE' && !e.geometry?.closed && (e.geometry?.vertices?.length||0)>=2 && !e.geometry?.constantWidth && !e.geometry.vertices.some(v=>v.startWidth||v.endWidth);
   if(entities.length<2 || entities.some(e=>!['LINE','ARC'].includes(e.type) && !okPoly(e)))throw new Error('Join requires LINE/ARC/open LWPOLYLINE operands');
   for(const e of entities) {cleanClosure(e);if(e.layerId!==entities[0].layerId || e.space!==entities[0].space || JSON.stringify(e.style)!==JSON.stringify(entities[0].style))throw new Error('Join source styles/context differ');}
 }
 if(command.name==='BREAK') {
   const e=entities[0];cleanClosure(e);
   if(!['LINE','ARC','CIRCLE','ELLIPSE','SPLINE','LWPOLYLINE','POLYLINE'].includes(e.type))throw new Error('Unsupported Break type');
 }
 if(command.name==='AUTO_TEE') {
   if(entities.length!==2 || entities.some(e=>e.type!=='LINE'))throw new Error('Auto-Tee requires two coplanar lines');
   for(const e of entities)cleanClosure(e);
 }
 if(command.name==='AUTO_BEND_POLYLINE') {
   const e=entities[0];cleanClosure(e);
   if(e.type!=='LWPOLYLINE' || !(command.radius>0))throw new Error('Auto-Bend polyline requires LWPOLYLINE and positive radius');
 }
 if(command.name==='EXPLODE')for(const e of entities) {
   cleanClosure(e);
   if(e.type==='INSERT') {
     planInsertExplosion(e,document);
   }else if((planeZ(e),false)||!['LWPOLYLINE','POLYLINE'].includes(e.type) || e.geometry.vertices.some(v=>v.startWidth || v.endWidth) || e.geometry.constantWidth || (e.attributes.flags & (8|16|64)))throw new Error('Unsupported polyline width/3D Explode');
 }
}

import {affinePoint,affineVector,ocsAffine,inverseOcsPoint} from './affine3d.js';

/** Rigid rotation of INSERT occurrence, retaining scale, block definition and array spacing. */
export function rotateInsertOccurrence(e,m){
  const g=e.geometry,old=ocsAffine(g.extrusion),angle=(g.rotation??0)*Math.PI/180;
  const normal=affineVector({x:old[2],y:old[6],z:old[10]},m),next=ocsAffine(normal);
  const x=affineVector(affineVector({x:Math.cos(angle),y:Math.sin(angle),z:0},old),m);
  const local=inverseOcsPoint(x,next);
  g.insertionPoint=inverseOcsPoint(affinePoint(affinePoint(g.insertionPoint,old),m),next);
  g.extrusion=normal;g.rotation=((Math.atan2(local.y,local.x)*180/Math.PI)%360+360)%360;
  for(const a of e.attributes?.attribs||[])rotateOwnedAttribute(a,m);
}

/** MOVE/COPY deltas are WCS; INSERT anchor is stored in OCS. */
export function translateInsertOccurrence(e,dx,dy,dz){
 const g=e.geometry,delta=inverseOcsPoint({x:dx,y:dy,z:dz},ocsAffine(g.extrusion));
 g.insertionPoint={x:g.insertionPoint.x+delta.x,y:g.insertionPoint.y+delta.y,z:(g.insertionPoint.z??0)+delta.z};
 for(const a of e.attributes?.attribs||[])translateOwnedAttribute(a,dx,dy,dz);
}

/** Attached text has owner-space OCS coordinates, not block-definition coordinates. */
export function rotateOwnedAttribute(a,m){
 const g=a.geometry,old=ocsAffine(g.extrusion),normal=affineVector({x:old[2],y:old[6],z:old[10]},m),next=ocsAffine(normal),angle=(a.attributes.rotation??0)*Math.PI/180;
 const dir=affineVector(affineVector({x:Math.cos(angle),y:Math.sin(angle),z:0},old),m),local=inverseOcsPoint(dir,next);
 for(const k of ['insertionPoint','alignmentPoint'])if(g[k])g[k]=inverseOcsPoint(affinePoint(affinePoint(g[k],old),m),next);
 g.extrusion=normal;a.attributes.rotation=((Math.atan2(local.y,local.x)*180/Math.PI)%360+360)%360;a.markModified?.();
}
export function translateOwnedAttribute(a,dx,dy,dz){
 const g=a.geometry,d=inverseOcsPoint({x:dx,y:dy,z:dz},ocsAffine(g.extrusion));
 for(const k of ['insertionPoint','alignmentPoint'])if(g[k])g[k]={x:g[k].x+d.x,y:g[k].y+d.y,z:(g[k].z??0)+d.z};a.markModified?.();
}

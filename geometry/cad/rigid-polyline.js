import {transformPolylineCenterline} from './polyline-affine.js';
/** Preserve legacy sequence handles and OCS elevation, including curved and wide vertices. */
export function transformLegacyPlanarPolyline(entity,m){
 const g=entity.geometry,pieces=transformPolylineCenterline(entity,m);
 if(pieces.length!==1||pieces[0].type!=='POLYLINE')throw Error('Legacy polyline requires a single native plane');
 const next=pieces[0].geometry;
 // VERTEX coordinates are in the parent OCS; the header holds elevation.
 next.vertices=next.vertices.map((v,i)=>({...v,z:g.vertices[i].z??0}));
 entity.geometry=next;
 for(const [i,child] of (entity.attributes.subEntities||[]).entries()){
  const v=next.vertices[i];if(!v)continue;
  Object.assign(child.geometry.point,{x:v.x,y:v.y,z:v.z});
  for(const k of ['bulge','startWidth','endWidth'])if(v[k]!=null)child.geometry[k]=v[k];
  child.markModified?.();
 }
}

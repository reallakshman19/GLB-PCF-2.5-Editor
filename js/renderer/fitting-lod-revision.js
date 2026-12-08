import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
// Size-only orthographic LOD is invariant under pan and orbit. Perspective
// fitting LOD depends on actual view depth, not only camera translation.
export class FittingLodRevision{
 constructor(){this.signature=null;this.protected=new Set();}
 update(camera,height,{threshold,enabled,policy,protectedIds},dirty,entries){
  camera.updateMatrixWorld(true);
  const signature=[camera.isOrthographicCamera?'ortho':'perspective',camera.projectionMatrix.elements[5],height,threshold,enabled,
   policy.fittingDetailInstancing??RUNTIME_SETTINGS.fittingDetailInstancing.initial,
   policy.fittingInstanceCapacity??RUNTIME_SETTINGS.fittingInstanceCapacity.initial,
   policy.fittingInstanceCellMm??RUNTIME_SETTINGS.fittingInstanceCellMm.initial];
  if(camera.isPerspectiveCamera)for(const v of camera.matrixWorldInverse.elements)signature.push(v);
  const full=!protectedIds||!this.signature||signature.length!==this.signature.length||signature.some((v,i)=>!Object.is(v,this.signature[i]));
  this.signature=signature;
  if(protectedIds){
   for(const id of this.protected)if(!protectedIds.has(id))dirty.add(id);
   for(const id of protectedIds)if(!this.protected.has(id))dirty.add(id);
   this.protected=new Set(protectedIds);
  }else this.protected.clear();
  return full?entries.keys():dirty.values();
 }
 clear(){this.signature=null;this.protected.clear();}
}

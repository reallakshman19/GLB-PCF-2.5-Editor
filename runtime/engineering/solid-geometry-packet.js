// One production mesh builder is used for both rendering and worker analysis.
import {buildMesh} from '../../domains/piping/geometry-builder.js';
import {configureFittingResolution} from '../../js/vendor/buildDraftingScene.js';
export function buildSolidGeometryPacket(components,policy){
 configureFittingResolution(policy);
 const records=[],transfers=[];
 for(const c of components){
  let root;const geometries=[],parts=[],seen=new Map();
  try{
   root=buildMesh(c,'NavisDark',{visualProfile:'3d'});
   root?.updateMatrixWorld(true);root?.traverse(node=>{
    if(!node.isMesh||node.isSkinnedMesh||node.isInstancedMesh||node.morphTargetInfluences?.some(v=>v!==0))return;
    const geo=node.geometry,a=geo.getAttribute('position');if(!a||a.count<3)return;
    let id=seen.get(geo);
    if(id===undefined){
     const positions=new Float64Array(a.count*3),bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
     for(let i=0;i<a.count;i++){const v=[a.getX(i),a.getY(i),a.getZ(i)];for(let k=0;k<3;k++){positions[i*3+k]=v[k];bounds[k]=Math.min(bounds[k],v[k]);bounds[k+3]=Math.max(bounds[k+3],v[k]);}}
     if(!bounds.every(Number.isFinite))return;
     const indices=geo.index?Uint32Array.from(geo.index.array):null;
     id=geometries.length;seen.set(geo,id);geometries.push({positions,indices,bounds});transfers.push(positions.buffer,...(indices?[indices.buffer]:[]));
    }
    parts.push({geometry:id,matrix:node.matrixWorld.elements.slice()});
   });
   records.push({id:c.id,geometries,parts,...(!parts.length?{reason:'No static solid triangles'}:{})});
  }catch(e){records.push({id:c.id,geometries:[],parts:[],reason:e.message});}
  finally{root?.traverse(n=>{n.geometry?.dispose?.();if(Array.isArray(n.material))n.material.forEach(m=>m.dispose?.());else n.material?.dispose?.();});}
 }
 return {records,transfers};
}

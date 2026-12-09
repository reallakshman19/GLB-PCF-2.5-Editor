// Worker-safe shared numerical geometry. No DOM or document import map.
import {componentWallBuffers} from '../../geometry/annular-wall-kernel.js';
import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
// Match indexed BufferGeometry vertex normals without a Three.js dependency.
export function indexedNormals(positions,indices){
 const normals=new Float32Array(positions.length);
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3,ux=positions[b]-positions[a],uy=positions[b+1]-positions[a+1],uz=positions[b+2]-positions[a+2],vx=positions[c]-positions[a],vy=positions[c+1]-positions[a+1],vz=positions[c+2]-positions[a+2],x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx;
  for(const j of [a,b,c]){normals[j]+=x;normals[j+1]+=y;normals[j+2]+=z;}
 }
 for(let i=0;i<normals.length;i+=3){const l=Math.hypot(normals[i],normals[i+1],normals[i+2]);if(l){normals[i]/=l;normals[i+1]/=l;normals[i+2]/=l;}}
 return normals;
}
export function buildSolidGeometryPacket(components,policy,{render=false}={}){
 policy=normalizeRuntimeSettings(policy);const records=[],transfers=[];
 for(const c of components){
  const b=componentWallBuffers(c,policy,{precision:render?Float32Array:Float64Array});
  if(!b){records.push({id:c.id,geometries:[],parts:[],fallback:true});continue;}
  const positions=render?b.positions:Float64Array.from(b.positions),indices=b.indices,bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(let i=0;i<positions.length;i++){const k=i%3,v=positions[i];bounds[k]=Math.min(bounds[k],v);bounds[k+3]=Math.max(bounds[k+3],v);}
  const normals=render?indexedNormals(positions,indices):null;
  const origin=b.origin,translation=origin?[origin.y*.001,origin.z*.001,origin.x*.001]:[0,0,0];
  records.push({id:c.id,geometryBasis:b.basis||null,...(b.boundaryWarnings?{boundaryWarnings:b.boundaryWarnings}:{}),volumeEligible:b.closed!==false,geometries:[{positions,indices,bounds,...(normals?{normals}:{})}],parts:[{geometry:0,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,...translation,1]}]});transfers.push(positions.buffer,indices.buffer,...(normals?[normals.buffer]:[]));
 }
 return {records,transfers};
}

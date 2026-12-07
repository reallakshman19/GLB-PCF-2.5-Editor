// Worker-safe shared numerical geometry. No DOM or document import map.
import {componentWallBuffers} from '../../geometry/annular-wall-kernel.js';
import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
export function buildSolidGeometryPacket(components,policy){
 policy=normalizeRuntimeSettings(policy);const records=[],transfers=[];
 for(const c of components){
  const b=componentWallBuffers(c,policy);
  if(!b){records.push({id:c.id,geometries:[],parts:[],fallback:true});continue;}
  const positions=Float64Array.from(b.positions),indices=b.indices,bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(let i=0;i<positions.length;i++){const k=i%3,v=positions[i];bounds[k]=Math.min(bounds[k],v);bounds[k+3]=Math.max(bounds[k+3],v);}
  records.push({id:c.id,geometries:[{positions,indices,bounds}],parts:[{geometry:0,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}]});transfers.push(positions.buffer,indices.buffer);
 }
 return {records,transfers};
}

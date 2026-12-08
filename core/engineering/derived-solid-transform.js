import {derivedMeshRecord} from './derived-solid.js';
import {rotationTransform} from './network-rigid-transform.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
// Independent derived snapshots retain provenance. A translation changes
// only the anchor; a rigid rotation transforms local vectors, never their
// world positions, preserving precision and immutable previous geometry.
export function transformDerivedSolid(c,command){
 const g=c.geometry||{},mesh=derivedMeshRecord(g.solidMesh);
 if(c.type!=='DERIVED-SOLID'||!finite(g.origin)||!mesh)throw Error('Selected derived solid has unresolved geometry; source retained');
 if(command.operation==='translate'){
  const d=command.delta;if(!finite(d))throw Error('Enter finite XYZ translation in mm');
  if(d.x===0&&d.y===0&&d.z===0)return c;
  const origin={x:g.origin.x+d.x,y:g.origin.y+d.y,z:g.origin.z+d.z};
  if(!finite(origin))throw Error('Translation exceeds numeric coordinate range');
  return {...c,geometry:{...g,origin}};
 }
 if(command.operation!=='rotate')throw Error('Unknown derived-solid operation');
 if(!finite(command.axis)||Math.hypot(command.axis.x,command.axis.y,command.axis.z)===0||!Number.isFinite(command.angle))throw Error('Enter finite nonzero rotation direction and angle');
 if(command.angle%360===0)return c;
 const tr=rotationTransform(command.pivot??g.origin,command.axis,command.angle),origin=tr.point(g.origin),positionsMm=new Array(mesh.positionsMm.length);
 for(let i=0;i<positionsMm.length;i+=3){const p=tr.vector({x:mesh.positionsMm[i],y:mesh.positionsMm[i+1],z:mesh.positionsMm[i+2]});positionsMm[i]=p.x;positionsMm[i+1]=p.y;positionsMm[i+2]=p.z;}
 if(!finite(origin)||!positionsMm.every(Number.isFinite))throw Error('Rotation exceeds numeric coordinate range');
 return {...c,geometry:{...g,origin,solidMesh:{...g.solidMesh,positionsMm}}};
}

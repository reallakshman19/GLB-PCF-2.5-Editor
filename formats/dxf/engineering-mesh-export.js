import {radialEquipmentWallBuffers} from '../../geometry/radial-equipment-wall.js';
import {derivedMeshRecord} from '../../core/engineering/derived-solid.js';
import {componentOutsideDiameter,pipeInnerRatio} from '../../core/engineering/physical-dimensions.js';
import {componentWallBuffers,workerGeometryType,taperedWallBuffers} from '../../geometry/annular-wall-kernel.js';
import {supportSolidAssembly} from '../../geometry/support-solid-assembly.js';
import {supportPrism} from '../../geometry/support-polygon-prism.js';
import {supportAssembly} from '../../geometry/support-assembly-kernel.js';
import {supportPlateProfile} from '../../core/engineering/support-plate.js';
import {componentToGeometryView} from '../../core/geometry/geometry-view.js';
import {writeMeshTags} from './mesh-tags.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const scene=p=>({x:p.y*.001,y:p.z*.001,z:p.x*.001});
const local=(g,o)=>{const out={...g};for(const k of ['ep1','ep2','cp','bp'])if(finite(g[k]))out[k]={x:g[k].x-o.x,y:g[k].y-o.y,z:g[k].z-o.z};return out;};
function fromBuffers(b,o){
 if(!b||!finite(o))return null;const vertices=[];
 for(let i=0;i<b.positions.length;i+=3)vertices.push({x:o.x+b.positions[i+2]*1000,y:o.y+b.positions[i]*1000,z:o.z+b.positions[i+1]*1000});
 return {vertices,indices:b.indices,...((b.closed===false||b.boundaryWarnings?.length)?{warning:[b.closed===false?(b.basis||'non-manifold authored support boundary exported as actual mesh; solid operations may be unresolved'):'',...(b.boundaryWarnings||[])].filter(Boolean).join('; ')}:{})};
}
export function physicalDxfMesh(component,graph,policy){
 const c={id:component.id,type:component.type,attributes:component.attributes,geometry:componentToGeometryView(component,graph).geometry},g=c.geometry;
 if(c.type==='DERIVED-SOLID'){
  const m=derivedMeshRecord(g.solidMesh);if(!m||!finite(g.origin))return null;const vertices=[];
  for(let i=0;i<m.positionsMm.length;i+=3)vertices.push({x:g.origin.x+m.positionsMm[i],y:g.origin.y+m.positionsMm[i+1],z:g.origin.z+m.positionsMm[i+2]});
  return {vertices,indices:m.indices};
 }
 if(c.type==='SUPPORT'){
  if(g.supportProfile==='SOLID_ASSEMBLY'){const b=supportSolidAssembly(c,{mesh:true,precision:Float64Array});return b&&fromBuffers(b,b.origin);}
  if(g.supportProfile==='POLYGON_PRISM'){const b=supportPrism(c,{mesh:true});return b&&fromBuffers(b,b.origin);}
  if(g.supportProfile==='BOX_ASSEMBLY'){const b=supportAssembly(c,{mesh:true});return b&&fromBuffers(b,b.origin);}
  const p=supportPlateProfile(c);if(!p)return null;
  const b=supportAssembly({...c,geometry:{...g,supportProfile:'BOX_ASSEMBLY',supportAssemblySections:[0,0,g.supportPlateOffsetMm,p.length,p.width,p.thickness].join(',')}},{mesh:true});
  return b&&fromBuffers(b,b.origin);
 }
 if(!finite(g.ep1)||!finite(g.ep2))return null;
 const o=g.ep1,copy={...c,geometry:local(g,o)};
 const declared=component.derived?.engineeringGeometry;
 if(['PIPE','OLET'].includes(c.type)&&(declared?.equipmentJoint||declared?.equipmentJoints)&&!(g.equipmentJoint||g.equipmentJoints))return null;
 if(c.type==='OLET'&&(g.equipmentJoint||g.equipmentJoints))return fromBuffers(radialEquipmentWallBuffers(c,Math.max(8,policy.exportDxfPipeRadialSegments)),o);
 if(['PIPE','NOZZLE','EQUIPMENT-SHELL'].includes(c.type)){
  if(g.equipmentJoint||g.equipmentJoints){const joint=radialEquipmentWallBuffers(c,Math.max(8,policy.exportDxfPipeRadialSegments));return joint?fromBuffers(joint,o):null;}
  const od=componentOutsideDiameter(c),ratio=pipeInnerRatio(c);if(od===null||ratio===null)return null;
  const r=od*.0005,b=taperedWallBuffers(scene(copy.geometry.ep1),scene(copy.geometry.ep2),r,r*ratio,r,r*ratio,policy.exportDxfPipeRadialSegments);
  return fromBuffers(b,o);
 }
 return fromBuffers(componentWallBuffers(copy,policy),o);
}
export function wantsPhysicalDxfMesh(c,policy){
 if(c.type==='DERIVED-SOLID')return true;
 if(['PIPE','NOZZLE','EQUIPMENT-SHELL'].includes(c.type))return policy.exportDxfPipeMeshes===1;
 // The export dispatcher receives canonical graph records, not renderer components.
 return policy.exportDxfFittingMeshes===1&&(c.type==='SUPPORT'||c.type==='OLET'||workerGeometryType(c));
}
export function appendDxfMesh(lines,mesh,layer){
 const {vertices,indices}=mesh,faces=[],edges=new Map();
 for(let i=0;i<indices.length;i+=3){const face=Array.from(indices.slice(i,i+3));faces.push(face);for(let k=0;k<3;k++){const a=face[k],b=face[(k+1)%3],key=Math.min(a,b)+':'+Math.max(a,b);if(!edges.has(key))edges.set(key,[Math.min(a,b),Math.max(a,b)]);}}
 lines.push('0','MESH','100','AcDbEntity','8',layer,'100','AcDbSubDMesh');
 writeMeshTags({vertices,faces,edges:[...edges.values()],creases:[]},{},(code,value)=>lines.push(String(code),String(value)));
}

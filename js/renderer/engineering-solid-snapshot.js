import {validEquipmentJoint} from '../../core/engineering/equipment-joint-projection.js';
import {markCaptureOwnedGeometry} from '../../core/engineering/solid-snapshot-delta.js';
import {createContactTopology} from '../../core/engineering/authored-port-index.js';
import {pipeInnerRatio} from '../../core/engineering/physical-dimensions.js';
import {insulationSolid,insulationRecordId} from './engineering-insulation-solid.js';
import {workerGeometryType} from '../../geometry/annular-wall-kernel.js';
import {pipeShapeKey,unitPipeGeometry} from '../../geometry/hollow-pipe-geometry.js';
import {canBatchPipe,pipeInstanceMatrix} from './engineering-pipe-batches.js';
// Collect detached, actual production solid geometry only when analysis is
// explicitly requested. Copy live GLB attributes; never transfer live buffers.
export async function captureSolidContactSnapshot(components,domain,referenceRoot,{isCurrent=()=>true,geometryClient=null,policy={},engineeringModel=null,sharedTopology=null,insulationIds=null,referenceIds=null}={}){
 const topology=sharedTopology||createContactTopology(engineeringModel);
 const geometries=[],entities=[],excluded=[],geometryIds=new WeakMap(),jacketCache=new Map(),usedIds=new Set(components.map(c=>c.id));
 const referenceParts=[];
 // Capture reference transforms before yielding to edits or profile changes.
 if(referenceRoot){referenceRoot.updateMatrixWorld(true);referenceRoot.traverse(node=>{if(node.isMesh&&(!referenceIds||referenceIds.has(node.userData?.compId||node.uuid)))referenceParts.push({node,matrix:node.matrixWorld.elements.slice()});});}
 const recordGeometry=g=>{
  if(geometryIds.has(g))return geometryIds.get(g);
  const a=g.getAttribute('position');if(!a||a.count<3)return null;
  const positions=new Float64Array(a.count*3),bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(let i=0;i<a.count;i++){const v=[a.getX(i),a.getY(i),a.getZ(i)];for(let k=0;k<3;k++){positions[i*3+k]=v[k];bounds[k]=Math.min(bounds[k],v[k]);bounds[k+3]=Math.max(bounds[k+3],v[k]);}}
  if(!bounds.every(Number.isFinite))return null;
  const index=g.getIndex(),indices=index?Uint32Array.from(index.array):null,id=geometries.length;
  geometries.push({positions,indices,bounds});geometryIds.set(g,id);return id;
 };
 function collect(root,id,type,routeId=null,ports=[],portNodeKeys=[],evidence={}){
  const parts=[],bases=new Set();let physical=true;root.updateMatrixWorld(true);
  root.traverse(node=>{
   if(!node.isMesh)return;
   if(node.isSkinnedMesh||node.isInstancedMesh||node.morphTargetInfluences?.some(v=>v!==0)){excluded.push({id,reason:'Animated or instanced reference geometry not evaluated'});return;}
   const geometry=recordGeometry(node.geometry);if(geometry!==null){parts.push({geometry,matrix:node.matrixWorld.elements.slice()});physical&&=node.geometry.userData.physicalWall===true||node.geometry.userData.physicalSolid===true;if(node.geometry.userData.geometryBasis)bases.add(node.geometry.userData.geometryBasis);}
  });
  if(parts.length)entities.push({id,type,routeId,ports,portNodeKeys,parts,...evidence,volumeEligible:physical&&!evidence.unresolvedJoint,geometryBasis:evidence.unresolvedJoint?'Unresolved authored equipment opening; retained display geometry':bases.size?[...bases].join('; '):physical?'dimensioned physical geometry':'schematic display envelope'});else excluded.push({id,reason:'No static solid triangles'});
 }
 const pipeIds=new Map();
 function pipeId(c){const key=pipeShapeKey(c);if(!pipeIds.has(key)){const g=unitPipeGeometry(c,policy.solidContactPipeRadialSegments??16);try{pipeIds.set(key,recordGeometry(g));}finally{g.dispose();}}return pipeIds.get(key);}
 const supported=new Set(['PIPE','VALVE','FLANGE','FLANGE_PAIR','TEE','EQUAL-TEE','REDUCING-TEE','REDUCER','CONCENTRIC-REDUCER','ECCENTRIC-REDUCER','ELBOW','BEND','OLET','CAP','EQUIPMENT','EQUIPMENT-SHELL','NOZZLE','SUPPORT','DERIVED-SOLID']);
 const deferred=[],warnings=[];
 function evidence(c){const g=c.geometry||{},joints=(g.equipmentJoints??(g.equipmentJoint?[g.equipmentJoint]:[])).map(validEquipmentJoint).filter(Boolean),equipmentJointPeers=joints.flatMap(j=>j.shellId===c.id?[j.nozzleId]:j.nozzleId===c.id?[j.shellId]:[]);return {equipmentJointPeers,unresolvedJoint:c.metadata?.equipmentQuantityStatus==='UNRESOLVED_OPENINGS'||c.attributes?.['ENGINEERING-QUANTITY-STATUS']==='UNRESOLVED_OPENINGS'};}
 function describe(c){const g=c.geometry||{};return {...evidence(c),id:c.id,type:c.type,routeId:c.attributes?.ROUTE_ID||c.metadata?.routeId||null,ports:[g.ep1,g.ep2,g.bp].filter(p=>p&&[p.x,p.y,p.z].every(Number.isFinite)),portNodeKeys:topology.keysFor(c)};}
 function local(c){const {id,type,routeId,ports,portNodeKeys}=describe(c);let root;try{root=domain.buildMesh(c,'NavisDark',{visualProfile:'3d'});if(root)collect(root,id,type,routeId,ports,portNodeKeys,evidence(c));else excluded.push({id,reason:'No solid builder'});}catch(e){excluded.push({id,reason:e.message});}finally{root?.traverse(n=>{n.geometry?.dispose?.();if(Array.isArray(n.material))n.material.forEach(m=>m.dispose?.());else n.material?.dispose?.();});}}
 try{
  for(let i=0;i<components.length;i++){
   if(!isCurrent())throw Error('Solid contact analysis cancelled');
   const c=components[i],g=c.geometry||{},routeId=c.attributes?.ROUTE_ID||c.metadata?.routeId||null,ports=[g.ep1,g.ep2,g.bp].filter(p=>p&&[p.x,p.y,p.z].every(Number.isFinite));
   if(canBatchPipe(c))entities.push({id:c.id,type:'PIPE',routeId,ports,portNodeKeys:topology.keysFor(c),volumeEligible:pipeInnerRatio(c)!==null,geometryBasis:pipeInnerRatio(c)!==null?'dimensioned pipe wall':'display envelope; wall unresolved',parts:[{geometry:pipeId(c),matrix:pipeInstanceMatrix(c).elements.slice()}]});
   else if(supported.has(c.type)||domain.name==='piping'&&workerGeometryType(c)){
    if(geometryClient&&domain.name==='piping'&&workerGeometryType(c))deferred.push(c);else local(c);
   }else excluded.push({id:c.id,reason:'Non-solid or unsupported component type'});
   if(policy.analyzePhysicalInsulation!==0&&Number(c.attributes?.['INSULATION-THICKNESS'])>0){
    const solid=insulationSolid(c,policy,jacketCache);
    if(solid){const geometry=recordGeometry(solid.geometry);if(geometry!==null)entities.push({id:insulationIds?.get(c.id)||insulationRecordId(c,usedIds),ownerId:c.id,type:'INSULATION',routeId,ports,volumeEligible:true,geometryBasis:solid.geometry.userData.geometryBasis||'authored insulation jacket',parts:[{geometry,matrix:solid.matrix.elements.slice()}]});if(!solid.shared)solid.geometry.dispose();}
    else excluded.push({id:c.id,reason:'Authored insulation geometry unresolved or unsupported; original specification retained'});
   }
   if(i%32===0)await new Promise(r=>setTimeout(r,0));
  }
  if(deferred.length)for await(const batch of geometryClient.batches(deferred,{isCurrent,interactive:true})){
   if(batch.warning){warnings.push('Geometry worker fallback: '+batch.warning);for(const c of batch.components){if(!isCurrent())throw Error('Solid contact analysis cancelled');local(c);await new Promise(r=>setTimeout(r,0));}continue;}
   const byId=new Map(batch.components.map(c=>[c.id,c]));
   for(const record of batch.records){const c=byId.get(record.id);if(!c)continue;if(record.fallback){local(c);continue;}if(!record.parts.length){excluded.push({id:c.id,reason:record.reason||'No static solid triangles'});continue;}const offset=geometries.length;geometries.push(...record.geometries);entities.push({...describe(c),volumeEligible:record.volumeEligible!==false&&!evidence(c).unresolvedJoint,geometryBasis:evidence(c).unresolvedJoint?'Unresolved authored equipment opening; retained display geometry':record.geometryBasis||'dimensioned physical wall',parts:record.parts.map(p=>({...p,geometry:p.geometry+offset}))});}
  }
  if(referenceRoot){
   for(const {node,matrix} of referenceParts){
    if(!isCurrent())throw Error('Solid contact analysis cancelled');
    if(node.isSkinnedMesh||node.isInstancedMesh||node.morphTargetInfluences?.some(v=>v!==0)){excluded.push({id:node.name,reason:'Animated or instanced reference mesh not evaluated'});continue;}
    const geometry=recordGeometry(node.geometry);
    if(geometry!==null)entities.push({id:node.userData?.compId||node.uuid,type:'EQUIPMENT',volumeEligible:true,geometryBasis:'imported static tessellation',parts:[{geometry,matrix}]});
   }
  }
 }finally{pipeIds.clear();for(const g of jacketCache.values())g.dispose();jacketCache.clear();}
 // Detached capture allocations are immutable by ownership contract. Worker
 // transport copies them and subsequent capture never writes their arrays.
 geometries.forEach(markCaptureOwnedGeometry);
 return {geometries,entities,excluded,warnings,connectionPairs:topology.connectionPairs};
}
export function solidSnapshotTransfers(snapshot){return snapshot.geometries.flatMap(g=>[g.positions.buffer,...(g.indices?[g.indices.buffer]:[])]);}

// After retention release, rebuild only requested source components and
// matching reference meshes. Preserve legacy colliding insulation IDs.
export function captureSolidPairCandidates(components,domain,referenceRoot,ids,options={}){
 const wanted=new Set(ids);
 if(components.some(c=>c.id.startsWith('insulation:')))return captureSolidContactSnapshot(components,domain,referenceRoot,options);
 const selected=components.filter(c=>wanted.has(c.id)||wanted.has('insulation:'+c.id)),insulationIds=new Map(selected.map(c=>[c.id,'insulation:'+c.id]));
 return captureSolidContactSnapshot(selected,domain,referenceRoot,{...options,insulationIds,referenceIds:wanted});
}

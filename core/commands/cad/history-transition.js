import {snapshotEntityState,restoreEntityState} from './change-set.js';
import {attachBlockDefinition,attachLayerDefinition} from './edit-commands/generated-entity.js';
const runtimeKeys=['createdEntity','createdArc','createdPolyline','createdEntities','removedEntities','createdBlock','createdBlocks','createdLayer','snapshots','deletedRecords','beforeSnapshot','beforeSnapshots','preSnapshot'];
function caches(command,out=[]) {
  out.push([command,Object.fromEntries(runtimeKeys.filter(k=>k in command).map(k=>[k,command[k]]))]);
  command.commands?.forEach(child=>caches(child,out));return out;
}
/** A private committed native plan is replayed without reallocating generated identities. */
export function recordTransition(document,before,changeSet,command,beforeBlocks=[],beforeLayers=[],localOnly=false) {
  if(localOnly)return {localOnly:true,images:changeSet.affectedIds.map(id=>document.entityIndex.get(id)).filter(Boolean).map(e=>[e,snapshotEntityState(e)]),added:[],removed:[],addedBlocks:[],addedLayers:[],runtime:caches(command)};
  const old=new Set(before),present=new Set(document.entities),positions=new Map(document.entities.map((e,i)=>[e.id,i]));
  const oldBlocks=new Set(beforeBlocks),oldLayers=new Set(beforeLayers);
  return {images:changeSet.affectedIds.map(id=>document.entityIndex.get(id)).filter(Boolean).map(e=>[e,snapshotEntityState(e)]),
    added:document.entities.filter(e=>!old.has(e)).map(e=>[e,positions.get(e.id)]),removed:before.filter(e=>!present.has(e)),
    addedBlocks:(document.blockRecords || []).filter(b=>!oldBlocks.has(b)),
    addedLayers:(document.layerRecords || []).filter(l=>!oldLayers.has(l)),runtime:caches(command)};
}
export function replayTransition(document,plan) {
  for(const layer of plan.addedLayers || [])if(!document.getLayer(layer.name))attachLayerDefinition(document,layer);
  for(const block of plan.addedBlocks || [])if(!document.getBlock(block.name))attachBlockDefinition(document,block);
  if(plan.removed.length)document.removeEntities(plan.removed.map(e=>e.id));
  for(const [entity,image] of plan.images)restoreEntityState(entity,image,plan.localOnly?null:document);
  document.restoreOrderedEntities(plan.added.map(([entity,index])=>({entity,index})));
  if(!plan.localOnly)for(const [entity] of plan.images)document.adoptEntity(entity,entity.definitionId);
  for(const [command,values] of plan.runtime)Object.assign(command,values,{executed:true});
}

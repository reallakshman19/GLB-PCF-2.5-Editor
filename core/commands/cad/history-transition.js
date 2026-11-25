import {snapshotEntityState,restoreEntityState} from './change-set.js';
import {attachBlockDefinition} from './edit-commands/generated-entity.js';
const runtimeKeys=['createdEntity','createdArc','createdPolyline','createdEntities','removedEntities','createdBlock','snapshots','deletedRecords','beforeSnapshot','beforeSnapshots','preSnapshot'];
function caches(command,out=[]) {
  out.push([command,Object.fromEntries(runtimeKeys.filter(k=>k in command).map(k=>[k,command[k]]))]);
  command.commands?.forEach(child=>caches(child,out));return out;
}
/** A private committed native plan is replayed without reallocating generated identities. */
export function recordTransition(document,before,changeSet,command,beforeBlocks=[]) {
  const old=new Set(before),present=new Set(document.entities),positions=new Map(document.entities.map((e,i)=>[e.id,i]));
  const oldBlocks=new Set(beforeBlocks);
  return {images:changeSet.affectedIds.map(id=>document.entityIndex.get(id)).filter(Boolean).map(e=>[e,snapshotEntityState(e)]),
    added:document.entities.filter(e=>!old.has(e)).map(e=>[e,positions.get(e.id)]),removed:before.filter(e=>!present.has(e)),
    addedBlocks:(document.blockRecords || []).filter(b=>!oldBlocks.has(b)),runtime:caches(command)};
}
export function replayTransition(document,plan) {
  for(const block of plan.addedBlocks || [])if(!document.getBlock(block.name))attachBlockDefinition(document,block);
  for(const e of plan.removed)document.removeEntity(e);
  for(const [entity,image] of plan.images)restoreEntityState(entity,image,document);
  for(const [entity,index] of plan.added)document.addEntity(entity,index);
  for(const [entity] of plan.images)document.adoptEntity(entity,entity.definitionId);
  for(const [command,values] of plan.runtime)Object.assign(command,values,{executed:true});
}

import {snapshotEntityState,restoreEntityState} from './change-set.js';
export function commandIds(command,document) {
  return command.commands ? command.commands.flatMap(c=>commandIds(c,document)) : [...(command.transactionSourceIds?.(document) || command.entityIds || command.sourceEntityIds || [command.entityId,command.entity1Id,command.entity2Id,command.headerId,command.branchId].filter(Boolean)),...(document?command.transactionEntityIds?.(document)||[]:[])];
}
/** Private touched-source images; index membership is restored if commit fails. */
export function checkpoint(document,command,extraIds=[]) {
  return {entities:[...document.entities],modelSpace:[...document.modelSpace],paperSpaces:new Map([...document.paperSpaces].map(([k,v])=>[k,[...v]])),
    index:new Map(document.entityIndex),layers:new Map([...document.layerEntityIndex].map(([k,v])=>[k,new Set(v)])),
    images:new Map([...new Set([...commandIds(command,document),...extraIds])].map(id=>document.getEntity(id)).filter(Boolean).map(e=>[e,snapshotEntityState(e)])),
    handles:new Set(document.handles.knownHandles),next:document.handles.nextNumericHandle,
    blocks:new Map(document.blocks),blockRecords:[...document.blockRecords],layerRecords:[...document.layerRecords],layerMap:new Map(document.tables.layers),
    resourceTables:[document.tables.blockRecords,document.tables.layerTable].map(t=>({table:t,records:new Map(t.records),orderedRecords:[...t.orderedRecords],handle:t.handle})),diagnostics:[...document.diagnostics]};
}
export function rollback(document,state) {
  for(const [entity,image] of state.images) restoreEntityState(entity,image);
  document.entities=state.entities;document.modelSpace=state.modelSpace;document.paperSpaces=state.paperSpaces;
  document.entityIndex=state.index;document.entitiesById=state.index;document.layerEntityIndex=state.layers;
  for(const entity of state.images.keys()) document.adoptEntity(entity,entity.definitionId);
  document.blocks=state.blocks;document.blockRecords=state.blockRecords;document.layerRecords=state.layerRecords;document.tables.layers=state.layerMap;document.diagnostics=state.diagnostics;
  for(const r of state.resourceTables){r.table.records=r.records;r.table.orderedRecords=r.orderedRecords;r.table.handle=r.handle;}
  document.handles.knownHandles=state.handles;document.handles.nextNumericHandle=state.next;
}
export function atomically(document,command,operation,extraIds=[],{localOnly=false}={}) {
  // The caller admits only the exact nonstructural LINE translation implementation.
  if(localOnly){const images=[...new Set(commandIds(command,document))].map(id=>document.getEntity(id)).filter(Boolean).map(e=>[e,snapshotEntityState(e)]);try{return operation({images:new Map(images)});}catch(error){for(const [e,image] of images)restoreEntityState(e,image);throw error;}}
  const state=checkpoint(document,command,extraIds);
  try {return operation(state);} catch(error) {rollback(document,state);throw error;}
}

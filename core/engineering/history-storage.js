import {encodeRecoveryRecord,decodeRecoveryStack} from './compact-recovery-history.js';
// History records are immutable for their lifetime. Undo/redo changes only
// stack membership, not record content. Keep both stacks in one atomic manifest.
const kind='history';
function entries(h){return new Map([...(h?.undoStack||[]),...(h?.redoStack||[])].map(r=>[r.id,r]));}
export function historyChangeSet(previous,next,{compact=false}={}){
 const old=entries(previous),current=entries(next),changes=[];
 for(const [id,value] of current)if(old.get(id)!==value)changes.push({kind,id,value:compact?encodeRecoveryRecord(value):value});
 for(const id of old.keys())if(!current.has(id))changes.push({kind,id,value:null});
 const manifest=next?{contractVersion:next.contractVersion,undo:(next.undoStack||[]).map(r=>r.id),redo:(next.redoStack||[]).map(r=>r.id)}:null;
 return {changes,manifest};
}
export function assembleStoredHistory(manifest,records,model=null,{retainCompact=false}={}){
 if(!manifest)return undefined;
 const index=new Map(records.filter(r=>r.kind===kind).map(r=>[r.id,r.value]));
 const seen=new Set();
 function stack(ids){
  if(!Array.isArray(ids)||ids.length>200)throw Error('Invalid history stack manifest');
  return ids.map(id=>{const v=index.get(id);if(!v||v.id!==id||seen.has(id))throw Error('Missing or duplicate history record');seen.add(id);return v;});
 }
 const undo=stack(manifest.undo),redo=stack(manifest.redo);
 if(retainCompact)return {contractVersion:manifest.contractVersion,undoStack:undo,redoStack:redo,currentTransaction:null};
 const compact=[...undo,...redo].some(r=>r.storageEncoding==='route-local-v1');
 if(compact&&!model)throw Error('Missing recovery model for compact history');
 return {contractVersion:manifest.contractVersion,undoStack:compact?decodeRecoveryStack(undo,model,'before'):undo,redoStack:compact?decodeRecoveryStack(redo,model,'after'):redo,currentTransaction:null};
}

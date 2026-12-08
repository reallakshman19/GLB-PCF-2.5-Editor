import {encodeRecoveryRecord,expandRecoveryRecord} from '../core/engineering/compact-recovery-history.js';
import {applyHistoryDelta} from './route-history-delta.js';
import {recordPositions,replaceFixedRecords} from './fixed-collection-change.js';
// Worker-private history. The public project and UI history contract stays v1.
// Route creation/deletion retains its actual record; existing-route changes
// store exact field edits and reversible collection changes, not route versions.
const collections=['nodes','segments','engineering'];
const own=(o,k)=>Object.hasOwn(o,k);
function collectionPair(a,b){
 if(a===b)return null;
 if(a.length===b.length){
  const before=[],after=[];let sameOrder=true;
  for(let i=0;i<a.length;i++){
   if(a[i].id!==b[i].id){sameOrder=false;break;}
   if(a[i]!==b[i]){before.push([i,a[i]]);after.push([i,b[i]]);}
  }
  if(sameOrder)return before.length?[{kind:'positions',edits:before},{kind:'positions',edits:after}]:null;
 }
 // Identity-equal prefix/suffix avoid retaining the unchanged route tail.
 let start=0,end=0;
 while(start<Math.min(a.length,b.length)&&a[start]===b[start])start++;
 while(end<Math.min(a.length,b.length)-start&&a[a.length-1-end]===b[b.length-1-end])end++;
 const before=a.slice(start,a.length-end),after=b.slice(start,b.length-end);
 return [{kind:'splice',start,remove:after.map(v=>v.id),insert:before},{kind:'splice',start,remove:before.map(v=>v.id),insert:after}];
}
function routePair(a,b){
 const backward={id:a.id,fields:{},unset:[],collections:{}},forward={id:b.id,fields:{},unset:[],collections:{}};
 for(const k of new Set([...Object.keys(a),...Object.keys(b)])){
  if(collections.includes(k)){
   // Absent and explicitly undefined are distinct in the original record.
   if(!Array.isArray(a[k])||!Array.isArray(b[k])){
    if(own(a,k)===own(b,k)&&a[k]===b[k])continue;
   }else{
    const pair=collectionPair(a[k],b[k]);if(pair){backward.collections[k]=pair[0];forward.collections[k]=pair[1];}continue;
   }
  }
  if(own(a,k)===own(b,k)&&a[k]===b[k])continue;
  if(own(a,k))backward.fields[k]=a[k];else backward.unset.push(k);
  if(own(b,k))forward.fields[k]=b[k];else forward.unset.push(k);
 }
 return {forward,backward};
}
function applyRuntimeRouteDelta(route,delta){
 if(!route||route.id!==delta.id)throw Error('Runtime history route identity mismatch');
 const next={...route,...delta.fields};for(const k of delta.unset)delete next[k];
 for(const [k,d] of Object.entries(delta.collections)){
  const rows=route[k];
  if(d.kind==='positions'){next[k]=replaceFixedRecords(rows,d.edits);continue;}
  if(d.kind!=='splice'||!Array.isArray(rows)||d.start<0||d.start+d.remove.length>rows.length||d.remove.some((id,i)=>rows[d.start+i]?.id!==id))throw Error('Runtime history splice mismatch');
  next[k]=rows.slice(0,d.start).concat(d.insert,rows.slice(d.start+d.remove.length));
 }
 return next;
}
export function encodeRuntimeHistoryRecord(record){
 if(record.storageEncoding)return record;
 const compact=encodeRecoveryRecord(record),rows=compact.patch?.model?.routes;
 if(!rows?.length)return compact;
 let changed=false;
 const routes=rows.map(c=>{
  if(c.local||!c.before?.v||!c.after?.v)return c;
  changed=true;
  return {id:c.id,before:{i:c.before.i},after:{i:c.after.i},runtime:routePair(c.before.v,c.after.v)};
 });
 return changed?{...compact,storageEncoding:'route-runtime-v1',patch:{...compact.patch,model:{...compact.patch.model,routes}}}:compact;
}
export function compactRuntimeHistory(history){
 if(!history)return history;
 let changed=false;const next={...history};
 for(const k of ['undoStack','redoStack']){
  const rows=history[k]||[],encoded=rows.map(encodeRuntimeHistoryRecord);
  if(encoded.some((v,i)=>v!==rows[i])){next[k]=encoded;changed=true;}
 }
 return changed?next:history;
}
export function replayRuntimeHistory(state,record,side){
 if(record.storageEncoding==='route-local-v1')return applyHistoryDelta(state,expandRecoveryRecord(record,state.model,side).patch,side);
 if(record.storageEncoding!=='route-runtime-v1')return applyHistoryDelta(state,record.patch,side);
 const rows=state.model.routes||[],positions=recordPositions(rows);
 const changes=record.patch.model.routes.map(c=>{
  if(!c.runtime&&!c.local)return c;
  if(c.local){
   const entry={...record,storageEncoding:'route-local-v1',patch:{...record.patch,model:{routes:[c]}}};
   return expandRecoveryRecord(entry,state.model,side).patch.model.routes[0];
  }
  const route=rows[positions.get(c.id)],other=applyRuntimeRouteDelta(route,side==='before'?c.runtime.backward:c.runtime.forward);
  return {id:c.id,before:{i:c.before.i,v:side==='before'?other:route},after:{i:c.after.i,v:side==='before'?route:other}};
 });
 return applyHistoryDelta(state,{...record.patch,model:{...record.patch.model,routes:changes}},side);
}

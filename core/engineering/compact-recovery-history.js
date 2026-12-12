import {routeAppendChange} from './route-append-change.js';
import {localRouteChange,routeDependencies} from './route-dependencies.js';
import {routeRecordDelta,applyRouteRecordDelta} from './route-record-delta.js';
import {applyHistoryDelta} from '../../editor/route-history-delta.js';
import {recordPositions} from '../../editor/fixed-collection-change.js';
// Storage-only representation. The public project/undo format is unchanged.
export function encodeRecoveryRecord(record){
 if(record.storageEncoding)return record;
 const routes=record.patch?.model?.routes;if(!routes?.length)return record;
 let compact=false;
 const encoded=routes.map(c=>{
  const before=c.before?.v,after=c.after?.v;if(!before||!after)return c;
  const local=localRouteChange(before,after),append=local?null:routeAppendChange(before,after);
  if(append){const forward=routeRecordDelta(before,after),records=Object.fromEntries(Object.entries(forward.records).map(([k,d])=>[k,{upserts:[],removed:d.append}]));compact=true;return {id:c.id,before:{i:c.before.i},after:{i:c.after.i},local:{forward,backward:{id:before.id,fields:{},unset:[],records,truncateOnly:true}}};}
  if(!local)return c;
  const forward=routeRecordDelta(before,after),index=routeDependencies(before),records={};
  for(const [k,d] of Object.entries(forward.records)){
   const positions=k==='nodes'?index.nodes:k==='segments'?index.segments:index.attachments;
   records[k]={upserts:d.upserts.map(v=>before[k][positions.get(v.id)]),removed:[]};
  }
  compact=true;return {id:c.id,before:{i:c.before.i},after:{i:c.after.i},local:{forward,backward:{id:before.id,fields:{},unset:[],records,fixedTopology:true}}};
 });
 return compact?{...record,storageEncoding:'route-local-v1',patch:{...record.patch,model:{...record.patch.model,routes:encoded}}}:record;
}
// Expand only the selected record for replay, or all records on explicit
// public legacy-format recovery. No historical route graph is kept by the worker.
export function expandRecoveryRecord(record,model,side){
 if(record.storageEncoding!=='route-local-v1')return record;
 const rows=model.routes||[],positions=recordPositions(rows);
 const routes=record.patch.model.routes.map(c=>{
  if(!c.local)return c;
  const route=rows[positions.get(c.id)];if(!route)throw Error('Missing route version for recovery history');
  const other=applyRouteRecordDelta(route,side==='before'?c.local.backward:c.local.forward);
  return {id:c.id,before:{i:c.before.i,v:side==='before'?other:route},after:{i:c.after.i,v:side==='before'?route:other}};
 });
 const {storageEncoding,...rest}=record;
 return {...rest,patch:{...record.patch,model:{...record.patch.model,routes}}};
}
export function decodeRecoveryStack(stack,model,side){
 // Already expanded entries before the oldest compact record need no replay.
 const oldest=stack.findIndex(r=>r.storageEncoding==='route-local-v1');if(oldest<0)return stack.slice();
 let state={model,selection:null};const output=stack.slice();
 for(let i=stack.length-1;i>=oldest;i--){
  const decoded=expandRecoveryRecord(stack[i],state.model,side);
  output[i]=decoded;if(i>oldest)state=applyHistoryDelta(state,decoded.patch,side);
 }
 return output;
}

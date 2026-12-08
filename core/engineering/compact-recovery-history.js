import {routeAppendChange} from './route-append-change.js';
import {localRouteChange,routeDependencies} from './route-dependencies.js';
import {routeRecordDelta,applyRouteRecordDelta} from './route-record-delta.js';
import {applyHistoryDelta} from '../../editor/route-history-delta.js';
// Storage-only representation. The public project/undo format is unchanged.
export function encodeRecoveryRecord(record){
 const routes=record.patch?.model?.routes;if(!routes?.length)return record;
 let compact=false;
 const encoded=routes.map(c=>{
  const before=c.before?.v,after=c.after?.v;if(!before||!after)return c;
  const append=routeAppendChange(before,after);
  if(append){const forward=routeRecordDelta(before,after),records=Object.fromEntries(Object.entries(forward.records).map(([k,d])=>[k,{upserts:[],removed:d.append}]));compact=true;return {id:c.id,before:{i:c.before.i},after:{i:c.after.i},local:{forward,backward:{id:before.id,fields:{},unset:[],records,truncateOnly:true}}};}
  if(!localRouteChange(before,after))return c;
  const forward=routeRecordDelta(before,after),index=routeDependencies(before),records={};
  for(const [k,d] of Object.entries(forward.records)){
   const positions=k==='nodes'?index.nodes:k==='segments'?index.segments:index.attachments;
   records[k]={upserts:d.upserts.map(v=>before[k][positions.get(v.id)]),removed:[]};
  }
  compact=true;return {id:c.id,before:{i:c.before.i},after:{i:c.after.i},local:{forward,backward:{id:before.id,fields:{},unset:[],records,fixedTopology:true}}};
 });
 return compact?{...record,storageEncoding:'route-local-v1',patch:{...record.patch,model:{...record.patch.model,routes:encoded}}}:record;
}
export function decodeRecoveryStack(stack,model,side){
 let state={model,selection:null};const output=stack.slice();
 for(let i=stack.length-1;i>=0;i--){
  const r=stack[i];let decoded=r;
  if(r.storageEncoding==='route-local-v1'){
   const current=new Map((state.model.routes||[]).map(v=>[v.id,v]));
   const routes=r.patch.model.routes.map(c=>{
    if(!c.local)return c;
    const route=current.get(c.id);if(!route)throw Error('Missing route version for recovery history');
    const other=applyRouteRecordDelta(route,side==='before'?c.local.backward:c.local.forward);
    return {id:c.id,before:{i:c.before.i,v:side==='before'?other:route},after:{i:c.after.i,v:side==='before'?route:other}};
   });
   const {storageEncoding,...rest}=r;decoded={...rest,patch:{...r.patch,model:{...r.patch.model,routes}}};
  }
  output[i]=decoded;state=applyHistoryDelta(state,decoded.patch,side);
 }
 return output;
}

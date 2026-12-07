import {encodeRecoveryRecord,decodeRecoveryStack} from '../../core/engineering/compact-recovery-history.js';
const groups=['routes','components','guides','connections','specifications'];
const routeGroups=['nodes','segments','engineering'];
export function authorityRecordCount(state){
 return (state.model.routes||[]).reduce((n,r)=>n+1+routeGroups.reduce((m,k)=>m+(r[k]?.length||0),0),0)+groups.slice(1).reduce((n,k)=>n+(state.model[k]?.length||0),0);
}
// Chunked initial ownership transfer. Route arrays are split even when a single
// route contains hundreds of thousands of records. No large reference bytes
// or diagnostics are transferred. History records are encoded separately.
export function* authorityHydrationPackets(state,limit=2048){
 const model=state.model,history=state.history;
 const header=Object.fromEntries(Object.entries(model).filter(([k])=>!groups.includes(k)&&k!=='reference'));
 const present=groups.filter(k=>Array.isArray(model[k]));
 yield {kind:'begin',model:header,present,selection:state.selection,history:{contractVersion:history.contractVersion,currentTransaction:null}};
 for(const route of model.routes||[]){
  const fields=Object.fromEntries(Object.entries(route).filter(([k])=>!routeGroups.includes(k)));
  yield {kind:'route',fields,present:routeGroups.filter(k=>Array.isArray(route[k]))};
  for(const key of routeGroups){const rows=route[key]||[];for(let i=0;i<rows.length;i+=limit)yield {kind:'routeRecords',id:route.id,key,records:rows.slice(i,i+limit)};}
 }
 for(const key of groups.slice(1)){const rows=model[key]||[];for(let i=0;i<rows.length;i+=limit)yield {kind:'records',key,records:rows.slice(i,i+limit)};}
 for(const key of ['undoStack','redoStack'])for(const record of history[key]||[])yield {kind:'history',key,record:encodeRecoveryRecord(record)};
 yield {kind:'finish'};
}
export class AuthorityHydration{
 constructor(){this.state=null;this.routes=new Map();this.finished=false;}
 accept(packet){
  if(this.finished)throw Error('Authority hydration already complete');
  if(packet.kind==='begin'){
   if(this.state)throw Error('Duplicate authority hydration');
   const model={...packet.model};for(const key of packet.present)model[key]=[];
   this.state={model,selection:packet.selection,diagnostics:{metrics:{},deferMetrics:true,traces:[]},history:{...packet.history,undoStack:[],redoStack:[]}};return null;
  }
  if(!this.state)throw Error('Missing hydration header');
  const {model,history}=this.state;
  if(packet.kind==='route'){
   const route={...packet.fields};if(this.routes.has(route.id))throw Error('Duplicate hydrated route');
   for(const key of packet.present)route[key]=[];
   this.routes.set(route.id,route);model.routes.push(route);
  }else if(packet.kind==='routeRecords'){
   const route=this.routes.get(packet.id);if(!route||!routeGroups.includes(packet.key)||!Array.isArray(route[packet.key]))throw Error('Invalid route hydration packet');
   for(const row of packet.records)route[packet.key].push(row);
  }else if(packet.kind==='records'){
   if(!groups.slice(1).includes(packet.key)||!Array.isArray(model[packet.key]))throw Error('Invalid model hydration packet');
   for(const row of packet.records)model[packet.key].push(row);
  }else if(packet.kind==='history'){
   if(!['undoStack','redoStack'].includes(packet.key))throw Error('Invalid history hydration packet');
   history[packet.key].push(packet.record);
  }else if(packet.kind==='finish'){
   if(history.undoStack.some(r=>r.storageEncoding))history.undoStack=decodeRecoveryStack(history.undoStack,model,'before');
   if(history.redoStack.some(r=>r.storageEncoding))history.redoStack=decodeRecoveryStack(history.redoStack,model,'after');
   this.finished=true;return this.state;
  }else throw Error('Unknown hydration packet');
  return null;
 }
}

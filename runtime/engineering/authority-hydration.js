import {sourceOnlyModelField} from './source-only-model-fields.js';
import {encodeRecoveryRecord,decodeRecoveryStack} from '../../core/engineering/compact-recovery-history.js';
import {estimateTransportBytes,transportArrayChunks} from './authority-transport-budget.js';
import {historyTransportPackets,AuthorityFragmentReceiver} from './authority-fragments.js';
const groups=['routes','components','guides','connections','specifications'];
const routeGroups=['nodes','segments','engineering'];
export function authorityRecordCount(state){
 return (state.model.routes||[]).reduce((n,r)=>n+1+routeGroups.reduce((m,k)=>m+(r[k]?.length||0),0),0)+groups.slice(1).reduce((n,k)=>n+(state.model[k]?.length||0),0);
}
// Chunked initial ownership transfer. Route arrays are split even when a single
// route contains hundreds of thousands of records. No large reference bytes
// or diagnostics are transferred. History records are encoded separately.
export function* authorityHydrationPackets(state,limit=2048,maxBytes=Infinity){
 const model=state.model,history=state.history;
 const header=Object.fromEntries(Object.entries(model).filter(([k])=>!groups.includes(k)&&!sourceOnlyModelField(k)));
 const present=groups.filter(k=>Array.isArray(model[k]));
 yield {kind:'begin',model:header,present,selection:state.selection,history:{contractVersion:history.contractVersion,currentTransaction:null}};
 for(const route of model.routes||[]){
  const fields=Object.fromEntries(Object.entries(route).filter(([k])=>!routeGroups.includes(k)));
  yield {kind:'route',fields,present:routeGroups.filter(k=>Array.isArray(route[k]))};
  for(const key of routeGroups){const rows=route[key]||[];for(const {records} of transportArrayChunks(rows,limit,maxBytes))yield {kind:'routeRecords',id:route.id,key,records};}
 }
 for(const key of groups.slice(1)){const rows=model[key]||[];for(const {records} of transportArrayChunks(rows,limit,maxBytes))yield {kind:'records',key,records};}
 for(const key of ['undoStack','redoStack'])for(const record of history[key]||[])yield* historyTransportPackets(key,encodeRecoveryRecord(record),limit,maxBytes);
 yield {kind:'finish'};
}
export class AuthorityHydration{
 constructor({retainCompact=false}={}){this.state=null;this.routes=new Map();this.finished=false;this.retainCompact=retainCompact;this.historyFragment=null;}
 accept(packet){
  if(this.finished)throw Error('Authority hydration already complete');
  if(packet.kind==='begin'){
   if(this.state)throw Error('Duplicate authority hydration');
   const model={...packet.model};for(const key of packet.present)model[key]=[];
   this.state={model,selection:packet.selection,diagnostics:{metrics:{},deferMetrics:true,traces:[]},history:{...packet.history,undoStack:[],redoStack:[]}};return null;
  }
  if(!this.state)throw Error('Missing hydration header');
  const {model,history}=this.state;
  if(this.historyFragment&&!['historyPart','historyEnd'].includes(packet.kind))throw Error('Incomplete authority history fragment');
  if(packet.kind==='historyStart'){
   if(!['undoStack','redoStack'].includes(packet.key))throw Error('Invalid history hydration packet');
   this.historyFragment={key:packet.key,receiver:new AuthorityFragmentReceiver(packet.record,packet.arrays)};
  }else if(packet.kind==='historyPart'){
   if(!this.historyFragment)throw Error('Missing history fragment header');this.historyFragment.receiver.accept(packet);
  }else if(packet.kind==='historyEnd'){
   if(!this.historyFragment)throw Error('Missing history fragment header');history[this.historyFragment.key].push(this.historyFragment.receiver.finish());this.historyFragment=null;
  }else if(packet.kind==='route'){
   const route={...packet.fields};if(this.routes.has(route.id))throw Error('Duplicate hydrated route');
   for(const key of packet.present)route[key]=[];
   this.routes.set(route.id,route);model.routes.push(route);
  }else if(packet.kind==='routeRecords'){
   const route=this.routes.get(packet.id);if(!route||!routeGroups.includes(packet.key)||!Array.isArray(route[packet.key]))throw Error('Invalid route hydration packet');
   for(const row of packet.records)route[packet.key].push(row);
  }else if(packet.kind==='packedNodes'){
   const route=this.routes.get(packet.id),{ids,xyz}=packet;
   if(!route||!Array.isArray(route.nodes)||!Array.isArray(ids)||!(xyz instanceof Float64Array)||xyz.length!==ids.length*3)throw Error('Invalid packed node hydration packet');
   for(let i=0;i<ids.length;i++)route.nodes.push({id:ids[i],x:xyz[i*3],y:xyz[i*3+1],z:xyz[i*3+2]});
  }else if(packet.kind==='packedSegments'){
   const route=this.routes.get(packet.id),{columns}=packet,keys=packet.orientation?['id','from','to','kind','orientation']:['id','from','to','kind'];
   if(!route||!Array.isArray(route.segments)||!Array.isArray(columns)||columns.length!==keys.length||!columns.every(c=>Array.isArray(c)&&c.length===columns[0].length))throw Error('Invalid packed segment hydration packet');
   for(let i=0;i<columns[0].length;i++){const row={id:columns[0][i],from:columns[1][i],to:columns[2][i],kind:columns[3][i]};if(packet.orientation)row.orientation=columns[4][i];route.segments.push(row);}
  }else if(packet.kind==='records'){
   if(!groups.slice(1).includes(packet.key)||!Array.isArray(model[packet.key]))throw Error('Invalid model hydration packet');
   for(const row of packet.records)model[packet.key].push(row);
  }else if(packet.kind==='history'){
   if(!['undoStack','redoStack'].includes(packet.key))throw Error('Invalid history hydration packet');
   history[packet.key].push(packet.record);
  }else if(packet.kind==='finish'){
   if(!this.retainCompact&&history.undoStack.some(r=>r.storageEncoding))history.undoStack=decodeRecoveryStack(history.undoStack,model,'before');
   if(!this.retainCompact&&history.redoStack.some(r=>r.storageEncoding))history.redoStack=decodeRecoveryStack(history.redoStack,model,'after');
   this.finished=true;return this.state;
  }else throw Error('Unknown hydration packet');
  return null;
 }
}

// Group adjacent small packets into one bounded transport message. Retain
// logical chunk boundaries and acknowledgments, avoiding one task per route
// header and per collection of a short route.
export function* authorityHydrationBatches(state,limit=2048,maxBytes=Infinity){
 let batch=[],count=0,bytes=0;
 for(const p of authorityHydrationPackets(state,limit,maxBytes)){
  // Large/non-local historical entries are sent separately.
  if(p.kind.startsWith('history')||p.kind==='begin'||p.kind==='finish'){
   if(batch.length)yield batch;batch=[];count=0;bytes=0;yield [p];continue;
  }
  const size=p.records?.length||1;
  const estimate=Number.isFinite(maxBytes)?estimateTransportBytes(p):0;
  if(batch.length&&(count+size>limit||batch.length>=64||bytes+estimate>maxBytes)){yield batch;batch=[];count=0;bytes=0;}
  batch.push(p);count+=size;bytes+=estimate;
 }
 if(batch.length)yield batch;
}

/** Encode only losslessly representable node records. Unknown source fields,
 * non-finite values and extended records retain the normal clone path. Buffers
 * are derived transport data, never the UI's authoritative coordinates. */
export function packAuthorityHydrationBatch(batch){
 const transfer=[];let packedNodes=0,packedSegments=0,bytes=0;
 const packets=batch.map(packet=>{
  if(packet.kind==='routeRecords'&&packet.key==='segments'&&packet.records.length){
   const rows=packet.records,orientation=Object.hasOwn(rows[0],'orientation'),keys=orientation?['id','from','to','kind','orientation']:['id','from','to','kind'];
   // Plain homogeneous segment records can share a columnar envelope.
   // Never discard optional fields, explicit undefined or source extensions.
   if(rows.every(row=>row&&Object.keys(row).length===keys.length&&keys.every(k=>Object.hasOwn(row,k)&&typeof row[k]==='string'))){
    const columns=keys.map(k=>rows.map(row=>row[k]));packedSegments+=rows.length;return {kind:'packedSegments',id:packet.id,orientation,columns};
   }
  }
  const rows=packet.kind==='routeRecords'&&packet.key==='nodes'?packet.records:null;
  if(!rows?.length||!rows.every(n=>n&&Object.keys(n).length===4&&['id','x','y','z'].every(key=>Object.hasOwn(n,key))&&typeof n.id==='string'&&Number.isFinite(n.x)&&Number.isFinite(n.y)&&Number.isFinite(n.z)))return packet;
  const ids=new Array(rows.length),xyz=new Float64Array(rows.length*3);
  for(let i=0;i<rows.length;i++){const n=rows[i];ids[i]=n.id;xyz[i*3]=n.x;xyz[i*3+1]=n.y;xyz[i*3+2]=n.z;}
  transfer.push(xyz.buffer);packedNodes+=rows.length;bytes+=xyz.byteLength;
  return {kind:'packedNodes',id:packet.id,ids,xyz};
 });
 return {packets,transfer,packedNodes,packedSegments,bytes};
}

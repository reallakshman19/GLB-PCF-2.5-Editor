import {makeHistoryDelta} from './route-history-delta.js';
import {routeRecordDelta,applyRouteRecordDelta} from '../core/engineering/route-record-delta.js';
// Worker publication envelope contains only changed records and order positions.
// Unchanged compatibility arrays retain identity in the UI replica.
export function publishedModelDelta(before,after){
 const h=makeHistoryDelta(before,after),collections={};
 for(const [key,changes] of Object.entries(h.model)){
  collections[key]=changes.map(c=>({id:c.id,position:c.after?.i??null,...(c.after?(c.before&&c.before.v===c.after.v?{reuse:true}:key==='routes'&&c.before?{delta:routeRecordDelta(c.before.v,c.after.v)}:{value:c.after.v}):{})}));
 }
 const fields={},unset=[];
 for(const key of Object.keys(h.values)){if(Object.hasOwn(after.model,key))fields[key]=after.model[key];else unset.push(key);}
 return {collections,fields,unset,selection:after.selection,diagnostics:{networkWarnings:after.diagnostics?.networkWarnings,legacyFittingRecovery:after.diagnostics?.legacyFittingRecovery,metrics:{lastRouteId:after.diagnostics?.metrics?.lastRouteId,lastCommandType:after.diagnostics?.metrics?.lastCommandType}}};
}
export function applyPublishedModelDelta(state,receipt){
 const model={...state.model,...receipt.fields};
 for(const key of receipt.unset)delete model[key];
 for(const [key,changes] of Object.entries(receipt.collections)){
  const previous=model[key]||[];
  if(changes.every(c=>Number.isInteger(c.position)&&previous[c.position]?.id===c.id)){
   const next=previous.slice();for(const c of changes){const value=c.reuse?previous[c.position]:c.delta?applyRouteRecordDelta(previous[c.position],c.delta):c.value;if(!value||value.id!==c.id)throw Error('Invalid authority publication record');next[c.position]=value;}model[key]=next;continue;
  }
  const ids=new Set(changes.map(c=>c.id)),old=new Map(previous.filter(v=>ids.has(v.id)).map(v=>[v.id,v]));
  const next=previous.filter(v=>!ids.has(v.id));
  for(const c of changes.filter(v=>v.position!==null).sort((a,b)=>a.position-b.position)){
   const value=c.reuse?old.get(c.id):c.delta?applyRouteRecordDelta(old.get(c.id),c.delta):c.value;
   if(!value||value.id!==c.id)throw Error('Invalid authority publication record');
   next.splice(Math.min(c.position,next.length),0,value);
  }
  model[key]=next;
 }
 return {model,selection:receipt.selection,diagnostics:{...state.diagnostics,...receipt.diagnostics,metrics:{...state.diagnostics?.metrics,...receipt.diagnostics?.metrics}}};
}

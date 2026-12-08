import {makeHistoryDelta} from './route-history-delta.js';
import {routeRecordDelta,applyRouteRecordDelta} from '../core/engineering/route-record-delta.js';
const sameExcept=(a,b,key)=>Object.keys(a).every(k=>k===key||Object.hasOwn(b,k)&&a[k]===b[k])&&Object.keys(b).every(k=>k===key||Object.hasOwn(a,k));
function originDelta(a,b){return a?.type==='DERIVED-SOLID'&&b?.type===a.type&&a.geometry?.solidMesh&&sameExcept(a,b,'geometry')&&sameExcept(a.geometry,b.geometry,'origin')?{origin:b.geometry.origin}:null;}
function valueFor(previous,c){if(c.reuse)return previous;if(c.delta)return applyRouteRecordDelta(previous,c.delta);if(c.derivedOrigin){if(previous?.type!=='DERIVED-SOLID')throw Error('Missing derived solid publication base');return {...previous,geometry:{...previous.geometry,origin:c.derivedOrigin.origin}};}return c.value;}
// Worker publication envelope contains only changed records and order positions.
// Unchanged compatibility arrays retain identity in the UI replica.
export function publishedModelDelta(before,after){
 const h=makeHistoryDelta(before,after),collections={};
 for(const [key,changes] of Object.entries(h.model)){
  collections[key]=changes.map(c=>{const origin=key==='components'&&c.before&&c.after?originDelta(c.before.v,c.after.v):null;return {id:c.id,position:c.after?.i??null,...(c.after?(c.before&&c.before.v===c.after.v?{reuse:true}:key==='routes'&&c.before?{delta:routeRecordDelta(c.before.v,c.after.v)}:origin?{derivedOrigin:origin}:{value:c.after.v}):{})};});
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
   const next=previous.slice();for(const c of changes){const value=valueFor(previous[c.position],c);if(!value||value.id!==c.id)throw Error('Invalid authority publication record');next[c.position]=value;}model[key]=next;continue;
  }
  const ids=new Set(changes.map(c=>c.id)),old=new Map(previous.filter(v=>ids.has(v.id)).map(v=>[v.id,v]));
  const next=previous.filter(v=>!ids.has(v.id));
  for(const c of changes.filter(v=>v.position!==null).sort((a,b)=>a.position-b.position)){
   const value=valueFor(old.get(c.id),c);
   if(!value||value.id!==c.id)throw Error('Invalid authority publication record');
   next.splice(Math.min(c.position,next.length),0,value);
  }
  model[key]=next;
 }
 return {model,selection:receipt.selection,diagnostics:{...state.diagnostics,...receipt.diagnostics,metrics:{...state.diagnostics?.metrics,...receipt.diagnostics?.metrics}}};
}

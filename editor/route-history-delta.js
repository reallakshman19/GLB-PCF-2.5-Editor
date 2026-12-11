// Deltas retain references to changed immutable records only, not the complete
// collection in every history entry. Positions preserve route order on undo.
import {fixedCollectionChange,replaceFixedRecords} from './fixed-collection-change.js';
const collections=['routes','components','guides'];
function collectionDelta(before=[],after=[]){
  const positions=fixedCollectionChange(before,after);
  if(positions)return positions.map(i=>({id:before[i].id,before:{v:before[i],i},after:{v:after[i],i}}));
  // Fixed-order edits are the dominant path. Avoid two complete hash maps
  // when only immutable record versions changed.
  if(before.length===after.length){const changes=[];let ordered=true;for(let i=0;i<before.length;i++){const a=before[i],b=after[i];if(a.id!==b.id){ordered=false;break;}if(a!==b)changes.push({id:a.id,before:{v:a,i},after:{v:b,i}});}if(ordered)return changes;}
  const prev=new Map(before.map((v,i)=>[v.id,{v,i}])),next=new Map(after.map((v,i)=>[v.id,{v,i}]));
  // Insert/delete shifts are not a reorder. The unchanged common records
  // keep their relative order and need no history entry or worker receipt.
  // For a true reorder, keep the legacy exact-position representation.
  let orderPreserved=true,last=-1;
  for(const id of prev.keys()){const b=next.get(id);if(!b)continue;if(b.i<last){orderPreserved=false;break;}last=b.i;}
  const changes=[];
  for(const [id,a] of prev){const b=next.get(id);if(!b||a.v!==b.v||!orderPreserved&&a.i!==b.i)changes.push({id,before:a,after:b||null});}
  for(const [id,b] of next)if(!prev.has(id))changes.push({id,before:null,after:b});
  return changes;
}
export function makeHistoryDelta(before,after){
  const model={};
  for(const key of collections){
    if(before.model?.[key]!==after.model?.[key]){const changes=collectionDelta(before.model?.[key],after.model?.[key]);if(changes.length)model[key]=changes;}
  }
  const values={};
  for(const k of new Set([...Object.keys(before.model||{}),...Object.keys(after.model||{})])){
    if(!collections.includes(k)&&before.model?.[k]!==after.model?.[k])values[k]={before:before.model?.[k],after:after.model?.[k]};
  }
  return {model,values,selection:{before:before.selection,after:after.selection}};
}
function applyCollection(values,changes,side){
  if(!changes.length)return values||[];
  if(values&&changes.every(c=>c.before&&c.after&&c.before.i===c.after.i&&values[c[side].i]?.id===c.id&&c[side].v?.id===c.id)){
    return replaceFixedRecords(values,changes.map(c=>[c[side].i,c[side].v]));
  }
  const ids=new Set(changes.map(c=>c.id)),result=(values||[]).filter(v=>!ids.has(v.id));
  const insert=changes.map(c=>c[side]).filter(Boolean).sort((a,b)=>a.i-b.i);
  for(const item of insert)result.splice(Math.min(item.i,result.length),0,item.v);
  return result;
}
export function applyHistoryDelta(state,delta,side){
  const model={...state.model};
  for(const [key,changes] of Object.entries(delta.model))model[key]=applyCollection(model[key],changes,side);
  for(const [key,v] of Object.entries(delta.values)){if(v[side]===undefined)delete model[key];else model[key]=v[side];}
  return {...state,model,selection:delta.selection[side]};
}

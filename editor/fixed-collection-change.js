// Fixed-position immutable edits carry their exact predecessor and changed
// positions. Only this constructor creates hints, so arbitrary collection
// replacements and reordered imports always take the general reconciliation path.
const hints=new WeakMap();
export function replaceFixedRecords(before,replacements){
 if(!replacements.length)return before;
 const after=before.slice(),positions=new Set();
 for(const [i,value] of replacements){
  if(!Number.isSafeInteger(i)||i<0||i>=before.length||!value||before[i]?.id!==value.id||positions.has(i))throw Error('Invalid fixed collection replacement');
  positions.add(i);after[i]=value;
 }
 const changed=[...positions].filter(i=>before[i]!==after[i]);
 if(!changed.length)return before;
 if(typeof WeakRef==='function')hints.set(after,{before:new WeakRef(before),positions:Object.freeze(changed)});
 return after;
}
export function fixedCollectionChange(before,after){
 if(!before||!after||before===after)return null;
 const hint=hints.get(after);
 return hint?.before.deref()===before?hint.positions:null;
}

// One immutable position index shared by mutation and derived readers.
const positionsByRows=new WeakMap();
export function fixedCollectionPredecessor(after){return hints.get(after)?.before.deref()||null;}
export function recordPositions(rows){
 let index=positionsByRows.get(rows);if(index)return index;
 const before=fixedCollectionPredecessor(rows);
 index=before&&positionsByRows.get(before);
 if(!index){index=new Map();for(let i=0;i<rows.length;i++)index.set(rows[i].id,i);}
 positionsByRows.set(rows,index);return index;
}
export function recordPosition(rows,id){return recordPositions(rows).get(id)??-1;}
export function recordsByIds(rows,ids){
 const index=recordPositions(rows),positions=new Set();
 for(const id of ids){const i=index.get(id);if(i!==undefined)positions.add(i);}
 return [...positions].sort((a,b)=>a-b).map(i=>rows[i]);
}
export function replaceRecordsById(rows,records){
 const index=recordPositions(rows);
 return replaceFixedRecords(rows,records.filter(value=>index.has(value.id)).map(value=>[index.get(value.id),value]));
}

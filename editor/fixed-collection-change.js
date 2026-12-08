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

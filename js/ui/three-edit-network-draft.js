// Preserve the exact command intent across preview and apply. No second model.
export function prepareNetworkDraft(command,makeId){
 const intent=structuredClone(command);
 if(intent.type==='copyNetwork'&&!intent.copyId)intent.copyId=makeId();
 return intent;
}
export function readNetworkDelta(values){
 if(values.length!==3||values.some(v=>typeof v==='string'&&!v.trim()||v==null||!Number.isFinite(Number(v))))throw Error('Enter explicit finite X, Y and Z displacement values');
 return Object.fromEntries(['dx','dy','dz'].map((k,i)=>[k,Number(values[i])]));
}
export function draftRevisionCurrent(base,current,attached,active){
 return Boolean(attached&&active&&base===current);
}

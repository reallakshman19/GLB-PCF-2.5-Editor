// A planar reconstruction must not consume incompatible native CAD records.
// Canonicalize JSON property order without discarding authored style values.
function stable(v){
 if(Array.isArray(v))return v.map(stable);
 if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));
 return v;
}
export function planarPartitionKey(e,z){
 return JSON.stringify([e.layerId??'0',e.space??'model',e.layoutId??null,e.ownerHandle??null,z,stable(e.style??null)]);
}
export function partitionPlanarLines(lines){
 const groups=new Map(),retained=[];
 for(const e of lines){
  const a=e.geometry?.start,b=e.geometry?.end,z=a?.z??0,w=b?.z??0;
  if(!a||!b||![a.x,a.y,z,b.x,b.y,w].every(Number.isFinite)||z!==w){retained.push(e.id);continue;}
  const key=planarPartitionKey(e,z);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(e);
 }
 return {groups:[...groups.values()],retained};
}

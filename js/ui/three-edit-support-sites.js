// Group coincident source positions, not physical restraints or inferred supports.
// Exact coordinates only: no snap, rounding, or mutation of source geometry.
export function indexCoincidentSupports(components){
 const sites=new Map(),byId=new Map(),unresolved=[];
 for(const c of components){
  if(c.type!=='SUPPORT')continue;
  const p=c.geometry?.origin;
  if(!p||!['x','y','z'].every(k=>Number.isFinite(p[k]))){unresolved.push(c.id);continue;}
  const key=JSON.stringify([p.x,p.y,p.z]);let site=sites.get(key);
  if(!site){site={point:{x:p.x,y:p.y,z:p.z},ids:[]};sites.set(key,site);}
  site.ids.push(c.id);byId.set(c.id,site);
 }
 const copy=s=>({point:{...s.point},ids:[...s.ids]});
 return {at:id=>byId.has(id)?copy(byId.get(id)):null,summary:()=>({sites:[...sites.values()].map(copy),unresolved:[...unresolved],occurrences:byId.size+unresolved.length})};
}
export function augmentCoincidentOwners(owners,index,accept){
 const ids=new Set(owners);
 for(const id of owners)for(const other of index.at(id)?.ids||[])if(accept(other))ids.add(other);
 return [...ids];
}

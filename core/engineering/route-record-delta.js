const collections=['nodes','segments','engineering'];
const same=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
export function routeRecordDelta(before,after){
 if(!before||before.id!==after.id)throw Error('Route delta identity mismatch');
 const fields={},unset=[],records={};
 for(const k of Object.keys(before))if(!collections.includes(k)&&!Object.hasOwn(after,k))unset.push(k);
 for(const [k,v] of Object.entries(after))if(!collections.includes(k)&&!same(before[k],v))fields[k]=v;
 for(const k of collections){
  const a=before[k],b=after[k];
  if(a===undefined&&b===undefined)continue;
  if(b===undefined){records[k]={unset:true};continue;}
  const old=new Map((a||[]).map(v=>[v.id,v])),next=new Map(b.map(v=>[v.id,v]));
  const upserts=b.filter(v=>!same(old.get(v.id),v)),removed=[...old.keys()].filter(id=>!next.has(id));
  const previousOrder=(a||[]).map(v=>v.id),order=b.map(v=>v.id);
  const unchanged=previousOrder.length===order.length&&previousOrder.every((id,i)=>id===order[i]);
  const append=order.length>=previousOrder.length&&previousOrder.every((id,i)=>id===order[i]);
  if(upserts.length||removed.length||!unchanged||a===undefined)records[k]={upserts,removed,...(unchanged?{}:append?{append:order.slice(previousOrder.length)}:{order})};
 }
 return {id:after.id,fields,unset,records};
}
export function applyRouteRecordDelta(before,delta){
 if(!before||before.id!==delta.id)throw Error('Route delta identity mismatch');
 const route={...before,...delta.fields};
 for(const k of delta.unset)delete route[k];
 for(const [k,d] of Object.entries(delta.records)){
  if(!collections.includes(k))throw Error('Unknown route collection');
  if(d.unset){delete route[k];continue;}
  const source=before[k]||[],index=new Map(source.map(v=>[v.id,v]));
  for(const id of d.removed)index.delete(id);
  for(const v of d.upserts)index.set(v.id,v);
  const order=d.order||[...source.map(v=>v.id),...(d.append||[])];
  route[k]=order.map(id=>{const v=index.get(id);if(!v)throw Error('Route delta record missing');return v;});
  if(route[k].length!==index.size)throw Error('Route delta order mismatch');
 }
 return route;
}
// Bounded persistent worker working sets. Normalized records are represented
// by route collection IDs; the existing production handlers receive the
// compatibility route shape. No mutation becomes live on cache insertion.
export class RouteWorkingSetCache{
 constructor({maxRoutes=32,maxRecords=100000}={}){this.maxRoutes=maxRoutes;this.maxRecords=maxRecords;this.entries=new Map();this.count=0;}
 remove(id){const e=this.entries.get(id);if(e){this.entries.delete(id);this.count-=e.count;}}
 get(id,token){const e=this.entries.get(id);if(!e||e.token!==token)return null;this.entries.delete(id);this.entries.set(id,e);return e.route;}
 put(route,token){
  this.remove(route.id);
  const count=collections.reduce((n,k)=>n+(route[k]?.length||0),1);
  if(count>this.maxRecords)return null;
  this.entries.set(route.id,{route,token,count});this.count+=count;
  while(this.entries.size>this.maxRoutes||this.count>this.maxRecords)this.remove(this.entries.keys().next().value);
  return token;
 }
}

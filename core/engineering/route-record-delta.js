import {routeAppendChange,appendRouteCollections} from './route-append-change.js';
import {localRouteChange,routeDependencies,recordLocalRouteChange} from './route-dependencies.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
const collections=['nodes','segments','engineering'];
const same=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
export function routeRecordDelta(before,after){
 if(!before||before.id!==after.id)throw Error('Route delta identity mismatch');
 const fields={},unset=[],records={};
 const local=localRouteChange(before,after),appended=local?null:routeAppendChange(before,after);
 if(appended){for(const [k,start] of [['nodes',appended.nodeStart],['segments',appended.segmentStart]]){const upserts=after[k].slice(start);if(upserts.length)records[k]={upserts,removed:[],append:upserts.map(v=>v.id)};}return {id:after.id,fields,unset,records,appendOnly:true};}
 if(local){const index=routeDependencies(after);for(const [k,ids,positions] of [['nodes',local.nodes,index.nodes],['segments',local.segments,index.segments],['engineering',local.attachments,index.attachments]]){const upserts=ids.map(id=>after[k]?.[positions.get(id)]).filter(v=>v&&v!==before[k]?.[positions.get(v.id)]);if(upserts.length)records[k]={upserts,removed:[]};}return {id:after.id,fields,unset,records,fixedTopology:true};}
 for(const k of Object.keys(before))if(!collections.includes(k)&&!Object.hasOwn(after,k))unset.push(k);
 for(const [k,v] of Object.entries(after))if(!collections.includes(k)&&!same(before[k],v))fields[k]=v;
 for(const k of collections){
  const a=before[k],b=after[k];
  if(a===b)continue;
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
 if(delta.truncateOnly&&Object.keys(delta.fields).length===0&&delta.unset.length===0){
  for(const [k,d] of Object.entries(delta.records)){const rows=before[k];if(!['nodes','segments'].includes(k)||!Array.isArray(rows)||d.upserts.length||d.order||d.append||d.unset||!d.removed.length||d.removed.length>rows.length||d.removed.some((id,i)=>rows[rows.length-d.removed.length+i].id!==id))throw Error('Invalid append history suffix');route[k]=rows.slice(0,rows.length-d.removed.length);}
  if(!routeAppendChange(route,before))throw Error('Invalid reverse append delta');return route;
 }
 if(delta.appendOnly&&Object.keys(delta.fields).length===0&&delta.unset.length===0){
  const index=routeDependencies(before),added={nodes:[],segments:[]};
  for(const [k,d] of Object.entries(delta.records)){const positions=k==='nodes'?index.nodes:k==='segments'?index.segments:null;if(!positions||d.removed.length||d.order||d.unset||d.append?.length!==d.upserts.length)throw Error('Invalid append delta');const seen=new Set();for(let i=0;i<d.upserts.length;i++){const v=d.upserts[i];if(!v||v.id!==d.append[i]||positions.has(v.id)||seen.has(v.id))throw Error('Invalid appended identity');seen.add(v.id);}added[k]=d.upserts;}
  if(!added.segments.length)throw Error('Invalid appended route');
  return appendRouteCollections(before,added.nodes,added.segments);
 }
 if(delta.fixedTopology&&Object.keys(delta.fields).length===0&&delta.unset.length===0){
  const index=routeDependencies(before),changed={nodes:[],segments:[],attachments:[]};
  for(const [k,d] of Object.entries(delta.records)){
   const positions=k==='nodes'?index.nodes:k==='segments'?index.segments:k==='engineering'?index.attachments:null;
   if(!positions||d.unset||d.order||d.append||d.removed.length)throw Error('Invalid fixed topology delta');
   const edits=[];
   for(const v of d.upserts){const i=positions.get(v.id),old=before[k][i];if(i===undefined||!old)throw Error('Unknown fixed topology record');if(k==='segments'&&(old.from!==v.from||old.to!==v.to)||k==='engineering'&&(JSON.stringify(old.ports)!==JSON.stringify(v.ports)||old.anchor?.segmentId!==v.anchor?.segmentId))throw Error('Fixed topology dependency changed');edits.push([i,v]);changed[k==='engineering'?'attachments':k].push(v.id);}
   route[k]=replaceFixedRecords(before[k],edits);
  }
  return recordLocalRouteChange(before,route,changed);
 }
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

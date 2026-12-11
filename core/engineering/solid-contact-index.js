import {overlapBounds} from './triangle-boundary-contact.js';
import {analyzeMeshContacts,contactEntityBounds} from './mesh-surface-contact.js';
// Persistent derived contact ownership. Exact array comparison, no hash-only
// identity. Revisioned worker snapshots reconcile only their changed records;
// legacy snapshots retain exact full comparison.
function equalArray(a,b){if(a===b)return true;if(!a||!b||a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;}
function pairKey(a,b){return JSON.stringify(a<b?[a,b]:[b,a]);}
function sameGeometry(a,b,cache){
 if(a===b)return true;if(!a||!b)return false;
 let prior=cache.get(a);if(!prior){prior=new WeakMap();cache.set(a,prior);}if(prior.has(b))return prior.get(b);
 const same=equalArray(a.positions,b.positions)&&equalArray(a.indices,b.indices)&&equalArray(a.bounds,b.bounds);prior.set(b,same);return same;
}
function sameOccurrence(old,e,geometries,cache){
 if(!old||old.source.type!==e.type||old.source.ownerId!==e.ownerId||old.source.routeId!==e.routeId||old.source.volumeEligible!==e.volumeEligible||old.source.geometryBasis!==e.geometryBasis||!equalArray(old.source.equipmentJointPeers||[],e.equipmentJointPeers||[])||!equalArray(old.source.portNodeKeys||[],e.portNodeKeys||[])||old.source.parts.length!==e.parts.length)return false;
 return e.parts.every((p,i)=>equalArray(p.matrix,old.source.parts[i].matrix)&&sameGeometry(geometries[p.geometry],old.geometryParts[i],cache));
}
function linkKeys(pairs){return new Set((pairs||[]).map(p=>pairKey(p[0],p[1])));}
export class SolidContactGrid{
 constructor(cellSize,maxCells=128){this.cellSize=cellSize;this.maxCells=maxCells;this.cells=new Map();this.records=new Map();this.overflow=new Set();}
 keys(bounds,padding=0){
  const lo=[0,1,2].map(k=>Math.floor((bounds[k]-padding)/this.cellSize)),hi=[0,1,2].map(k=>Math.floor((bounds[k+3]+padding)/this.cellSize));
  if(![...lo,...hi].every(Number.isSafeInteger)||hi.reduce((n,v,k)=>n*(v-lo[k]+1),1)>this.maxCells)return null;
  const keys=[];for(let x=lo[0];x<=hi[0];x++)for(let y=lo[1];y<=hi[1];y++)for(let z=lo[2];z<=hi[2];z++)keys.push(x+','+y+','+z);return keys;
 }
 remove(id){const r=this.records.get(id);if(!r)return;for(const k of r.keys||[]){const bucket=this.cells.get(k);bucket.delete(id);if(!bucket.size)this.cells.delete(k);}this.overflow.delete(id);this.records.delete(id);}
 upsert(id,bounds){this.remove(id);const keys=this.keys(bounds);this.records.set(id,{bounds,keys});if(!keys)this.overflow.add(id);else for(const k of keys){if(!this.cells.has(k))this.cells.set(k,new Set());this.cells.get(k).add(id);}}
 *query(bounds,tolerance){const keys=this.keys(bounds,tolerance),ids=keys?new Set(this.overflow):this.records.keys();if(keys)for(const k of keys)for(const id of this.cells.get(k)||[])ids.add(id);for(const id of ids)if(overlapBounds(bounds,this.records.get(id).bounds,tolerance))yield id;}
}
export class SolidContactIndex{
 constructor(cellSize){this.grid=new SolidContactGrid(cellSize);this.records=new Map();this.links=new Set();this.results=new Map();this.memberships=new Map();this.rows=new Map();this.counts={};this.stats={containmentUnchecked:0,volumeUnchecked:0,volumePairs:0};this.policy=null;this.complete=false;this.snapshotRevision=null;this.portMembers=new Map();this.scannedObjects=0;this.invalid=new Map();this.unresolved=new Map();}
 clearResults(){this.complete=false;this.results.clear();this.memberships.clear();this.rows.clear();this.counts={};this.stats={containmentUnchecked:0,volumeUnchecked:0,volumePairs:0};}
 removePair(key){const p=this.results.get(key);if(!p)return;for(const id of [p.a,p.b]){const m=this.memberships.get(id);m?.delete(key);if(!m?.size)this.memberships.delete(id);}if(p.row){this.rows.delete(key);if(--this.counts[p.row.code]===0)delete this.counts[p.row.code];}for(const k of Object.keys(this.stats))this.stats[k]-=p[k];this.results.delete(key);}
 invalidate(id){for(const key of this.memberships.get(id)||[])this.removePair(key);}
 addPair(p){const key=pairKey(p.a,p.b);this.removePair(key);this.results.set(key,p);for(const id of [p.a,p.b]){if(!this.memberships.has(id))this.memberships.set(id,new Set());this.memberships.get(id).add(key);}if(p.row){this.rows.set(key,p.row);this.counts[p.row.code]=(this.counts[p.row.code]||0)+1;}for(const k of Object.keys(this.stats))this.stats[k]+=p[k];}
 rememberPorts(e){for(const key of e.portNodeKeys||[]){let ids=this.portMembers.get(key);if(!ids){ids=new Set();this.portMembers.set(key,ids);}ids.add(e.id);}}
 forgetPorts(e){for(const key of e.portNodeKeys||[]){const ids=this.portMembers.get(key);ids?.delete(e.id);if(!ids?.size)this.portMembers.delete(key);}}
 removeOccurrence(id){this.invalid.delete(id);this.unresolved.delete(id);const old=this.records.get(id);if(old)this.forgetPorts(old.source);this.invalidate(id);this.grid.remove(id);this.records.delete(id);}
 async reconcile(snapshot,yieldControl){
  const dirty=new Set(),seen=new Set(),cache=new WeakMap(),nextLinks=linkKeys(snapshot.connectionPairs),changedKeys=new Set(),changes=snapshot.deltaChanges;
  const incremental=Number.isSafeInteger(snapshot.revision)&&changes&&this.snapshotRevision===changes.baseRevision;
  const geometries=snapshot.geometries,source=incremental?changes.upserts:snapshot.entities;
  this.scannedObjects=source.length;
  for(const key of this.links)if(!nextLinks.has(key))for(const p of JSON.parse(key))changedKeys.add(p);
  for(const key of nextLinks)if(!this.links.has(key))for(const p of JSON.parse(key))changedKeys.add(p);
  if(incremental)for(const id of changes.removed)this.removeOccurrence(id);
  for(const [i,e] of source.entries()){
   if(seen.has(e.id))return null;
   seen.add(e.id);const old=this.records.get(e.id),same=sameOccurrence(old,e,geometries,cache);
   if(!same){
    this.removeOccurrence(e.id);const bounds=contactEntityBounds(e,geometries);
    if(bounds){this.grid.upsert(e.id,bounds);this.records.set(e.id,{source:e,geometryParts:e.parts.map(p=>geometries[p.geometry]),entity:{...e,bounds}});this.rememberPorts(e);if(e.volumeEligible===false)this.unresolved.set(e.id,{id:e.id,reason:e.geometryBasis||'Physical material dimensions unresolved'});dirty.add(e.id);}else this.invalid.set(e.id,{id:e.id,reason:'Invalid or absent physical mesh bounds'});
   }else{old.source=e;old.geometryParts=e.parts.map(p=>geometries[p.geometry]);old.entity={...e,bounds:old.entity.bounds};}
   if(i%1024===0)await yieldControl();
  }
  if(!incremental){for(const id of this.records.keys())if(!seen.has(id))this.removeOccurrence(id);for(const id of this.invalid.keys())if(!seen.has(id))this.invalid.delete(id);}
  // A topology-only link edit touches indexed port incidence, not every solid.
  for(const key of changedKeys)for(const id of this.portMembers.get(key)||[]){this.invalidate(id);dirty.add(id);}
  this.links=nextLinks;this.snapshotRevision=Number.isSafeInteger(snapshot.revision)?snapshot.revision:null;return dirty;
 }
 *candidates(dirty,tolerance,includePipePairs){
  for(const id of dirty){const a=this.records.get(id).entity;for(const other of this.grid.query(a.bounds,tolerance)){
   if(id===other||dirty.has(other)&&other<id)continue;const b=this.records.get(other).entity;
   if((a.ownerId||a.id)===(b.ownerId||b.id)||!includePipePairs&&a.type==='PIPE'&&b.type==='PIPE')continue;
   // Stable operand order across sparse updates; keep legacy non-pipe first.
   yield a.type==='PIPE'&&b.type!=='PIPE'?[b,a]:b.type==='PIPE'&&a.type!=='PIPE'?[a,b]:id<other?[a,b]:[b,a];
  }}
 }
 async analyze(snapshot,{reset=false,yieldControl=async()=>{},...options}={}){
  const policy=JSON.stringify(options);if(reset||policy!==this.policy){this.clearResults();this.policy=policy;}
  const dirty=await this.reconcile(snapshot,yieldControl);
  if(dirty===null){this.clearResults();this.records.clear();this.invalid.clear();this.unresolved.clear();this.grid=new SolidContactGrid(this.grid.cellSize);this.links.clear();this.portMembers.clear();this.snapshotRevision=null;this.policy=null;const report=await analyzeMeshContacts(snapshot,{...options,yieldControl});return {...report,cacheWarning:'Duplicate solid identity; full analysis used without pair reuse'};}
  // A valid empty scan is not an invalidated cache.
  if(!this.complete)for(const id of this.records.keys())dirty.add(id);
  const reusedPairs=this.results.size,reusedRows=[...this.rows.values()],counts={...this.counts},stats={...this.stats};
  const maxRows=options.maxRows??2000,maxPairs=options.maxPairs??100000,staged=[];
  const report=await analyzeMeshContacts(snapshot,{...options,yieldControl,maxPairs:Math.max(0,maxPairs-reusedPairs),maxRows:Math.max(0,maxRows-reusedRows.length),candidatePairs:this.candidates(dirty,Math.max(options.tolerance??1e-7,options.clearance??0),options.includePipePairs),preparedObjectCount:this.records.size,onPair:p=>staged.push(p)});
  for(const [k,v] of Object.entries(report.counts))counts[k]=(counts[k]||0)+v;
  for(const k of Object.keys(stats))stats[k]+=report[k];
  if(report.partial||report.omittedRows)this.clearResults();else{for(const p of staged)this.addPair(p);this.complete=true;}
  return {...report,...stats,excluded:[...report.excluded,...this.invalid.values()],unresolvedGeometry:[...this.unresolved.values()],rows:[...reusedRows,...report.rows],counts,pairs:reusedPairs+report.pairs,reusedPairs,recomputedPairs:report.pairs,changedObjects:dirty.size,scannedObjects:this.scannedObjects};
 }
}

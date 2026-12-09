// Acknowledged worker snapshot transport; never detach capture-owned buffers.
// Detached capture-owned buffers retain identity; other caller-owned buffers
// use exact comparison, including indices and bounds. No hash collisions.
const owned=new WeakSet();
export function markCaptureOwnedGeometry(g){owned.add(g);return g;}
const same=(a,b)=>a==null||b==null?a==null&&b==null:a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
const remember=(g,id)=>owned.has(g)?{id,owned:true}:{id,positions:g.positions.slice(),indices:g.indices?.slice()??null,bounds:g.bounds?.slice()??null};
const unchanged=(g,p)=>p&&(p.owned&&owned.has(g)||!p.owned&&same(g.positions,p.positions)&&same(g.indices,p.indices)&&same(g.bounds,p.bounds));
export class SnapshotDeltaEncoder{
 constructor(){this.ids=new WeakMap();this.next=0;this.revision=0;this.entities=new Map();this.references=new Map();this.assets=new Map();}
 prepare(snapshot){
  const partial=snapshot.canonicalDelta===true,seen=new Set(),addedAssets=[],transfer=[],upserts=[],updates=new Map(),changes=new Map(),removed=new Set(snapshot.removedEntityIds||[]);
  for(const e of snapshot.entities){if(seen.has(e.id))return null;seen.add(e.id);removed.delete(e.id);}
  if(!partial)for(const id of this.entities.keys())if(!seen.has(id))removed.add(id);
  const count=(id,n)=>changes.set(id,(changes.get(id)||0)+n),stagedAssets=new Set(),preparedIds=new WeakMap();
  for(const e of snapshot.entities){
   const entry={...e,parts:e.parts.map(p=>{
    const g=snapshot.geometries[p.geometry];let id=preparedIds.get(g);
    if(!id){const prior=this.ids.get(g);if(unchanged(g,prior))id=prior.id;else{id='mesh-'+ ++this.next;this.ids.set(g,remember(g,id));}preparedIds.set(g,id);}
    if(!this.assets.has(id)&&!stagedAssets.has(id)){
     stagedAssets.add(id);const copy={...g,positions:g.positions.slice(),indices:g.indices?.slice()??null,bounds:g.bounds?.slice()??null};addedAssets.push([id,copy]);transfer.push(copy.positions.buffer);if(copy.indices)transfer.push(copy.indices.buffer);
    }
    return {...p,geometry:id};
   })};
   const signature=JSON.stringify(entry),prior=this.entities.get(e.id);
   if(prior?.signature===signature)continue;
   for(const id of prior?.meshIds||[])count(id,-1);
   const meshIds=entry.parts.map(p=>p.geometry);for(const id of meshIds)count(id,1);
   updates.set(e.id,{signature,meshIds});upserts.push(entry);
  }
  for(const id of removed){const prior=this.entities.get(id);if(!prior)return null;for(const mesh of prior.meshIds)count(mesh,-1);}
  const retired=[...changes].filter(([id,n])=>this.assets.has(id)&&(this.references.get(id)||0)+n===0).map(([id])=>id),revision=this.revision+1;
  const delta={baseRevision:this.revision,revision,upserts,removed:[...removed],addedAssets,retired,connectionPairs:snapshot.connectionPairs||[],excluded:snapshot.excluded||[],warnings:snapshot.warnings||[]};
  const stats={transferredBytes:transfer.reduce((n,b)=>n+b.byteLength,0),upserts:upserts.length,removed:removed.size,newMeshes:addedAssets.length,scannedOccurrences:snapshot.entities.length};
  return {delta,transfer,stats,commit:()=>{if(this.revision!==revision-1)throw Error('Sender revision changed');this.revision=revision;for(const id of stagedAssets)this.assets.set(id,true);for(const id of removed)this.entities.delete(id);for(const [id,e] of updates)this.entities.set(id,e);for(const [id,n] of changes){const next=(this.references.get(id)||0)+n;if(next)this.references.set(id,next);else this.references.delete(id);}for(const id of retired)this.assets.delete(id);}};
 }
}
export class SnapshotDeltaStore{
 constructor(){this.revision=0;this.entities=new Map();this.assets=new Map();this.references=new Map();this.geometryTable=Object.create(null);this.work={entityMaterializations:0};}
 apply(d){
  if(d.baseRevision!==this.revision||d.revision!==this.revision+1)throw Error('Contact snapshot revision mismatch; recapture required');
  const added=new Map(),upserts=new Map(),removed=new Set(),retired=new Set(),counts=new Map();
  for(const [id,g] of d.addedAssets){if(typeof id!=='string'||added.has(id)||this.assets.has(id))throw Error('Duplicate contact mesh identity');added.set(id,g);}
  for(const id of d.removed){if(removed.has(id)||!this.entities.has(id))throw Error('Invalid removed contact occurrence');removed.add(id);}
  for(const e of d.upserts){if(typeof e.id!=='string'||removed.has(e.id)||upserts.has(e.id)||!Array.isArray(e.parts))throw Error('Invalid changed contact occurrence');upserts.set(e.id,e);}
  for(const id of d.retired){if(retired.has(id)||!this.assets.has(id))throw Error('Invalid retired contact mesh identity');retired.add(id);}
  const change=(id,n)=>counts.set(id,(counts.get(id)||0)+n);
  // Validate only changed occurrence references and retired assets. Reference
  // counts are persistent; no whole-registry map copy or validation scan.
  for(const id of [...removed,...upserts.keys()])for(const p of this.entities.get(id)?.parts||[])change(p.geometry,-1);
  for(const e of upserts.values())for(const p of e.parts){
   if(retired.has(p.geometry)||(!added.has(p.geometry)&&!this.assets.has(p.geometry)))throw Error('Contact snapshot references missing mesh');
   change(p.geometry,1);
  }
  for(const id of added.keys())if(!(counts.get(id)>0))throw Error('Unreferenced new contact mesh asset');
  for(const id of retired)if((this.references.get(id)||0)+(counts.get(id)||0)!==0)throw Error('Contact snapshot references missing mesh: retired asset still in use');
  for(const [id,n] of counts){const next=(this.references.get(id)||0)+n;if(next<0)throw Error('Invalid contact mesh reference count');if(next===0&&this.assets.has(id)&&!retired.has(id))throw Error('Unreferenced contact mesh must be retired');}
  // All validation is complete. The worker owns the current registry.
  for(const [id,g] of added){this.assets.set(id,g);this.geometryTable[id]=g;}
  for(const id of removed)this.entities.delete(id);
  for(const [id,e] of upserts)this.entities.set(id,e);
  for(const [id,n] of counts){const next=(this.references.get(id)||0)+n;if(next)this.references.set(id,next);else this.references.delete(id);}
  for(const id of retired){this.assets.delete(id);delete this.geometryTable[id];}
  this.revision=d.revision;
  const owner=this,revision=d.revision,ensure=()=>{if(owner.revision!==revision)throw Error('Contact snapshot view expired');};let entities;
  // Current-revision view; materialize the full list only for cold/legacy
  // consumers. Normal incremental analysis never enumerates it.
  return {revision,deltaChanges:{baseRevision:d.baseRevision,upserts:d.upserts,removed:d.removed},get geometries(){ensure();return owner.geometryTable;},get entities(){ensure();if(!entities){entities=[...owner.entities.values()];owner.work.entityMaterializations++;}return entities;},findEntity(id){ensure();return owner.entities.get(id);},connectionPairs:d.connectionPairs,excluded:d.excluded,warnings:d.warnings};
 }
}

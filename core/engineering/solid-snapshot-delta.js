// Acknowledged worker snapshot transport; never detach capture-owned buffers.
export class SnapshotDeltaEncoder{
 constructor(){this.ids=new WeakMap();this.next=0;this.revision=0;this.entities=new Map();this.assets=new Map();}
 prepare(snapshot){
  const seen=new Set();for(const e of snapshot.entities){if(seen.has(e.id))return null;seen.add(e.id);}
  const assets=new Map(),entities=new Map(),upserts=[],addedAssets=[],transfer=[];
  for(const e of snapshot.entities){
   const entry={...e,parts:e.parts.map(p=>{
    const g=snapshot.geometries[p.geometry];let id=this.ids.get(g);
    if(!id){id='mesh-'+ ++this.next;this.ids.set(g,id);}
    if(!assets.has(id)){
     assets.set(id,g);
     if(!this.assets.has(id)){const copy={...g,positions:g.positions.slice(),indices:g.indices?.slice()??null};addedAssets.push([id,copy]);transfer.push(copy.positions.buffer);if(copy.indices)transfer.push(copy.indices.buffer);}
    }
    return {...p,geometry:id};
   })};
   const signature=JSON.stringify(entry);entities.set(e.id,signature);
   if(this.entities.get(e.id)!==signature)upserts.push(entry);
  }
  const removed=[...this.entities.keys()].filter(id=>!entities.has(id)),retired=[...this.assets.keys()].filter(id=>!assets.has(id));
  const revision=this.revision+1,delta={baseRevision:this.revision,revision,upserts,removed,addedAssets,retired,connectionPairs:snapshot.connectionPairs||[],excluded:snapshot.excluded||[],warnings:snapshot.warnings||[]};
  const stats={transferredBytes:transfer.reduce((n,b)=>n+b.byteLength,0),upserts:upserts.length,removed:removed.length,newMeshes:addedAssets.length};
  return {delta,transfer,stats,commit:()=>{this.revision=revision;this.entities=entities;this.assets=assets;}};
 }
}
export class SnapshotDeltaStore{
 constructor(){this.revision=0;this.entities=new Map();this.assets=new Map();}
 apply(d){
  if(d.baseRevision!==this.revision||d.revision!==this.revision+1)throw Error('Contact snapshot revision mismatch; recapture required');
  const assets=new Map(this.assets),entities=new Map(this.entities);
  for(const [id,g] of d.addedAssets){if(assets.has(id))throw Error('Duplicate contact mesh identity');assets.set(id,g);}
  for(const id of d.removed)entities.delete(id);
  for(const e of d.upserts)entities.set(e.id,e);
  for(const id of d.retired)assets.delete(id);
  for(const e of entities.values())for(const p of e.parts)if(!assets.has(p.geometry))throw Error('Contact snapshot references missing mesh');
  this.revision=d.revision;this.assets=assets;this.entities=entities;
  return {geometries:Object.fromEntries(assets),entities:[...entities.values()],connectionPairs:d.connectionPairs,excluded:d.excluded,warnings:d.warnings};
 }
}

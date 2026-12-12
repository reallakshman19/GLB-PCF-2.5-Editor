// Derived, revision-local slot index. Stable single LINE edits retain source
// ordering and update only their primitive/layer entries; structural changes,
// ambiguous identities, diagnostics and global construction lines fall back.
const cache=new WeakMap(),axis=['x','y','z'];
const layer=p=>String(p.layer||'0').trim().toUpperCase();
const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z??0);
const plain=p=>p?.type==='line'&&!p.unbounded&&!p.blockContext&&finite(p.start)&&finite(p.end)&&p.points?.length===2&&!p.strokeTriangles?.length&&!p.bounds?.corners?.length&&!p.position&&p.points.every(finite);
const coordinate=(p,k)=>p[k]??0;
function slots(model){
 let s=cache.get(model);
 if(s?.rows===model.primitives&&s.entityIndex===model.primitivesByEntityId&&s.layerIndex===model.primitivesByLayer)return s;
 const positions=new Map(),layerPositions=new Map();let global=false;
 for(let i=0;i<model.primitives.length;i++){const p=model.primitives[i];if(p.unbounded)global=true;if(positions.has(p.id))global=true;positions.set(p.id,i);}
 for(const [k,rows] of model.primitivesByLayer)for(let i=0;i<rows.length;i++)layerPositions.set(rows[i].id,{k,i});
 s={rows:model.primitives,entityIndex:model.primitivesByEntityId,layerIndex:model.primitivesByLayer,positions,layerPositions,global};cache.set(model,s);return s;
}
export function tryStableLineProjection(model,partial,ids){
 if(!model||!ids.size||partial.primitives.length!==ids.size||partial.diagnostics.length||model.diagnostics?.some(d=>ids.has(d.entityId)))return false;
 const s=slots(model);if(s.global)return false;
 const plan=[];
 for(const id of ids){
  const old=model.primitivesByEntityId.get(id),next=partial.primitivesByEntityId.get(id);
  if(old?.length!==1||next?.length!==1) return false;
  const a=old[0],b=next[0],i=s.positions.get(a.id),l=s.layerPositions.get(a.id);
  if(!plain(a)||!plain(b)||a.id!==b.id||layer(a)!==layer(b)||i===undefined||!l||model.primitives[i]!==a||model.primitivesByLayer.get(l.k)?.[l.i]!==a)return false;
  plan.push({id,a,b,i,l});
 }
 // The render model is the authority's live derived view. Renderers retain
 // their own publication snapshots. Replace the array, preserve old entries.
 const rows=model.primitives.slice(),layers=new Map(model.primitivesByLayer),changedLayers=new Map();
 let rescan=false;const min={...model.bounds.min},max={...model.bounds.max};
 for(const {id,a,b,i,l} of plan){
  rows[i]=b;let local=changedLayers.get(l.k);if(!local){local=layers.get(l.k).slice();layers.set(l.k,local);changedLayers.set(l.k,local);}local[l.i]=b;
  model.primitivesByEntityId.set(id,[b]);
  for(const k of axis){
   const oldMin=Math.min(...a.points.map(p=>coordinate(p,k))),oldMax=Math.max(...a.points.map(p=>coordinate(p,k)));
   const newMin=Math.min(...b.points.map(p=>coordinate(p,k))),newMax=Math.max(...b.points.map(p=>coordinate(p,k)));
   if(oldMin===model.bounds.min[k]&&newMin>oldMin||oldMax===model.bounds.max[k]&&newMax<oldMax)rescan=true;
   min[k]=Math.min(min[k],newMin);max[k]=Math.max(max[k],newMax);
  }
 }
 model.primitives=rows;model.primitivesByLayer=layers;s.rows=rows;s.layerIndex=layers;
 if(rescan)model.recomputeBounds();else model.bounds={min,max,size:Object.fromEntries(axis.map(k=>[k,max[k]-min[k]])),center:Object.fromEntries(axis.map(k=>[k,(max[k]+min[k])/2]))};
 return true;
}

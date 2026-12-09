// Exact source-value authority (no hash collision, no engineering tolerance).
// Geometry is separate from shared partition metadata to avoid repeating
// the style/owner snapshot for every fragment in a reconstruction group.
function ordered(v){
 if(Array.isArray(v))return v.map(ordered);
 if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])]));
 return v;
}
const point=p=>p?[p.x,p.y,p.z??0]:null;
export function sourceGeometryBasis(e){const g=e.geometry||{};return JSON.stringify(e.type==='LINE'?[point(g.start),point(g.end)]:point(g.point));}
export function sourceMetadataBasis(e){return JSON.stringify([e.type,e.layerId??'0',e.space??'model',e.layoutId??null,e.ownerHandle??null,ordered(e.style??null)]);}
export function bindSourceAuthority(plan,entities){
 if(!plan.createdSpecs.length)return plan;
 const byId=entities instanceof Map?entities:new Map(entities.map(e=>[e.id,e]));
 const intern=new Map();
 for(const spec of plan.createdSpecs){
  const basis=[],meta=[];
  for(const id of spec.sourceIds){const e=byId.get(id),m=sourceMetadataBasis(e);if(!intern.has(m))intern.set(m,m);meta.push(intern.get(m));basis.push(sourceGeometryBasis(e));}
  spec.sourceBasis=basis;spec.sourceMetaBasis=meta.every(m=>m===meta[0])?meta[0]:meta;
 }
 return plan;
}
export function matchesSourceAuthority(spec,index,entity){
 const metadata=Array.isArray(spec.sourceMetaBasis)?spec.sourceMetaBasis[index]:spec.sourceMetaBasis;
 return metadata===sourceMetadataBasis(entity)&&spec.sourceBasis?.[index]===sourceGeometryBasis(entity);
}

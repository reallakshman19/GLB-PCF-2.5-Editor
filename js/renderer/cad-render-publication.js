// Renderer-owned publication metadata; never retain mutable clipped endpoints.
// Ordinary projected primitives are immutable-by-replacement under DocumentAuthority.
export function captureCadRenderPublication(model,{knownBounded=false}={}){
 if(!model)return null;
 const primitives=knownBounded?(model.primitives||[]).slice():(model.primitives||[]).map(p=>p.unbounded?{...p,points:p.points?.map(q=>({...q})),start:p.start&&{...p.start},end:p.end&&{...p.end}}:p);
 return {...model,sourceDocument:model.sourceDocument?{...model.sourceDocument}:undefined,primitives,hasUnboundedProjection:!knownBounded&&primitives.some(p=>Boolean(p.unbounded))};
}
// A sparse publication is valid only within one source with unchanged cardinality.
// Construction lines depend on the full drawing extents, not just their source IDs.
export function canPublishAffectedCad(before,after,ids){
 const a=before?.sourceDocument,b=after?.sourceDocument;
 return Boolean(a?.documentId&&a.documentId===b?.documentId&&Number.isFinite(a.revision)&&Number.isFinite(b.revision)&&b.revision>a.revision&&Array.isArray(ids)&&ids.length&&before.primitives.length===after.primitives.length&&!before.hasUnboundedProjection);
}

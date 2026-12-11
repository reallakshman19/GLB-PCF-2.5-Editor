// Preserve native source provenance without restoring obsolete live geometry.
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const fields=['sourceField','confidence','fallbackLevel','derivationMethod','sourceRef','diagnostics'];
const samePoint=(a,b)=>a&&b&&['x','y','z'].every(k=>Number.isFinite(a[k])&&Number.isFinite(b[k])&&Math.abs(a[k]-b[k])<=1e-9);
export function readNativeSourceMetadata(adapter,graph){
 for(const a of adapter.anchors||[]){const target=graph.anchors[a.id];if(!target)continue;target.uxmlSource={point:a.point??null,...Object.fromEntries(fields.filter(k=>Object.hasOwn(a,k)).map(k=>[k,a[k]]))};}
 for(const s of adapter.supports||[]){const c=graph.components[s.componentId];if(c?.type!=='SUPPORT')continue;
  const a=c.attributes||={};if(!a['SUPPORT-KIND']&&!a.SUPPORT_KIND&&!a.SUBTYPE&&typeof s.supportKind==='string'&&s.supportKind&&s.supportKind!=='SUPPORT')a.SUPPORT_KIND=s.supportKind;
  // Native restraint is not a standardized multi-row editor schema. Read
  // only an explicitly self-describing row; retain other source data as provenance.
  if(object(s.restraint)&&Object.keys(s.restraint).length){
   const r=s.restraint;c.derived={...c.derived,uxmlNativeRestraint:structuredClone(r)};
   if(!Object.hasOwn(a,'ENGINEERING-RESTRAINTS')&&typeof r.kind==='string'&&['GLOBAL','PIPE'].includes(r.frame))a['ENGINEERING-RESTRAINTS']=JSON.stringify([r]);
  }
 }
 return graph;
}
export function writeNativeSourceMetadata(adapter,graph){
 for(const a of adapter.anchors||[]){const prior=graph.anchors[a.id]?.uxmlSource;if(!prior)continue;
  for(const k of fields)if(Object.hasOwn(prior,k))a[k]=structuredClone(prior[k]);
  if(!samePoint(prior.point,a.point)){a.confidence='EXPLICIT_ENGINEERING';a.derivationMethod='EDITED_CEG_ANCHOR';}
 }
 for(const s of adapter.supports||[]){const c=graph.components[s.componentId],a=c?.attributes||{},prior=c?.derived?.uxmlNativeRestraint;
  // Do not reintroduce source restraints after deletion or overwrite edited rows.
  let rows;try{rows=JSON.parse(a['ENGINEERING-RESTRAINTS']);}catch{}
  if(Array.isArray(rows)){
   if(rows.length===1)s.restraint=structuredClone(rows[0]);
   // Multiple rows remain authoritative in engineeringAttributes, not an arbitrary native row.
  }else if(object(prior)&&!(typeof prior.kind==='string'&&['GLOBAL','PIPE'].includes(prior.frame)))s.restraint=structuredClone(prior);
 }
 return adapter;
}

// In-process authority for a verified reconstruction, not a trust claim made
// by a mutable transport object. Only the analyzer and matched worker client
// register proposals. Detached caller-created records cannot self-authorize.
// This is an internal integrity contract, not a sandbox against hostile JS.
const authorities=new WeakMap();

// Exact plain-value encoding; unlike JSON alone, it distinguishes undefined,
// null, nonfinite numbers, signed zero and absent properties. No digest or
// engineering tolerance is used for the equality of approved output values.
function exact(v){
 if(v===null)return 'null';
 switch(typeof v){
 case 'undefined':return 'undefined';
 case 'string':return JSON.stringify(v);
 case 'boolean':return String(v);
 case 'number':return Object.is(v,-0)?'-0':String(v);
 case 'object':break;
 default:throw Error('Non-value OCR proposal');
 }
 if(Array.isArray(v)){
  if(Object.keys(v).length!==v.length)throw Error('Non-dense OCR proposal array');
  return '['+v.map(exact).join(',')+']';
 }
 if(Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)throw Error('Non-plain OCR proposal');
 return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+exact(v[k])).join(',')+'}';
}
// Only these values can influence the native output, or its advertised proof.
// Common target metadata is interned per plan rather than duplicated per row.
function outputBasis(s){
 return exact([s.type,s.category,s.geometry,s.attributes,s.fitTolerance,s.continuousDeviation,s.semanticBasis,s.sourceCount,s.rmsErr]);
}
const targetBasis=s=>exact([s.layerId,s.space,s.layoutId,s.ownerHandle,s.style]);
const copy=v=>Array.isArray(v)?v.slice():v;
const equal=(a,b)=>Array.isArray(a)?Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i])):Object.is(a,b);

export function rememberOcrProposals(plan){
 const intern=new Map();
 for(const s of plan.createdSpecs){
  if(authorities.has(s))continue; // never refresh a previously approved basis
  try{
   const target=targetBasis(s);if(!intern.has(target))intern.set(target,target);
   const single=s.sourceIds.length===1;
   authorities.set(s,{output:outputBasis(s),target:intern.get(target),single,ids:single?s.sourceIds[0]:copy(s.sourceIds),basis:single?s.sourceBasis[0]:copy(s.sourceBasis),metadata:copy(s.sourceMetaBasis)});
  }
  catch{authorities.set(s,null);}
 }
 return plan;
}
export function matchesOcrProposal(s){
 const a=authorities.get(s);
 if(!a||!equal(a.metadata,s.sourceMetaBasis))return false;
 const lineage=a.single?s.sourceIds?.length===1&&s.sourceBasis?.length===1&&a.ids===s.sourceIds[0]&&a.basis===s.sourceBasis[0]:equal(a.ids,s.sourceIds)&&equal(a.basis,s.sourceBasis);
 if(!lineage)return false;
 try{return a.output===outputBasis(s)&&a.target===targetBasis(s);}catch{return false;}
}

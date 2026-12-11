// Remove only values already represented identically in the native record.
// Divergent source provenance and unknown extension keys remain verbatim.
const record=v=>v&&typeof v==='object'&&!Array.isArray(v);
const equal=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
export function compactNativeEnvelope(component){
 const raw=component.rawAttributes,old=raw?.pipeAdapter;if(!record(old))return component;
 const envelope={...old};
 for(const [key,value] of Object.entries({derived:component.derived,normalized:component.normalized,sourceRefs:component.sourceRefs,diagnostics:component.diagnostics})){
  if(!Object.hasOwn(envelope,key))continue;
  if(equal(envelope[key],value)){delete envelope[key];continue;}
  if(record(envelope[key])&&record(value)){
   const residual=Object.fromEntries(Object.entries(envelope[key]).filter(([k,v])=>!Object.hasOwn(value,k)||!equal(v,value[k])));
   if(Object.keys(residual).length)envelope[key]=residual;else delete envelope[key];
  }
 }
 return {...component,rawAttributes:{...raw,pipeAdapter:envelope}};
}

// Resolve the same source owner used by the native reconciliation path.
// A copied route with a retained uxmlSourceId must never claim the original.
export function nativePipeOccurrenceId(model,route,segment){
 const id='route:'+route.id+':seg:'+segment.id,source=model.uxmlSource;
 if(!source)return id;
 const projections=new Map(source.projectionIds||[]),direct=projections.get(id);
 if(direct)return direct;
 const original=projections.get('route:'+route.id+':seg:source');
 if(original&&!route.segments.some(s=>s.id==='source')&&route.segments.find(s=>s.uxmlSourceId===original)===segment)return original;
 const components=source.graph?.components||{};let next=id,n=0;
 while(Object.hasOwn(components,next))next=id+':new:'+ ++n;
 return next;
}

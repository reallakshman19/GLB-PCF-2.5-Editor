// Capture immutable source/route references, not a flattened copy. Consumers
// that need a full ordered component list (profile switch, export, visible
// debug table) materialize it once per revision; local render deltas do not.
export function createSceneSnapshotCache(){
 let previous=null,sourceRef,routeRef,inlineRef,guideRef,projectRef;
 const work={captures:0,materializations:0,materializedComponents:0};
 function capture(source,model,project){
  const routes=model?.routes,inline=model?.components,guides=model?.guides;
  if(previous&&sourceRef===source&&routeRef===routes&&inlineRef===inline&&guideRef===guides&&projectRef===project)return previous;
  sourceRef=source;routeRef=routes;inlineRef=inline;guideRef=guides;projectRef=project;
  let values;
  // Each snapshot captures its own immutable model reference: a delayed
  // consumer of revision N must not read the scene of revision N+1.
  previous={read(){
   if(values!==undefined)return values;
   const derived=project?.(model)||[];
   values=!source.length?derived:!derived.length?source:source.concat(derived);
   work.materializations++;work.materializedComponents+=values.length;return values;
  }};
  work.captures++;return previous;
 }
 return {capture,stats:()=>({...work}),clear(){previous=null;sourceRef=routeRef=inlineRef=guideRef=projectRef=null;}};
}

export function createSceneLoadMetadata(reason,meta,snapshot,context){
 const routeMetrics=context.routeMetrics||{routeCount:0,totalLength:0,perRoute:[]};
 return {get components(){return meta.components||snapshot.read();},...context,reason,sourceName:meta.sourceName||reason,sourceType:meta.sourceType||null,loadedAt:Date.now(),routeMetrics,routeCount:routeMetrics.routeCount||0,reconcile:meta.reconcile};
}

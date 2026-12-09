// Finite geometric proximity does not imply native endpoint incidence.
// Preserve explicit snapped branch vertices for every participating source.
// This is not an intersection finder: interior crossings and inter-partition
// connections do not imply connectivity in a fragmented DXF drawing.
const pointKey=p=>JSON.stringify([p.x,p.y,p.z??0]);
export function junctionAnchors(segments,adj,protectedNodes=new Set()){
 const bySource=new Map();let count=0;
 for(const [node,incident] of adj){
  if(incident.length<=2&&!protectedNodes.has(node))continue;count++;
  let shared;
  for(const i of incident){
   const s=segments[i],p=s.ns===node?s.s:s.e;
   const key=pointKey(p);if(!shared)shared=new Map([[key,p]]);
   for(const id of s.sourceIds){const prior=bySource.get(id);if(!prior){bySource.set(id,shared);continue;}
    if(!prior.has(key))bySource.set(id,new Map([...prior,[key,p]]));}

  }
 }
 return {bySource,count};
}
export function requiredJunctions(spec,anchors){
 const required=new Map();for(const id of spec.sourceIds||[])for(const [key,p] of anchors.get(id)||[])required.set(key,p);return required;
}
export function explicitJunctionsPresent(spec,required){
 if(!required.size)return true;
 const g=spec.geometry,points=spec.type==='LINE'?[g.start,g.end]:spec.type==='LWPOLYLINE'?g.vertices:[];
 const actual=new Set(points.map(pointKey));return [...required.keys()].every(key=>actual.has(key));
}
// For a straight run use actual endpoints; the finite proof remains the
// geometric authority. Otherwise keep complete ordered vertices.
export function junctionReplacement(candidate,path,required){
 if(!path?.pts?.length)return null;
 const pts=path.pts;
 if(candidate.type==='LINE'){
  const line={...candidate,geometry:{start:pts[0],end:pts[pts.length-1]}};
  if(explicitJunctionsPresent(line,required))return line;
 }
 const poly={...candidate,type:'LWPOLYLINE',category:'POLYLINE',geometry:{vertices:pts.map(p=>({x:p.x,y:p.y,z:p.z??0,bulge:0})),closed:path.closed,elevation:pts[0].z??0},attributes:{flags:path.closed?1:0},fitTolerance:path.opts.polygonFitTol};
 return explicitJunctionsPresent(poly,required)?poly:null;
}

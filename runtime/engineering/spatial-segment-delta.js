const point=n=>n&&[n.x,n.y,n.z].every(Number.isFinite)?{x:n.x,y:n.y,z:n.z}:null;
const eq=(a,b)=>a.x===b.x&&a.y===b.y&&a.z===b.z;
export function routeSegmentRecords(route){
  const nodes=new Map((route.nodes||[]).map(n=>[n.id,n])),out=new Map();
  for(const s of route.segments||[]){
    const a=point(nodes.get(s.from)),b=point(nodes.get(s.to));
    if(a&&b&&!eq(a,b))out.set(s.id,{routeId:route.id,segmentId:s.id,a,b});
  }
  return out;
}
export function diffSpatialSegments(previous,next){
  const upserts=[],removedSegments=[];
  for(const [id,r] of next){
    const old=previous.get(id);
    if(!old||!eq(old.a,r.a)||!eq(old.b,r.b))upserts.push(r);
  }
  for(const [id,r] of previous)if(!next.has(id))removedSegments.push({routeId:r.routeId,segmentId:r.segmentId});
  return {upserts,removedSegments};
}

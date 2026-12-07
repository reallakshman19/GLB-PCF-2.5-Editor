import {projectPointOnSegment3D} from '../core/engineering/segment-spatial-index.js';

// The worker owns the general query index; a picked single segment has a cheap
// exact fallback. A slow/failed worker must not prevent an interactive split.
export async function resolveRouteBreakPlacement({shellApi,engine,routeId,segmentId,point,timeoutMs=80}){
  const route=engine.getRoutes().find(r=>r.id===routeId);
  const seg=route?.segments.find(s=>s.id===segmentId);
  const a=route?.nodes.find(n=>n.id===seg?.from),b=route?.nodes.find(n=>n.id===seg?.to);
  const fallback=projectPointOnSegment3D(point,a,b);
  if(!fallback)return null;
  let result=null,timer;
  try{
    result=await Promise.race([
      Promise.resolve(shellApi.queryRouteSpatial?.(point,{routeId,segmentId,mode:'3d',tolerance:Number.MAX_VALUE})),
      new Promise(resolve=>{timer=setTimeout(()=>resolve(null),timeoutMs);})
    ]);
  }catch{}finally{clearTimeout(timer);}
  // The caller can continue after an unrelated route edit, not after its picked
  // route is replaced or deleted. Never commit against a stale attachment.
  if(engine.getRoutes().find(r=>r.id===routeId)!==route)return null;
  const hit=result?.hits?.find(h=>h.routeId===routeId&&h.segmentId===segmentId);
  // Worker output is derived; the authoritative segment is the final reference.
  const candidate=hit&&Math.abs(hit.station-fallback.station)<1e-5?hit:fallback;
  // Avoid creating zero-length fragments at either endpoint.
  if(candidate.station<=1e-6||candidate.length-candidate.station<=1e-6)return {endpoint:true,point:candidate.point};
  return {point:candidate.point};
}

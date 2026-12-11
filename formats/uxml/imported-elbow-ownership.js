import {createEmptyRoute,createRouteNode} from '../../editor/route-contract.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const delta=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const length=v=>Math.hypot(v.x,v.y,v.z);
// A tangent intersection is an existing elbow's nonphysical editing datum.
// It is never an invented pipe or connection. Only bind explicit supported
// geometry after both physical source tangent ports have been linked.
export function bindImportedElbowCenters({ceg,inline,routes,used,warnings}){
 const routeIds=new Set(routes.map(r=>r.id));
 for(const c of inline){
  const refs=c.metadata?.portRefs,g=c.geometry||{},record=ceg.components[c.id];
  if(c.type!=='ELBOW'||!refs?.ep1||!refs.ep2||refs.center||!record)continue;
  const centers=(record.anchorIds||[]).map(id=>ceg.anchors[id]).filter(a=>a?.role==='CP');
  if(centers.length!==1||!finite(centers[0].point)||!finite(g.ep1)||!finite(g.ep2))continue;
  const p=centers[0].point,a=delta(g.ep1,p),b=delta(g.ep2,p),la=length(a),lb=length(b);
  if(!(la>1e-6&&lb>1e-6)||Math.abs(la-lb)>1e-6)continue;
  const cosine=(a.x*b.x+a.y*b.y+a.z*b.z)/(la*lb);
  if(!(cosine>-1+1e-10&&cosine<1-1e-10))continue;
  let rid='uxml-elbow-center:'+encodeURIComponent(c.id),n=0;while(used.has(rid)||routeIds.has(rid))rid='uxml-elbow-center:'+encodeURIComponent(c.id)+':'+ ++n;
  used.add(rid);routeIds.add(rid);const route=createEmptyRoute(rid,{});route.nodes=[createRouteNode('center',p.x,p.y,p.z)];routes.push(route);
  refs.center={routeId:rid,nodeId:'center'};
  // Radius is a derived editing readout of the exact equal tangent legs.
  // The existing bound-elbow solver revalidates adjoining spans before edit.
  const angle=Math.PI-Math.acos(Math.max(-1,Math.min(1,cosine))),radius=la/Math.tan(angle/2);
  c.metadata.source={...c.metadata.source,radiusMm:radius,centerToEnd:la,angle:angle*180/Math.PI};
 }
}

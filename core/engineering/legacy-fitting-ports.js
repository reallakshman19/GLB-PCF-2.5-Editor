import {rotatePipeRestraints} from './support-restraints.js';
import {transformPhysicalFields} from './physical-frame-transform.js';
import {routeNode} from './route-dependencies.js';
// Explicit cross-route port identities for converted inline fittings. Existing
// unbound records are not guessed from nearest geometry.
export const nodeKey=(r,n)=>JSON.stringify([r,n]);
export function fittingRefs(component){return Object.values(component.metadata?.portRefs||{}).filter(r=>r&&typeof r.routeId==='string'&&typeof r.nodeId==='string');}
export function bindFittingPort(component,role,routeId,nodeId){
 (component.metadata.portRefs||={})[role]={routeId,nodeId};
}
export function fittingRouteLinks(components){
 const links=[];
 for(const c of components||[]){
  const refs=fittingRefs(c);for(let i=1;i<refs.length;i++)links.push({a:refs[0],b:refs[i]});
 }
 return links;
}
export function fittingClosureLinks(components,link){
 for(const c of components||[]){const refs=fittingRefs(c);for(let i=1;i<refs.length;i++)link(nodeKey(refs[0].routeId,refs[0].nodeId),nodeKey(refs[i].routeId,refs[i].nodeId));}
}
export function transformLegacyFitting(c,point,vector=null){
 const out=structuredClone(c);
 if(vector&&out.metadata?.restraints)out.metadata.restraints=rotatePipeRestraints(out.metadata.restraints,vector);
 for(const target of [out.geometry,out.metadata?.source]){
  if(vector)transformPhysicalFields(target,point,vector);
  else if(target){for(const k of ['origin','point','ep1','ep2','cp','bp','supportCoord','center'])if(target[k])target[k]=point(target[k]);if(Array.isArray(target.points))target.points=target.points.map(point);if(Array.isArray(target.uxmlExtraAnchors))target.uxmlExtraAnchors=target.uxmlExtraAnchors.map(a=>({...a,point:point(a.point)}));}
 }
 for(const k of ['squarePos','circleCoord'])if(out.metadata?.[k])out.metadata[k]=point(out.metadata[k]);
 return out;
}
// Compare explicit physical point roles only; older nonphysical metadata roles are not inferred.
export function boundPortGeometryWarning(component,lookup){
 const g=component.geometry||{},roles={ep1:'ep1',ep2:'ep2',bp:'bp',center:'cp',branchCenter:'cp'};
 for(const [role,ref] of Object.entries(component.metadata?.portRefs||{})){const field=roles[role];if(!field)continue;const q=g[field],p=lookup(ref);if(!q||!p||![q.x,q.y,q.z,p.x,p.y,p.z].every(Number.isFinite)||Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z)>1e-6)return 'Stale physical fitting port '+component.id+'/'+role;}
 return null;
}
export function translateBoundFittings(components,before,after){
 const index=routes=>new Map(routes.map(r=>[r.id,r])),old=index(before),next=index(after),updated=[],warnings=[];
 const lookup=(routes,r)=>{const route=routes.get(r.routeId);return route&&routeNode(route,r.nodeId);};
 for(const c of components||[]){
  const refs=fittingRefs(c);if(!refs.length)continue;
  const deltas=refs.map(r=>{const a=lookup(old,r),b=lookup(next,r);return a&&b?[b.x-a.x,b.y-a.y,b.z-a.z]:null;});
  if(deltas.some(d=>!d)){warnings.push('Unresolved fitting port: '+c.id);continue;}
  const d=deltas[0];if(!deltas.some(x=>Math.hypot(...x)>1e-7))continue;
  if(deltas.some(x=>Math.hypot(...x.map((v,i)=>v-d[i]))>1e-7)){warnings.push('Incompatible fitting displacement: '+c.id);continue;}
  const beforeWarning=boundPortGeometryWarning(c,r=>lookup(old,r));if(beforeWarning){warnings.push(beforeWarning);continue;}
  const moved=transformLegacyFitting(c,p=>p&&[p.x,p.y,p.z].every(Number.isFinite)?{...p,x:p.x+d[0],y:p.y+d[1],z:p.z+d[2]}:p),afterWarning=boundPortGeometryWarning(moved,r=>lookup(next,r));if(afterWarning){warnings.push(afterWarning);continue;}
  updated.push(moved);
 }
 return {updated,warnings};
}

import {routeDependencies} from './route-dependencies.js';
// Derived topology projection; canonical routes and explicit links remain the authority.
export const engineeringNodeKey=(routeId,nodeId)=>JSON.stringify([routeId,nodeId]);
const roleMap={runIn:'EP1',runOut:'EP2',branch:'BRANCH_OUT',ep1:'EP1',ep2:'EP2',bp:'BRANCH_OUT',EP1:'EP1',EP2:'EP2',BRANCH_OUT:'BRANCH_OUT'};
const validRef=(r,n)=>typeof r==='string'&&typeof n==='string';
export function createAuthoredPortIndex(model,{immutable=false}={}){
 const routes=new Map((model?.routes||[]).map(r=>{if(immutable){const deps=routeDependencies(r);return [r.id,{segments:{get:id=>r.segments[deps.segments.get(id)]},nodes:deps.nodes}];}return [r.id,{segments:new Map((r.segments||[]).map(s=>[s.id,s])),nodes:new Set((r.nodes||[]).map(n=>n.id))}];}));
 const hasNode=(r,n)=>validRef(r,n)&&!!routes.get(r)?.nodes.has(n);
 function refsFor(c){
  const refs=[],routeId=c.attributes?.ROUTE_ID||c.metadata?.source?.routeId,segId=c.attributes?.SEGMENT_ID||c.metadata?.source?.segmentId;
  const bind=(role,r,n)=>{if(validRef(r,n))refs.push({role,routeId:r,nodeId:n});};
  const segment=routes.get(routeId)?.segments.get(segId);
  if(segment){bind('EP1',routeId,segment.from);bind('EP2',routeId,segment.to);}
  for(const [role,id] of Object.entries(c.metadata?.ports||{}))if(roleMap[role])bind(roleMap[role],routeId,id);
  for(const [role,ref] of Object.entries(c.metadata?.portRefs||{}))if(roleMap[role]&&ref)bind(roleMap[role],ref.routeId,ref.nodeId);
  return refs;
 }
 return {hasNode,refsFor};
}
export function createContactTopology(model,options){
 const index=createAuthoredPortIndex(model,options),connectionPairs=[];
 for(const l of model?.connections||[]){
  const a=l.a,b=l.b;
  if(index.hasNode(a?.routeId,a?.nodeId)&&index.hasNode(b?.routeId,b?.nodeId))connectionPairs.push([engineeringNodeKey(a.routeId,a.nodeId),engineeringNodeKey(b.routeId,b.nodeId)]);
 }
 const keysFor=c=>[...new Set(index.refsFor(c).filter(r=>index.hasNode(r.routeId,r.nodeId)).map(r=>engineeringNodeKey(r.routeId,r.nodeId)))];
 return {keysFor,connectionPairs};
}
export function contactConnectionPredicate(connectionPairs=[]){
 const pair=(a,b)=>JSON.stringify(a<b?[a,b]:[b,a]),links=new Set(connectionPairs.map(([a,b])=>pair(a,b)));
 // Only immediate shared-node or explicitly linked port incidence. No
 // coordinate or route-name inference, and no remote/transitive connection.
 return (a,b)=>{
  if(a.type==='INSULATION'||b.type==='INSULATION')return false;
  return (a.portNodeKeys||[]).some(x=>(b.portNodeKeys||[]).some(y=>x===y||links.has(pair(x,y))));
 };
}

import {createEmptyRoute,createRouteNode} from '../../editor/route-contract.js';
// A source fitting can remain an inline physical occurrence while its exact
// terminals acquire editable node ownership. One node per declared port,
// never a pipe, a new fitting, an inferred proximity link or a welded gasket.
const kinds=new Set(['ELBOW','BEND','OLET','TEE','EQUAL-TEE','REDUCING-TEE','FLANGE','GASKET','VALVE','REDUCER','CONCENTRIC-REDUCER','ECCENTRIC-REDUCER','INSTRUMENT']);
const roles={EP1:'ep1',EP2:'ep2',BRANCH_OUT:'bp'},finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite),distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export function ownStagedInlinePorts({ceg,inline,routes,ports,owners,used,warnings}){
 const routeIds=new Set(routes.map(r=>r.id));
 for(const c of inline){
  // Source marker survives native exchange; unrelated UXML remains untouched.
  if(!kinds.has(c.type)||!(ceg.document?.sourceFormat==='STAGED-SJSON'||(c.attributes?.['SOURCE-TYPE']&&c.attributes?.['SOURCE-ID'])))continue;
  const record=ceg.components[c.id],ids=record?.anchorIds||[],physical=[];
  for(const [role,field] of Object.entries(roles)){
   const candidates=ids.filter(id=>owners.get(id)?.role===role);
   if(!candidates.length)continue;
   if(candidates.length!==1||!finite(owners.get(candidates[0])?.point)||!finite(c.geometry?.[field])||distance(owners.get(candidates[0]).point,c.geometry[field])>1e-6){warnings.push(c.id+': ambiguous '+role+' source terminal; not bound');continue;}
   physical.push({id:candidates[0],field,p:owners.get(candidates[0]).point});
  }
  if(!physical.length)continue;
  let rid='staged-ports:'+encodeURIComponent(c.id),n=0;while(used.has(rid)||routeIds.has(rid))rid='staged-ports:'+encodeURIComponent(c.id)+':'+ ++n;
  const route=createEmptyRoute(rid,{});route.nodes=physical.map(({field,p})=>createRouteNode(field,p.x,p.y,p.z));routes.push(route);routeIds.add(rid);used.add(rid);
  c.metadata={...c.metadata,stagedPortOwnership:true,portRefs:{...c.metadata?.portRefs}};
  for(const {id,field} of physical){const ref={routeId:rid,nodeId:field};ports.set(id,ref);c.metadata.portRefs[field]={...ref};}
 }
}

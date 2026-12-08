import {fittingRefs} from '../core/engineering/legacy-fitting-ports.js';
import {localRouteChange} from '../core/engineering/route-dependencies.js';
import {trustedRouteAppend} from '../core/engineering/route-append-change.js';
import {fixedCollectionChange} from './fixed-collection-change.js';
// Only remove connections whose endpoints were deleted by this edit. Existing
// unresolved imports remain advisory findings rather than blocking other work.
export function reconcileRemovedEndpoints(before,patch){
 if(!patch.model?.routes||patch.model.routes===before.model.routes)return patch;
 // A fixed-topology edit cannot delete a port. Inspect only the known
 // changed routes; arbitrary replacements, deletes and topology edits retain
 // the original exact reconciliation below.
 const prior=before.model.routes,current=patch.model.routes,positions=fixedCollectionChange(prior,current);
 if(positions&&positions.every(i=>prior[i].nodes===current[i].nodes||localRouteChange(prior[i],current[i])||trustedRouteAppend(prior[i],current[i])))return patch;
 const old=new Map(prior.map(r=>[r.id,r])),next=new Map(current.map(r=>[r.id,r])),removed=new Map();
 function disappeared(ref){
  const prior=old.get(ref.routeId),current=next.get(ref.routeId);
  if(!prior||prior===current)return false;
  let ids=removed.get(ref.routeId);
  if(!ids){const retained=new Set((current?.nodes||[]).map(n=>n.id));ids=new Set(prior.nodes.filter(n=>!retained.has(n.id)).map(n=>n.id));removed.set(ref.routeId,ids);}
  return ids.has(ref.nodeId);
 }
 const links=patch.model.connections??before.model.connections??[];
 const detached=links.filter(l=>disappeared(l.a)||disappeared(l.b));
 const ids=new Set(detached.map(l=>l.id)),warnings=detached.map(l=>'Removed connection '+l.id+' because its endpoint was deleted');
 const components=patch.model.components??before.model.components??[],changed=components.map(c=>{
  const refs=fittingRefs(c);if(!refs.some(disappeared))return c;
  const message='Fitting port deleted; retained unresolved component '+c.id;warnings.push(message);
  return {...c,metadata:{...c.metadata,warnings:[...(c.metadata?.warnings||[]),message]}};
 });
 if(!warnings.length)return patch;
 return {...patch,model:{...patch.model,...(detached.length?{connections:links.filter(l=>!ids.has(l.id))}:{}),...(changed.some((c,i)=>c!==components[i])?{components:changed}:{})},diagnostics:{...patch.diagnostics,networkWarnings:[...(patch.diagnostics?.networkWarnings||[]),...warnings]}};
}

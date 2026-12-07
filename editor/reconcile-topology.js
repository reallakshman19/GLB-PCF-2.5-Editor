// Only remove connections whose endpoints were deleted by this edit. Existing
// unresolved imports remain advisory findings rather than blocking other work.
export function reconcileRemovedEndpoints(before,patch){
 if(!patch.model?.routes||patch.model.routes===before.model.routes||!before.model.connections?.length)return patch;
 const old=new Map(before.model.routes.map(r=>[r.id,r])),next=new Map(patch.model.routes.map(r=>[r.id,r])),removed=new Map();
 function disappeared(ref){
  const prior=old.get(ref.routeId),current=next.get(ref.routeId);
  if(!prior||prior===current)return false;
  let ids=removed.get(ref.routeId);
  if(!ids){const retained=new Set((current?.nodes||[]).map(n=>n.id));ids=new Set(prior.nodes.filter(n=>!retained.has(n.id)).map(n=>n.id));removed.set(ref.routeId,ids);}
  return ids.has(ref.nodeId);
 }
 const links=patch.model.connections??before.model.connections;
 const detached=links.filter(l=>disappeared(l.a)||disappeared(l.b));
 if(!detached.length)return patch;
 const ids=new Set(detached.map(l=>l.id)),warnings=detached.map(l=>'Removed connection '+l.id+' because its endpoint was deleted');
 return {...patch,model:{...patch.model,connections:links.filter(l=>!ids.has(l.id))},diagnostics:{...patch.diagnostics,networkWarnings:[...(patch.diagnostics?.networkWarnings||[]),...warnings]}};
}

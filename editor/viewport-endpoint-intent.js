/** Resolve the exact route/segment/endpoint from the authoritative model. */
export function resolveViewportEndpoints(model,component){
 if(!model||!component)return null;
 const a=component.attributes||{},m=component.metadata?.source||{};
 // Exact source identities only: no distance/name matching or nearest-port fallback.
 if(a.ROUTE_ID&&m.routeId&&a.ROUTE_ID!==m.routeId||a.SEGMENT_ID&&m.segmentId&&a.SEGMENT_ID!==m.segmentId)return null;
 const routeId=a.ROUTE_ID||m.routeId,segmentId=a.SEGMENT_ID||m.segmentId;
 let route=model.routes.find(r=>r.id===routeId),segment=route?.segments.find(s=>s.id===segmentId);
 if(routeId&&segmentId&&!segment)return null;
 if(!segment&&component.id?.startsWith('route:')){
  const matches=[];
  for(const r of model.routes){if(routeId&&r.id!==routeId)continue;const prefix='route:'+r.id+':seg:';if(!component.id.startsWith(prefix))continue;const s=r.segments.find(s=>s.id===component.id.slice(prefix.length));if(s&&(!segmentId||s.id===segmentId))matches.push([r,s]);}
  if(matches.length!==1)return null;
  [route,segment]=matches[0];
 }
 if(!segment)return null;
 if(component.id?.startsWith('route:')&&component.id.includes(':seg:')&&component.id!=='route:'+route.id+':seg:'+segment.id)return null;
 const nodes=[segment.from,segment.to].map(id=>route.nodes.find(n=>n.id===id));
 return nodes.some(n=>!n)?null:{route,segment,nodes};
}
export function viewportEndpointCommand(context,index,point){
 if(!context||![0,1].includes(index)||![point?.x,point?.y,point?.z].every(Number.isFinite))throw Error('Select endpoint and enter finite X, Y and Z');
 return {type:'fitSpan',routeId:context.route.id,segmentId:context.segment.id,operation:'endpoint',nodeId:context.nodes[index].id,point:{x:point.x,y:point.y,z:point.z}};
}

// Explicit source anchor drives the same connected network authority.
export function viewportConnectedMoveCommand(context,index,point){
 const endpoint=viewportEndpointCommand(context,index,point),a=context.nodes[index];
 return {type:'translate',routeId:endpoint.routeId,dx:point.x-a.x,dy:point.y-a.y,dz:point.z-a.z};
}

export function viewportNetworkRotationCommand(context,index,axis,angle){
 const a=context?.nodes?.[index];if(!a||!['X','Y','Z'].includes(axis)||!Number.isFinite(angle))throw Error('Choose rotation axis and finite angle');
 return {type:'rotateNetwork',routeId:context.route.id,pivot:{x:a.x,y:a.y,z:a.z},axis,angle};
}
export function viewportBranchMoveCommand(context,index,point){
 const e=viewportEndpointCommand(context,index,point),a=context.nodes[index];
 return {type:'moveBranch',routeId:e.routeId,segmentId:e.segmentId,nodeId:e.nodeId,dx:point.x-a.x,dy:point.y-a.y,dz:point.z-a.z};
}

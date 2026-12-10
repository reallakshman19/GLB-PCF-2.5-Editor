import {routeInputPoint,routeNodeElevation} from './route-elevation.js';
import {CommandTypes} from './command-types.js';
import {normalizePoint,normalizeAxisDelta} from './coordinate-normalizer.js';
import {routeDependencies} from '../core/engineering/route-dependencies.js';
import {copyRouteNodes} from './route-copy-on-write.js';
export const localNodeTypes=new Set([CommandTypes.ROUTE_NODE_MOVE,CommandTypes.ROUTE_SEGMENT_EDIT,CommandTypes.ROUTE_STRETCH]);
// One shared kernel for synchronous compatibility, preparation fallback and
// record-indexed authority. The lookup port resolves immutable records by ID.
export function editLocalNodes(route,command,lookup=null){
 const p=command.payload,index=routeDependencies(route);
 const get=lookup||((kind,id)=>route[kind][(kind==='nodes'?index.nodes:index.segments).get(id)]);
 let ids,transform;
 if(command.type===CommandTypes.ROUTE_STRETCH){
  ids=Array.isArray(p.nodeId)?p.nodeId:[p.nodeId];const d=normalizeAxisDelta(p);
  transform=n=>({...n,x:n.x+d.dx,y:n.y+d.dy,z:n.z+d.dz});
 }else{
  let id=p.nodeId;
  if(command.type===CommandTypes.ROUTE_SEGMENT_EDIT){const s=get('segments',p.segmentId);if(!s)throw Error('Segment not found: '+p.segmentId);id=p.endpoint==='from'?s.from:s.to;}
  const n=get('nodes',id);if(!n)throw Error('Node not found: '+id);
  const point=p.absolute?routeInputPoint(p.absolute,n):{x:n.x+Number(p.dx||0),y:n.y+Number(p.dy||0),z:n.z+Number(p.dz||0)};
  ids=[id];transform=v=>p.absolute?routeNodeElevation(v,point):({...v,...point});
 }
 const next=copyRouteNodes(route,ids,transform);if(!next)throw Error('No valid nodes found for stretch');return next;
}

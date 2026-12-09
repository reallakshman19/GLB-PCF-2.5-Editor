import {supportRestraints} from '../core/engineering/support-restraints.js';
import {splitPlacement} from './split-placement.js';
import {splitRouteRecord} from './local-topology-command.js';
import {getRouteOrThrow,normalizeInlineComponent,uid,buildDiagnostics} from './route-engine-utils.js';
import {bindFittingPort} from '../core/engineering/legacy-fitting-ports.js';
import {recordPosition,replaceFixedRecords} from './fixed-collection-change.js';
import {CommandTypes} from './command-types.js';
const samePoint=(a,b)=>a&&b&&['x','y','z'].every(k=>Math.abs(a[k]-b[k])<=0.001);
// Legacy node-based SUPPORT_ATTACH remains an inline component for native
// interchange parity. Its optional split and authored support commit together.
export function attachNodeSupport(state,command){
 const p=command.payload,{route,index}=getRouteOrThrow(state,p.routeId),point=p.point;
 if(!point||!['x','y','z'].every(k=>Number.isFinite(point[k])))throw Error('SUPPORT_ATTACH requires finite XYZ point');
 let next=route,node=route.nodes.find(n=>samePoint(n,point));
 if(!node){
  if(!p.segmentId)throw Error('SUPPORT_ATTACH point is not an existing route node; provide SEGMENT=... to create/reuse a break node first');
  const seg=route.segments.find(s=>s.id===p.segmentId),a=route.nodes.find(n=>n.id===seg?.from),b=route.nodes.find(n=>n.id===seg?.to);
  if(!a||!b)throw Error('Selected pipe segment no longer exists');
  const placement=splitPlacement(point,a,b);
  if(placement.endpoint)node=placement.endpoint;
  else{
   const nodeId=p.nodeId&&!route.nodes.some(n=>n.id===p.nodeId)?p.nodeId:uid('node');
   next=splitRouteRecord(route,{type:CommandTypes.ROUTE_BREAK,payload:{segmentId:p.segmentId,point:placement.point,nodeId}});
   node=next.nodes.find(n=>n.id===nodeId);
  }
 }
 const rows=state.model.components||[],requested=p.id||'support:'+route.id+':'+node.id;
 let id=requested;
 if(recordPosition(rows,id)>=0){
  // Preserve the existing authored occurrence; a repeated named placement
  // creates a separately traceable identity instead of overwriting it.
  id=p.collisionId||uid('support');while(recordPosition(rows,id)>=0)id=uid('support');
 }
 const payload={...p,id,component:'SUPPORT',routeId:route.id,nodeId:node.id,point:{x:node.x,y:node.y,z:node.z},supportName:p.supportName||requested,attachmentCommandId:command.id};
 delete payload.collisionId;
 const support=normalizeInlineComponent(payload,{...state,model:{...state.model,routes:[next]}});
 bindFittingPort(support,'support',route.id,node.id);
 support.metadata.restraints=supportRestraints(p.supportType);
 if(id!==requested)support.metadata.warnings.push('Support identity '+requested+' already exists; retained existing component and created '+id);
 const routes=next===route?state.model.routes:replaceFixedRecords(state.model.routes,[[index,next]]);
 return {model:{...state.model,routes,components:[...rows,support]},selection:{...state.selection,activeRouteId:route.id,ids:[route.id]},diagnostics:buildDiagnostics({...state,model:{...state.model,routes}},route.id,command.type)};
}

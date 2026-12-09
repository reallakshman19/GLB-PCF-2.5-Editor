import {createCommand,CommandTypes} from '../editor/command-types.js';
import {uid} from '../editor/route-engine-utils.js';
export const ASYNC_ROUTE_CONTEXT=Symbol('async-route-context');
// Same handler/parser and result formatter for both APIs. Only the mutation
// dispatch differs. A rejected worker operation never produces a success report.
export function afterRouteOperation(result,finish){return result&&typeof result.then==='function'?result.then(value=>{if(value===null)throw Error('Engineering command cancelled');return finish(value);}):finish(result);}
export function createMacroPolyline(engine,ctx,points,spec,meta){
 if(!ctx[ASYNC_ROUTE_CONTEXT]||!engine.executePrepared)return engine.createPolyline(points,spec,meta);
 const routeId=meta.routeId||uid('route');
 return engine.executePrepared([createCommand(CommandTypes.ROUTE_POLYLINE_CREATE,{routeId,points,spec},meta)]).then(route=>{
  if(!route)throw Error('Route creation cancelled');return routeId;
 });
}
export function dispatchMacroRouteEdit(engine,ctx,name,routeId,p,legacy,opts){
 if(!ctx[ASYNC_ROUTE_CONTEXT]||!engine.executePrepared)return legacy(engine,routeId,p,opts);
 const meta={source:'macro-'+name.toLowerCase()};
 let type,payload;
 switch(name){
 case 'MOVE':case 'STRETCH':
  type=name==='MOVE'?CommandTypes.ROUTE_NODE_MOVE:CommandTypes.ROUTE_STRETCH;
  payload={routeId,nodeId:p.nodeId,dx:p.delta.dx,dy:p.delta.dy,dz:p.delta.dz};break;
 case 'ROTATE':
  type=CommandTypes.ROUTE_ROTATE;payload={routeId,pivot:p.pivot,angle:p.angle,axis:p.axis,nodeIds:p.nodeIds};break;
 case 'BREAK':
  type=CommandTypes.ROUTE_BREAK;payload={routeId,segmentId:p.segmentId,point:p.point};break;
 default:return legacy(engine,routeId,p,opts);
 }
 return engine.executePrepared([createCommand(type,payload,meta)]).then(route=>{if(!route)throw Error('Route edit cancelled');return route;});
}

import {fittingRefs} from '../core/engineering/legacy-fitting-ports.js';
import {CommandTypes} from './command-types.js';
  const connectedTypes=new Set([CommandTypes.ROUTE_NODE_MOVE,CommandTypes.ROUTE_STRETCH,CommandTypes.ROUTE_SEGMENT_EDIT,CommandTypes.ROUTE_ROTATE]);
export function networkEditForCommands(state,commands){
    const routeId=commands[0]?.payload?.routeId||state.selection?.activeRouteId;
    if(!routeId||!commands.every(c=>connectedTypes.has(c.type)&&(c.payload.routeId||routeId)===routeId))return null;
    const route=state.model.routes.find(r=>r.id===routeId);
    if(!route)return null;
    if(!route.engineering?.some(e=>e.ports)&&!(state.model.connections||[]).some(l=>l.a.routeId===routeId||l.b.routeId===routeId)&&!(state.model.components||[]).some(c=>fittingRefs(c).some(r=>r.routeId===routeId)))return null;
    if(commands.length===1&&commands[0].type===CommandTypes.ROUTE_ROTATE)return {type:'rotateNodes',routeId,...commands[0].payload};
    return {type:'nodeEdit',routeId,commands:commands.map(c=>({...c,payload:{...c.payload,routeId}}))};
  }

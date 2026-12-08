import {routeRecords,connectionRecords,componentRecords,routeHasPorts} from '../core/engineering/network-record-index.js';
import {CommandTypes} from './command-types.js';
  const connectedTypes=new Set([CommandTypes.ROUTE_NODE_MOVE,CommandTypes.ROUTE_STRETCH,CommandTypes.ROUTE_SEGMENT_EDIT,CommandTypes.ROUTE_ROTATE]);
export function networkEditForCommands(state,commands){
    const routeId=commands[0]?.payload?.routeId||state.selection?.activeRouteId;
    if(!routeId||!commands.every(c=>connectedTypes.has(c.type)&&(c.payload.routeId||routeId)===routeId))return null;
    const route=routeRecords(state.model.routes).get(routeId);
    if(!route)return null;
    if(commands.length===1&&commands[0].type===CommandTypes.ROUTE_ROTATE)return {type:'rotateNodes',routeId,...commands[0].payload};
    if(!routeHasPorts(route)&&!connectionRecords(state.model.connections).has(routeId)&&!componentRecords(state.model.components).bound.has(routeId))return null;
    return {type:'nodeEdit',routeId,commands:commands.map(c=>({...c,payload:{...c.payload,routeId}}))};
  }

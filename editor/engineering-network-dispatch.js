import {routeRecords,connectionRecords,componentRecords,routeHasPorts} from '../core/engineering/network-record-index.js';
import {compatibleFittingPortTopology} from '../core/engineering/connected-fitting-replacement.js';
import {CommandTypes} from './command-types.js';
const connectedTypes=new Set([CommandTypes.ROUTE_NODE_MOVE,CommandTypes.ROUTE_STRETCH,CommandTypes.ROUTE_SEGMENT_EDIT,CommandTypes.ROUTE_ROTATE]);
export function networkEditForCommands(state,commands){
 const routeId=commands[0]?.payload?.routeId||state.selection?.activeRouteId;
 if(routeId&&commands.length===1&&commands[0].type===CommandTypes.REPLACE_PIPE_FITTING){
  const p=commands[0].payload;
  if(p.assembly?.networkRelief===true&&p.assembly.kind!=='TERMINAL_BLIND')return {type:'replaceCoupledCatalogue',routeId,edits:[{routeId,id:p.id,assembly:p.assembly}]};
  if(['inlet','centre','outlet','auto'].includes(p.placementMode)){
   if(p.component==='REDUCER')return {type:'replaceReducer',routeId,payload:{...p,routeId}};
   const route=routeRecords(state.model.routes).get(routeId),old=route?.engineering?.find(e=>e.id===p.id);
   const ports=new Set(Object.values(old?.ports||{}));
   const linked=(connectionRecords(state.model.connections).get(routeId)||[]).some(l=>[l.a,l.b].some(r=>r.routeId===routeId&&ports.has(r.nodeId)));
   if((linked||connectionRecords(state.model.connections).has(routeId)||componentRecords(state.model.components).bound.has(routeId))&&ports.size>=2&&compatibleFittingPortTopology(old,p.component))return {type:'replaceConnectedFitting',routeId,payload:{...p,routeId}};
  }
 }
 if(!routeId||!commands.every(c=>connectedTypes.has(c.type)))return null;
 const normalized=commands.map(c=>({...c,payload:{...c.payload,routeId:c.payload.routeId||routeId}})),ids=new Set(normalized.map(c=>c.payload.routeId)),records=routeRecords(state.model.routes);
 if([...ids].some(id=>!records.has(id)))return null;
 if(ids.size>1){
  if(normalized.some(c=>c.type===CommandTypes.ROUTE_ROTATE))return null;
  return {type:'nodeEdit',routeId,commands:normalized};
 }
 const route=records.get(routeId);
 if(commands.length===1&&commands[0].type===CommandTypes.ROUTE_ROTATE)return {type:'rotateNodes',routeId,...commands[0].payload};
 if(!routeHasPorts(route)&&!connectionRecords(state.model.connections).has(routeId)&&!componentRecords(state.model.components).bound.has(routeId))return null;
 return {type:'nodeEdit',routeId,commands:normalized};
}

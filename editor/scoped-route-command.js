import {applyRouteDefaults} from '../core/engineering/project-defaults.js';
import {recordPosition,replaceFixedRecords} from './fixed-collection-change.js';
import {uid} from './route-engine-utils.js';
import {routeRecords,connectionRecords,componentRecords} from '../core/engineering/network-record-index.js';
import {fittingRefs} from '../core/engineering/legacy-fitting-ports.js';
import { registerDefaultRouteHandlers } from './route-engine-handlers.js';
import { getCommandHandler } from './command-handlers.js';
import { CommandTypes } from './command-types.js';

const creating=new Set([CommandTypes.ROUTE_START,CommandTypes.ROUTE_POLYLINE_CREATE]);
const editing=new Set([CommandTypes.ROUTE_SEGMENT_ADD,CommandTypes.ROUTE_SEGMENT_EDIT,CommandTypes.ROUTE_NODE_MOVE,
  CommandTypes.ROUTE_STRETCH,CommandTypes.ROUTE_ROTATE,CommandTypes.ROUTE_BREAK,CommandTypes.ROUTE_SPLIT_SEGMENT,CommandTypes.ROUTE_REPLACE_SPAN,
  CommandTypes.INSERT_PIPE_ATTACHMENT,CommandTypes.REPLACE_PIPE_FITTING,CommandTypes.DELETE_PIPE_ATTACHMENT,CommandTypes.SET_ENGINEERING_PROPERTY,CommandTypes.EXTEND_TEE_BRANCH,CommandTypes.SET_SUPPORT_RESTRAINT]);

export function captureRouteCommand(state,commands,{getRoute}={}){
  if(!commands.length)throw Error('Empty route transaction');
  const first=commands[0],id=first.payload.routeId||(creating.has(first.type)?uid('route'):state.selection?.activeRouteId);
  if(!id)throw Error('Route ID required for prepared operation');
  if(!commands.every((c,i)=>(!c.payload.routeId||c.payload.routeId===id)&&(editing.has(c.type)||(i===0&&creating.has(c.type)))))throw Error('Unsupported scoped route transaction');
  const original=getRoute?getRoute(id):routeRecords(state.model.routes).get(id)||null;
  if(creating.has(first.type)?original:!original)throw Error(creating.has(first.type)?'Route already exists':'Route not found');
  const requestedClass=first.payload.catalogueClass,selectedClass=requestedClass&&(state.model.specifications||[]).find(t=>t.id===requestedClass.id);
  if(requestedClass&&(!selectedClass||selectedClass.revision!==requestedClass.revision||JSON.stringify(selectedClass.values)!==JSON.stringify(requestedClass.values)))throw Error('Selected catalogue class changed; refresh selection');
  const prepared=structuredClone(commands.map(c=>applyRouteDefaults({...c,payload:{...c.payload,routeId:id}},state.model.projectDefaults)));
  for(const c of prepared)protectFittingCommand(state,c,id);

  return {id,original,commands:prepared,...(selectedClass?{selectedClass}: {})};
}

// Same production handlers are used in worker and fallback. No model mutation
// happens here; only one route is cloned, and unrelated routes are never sent.
export function prepareRouteCommand({id,original,commands}){
  registerDefaultRouteHandlers();
  let state={model:{routes:original?[original]:[],components:[],guides:[]},selection:{activeRouteId:id,ids:[id]},diagnostics:{metrics:{},deferMetrics:true}};
  for(const command of commands){
    const patch=getCommandHandler(command.type)(state,command);
    state={...state,...patch};
  }
  const route=state.model.routes.find(r=>r.id===id);
  if(!route)throw Error('Prepared route missing');
  return {id,route,warnings:state.diagnostics?.networkWarnings};
}

export function mergePreparedRoute(state,capture,prepared,{getPosition}={}){
  if(prepared.id!==capture.id||prepared.route?.id!==capture.id)throw Error('Prepared route identity mismatch');
  if(capture.selectedClass&&!(state.model.specifications||[]).some(t=>t.id===capture.selectedClass.id&&t.revision===capture.selectedClass.revision&&JSON.stringify(t.values)===JSON.stringify(capture.selectedClass.values)))throw Error('Selected catalogue class changed during preparation');
  const routes=state.model.routes,idx=getPosition?getPosition(capture.id):recordPosition(routes,capture.id);
  if((idx<0?null:routes[idx])!==capture.original)throw Error('Pipe changed during preparation; repeat the requested edit');
  const next=idx<0?[...routes,prepared.route]:replaceFixedRecords(routes,[[idx,prepared.route]]);
  return {model:{...state.model,routes:next},selection:{...state.selection,activeRouteId:capture.id,ids:[capture.id]},
    diagnostics:{...state.diagnostics,...(prepared.warnings?{networkWarnings:prepared.warnings}:{}),metrics:{...state.diagnostics?.metrics,lastRouteId:capture.id,lastCommandType:capture.commands.at(-1).type}}};
}

export function protectFittingCommand(state,c,id=c.payload.routeId){
 const eccentric=c.type===CommandTypes.INSERT_PIPE_ATTACHMENT&&String(c.payload.subtype||'').toUpperCase().includes('ECC');
 const replacement=c.type===CommandTypes.REPLACE_PIPE_FITTING&&(c.payload.assembly||c.payload.placementMode&&c.payload.placementMode!=='keep');
 if(!(replacement||eccentric||c.type===CommandTypes.INSERT_PIPE_ATTACHMENT&&c.payload.assembly?.kind==='TERMINAL_BLIND'||c.type===CommandTypes.ROUTE_SEGMENT_ADD&&(c.payload.bend||c.payload.tee)||c.type===CommandTypes.DELETE_PIPE_ATTACHMENT))return c;
 const protectedPorts=new Set(c.payload.protectedPorts||[]);let hasUnboundRouteComponents=!!c.payload.hasUnboundRouteComponents;
 for(const l of connectionRecords(state.model.connections).get(id)||[])for(const r of [l.a,l.b])if(r?.routeId===id)protectedPorts.add(r.nodeId);
 for(const comp of componentRecords(state.model.components).protection.get(id)||[]){const refs=fittingRefs(comp);for(const r of refs)if(r.routeId===id)protectedPorts.add(r.nodeId);if(!refs.length&&(comp.attributes?.ROUTE_ID===id||comp.metadata?.source?.routeId===id))hasUnboundRouteComponents=true;}
 c.payload={...c.payload,protectedPorts:[...protectedPorts],hasUnboundRouteComponents};return c;
}

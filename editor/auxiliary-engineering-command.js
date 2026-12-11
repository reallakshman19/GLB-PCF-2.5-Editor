import {boundElbowRouteScope} from '../core/engineering/bound-elbow-edit.js';
import {equipmentEditScope} from '../core/engineering/equipment-edit.js';
import {CommandTypes} from './command-types.js';
import {registerDefaultRouteHandlers} from './route-engine-handlers.js';
import {getCommandHandler} from './command-handlers.js';
import {routeRecordDelta,applyRouteRecordDelta} from '../core/engineering/route-record-delta.js';
import {recordPositions,recordsByIds,replaceFixedRecords} from './fixed-collection-change.js';
import {routeRecords,connectionRecords,componentRecords} from '../core/engineering/network-record-index.js';
const guides=new Set([CommandTypes.GUIDE_CREATE,CommandTypes.GUIDE_MOVE,CommandTypes.GUIDE_DELETE]);
const inline=new Set([CommandTypes.SET_INLINE_SUPPORT_RESTRAINT,CommandTypes.ATTACH_NODE_SUPPORT,CommandTypes.INSERT_COMPONENT,CommandTypes.DELETE_COMPONENT,CommandTypes.ADD_AUTHORED_COMPONENTS,CommandTypes.ADD_NATIVE_PIPING,CommandTypes.EDIT_AUTHORED_EQUIPMENT,CommandTypes.EDIT_INLINE_COMPONENT,CommandTypes.TRANSFORM_DERIVED_SOLID]);
const fittings=new Set([CommandTypes.AUTO_BEND,CommandTypes.AUTO_TEE]);
const kinds=['routes','components','guides'];
export function isAuxiliaryCommand(type){return guides.has(type)||inline.has(type)||fittings.has(type)||type===CommandTypes.ROUTE_DELETE||type===CommandTypes.RECOVER_LEGACY_FITTINGS;}
export function captureAuxiliaryCommand(state,command){
 if(!isAuxiliaryCommand(command.type))throw Error('Unsupported auxiliary engineering command');
 const {model,selection}=state,id=command.payload.routeId||selection?.activeRouteId,route=routeRecords(model.routes).get(id);
 const scoped={routes:[],components:[],guides:[]},full=[];
 if(guides.has(command.type)){
  const rows=model.guides||[],ids=Array.isArray(command.payload.id)?command.payload.id:[command.payload.id];
  scoped.guides=recordsByIds(rows,ids);
  // Preserve the legacy full-order path for an explicitly colliding creation.
  if(command.type===CommandTypes.GUIDE_CREATE&&scoped.guides.length){scoped.guides=rows;full.push('guides');}
 }
 else if(command.type===CommandTypes.EDIT_INLINE_COMPONENT||command.type===CommandTypes.SET_INLINE_SUPPORT_RESTRAINT||command.type===CommandTypes.DELETE_COMPONENT||command.type===CommandTypes.TRANSFORM_DERIVED_SOLID){scoped.components=recordsByIds(model.components||[],[command.payload.id]);if(command.type===CommandTypes.EDIT_INLINE_COMPONENT&&['attachSupport','moveHostedSupport','detachSupport'].includes(command.payload.operation)){const target=routeRecords(model.routes).get(command.payload.targetRouteId);scoped.routes=[...new Set([route,target].filter(Boolean))];}if(command.type===CommandTypes.EDIT_INLINE_COMPONENT&&command.payload.operation==='bindPort'&&route){scoped.routes=[route];scoped.connections=connectionRecords(model.connections||[]).get(route.id)||[];scoped.components=[...new Set([...scoped.components,...(componentRecords(model.components||[]).bound.get(route.id)||[])])];}}
 else if(command.type===CommandTypes.ATTACH_NODE_SUPPORT){
  if(route)scoped.routes=[route];
  const point=command.payload.point,node=route?.nodes.find(n=>point&&['x','y','z'].every(k=>Math.abs(n[k]-point[k])<=0.001));
  const id=command.payload.id||(node?'support:'+route.id+':'+node.id:null);
  scoped.components=recordsByIds(model.components||[],[id,command.payload.collisionId]);
 }
 else if(command.type===CommandTypes.INSERT_COMPONENT){if(route)scoped.routes=[route];}
 else if(command.type===CommandTypes.EDIT_AUTHORED_EQUIPMENT){scoped.components=equipmentEditScope(model.components||[],command.payload);const ids=new Set(scoped.components.flatMap(c=>Object.values(c.metadata?.portRefs||{}).map(r=>r?.routeId)));scoped.routes=(model.routes||[]).filter(r=>ids.has(r.id));}
 else if(command.type===CommandTypes.ADD_NATIVE_PIPING&&command.payload.bindPorts!==undefined){const refs=Object.values(command.payload.bindPorts||{}),ids=new Set(refs.map(r=>r.routeId));scoped.routes=(model.routes||[]).filter(r=>ids.has(r.id));scoped.components=(model.components||[]).filter(c=>c.id===command.payload.id||Object.values(c.metadata?.portRefs||{}).some(r=>ids.has(r.routeId)));scoped.connections=(model.connections||[]).filter(l=>[l.a,l.b].some(r=>ids.has(r?.routeId)));}
 else if(command.type===CommandTypes.ADD_NATIVE_PIPING){const {route,component}=command.payload;if(route){const prior=routeRecords(model.routes).get(route.id);if(prior){scoped.routes=[prior];if(command.payload.refresh){scoped.connections=(model.connections||[]).filter(l=>[l.a,l.b].some(r=>r?.routeId===prior.id));scoped.components=(model.components||[]).filter(c=>c.attributes?.ROUTE_ID===prior.id||c.metadata?.source?.routeId===prior.id||Object.values(c.metadata?.portRefs||{}).some(r=>r?.routeId===prior.id));}}}if(component)scoped.components=recordsByIds(model.components||[],[component.id]);}
 else if(command.type===CommandTypes.ADD_AUTHORED_COMPONENTS){const ids=new Set((command.payload.components||[]).map(c=>c.id));scoped.components=recordsByIds(model.components||[],ids);}
 else if(command.type===CommandTypes.ROUTE_DELETE){if(route)scoped.routes=[route];}
 else if(command.type===CommandTypes.RECOVER_LEGACY_FITTINGS){scoped.routes=model.routes||[];scoped.components=model.components||[];full.push('routes','components');}
 else if(fittings.has(command.type)){
  const editedElbow=command.type===CommandTypes.AUTO_BEND&&command.payload.editBoundElbow===true?(model.components||[]).find(c=>c.id===command.payload.id):null;
  const elbowRoutes=editedElbow?boundElbowRouteScope(editedElbow,model.connections||[],model.components||[]):new Set();
  scoped.routes=command.type===CommandTypes.AUTO_TEE?model.routes||[]:editedElbow?(model.routes||[]).filter(r=>elbowRoutes.has(r.id)):route?[route]:[];
  if(command.type===CommandTypes.AUTO_TEE)full.push('routes');
  scoped.components=model.components||[];full.push('components');
  if(command.type===CommandTypes.AUTO_BEND)scoped.connections=(model.connections||[]).filter(l=>[l.a,l.b].some(p=>editedElbow?elbowRoutes.has(p?.routeId):p?.routeId===id));
 }
 return {model,request:{kind:'auxiliary',model:scoped,selection,command:structuredClone(command),full}};
}
export function prepareAuxiliaryCommand(capture){
 registerDefaultRouteHandlers();
 const {model,selection,command,full}=capture,state={model,selection,diagnostics:{metrics:{},deferMetrics:true}};
 const patch=getCommandHandler(command.type)(state,command),next={...model,...patch.model},collections={};
 for(const k of kinds){
  if(next[k]===model[k])continue;
  const before=new Map((model[k]||[]).map(v=>[v.id,v])),after=new Map((next[k]||[]).map(v=>[v.id,v])),upserts=[],removed=[];
  for(const [id,v] of after)if(before.get(id)!==v){const old=before.get(id);upserts.push(k==='routes'&&old?{id,delta:routeRecordDelta(old,v)}:{id,value:v});}
  for(const id of before.keys())if(!after.has(id))removed.push(id);
  collections[k]={upserts,removed,...(full.includes(k)?{order:(next[k]||[]).map(v=>v.id)}:{})};
 }
 return {kind:'auxiliary',collections,selection:patch.selection,diagnostics:patch.diagnostics};
}
export function mergeAuxiliaryCommand(state,capture,result){
 // The existing store is the only live commit point. A stale read set cannot
 // silently overwrite a newer synchronous compatibility operation.
 if(state.model!==capture.model)throw Error('Engineering model changed during operation; repeat the requested edit');
 const model={...state.model};
 for(const [k,d] of Object.entries(result.collections)){
  const old=model[k]||[],positions=recordPositions(old);
  if(!d.order&&!d.removed.length){
   const replacements=[],appended=[];
   for(const e of d.upserts){const i=positions.get(e.id),v=e.delta?applyRouteRecordDelta(old[i],e.delta):e.value;if(i===undefined)appended.push(v);else replacements.push([i,v]);}
   const updated=replaceFixedRecords(old,replacements);
   model[k]=appended.length?updated.concat(appended):updated;continue;
  }
  const index=new Map(old.map(v=>[v.id,v])),existingIds=new Set(index.keys());
  for(const id of d.removed)index.delete(id);
  for(const e of d.upserts)index.set(e.id,e.delta?applyRouteRecordDelta(index.get(e.id),e.delta):e.value);
  const order=d.order||[...old.filter(v=>index.has(v.id)).map(v=>v.id),...d.upserts.filter(e=>!existingIds.has(e.id)).map(e=>e.id)];
  model[k]=order.map(id=>index.get(id));
 }
 const diagnostics={...state.diagnostics,...((fittings.has(capture.request.command.type)||capture.request.command.type===CommandTypes.EDIT_AUTHORED_EQUIPMENT)?{networkWarnings:result.diagnostics?.networkWarnings||[]}:{}),...(capture.request.command.type===CommandTypes.RECOVER_LEGACY_FITTINGS?{legacyFittingRecovery:result.diagnostics?.legacyFittingRecovery??0,networkWarnings:result.diagnostics?.networkWarnings||[]}:{}),metrics:{...state.diagnostics?.metrics,lastRouteId:result.diagnostics?.metrics?.lastRouteId??state.selection?.activeRouteId,lastCommandType:capture.request.command.type}};
 return {model,selection:result.selection||state.selection,diagnostics};
}

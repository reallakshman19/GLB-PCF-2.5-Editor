import {normalizeHostedInsertion} from '../../editor/hosted-insertion-command.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {normalizePoint,normalizeAxisDelta} from '../../editor/coordinate-normalizer.js';
import {uid} from '../../editor/route-engine-utils.js';
// Browser shell mutations use the ordered live authority. Return the same
// semantic values as the old synchronous wrappers, now as commit promises.
export function createViewerEngineeringCommands(getEngine){
 const engine=()=>{const e=getEngine();if(!e)throw Error('Route engine not initialized');return e;};
 const routeId=(e,id)=>id||e.getActiveRoute()?.id;
 async function dispatch(type,payload,meta,project){
  const e=engine(),result=await e.executeAsync(createCommand(type,payload(e),meta));return result?project(e,result):null;
 }
 const routeResult=(e,r)=>r;
 const add=(payload,meta={})=>dispatch(CommandTypes.ROUTE_SEGMENT_ADD,e=>({...payload,...(payload.dx!=null||payload.dy!=null||payload.dz!=null?normalizeAxisDelta(payload):{}),routeId:routeId(e,payload.routeId)}),meta,routeResult);
 const vertical=(len,id,meta,sign)=>{
  const value=Number(len);if(!Number.isFinite(value)||value<=0)return Promise.reject(Error('Vertical length requires a positive number'));
  return add({routeId:id,dx:0,dy:0,dz:value*sign},{...meta,source:meta.source||(sign>0?'route-engine-rise':'route-engine-drop')});
 };
 return {
  async executeEditorCommand(command){
   const e=engine(),p=command.payload||{},type=command.type;
   const scoped=type.startsWith('ROUTE_')||[CommandTypes.INSERT_PIPE_ATTACHMENT,CommandTypes.DELETE_PIPE_ATTACHMENT,CommandTypes.SET_ENGINEERING_PROPERTY,CommandTypes.EXTEND_TEE_BRANCH,CommandTypes.SET_SUPPORT_RESTRAINT].includes(type);
   const creating=type===CommandTypes.ROUTE_START||type===CommandTypes.ROUTE_POLYLINE_CREATE;
   const next=scoped?{...command,payload:{...p,routeId:p.routeId||(creating?uid('route'):routeId(e))}}:command;
   return await e.executeAsync(next)?e.getState():null;
  },
  startRouteAt:(point,spec={},meta={})=>dispatch(CommandTypes.ROUTE_START,()=>({...normalizePoint(point),spec,routeId:meta.routeId||uid('route')}),meta,(e,r)=>r.id),
  addRouteDelta:add,
  addRouteToPoint:(id,point,meta={})=>add({routeId:id,to:normalizePoint(point)},meta),
  riseRoute:(len,id=null,meta={})=>vertical(len,id,meta,1),
  dropRoute:(len,id=null,meta={})=>vertical(len,id,meta,-1),
  async insertRouteComponent(payload,meta={}){
   const e=engine(),command=normalizeHostedInsertion(createCommand(CommandTypes.INSERT_COMPONENT,payload,meta));
   if(!await e.executeAsync(command))return null;
   return command.type===CommandTypes.INSERT_PIPE_ATTACHMENT?e.getDerivedComponents().filter(c=>c.id===command.payload.id):e.getInlineComponents();
  }
 };
}

import {ASYNC_ROUTE_CONTEXT} from './macro-prepared-route.js';
import {buildPipelineSpec} from './macro-draft-parity.js';
import {newRouteSpec} from '../core/engineering/project-defaults.js';
import {physicalGeometryFields} from '../core/engineering/physical-dimensions.js';
import {engineeringAttributes} from '../core/engineering/engineering-properties.js';
import {routeDependencies,routeNode,routeSegment} from '../core/engineering/route-dependencies.js';
import {routeSegmentToComponent,routeAttachmentToComponent} from '../editor/route-engine-utils.js';
export const liveEngineeringMacro=ctx=>Boolean(ctx[ASYNC_ROUTE_CONTEXT]&&ctx.getRouteEngine?.());
export const positiveMacroNumber=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
function mergedOptions(opts,ctx){return {...ctx.routeState?.opts,...opts};}
export function macroSpec(opts,ctx){
 const base=ctx.getRouteEngine?.()?.getProjectDefaults?.()||{},o=mergedOptions(opts,ctx),explicit=buildPipelineSpec(o,{...ctx,defaultMat:undefined});
 if(o.OD1!==undefined)explicit.odMm=positiveMacroNumber(o.OD1);
 if(Object.hasOwn(explicit,'odMm')&&explicit.odMm!==base.odMm&&!Object.hasOwn(explicit,'wallThicknessMm'))explicit.wallThicknessMm=null;
 return newRouteSpec(base,explicit);
}
export function macroNominalBore(opts,ctx){
 const o=mergedOptions(opts,ctx),spec=macroSpec(opts,ctx);
 return positiveMacroNumber(o.BORE??o.DN??spec.size);
}
export function macroPhysicalFields(opts,ctx){
 if(!liveEngineeringMacro(ctx))return {};
 const spec=macroSpec(opts,ctx),o=mergedOptions(opts,ctx),extras={};
 for(const [key,raw] of [['branchOdMm',o['BRANCH-OD']??o.BRANCH_OD],['branchWallThicknessMm',o['BRANCH-WALL']??o.BRANCH_WALL],['reducerSmallOdMm',o.OD2],['reducerSmallWallThicknessMm',o.WALL2]]){
  const value=positiveMacroNumber(raw);if(value!==null)extras[key]=value;
 }
 return physicalGeometryFields({...spec,...extras});
}
export function macroEngineeringAttributes(opts,ctx,extra){
 const spec=macroSpec(opts,ctx),out={...engineeringAttributes({},spec),'PIPELINE-REFERENCE':spec.pipeline||spec.pipelineRef||'',...extra};
 for(const key of Object.keys(out))if(out[key]===null||out[key]===undefined||out[key]==='null'||out[key]==='NaN'||out[key]==='')delete out[key];
 return out;
}
// LAST may hold identity-only route records or committed component snapshots.
// Resolve canonical current geometry only for the requested records.
export function currentMacroLast(ctx){
 if(!liveEngineeringMacro(ctx))return ctx.lastEntities||[];
 const engine=ctx.getRouteEngine(),routes=new Map(engine.getRoutes().map(r=>[r.id,r])),inline=new Map(engine.getInlineComponents().map(c=>[c.id,c]));
 return (ctx.lastEntities||[]).map(c=>{
  const routeId=c.routeId||c.attributes?.ROUTE_ID||c.metadata?.source?.routeId,segmentId=c.segmentId||c.attributes?.SEGMENT_ID||c.metadata?.source?.segmentId,attachmentId=c.attributes?.ENGINEERING_ATTACHMENT_ID;
  const route=routes.get(routeId);
  if(segmentId||attachmentId){
   if(!route)throw Error('LAST route was removed; select an existing entity');
   const index=routeDependencies(route),nodes=new Proxy(Object.create(null),{get:(_,id)=>routeNode(route,id,index)});
   if(segmentId){const s=routeSegment(route,segmentId,index);if(s)return routeSegmentToComponent(route,s,nodes);}
   else{const e=route.engineering?.[index.attachments.get(attachmentId)];if(e)return routeAttachmentToComponent(route,e,{nodes:{get:id=>routeNode(route,id,index)},segments:{get:id=>routeSegment(route,id,index)}});}
   throw Error('LAST component was removed; select an existing entity');
  }
  const current=inline.get(c.id);if(current)return current;
  if(c.geometry&&!routeId)return c;throw Error('LAST component has no current physical record');
 });
}

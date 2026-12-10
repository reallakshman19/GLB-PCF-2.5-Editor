import {routeDependencies} from '../core/engineering/route-dependencies.js';
import {inheritElevation} from '../editor/route-elevation.js';
import {catalogueCornerQuery,catalogueBendFromResolution} from './catalogue-corner.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
const finiteInput=v=>String(v??'').trim()===''?NaN:Number(v);
export function planCatalogueRiser(route,draft){
 const rise=String(draft.riseMm??'').trim()===''?0:finiteInput(draft.riseMm),lateral=String(draft.lateralMm??'').trim()===''?0:finiteInput(draft.lateralMm),run=finiteInput(draft.runMm),offset=Math.hypot(rise,lateral);
 if(!Number.isFinite(offset)||offset===0||!Number.isFinite(run)||run<=0)throw Error('Enter a signed rise and/or lateral offset and positive continuation length');
 const a=route?.nodes?.at(-1);if(!a)throw Error('Start from an existing horizontal route endpoint');
 const d=routeDependencies(route),incident=d.incident.get(a.id)||[],s=incident.length===1?route.segments[d.segments.get(incident[0])]:null;
 const p=s?.to===a.id?route.nodes[d.nodes.get(s.from)]:null;
 const l=p&&Math.hypot(a.x-p.x,a.y-p.y);
 if(!p||!(l>0)||Math.abs(a.z-p.z)>1e-7)throw Error('Parallel riser starts from an unambiguous horizontal incoming pipe; use ordinary routing for other directions');
 // Left of incoming XY direction is positive lateral offset. Both corners
 // are 90 degrees in the actual plane spanned by incoming and offset.
 const up=inheritElevation({x:a.x-(a.y-p.y)*lateral/l,y:a.y+(a.x-p.x)*lateral/l,z:a.z+rise},a);
 const end=inheritElevation({x:up.x+(a.x-p.x)*run/l,y:up.y+(a.y-p.y)*run/l,z:up.z},up);
 return {up,end,rise,lateral,offset,run,incomingLength:l,query:catalogueCornerQuery(route,a,up,draft)};
}
export function riserCommands(route,plan,resolution){
 let bend=catalogueBendFromResolution(plan.query,resolution);
 if(bend?.source&&!(bend.source.centerToEnd<plan.incomingLength-1e-6&&2*bend.source.centerToEnd<plan.offset-1e-6&&bend.source.centerToEnd<plan.run-1e-6)){
  bend={catalogue:true,angle:90,radiusMm:null,sourceWarning:'Two catalogue tangent takeouts exceed the requested riser or run; original centerline retained'};
 }
 return [plan.up,plan.end].map(to=>createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId:route.id,to,...(bend?{bend}:{})},{source:'hud-riser'}));
}
export async function commitPreparedRiser(state,shellApi,isCurrent){
 const e=shellApi.getRouteEngine(),draft=state.draft||{},route=e.getRoutes().find(r=>r.id===(draft.routeId||e.getActiveRoute()?.id));
 const plan=planCatalogueRiser(route,draft);
 let resolved;
 if(plan.query){try{await shellApi.prepareCatalogue?.('ELBOW');resolved=shellApi.resolveComponent?.(plan.query);}catch(error){resolved={warnings:[String(error.message||error)]};}}
 if(!isCurrent())return null;
 if(e.getRoutes().find(r=>r.id===route.id)!==route)throw Error('Route changed during catalogue lookup; repeat the requested edit');
 const next=await e.executePrepared(riserCommands(route,plan,resolved),{isCurrent});
 if(!next)return null;
 const added=(next.engineering||[]).slice((route.engineering||[]).length);
 return {routeId:route.id,anchorPoint:next.nodes.at(-1),previewPoint:next.nodes.at(-1),lastLengthMm:plan.run,warnings:added.map(f=>f.warning).filter(Boolean)};
}

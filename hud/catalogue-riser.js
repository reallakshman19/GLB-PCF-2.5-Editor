import {routeDependencies} from '../core/engineering/route-dependencies.js';
import {inheritElevation} from '../editor/route-elevation.js';
import {catalogueCornerQuery,catalogueBendFromResolution} from './catalogue-corner.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
const finiteInput=v=>String(v??'').trim()===''?NaN:Number(v);
export function planCatalogueRiser(route,draft){
 const angle=Number(draft.offsetAngle??90);
 if(![45,90].includes(angle))throw Error('Select a 45° or 90° offset');
 const a=route?.nodes?.at(-1);if(!a)throw Error('Start from an existing horizontal route endpoint');
 const d=routeDependencies(route),incident=d.incident.get(a.id)||[],s=incident.length===1?route.segments[d.segments.get(incident[0])]:null;
 const p=s?.to===a.id?route.nodes[d.nodes.get(s.from)]:null,l=p&&Math.hypot(a.x-p.x,a.y-p.y);
 if(!p||!(l>0)||Math.abs(a.z-p.z)>1e-7)throw Error('Offset starts from an unambiguous horizontal incoming pipe; use ordinary routing for other directions');
 const ux=(a.x-p.x)/l,uy=(a.y-p.y)/l;
 let rise=String(draft.riseMm??'').trim()===''?0:finiteInput(draft.riseMm),lateral=String(draft.lateralMm??'').trim()===''?0:finiteInput(draft.lateralMm),run=finiteInput(draft.runMm),target=null;
 if(draft.offsetMode==='target'){
  const q=[draft.targetX,draft.targetY,draft.targetZ].map(finiteInput);
  if(!q.every(Number.isFinite))throw Error('Enter all three absolute destination coordinates');
  if(a.elevationBasis==='UNRESOLVED'||p.elevationBasis==='UNRESOLVED')throw Error('Destination routing needs a resolved inlet elevation; use relative offset or resolve inlet CL');
  target={x:q[0],y:q[1],z:q[2]};
  const dx=target.x-a.x,dy=target.y-a.y;
  rise=target.z-a.z;lateral=-uy*dx+ux*dy;
  const travel=Math.hypot(rise,lateral),advance=angle===90?0:travel;
  run=ux*dx+uy*dy-advance;
 }
 const offset=Math.hypot(rise,lateral),advance=angle===90?0:offset,diagonal=Math.hypot(offset,advance);
 if(!Number.isFinite(offset)||offset<=1e-6||!Number.isFinite(run)||run<=1e-6)throw Error('Offset needs nonzero lateral/rise and positive parallel continuation; revise destination or select another angle');
 const up=inheritElevation({x:a.x+ux*advance-uy*lateral,y:a.y+uy*advance+ux*lateral,z:a.z+rise},a);
 const end=target||inheritElevation({x:up.x+ux*run,y:up.y+uy*run,z:up.z},up);
 return {up,end,rise,lateral,offset,run,advance,diagonal,angle,incomingLength:l,query:catalogueCornerQuery(route,a,up,draft)};
}
export function describeOffsetDraft(route,draft){
 try{const p=planCatalogueRiser(route,draft);return `${p.angle}° · diagonal ${p.diagonal.toFixed(2)} mm · advance ${p.advance.toFixed(2)} mm · outlet run ${p.run.toFixed(2)} mm`;}catch(e){return String(e.message||e);}
}
export function riserCommands(route,plan,resolution){
 let bend=catalogueBendFromResolution(plan.query,resolution);
 if(bend?.source&&!(bend.source.centerToEnd<plan.incomingLength-1e-6&&2*bend.source.centerToEnd<plan.diagonal-1e-6&&bend.source.centerToEnd<plan.run-1e-6)){
  bend={catalogue:true,angle:plan.angle,radiusMm:null,sourceWarning:'Two catalogue tangent takeouts exceed the requested riser or run; original centerline retained'};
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

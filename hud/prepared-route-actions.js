import {catalogueCornerQuery,catalogueBendFromResolution} from './catalogue-corner.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {uid} from '../editor/route-engine-utils.js';
import {parseHudLineCommand} from './hud-line-command-parser.js';
import {buildLineCommandFromDraft} from './hud-line-professional.js';
import {getActiveRouteAnchor,computePreviewPoint} from './hud-line-draw.js';
import {clampLength} from './hud-format.js';

export async function commitPreparedLine(state,shellApi,isCurrent){
  const engine=shellApi.getRouteEngine(),draft=state.draft||{};
  const axis=String(draft.axis||state.axisLock||'X').toUpperCase(),sign=draft.sign<0?-1:1;
  const length=clampLength(draft.lengthMm,1000),anchor=draft.anchorPoint||getActiveRouteAnchor(shellApi);
  const text=String(draft.commandText||'').trim()||buildLineCommandFromDraft({...draft,anchorPoint:anchor,axis,sign,lengthMm:length});
  const parsed=parseHudLineCommand(text,anchor,axis),meta={source:'hud-enter'};
  const active=draft.routeId||engine.getActiveRoute()?.id;
  const routeId=active||uid('route'),commands=[];
  if(!active)commands.push(createCommand(CommandTypes.ROUTE_START,{...parsed.fromPoint,routeId,spec:{size:draft.size||draft.bore||'',rating:draft.rating||'',pipelineRef:draft.pipelineRef||''}},{source:'hud-start-route'}));
  let bend;
  if(active){
    const activeRoute=engine.getRoutes().find(r=>r.id===routeId),current=activeRoute?.nodes?.at(-1);
    if(!current||Math.hypot(current.x-anchor.x,current.y-anchor.y,current.z-anchor.z)>1e-5)throw Error('Route endpoint changed; refresh the route anchor');
    const query=catalogueCornerQuery(activeRoute,current,parsed.toPoint,draft);
    if(query){let result;try{await shellApi.prepareCatalogue?.('ELBOW');result=shellApi.resolveComponent?.(query);}catch(error){result={warnings:[String(error.message||error)]};}
      if(!isCurrent())return null;
      if(engine.getRoutes().find(r=>r.id===routeId)!==activeRoute)throw Error('Route changed during catalogue lookup; repeat the requested edit');
      bend=catalogueBendFromResolution(query,result);
    }
  }
  commands.push(createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId,to:parsed.toPoint,...(bend?{bend}:{})},{...meta,mode:parsed.mode,commandText:parsed.commandText}));
  const route=await engine.executePrepared(commands,{isCurrent});
  if(!route)return null;
  const nextAnchor=route.nodes.at(-1);
  return {routeId,anchorPoint:nextAnchor,previewPoint:computePreviewPoint(nextAnchor,axis,parsed.lengthMm||length,sign),lastLengthMm:parsed.lengthMm||length,parsed,warnings:bend?(route.engineering?.at(-1)?.warning?[route.engineering.at(-1).warning]:[]):[]};
}
export function commitPreparedPolyline(engine,payload,isCurrent){
  return engine.executePrepared([createCommand(CommandTypes.ROUTE_POLYLINE_CREATE,{
    routeId:uid('route'),points:payload.points,spec:{routeId:payload.routeId||undefined,pipelineRef:payload.pipelineRef||undefined}
  },{source:'hud-polyline'})],{isCurrent});
}
export function commitPreparedBreak(engine,routeId,segmentId,point,isCurrent){
  return engine.executePrepared([createCommand(CommandTypes.ROUTE_BREAK,{routeId,segmentId,point},{source:'hud-break'})],{isCurrent});
}

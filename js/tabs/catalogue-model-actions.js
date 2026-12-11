import {resolveClassBranchPipe} from '../../core/engineering/class-branch-pipe.js';
import {catalogueRouteCommands} from '../../core/engineering/catalogue-route-plan.js';
import {cataloguePipeRoutePayload} from '../../core/engineering/catalogue-authoring.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
export function catalogueModelActions({getEngine,getSelected,isCadActive,status,getResolver}){
 const context=target=>{
  const engine=getEngine(),model=engine.getState().model,routeId=target.attributes?.ROUTE_ID,segmentId=target.attributes?.SEGMENT_ID;
  const current=()=>getEngine()===engine&&engine.getState().model===model&&getSelected()?.id===target.id&&!isCadActive();
  if(!current()||!routeId||!segmentId)throw Error('Select an authored pipe span in Piping mode');
  return {engine,model,routeId,segmentId,current};
 };
 return {
  getCatalogueClasses:()=>getEngine()?.getState().model.specifications||[],
  async onCreatePipe(row,a,b,routePlan){
   if(isCadActive())throw Error('Use Piping mode to create an engineering route');
   const engine=getEngine(),model=engine.getState().model,template=routePlan?.classId?model.specifications?.find(t=>t.id===routePlan.classId):null,plan=routePlan?catalogueRouteCommands(row,routePlan.points,routePlan.elbows,template):null,payload=cataloguePipeRoutePayload(row,a,b),command=createCommand(CommandTypes.ROUTE_POLYLINE_CREATE,payload,{source:'catalogue-pipe'});command.payload.routeId=command.id;
   if(routePlan?.classId&&!template)throw Error('Selected class no longer exists; select again');
   const next=await engine.executePrepared(plan?.commands??[command],{isCurrent:()=>getEngine()===engine&&engine.getState().model===model&&!isCadActive()});
   if(next)status(['Source pipe route created',...(plan?.warnings||[]),...(engine.getState().diagnostics?.networkWarnings||[])].join('; '),'active');return Boolean(next);
  },
  async onApplyPipe(row,target){
   const c=context(target),result=await c.engine.executeNetwork({type:'applyCataloguePipe',routeId:c.routeId,segmentId:c.segmentId,row},{isCurrent:c.current});
   if(result)status(result.warnings?.join('; ')||'Exact catalogue pipe applied; review connected fitting dimensions','active');
   return Boolean(result);
  },
  async onPreviewBranchPipe(row,target){
   const c=context(target),route=c.model.routes.find(r=>r.id===c.routeId),result=await resolveClassBranchPipe(route,row,getResolver());
   if(!c.current())return {row:null,warnings:['Selection or class changed; refresh source preview']};
   return result;
  },
  async onBranchOutlet(outlet,stationMm,target){
   const c=context(target);
   if(outlet.branchUseClass){const r=c.model.routes.find(r=>r.id===c.routeId),resolved=await resolveClassBranchPipe(r,outlet.row,getResolver());if(!c.current())return false;if(!resolved.row){status(resolved.warnings.join('; '),'active');return false;}outlet={...outlet,branchPipe:resolved.row};}
   const command=createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{component:'OLET',routeId:c.routeId,segmentId:c.segmentId,stationMm,outlet},{source:'catalogue-outlet'});command.payload.id=command.id;
   const next=await c.engine.executePrepared([command],{isCurrent:c.current}),route=c.engine.getRoutes().find(r=>r.id===c.routeId),inserted=route?.engineering?.some(e=>e.id===command.id);
   status((inserted?'Authored outlet and saddle placed. ':'Host unchanged. ')+(c.engine.getState().diagnostics?.networkWarnings||[]).join('; '),'active');return Boolean(next&&inserted);
  },
  async onAssembly(assembly,stationMm,target){
   if(target.attributes?.['ASSEMBLY-ID']){
    const engine=getEngine(),model=engine.getState().model,routeId=target.attributes.ROUTE_ID,id=target.attributes.ENGINEERING_ATTACHMENT_ID,assemblyId=target.attributes['ASSEMBLY-ID'];
    const current=()=>getEngine()===engine&&engine.getState().model===model&&getSelected()?.id===target.id&&!isCadActive();if(!current())throw Error('Selection changed; reopen catalogue');
    const before=engine.getRoutes().find(r=>r.id===routeId),result=await engine.executePrepared([createCommand(CommandTypes.REPLACE_PIPE_FITTING,{routeId,id,assembly},{source:'catalogue-assembly-replacement'})],{isCurrent:current}),after=engine.getRoutes().find(r=>r.id===routeId),changed=after!==before&&after?.engineering.some(e=>e.payload?.assemblyId===assemblyId)&&engine.getState().diagnostics?.networkWarnings?.some(w=>w.startsWith('Assembly replaced atomically'));
    status((engine.getState().diagnostics?.networkWarnings||[]).join('; '),'active');return Boolean(result&&changed);
   }
   const c=context(target),command=createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{component:'VALVE',routeId:c.routeId,segmentId:c.segmentId,stationMm,assembly},{source:'catalogue-assembly'});
   command.payload.id=command.id;
   const next=await c.engine.executePrepared([command],{isCurrent:c.current}),route=c.engine.getRoutes().find(r=>r.id===c.routeId);
   const count=(route?.engineering||[]).filter(e=>e.payload?.assemblyId===command.id).length;
   const warnings=c.engine.getState().diagnostics?.networkWarnings||[];
   status((count?count+' connected assembly components inserted. ':'Host unchanged. ')+warnings.join('; '),'active');
   return Boolean(next&&count===(['FLANGE_PAIR','TERMINAL_BLIND'].includes(assembly.kind)?3:5));
  }
 };
}

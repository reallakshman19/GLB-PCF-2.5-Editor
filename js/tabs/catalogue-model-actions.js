import {createCommand,CommandTypes} from '../../editor/command-types.js';
export function catalogueModelActions({getEngine,getSelected,isCadActive,status}){
 const context=target=>{
  const engine=getEngine(),model=engine.getState().model,routeId=target.attributes?.ROUTE_ID,segmentId=target.attributes?.SEGMENT_ID;
  const current=()=>getEngine()===engine&&engine.getState().model===model&&getSelected()?.id===target.id&&!isCadActive();
  if(!current()||!routeId||!segmentId)throw Error('Select an authored pipe span in Piping mode');
  return {engine,model,routeId,segmentId,current};
 };
 return {
  async onApplyPipe(row,target){
   const c=context(target),result=await c.engine.executeNetwork({type:'applyCataloguePipe',routeId:c.routeId,segmentId:c.segmentId,row},{isCurrent:c.current});
   if(result)status(result.warnings?.join('; ')||'Exact catalogue pipe applied; review connected fitting dimensions','active');
   return Boolean(result);
  },
  async onAssembly(assembly,stationMm,target){
   const c=context(target),command=createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{component:'VALVE',routeId:c.routeId,segmentId:c.segmentId,stationMm,assembly},{source:'catalogue-assembly'});
   command.payload.id=command.id;
   const next=await c.engine.executePrepared([command],{isCurrent:c.current}),route=c.engine.getRoutes().find(r=>r.id===c.routeId);
   const count=(route?.engineering||[]).filter(e=>e.payload?.assemblyId===command.id).length;
   const warnings=c.engine.getState().diagnostics?.networkWarnings||[];
   status((count?count+' connected assembly components inserted. ':'Host unchanged. ')+warnings.join('; '),'active');
   return Boolean(next&&count===5);
  }
 };
}

import {createCommand,CommandTypes} from '../editor/command-types.js';
import {uid} from '../editor/route-engine-utils.js';
import {ASYNC_ROUTE_CONTEXT,afterRouteOperation} from './macro-prepared-route.js';
import {parseMacroRouteKv,routeEngineOrThrow,routeIdFromOptsOrActive} from './macro-route-edit-results.js';
export function registerEngineeringAttachmentMacros(register){
 const insert=(args,ctx,supportOnly=false)=>{
  const {opts,values}=parseMacroRouteKv(args),engine=routeEngineOrThrow(ctx),routeId=routeIdFromOptsOrActive(engine,opts,'PIPE_ATTACHMENT',ctx);
  const component=supportOnly?'SUPPORT':String(opts.TYPE||values[0]||'').toUpperCase();
  if(!['VALVE','FLANGE','TEE','REDUCER','SUPPORT'].includes(component))throw Error('PIPE_ATTACHMENT requires VALVE, FLANGE, TEE, REDUCER or SUPPORT');
  const segmentId=opts.SEGMENT||opts.SEGMENT_ID,stationMm=opts.STATION;
  if(!segmentId)throw Error('Specify SEGMENT=pipe-segment-id');
  const id=opts.ID||opts.NAME||uid('attached'),payload={routeId,segmentId,id,component,stationMm,subtype:opts.SUBTYPE||opts.KIND||'',supportType:opts.KIND,supportName:opts.NAME,
   length:opts.LENGTH,branchLength:opts.BRANCH_LENGTH,branchSize:opts.BRANCH_SIZE,facing:opts.FACING||'AUTO',isonote:opts.ISONOTE,provenance:'macro-manual'};
  // Missing optional property values inherit from the host route.
  for(const [key,option] of [['size','SIZE'],['schedule','SCHEDULE'],['pipingClass','PIPING_CLASS'],['rating','RATING'],['material','MATERIAL'],['insulation','INSULATION']])if(opts[option]!==undefined)payload[key]=opts[option];
  const command=createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,payload,{source:'macro-pipe-attachment'});
  const result=ctx[ASYNC_ROUTE_CONTEXT]&&engine.executePrepared?engine.executePrepared([command]):engine.execute(command);
  return afterRouteOperation(result,value=>{
   if(!value)throw Error('Pipe attachment cancelled');
   const c=engine.getDerivedComponents().find(x=>x.id===id),warnings=c?.metadata?.warnings||[];
   return {message:component+' attached: '+id+(warnings.length?' · '+warnings.join('; '):''),routeId,segmentId,attachmentId:id,warnings};
  });
 };
 register('PIPE_ATTACHMENT',(args,ctx)=>insert(args,ctx));
 register('PIPE_SUPPORT',(args,ctx)=>insert(args,ctx,true));
}

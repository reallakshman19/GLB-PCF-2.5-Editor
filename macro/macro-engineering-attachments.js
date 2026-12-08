import {createCommand,CommandTypes} from '../editor/command-types.js';
import {physicalGeometryFields} from '../core/engineering/physical-dimensions.js';
import {routeDependencies,routeNode,routeSegment} from '../core/engineering/route-dependencies.js';
import {routeAttachmentToComponent} from '../editor/route-engine-utils.js';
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
   length:opts.LENGTH,branchLength:opts.BRANCH_LENGTH,branchSize:opts.BRANCH_SIZE,facing:opts.FACING||'AUTO',branchDirection:opts.BRANCH_DIRECTION,eccentricFacing:opts.ECCENTRIC_FACING,eccentricDirection:opts.ECCENTRIC_DIRECTION,isonote:opts.ISONOTE,provenance:'macro-manual'};
  // Missing optional property values inherit from the host route.
  for(const [key,option] of [['size','SIZE'],['schedule','SCHEDULE'],['pipingClass','PIPING_CLASS'],['rating','RATING'],['material','MATERIAL'],['insulation','INSULATION']])if(opts[option]!==undefined)payload[key]=opts[option];
  const dimensions={};for(const [k,v] of Object.entries(opts)){const name=k.toUpperCase().replaceAll('_','');const field=['odMm','wallThicknessMm','branchOdMm','branchWallThicknessMm','reducerSmallOdMm','reducerSmallWallThicknessMm','faceToFaceMm','flangeOdMm','flangeThicknessMm','flangeBoreMm','flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm','flangeBoltCircleMm','flangeBoltHoleMm','flangeBoltCount','flangeBoltClockDeg','valveProfile','valveSections','valveBodyOdMm','valveBoreMm','valveEndOdMm','valveBodyLengthMm','valveEndLengthMm','supportProfile','supportPrismVertices','supportPrismHoles','supportSolidParts','supportUnionMaxWork','supportUnionToleranceUm','supportPlateLengthMm','supportPlateWidthMm','supportPlateThicknessMm','supportPlateOffsetMm','supportPlateAzimuthDeg'].find(s=>s.toUpperCase()===name);if(field)dimensions[field]=v;}
  Object.assign(payload,physicalGeometryFields(dimensions));if(payload.length==null&&payload.faceToFaceMm>0)payload.length=payload.faceToFaceMm;
  const command=createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,payload,{source:'macro-pipe-attachment'});
  const result=ctx[ASYNC_ROUTE_CONTEXT]&&engine.executePrepared?engine.executePrepared([command]):engine.execute(command);
  return afterRouteOperation(result,value=>{
   if(!value)throw Error('Pipe attachment cancelled');
   const route=engine.getRoutes().find(r=>r.id===routeId),index=route&&routeDependencies(route),record=route?.engineering?.[index?.attachments.get(id)];
   const c=record&&routeAttachmentToComponent(route,record,{nodes:{get:n=>routeNode(route,n,index)},segments:{get:s=>routeSegment(route,s,index)}}),warnings=c?.metadata?.warnings||[];if(c)ctx.lastEntities=[c];
   return {message:component+' attached: '+id+(warnings.length?' · '+warnings.join('; '):''),routeId,segmentId,attachmentId:id,warnings};
  });
 };
 register('PIPE_ATTACHMENT',(args,ctx)=>insert(args,ctx));
 register('PIPE_SUPPORT',(args,ctx)=>insert(args,ctx,true));
 register('TEE_BRANCH',(args,ctx)=>{const {opts,values}=parseMacroRouteKv(args),engine=routeEngineOrThrow(ctx),routeId=routeIdFromOptsOrActive(engine,opts,'TEE_BRANCH',ctx),id=opts.ID||values[0],raw=opts.DELTA||values[1];if(!id||!raw)throw Error('Usage: TEE_BRANCH ID=tee-id DELTA=dx,dy,dz');const d=String(raw).split(',').map(Number);if(d.length!==3||d.some(v=>!Number.isFinite(v)))throw Error('Specify finite XYZ branch displacement');const command=createCommand(CommandTypes.EXTEND_TEE_BRANCH,{routeId,id,dx:d[0],dy:d[1],dz:d[2],nodeId:uid('node'),segmentId:uid('segment')},{source:'macro-tee-branch'});return afterRouteOperation(ctx[ASYNC_ROUTE_CONTEXT]?engine.executePrepared([command]):engine.execute(command),route=>({message:'Tee branch extended: '+id,routeId,attachmentId:id,segmentId:command.payload.segmentId}));});
}

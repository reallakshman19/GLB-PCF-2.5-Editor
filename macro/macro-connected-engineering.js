import {createCommand,CommandTypes} from '../editor/command-types.js';
import {ASYNC_ROUTE_CONTEXT,afterRouteOperation} from './macro-prepared-route.js';
import {parseMacroRouteKv,routeEngineOrThrow,routeIdFromOptsOrActive} from './macro-route-edit-results.js';
import {PHYSICAL_DIMENSION_FIELDS} from '../core/engineering/physical-dimensions.js';
const bool=v=>{if(!/^(true|false)$/i.test(String(v)))throw Error('Expected TRUE or FALSE');return String(v).toLowerCase()==='true';};
const number=v=>{if(v===undefined||v===''||!Number.isFinite(Number(v)))throw Error('Enter finite number');return Number(v);};
const vector=v=>{const a=String(v??'').split(',').map(number);if(a.length!==3)throw Error('Enter XYZ vector');return {x:a[0],y:a[1],z:a[2]};};
function argsOf(args,ctx,name){const {opts,values}=parseMacroRouteKv(args),engine=routeEngineOrThrow(ctx);return {opts,values,engine,routeId:routeIdFromOptsOrActive(engine,opts,name,ctx)};}
function routeCommand(ctx,engine,type,payload,inline=false){
 const cmd=createCommand(type,payload,{source:'macro-connected-engineering'});
 const result=ctx[ASYNC_ROUTE_CONTEXT]?(inline?engine.executeAsync(cmd):engine.executePrepared([cmd])):engine.execute(cmd);
 return afterRouteOperation(result,v=>{if(!v)throw Error('Command not committed');const warnings=engine.getState().diagnostics?.networkWarnings||[];return {message:type+' applied'+(warnings.length?' · '+warnings.join('; '):''),routeId:payload.routeId,attachmentId:payload.id,warnings};});
}
function networkCommand(ctx,engine,command){
 const result=ctx[ASYNC_ROUTE_CONTEXT]?engine.executeNetwork(command):engine.executeNetworkSync(command);
 return afterRouteOperation(result,v=>{if(!v)throw Error('Network command not committed');const warnings=v.warnings||[];return {message:command.type+' applied'+(warnings.length?' · '+warnings.join('; '):''),routeId:command.routeId,warnings};});
}
const optionName=k=>k.replace(/([a-z])([A-Z])/g,'$1_$2').toUpperCase();
export function registerConnectedEngineeringMacros(register){
 register('SUPPORT_RESTRAINT',(args,ctx)=>{
  const {opts,engine,routeId}=argsOf(args,ctx,'SUPPORT_RESTRAINT'),id=opts.ID;
  if(!id)throw Error('Specify ID=support-id');
  const action=(opts.ACTION||'UPDATE').toLowerCase(),index=opts.INDEX===undefined?undefined:number(opts.INDEX),fields={};
  for(const k of ['kind','frame','direction'])if(opts[k.toUpperCase()]!==undefined){const v=opts[k.toUpperCase()].toUpperCase();fields[k]=v==='NULL'&&k==='direction'?null:v;}
  for(const k of ['gap','stiffness','load'])if(opts[k.toUpperCase()]!==undefined){const v=opts[k.toUpperCase()];fields[k]=v.toUpperCase()==='NULL'?null:number(v);}
  for(const k of ['vector','reference'])if(opts[k.toUpperCase()]!==undefined){const v=opts[k.toUpperCase()];fields[k]=v.toUpperCase()==='NULL'?null:vector(v);}
  if(opts.UNILATERAL!==undefined)fields.unilateral=bool(opts.UNILATERAL);
  const inline=opts.INLINE!==undefined&&bool(opts.INLINE);
  return routeCommand(ctx,engine,inline?CommandTypes.SET_INLINE_SUPPORT_RESTRAINT:CommandTypes.SET_SUPPORT_RESTRAINT,{routeId,id,action,index,fields},inline);
 });
 register('REPLACE_FITTING',(args,ctx)=>{
  const {opts,engine,routeId}=argsOf(args,ctx,'REPLACE_FITTING');if(!opts.ID||!opts.TYPE)throw Error('Specify ID and TYPE');
  const fields={};for(const k of ['subtype','branchSize','size','schedule']){const name=optionName(k);if(opts[name]!==undefined)fields[k]=opts[name];}
  for(const k of ['length','odMm',...PHYSICAL_DIMENSION_FIELDS]){const name=optionName(k);if(opts[name]!==undefined)fields[k]=number(opts[name]);}
  return routeCommand(ctx,engine,CommandTypes.REPLACE_PIPE_FITTING,{routeId,id:opts.ID,component:opts.TYPE.toUpperCase(),fields,retainDimensions:opts.RETAIN!==undefined&&bool(opts.RETAIN),branchPoint:opts.BRANCH_POINT!==undefined?vector(opts.BRANCH_POINT):undefined});
 });
 register('MOVE_BRANCH',(args,ctx)=>{const {opts,engine,routeId}=argsOf(args,ctx,'MOVE_BRANCH');if(!opts.SEGMENT||!opts.NODE)throw Error('Specify SEGMENT and NODE');const d=vector(opts.DELTA);return networkCommand(ctx,engine,{type:'moveBranch',routeId,segmentId:opts.SEGMENT,nodeId:opts.NODE,dx:d.x,dy:d.y,dz:d.z});});
 register('PROPAGATE_PIPE_SPEC',(args,ctx)=>{const {opts,engine,routeId}=argsOf(args,ctx,'PROPAGATE_PIPE_SPEC');if(!opts.SEGMENT)throw Error('Specify SEGMENT');return networkCommand(ctx,engine,{type:'propagatePipeSpec',routeId,segmentId:opts.SEGMENT,overwriteLocal:opts.OVERWRITE!==undefined&&bool(opts.OVERWRITE)});});
}

import {CommandTypes,createCommand} from '../editor/command-types.js';
import {uid} from '../editor/route-engine-utils.js';
import {createGuideAnnotation} from '../geometry/engineering-guide-annotation.js';
import {ASYNC_ROUTE_CONTEXT,afterRouteOperation} from './macro-prepared-route.js';
import {routeEngineOrThrow} from './macro-route-edit-results.js';

const dimensions=new Map([['LINEAR','DIM_LINEAR'],['ALIGNED','DIM_ALIGNED'],['ELEVATION','DIM_ELEVATION'],['RADIUS','DIM_RADIUS']]);
const usage='Usage: ENG_DIM LINEAR|ALIGNED|ELEVATION XYZ XYZ XYZ H=height_mm (RADIUS takes two XYZ points)';
const numeric=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
function scalar(token){
 if(!numeric.test(token)||!Number.isFinite(Number(token)))throw Error('Enter finite decimal coordinates and text height in mm');
 return Number(token);
}
function point(token){
 const cells=token.split(',');
 if(cells.length!==3)throw Error('Enter XYZ as three comma-separated coordinates in mm');
 const [x,y,z]=cells.map(scalar);return {x,y,z};
}

export function registerEngineeringDimensionMacros(register){
 register('ENG_DIM',(args,ctx)=>{
  const guideType=dimensions.get(args[0]?.toUpperCase());
  const count=guideType==='DIM_RADIUS'?2:3;
  if(!guideType||args.length!==count+2||!/^H=/i.test(args.at(-1)))throw Error(usage);
  const points=args.slice(1,-1).map(point),options={height:scalar(args.at(-1).slice(2))};
  createGuideAnnotation(guideType,points,options);
  const engine=routeEngineOrThrow(ctx),id=uid('guide');
  const command=createCommand(CommandTypes.GUIDE_CREATE,{id,guideType,points,options},{source:'macro-engineering-dimension'});
  const commit=ctx[ASYNC_ROUTE_CONTEXT]?engine.executeAsync(command):engine.execute(command);
  return afterRouteOperation(commit,()=>{
   const annotation=engine.getState().model.guides.find(g=>g.id===id)?.annotation;
   if(!annotation)throw Error('Engineering dimension was not committed');
   return {message:'Engineering dimension created: '+annotation.text,guideId:id,valueMm:annotation.value,guideType};
  });
 });
}

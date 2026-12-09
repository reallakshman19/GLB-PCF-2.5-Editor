// All adaptive limits are ceilings under the authored global settings.
// Fixed is the legacy strategy; partition and local only tighten, never
// expand a tolerance to consume an ambiguous small engineering feature.
export const toleranceModes=['fixed','partition','local'];
const keys=['endpointGapTol','overlapDedupTol','collinearOffsetTol','circleFitTol','ellipseFitTol','arcFitTol','polygonFitTol'];
export function chordLength(entity){const a=entity?.geometry?.start,b=entity?.geometry?.end;return a&&b?Math.hypot(b.x-a.x,b.y-a.y):0;}
export function medianLength(entities){
 const lens=entities.map(chordLength).filter(n=>Number.isFinite(n)&&n>0).sort((a,b)=>a-b);
 return lens.length?lens[Math.floor(lens.length/2)]:null;
}
export function adaptiveGap(options,length){
 const ceiling=Number(options.endpointGapTol);
 const f=Number(options.localScaleFraction);
 if(!Number.isFinite(length)||length<=0||!Number.isFinite(f)||f<=0||!Number.isFinite(ceiling)||ceiling<=0)return ceiling;
 return Math.min(ceiling,length*f);
}
export function scaledOptions(options,length){
 const cap=adaptiveGap(options,length),base=Number(options.endpointGapTol);
 if(!Number.isFinite(cap)||!(base>0)||cap>=base)return options;
 const scale=cap/base,out={...options};
 for(const key of keys)if(Number.isFinite(Number(options[key])))out[key]=Number(options[key])*scale;
 return out;
}
export function partitionOptions(options,entities){
 return options.toleranceMode==='partition'?scaledOptions(options,medianLength(entities)):options;
}
export function pathOptions(options,ids,byId){
 if(options.toleranceMode!=='local')return options;
 return scaledOptions(options,medianLength(ids.map(id=>byId.get(id))));
}
export function effectiveTolerance(type,opts){
 return type==='LINE'?opts.collinearOffsetTol:type==='CIRCLE'?opts.circleFitTol:type==='ARC'?opts.arcFitTol:type==='ELLIPSE'?opts.ellipseFitTol:opts.polygonFitTol;
}
export function simplifyTolerance(opts){
 return opts.toleranceMode==='fixed'?Math.max(.005,opts.overlapDedupTol*.5):Math.min(opts.polygonFitTol,opts.overlapDedupTol*.5);
}

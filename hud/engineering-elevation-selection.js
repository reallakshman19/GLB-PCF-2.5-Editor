import {elevationSummary} from '../editor/route-elevation.js';
import {segmentFrame} from '../core/engineering/pipe-attachments.js';
import {resolveInsertContext} from './hud-component-insert.js';
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const key=(r,s)=>JSON.stringify([r,s]);
export function selectInsertionCandidate(ctx,hit,shellApi){
 const route=shellApi.getRouteEngine()?.getRoutes().find(r=>r.id===hit.routeId),f=route&&segmentFrame(route,hit.segmentId);
 if(!f)return ctx;
 const station=clamp(Number(hit.station)||0,0,f.length),point={x:f.a.x+f.axis.x*station,y:f.a.y+f.axis.y*station,z:f.a.z+f.axis.z*station};
 const spec={...route.spec,...f.segment.properties};
 const next={...ctx,routeId:route.id,segmentId:f.segment.id,stationMm:station,pipeLength:f.length,point,selectedCandidate:key(route.id,f.segment.id),
  size:spec.size||ctx.size,rating:spec.rating||ctx.rating,schedule:spec.schedule||'',pipingClass:spec.pipingClass||'',insulation:spec.insulation||''};
 if(['size','rating','schedule'].some(k=>next[k]!==ctx[k])){next.manualFields={};next.provenance='default';}
 const resolved=resolveInsertContext(next,shellApi,{preserveManual:true}).insertContext;
 const datum=elevationSummary(f.a,f.b);if(datum)resolved.warnings=[...(resolved.warnings||[]),datum];
 if(hit.elevationAmbiguous)resolved.warnings=[...(resolved.warnings||[]),'Riser: choose station or elevation'];
 return resolved;
}
export function selectInsertionField(ctx,field,value,shellApi){
 if(field==='selectedCandidate'){
  const hit=ctx.candidates?.find(h=>key(h.routeId,h.segmentId)===value);
  return hit?selectInsertionCandidate(ctx,hit,shellApi):ctx;
 }
 if(!['stationMm','elevationMm'].includes(field))return null;
 const route=shellApi.getRouteEngine()?.getRoutes().find(r=>r.id===ctx.routeId),f=route&&segmentFrame(route,ctx.segmentId);
 if(!f)return {...ctx,[field]:value};
 const numeric=String(value).trim()===''?NaN:Number(value);
 const warnings=(ctx.warnings||[]).filter(w=>!w.startsWith('Requested station/elevation')),reject=message=>({...ctx,[field]:value,stationMm:ctx.stationMm,warnings:[...warnings,'Requested station/elevation '+message]});
 if(!Number.isFinite(numeric))return reject('must be a finite number; retained last valid station');
 if(field==='elevationMm'&&elevationSummary(f.a,f.b))return reject('has unresolved engineering datum; use station or resolve endpoints');
 if(field==='elevationMm'&&Math.abs(f.axis.z)<=1e-9&&Math.abs(numeric-f.a.z)>1e-6)return reject('does not match horizontal pipe elevation; retained last valid station');
 const station=field==='elevationMm'?(Math.abs(f.axis.z)>1e-9?(numeric-f.a.z)/f.axis.z:ctx.stationMm):numeric;
 if(!Number.isFinite(station)||station<0||station>f.length)return reject('outside selected pipe; retained last valid station');
 return {...ctx,stationMm:station,elevationMm:undefined,point:{x:f.a.x+f.axis.x*station,y:f.a.y+f.axis.y*station,z:f.a.z+f.axis.z*station},warnings};
}
export async function resolveElevationStack(shellApi,worldPt,preferred){
 let result,timer;
 try{
  result=await Promise.race([Promise.resolve(shellApi.queryRouteSpatial?.({x:worldPt.x,y:worldPt.y},{mode:'plan',tolerance:25,limit:40})),new Promise(r=>{timer=setTimeout(()=>r(null),80);})]);
 }catch{}finally{clearTimeout(timer);}
 const hits=result?.hits||[];
 const out=hits.slice();
 if(preferred&&!out.some(h=>h.routeId===preferred.routeId&&h.segmentId===preferred.segmentId))out.unshift(preferred);
 return {candidates:out,total:Math.max(out.length,result?.total||0)};
}
export function candidateOptions(candidates=[]){
 return candidates.map(h=>({value:key(h.routeId,h.segmentId),label:h.routeId.slice(0,12)+' · EL '+Math.round(h.elevationMin)+(Math.abs(h.elevationMax-h.elevationMin)>1e-6?'–'+Math.round(h.elevationMax):'')+' mm'}));
}

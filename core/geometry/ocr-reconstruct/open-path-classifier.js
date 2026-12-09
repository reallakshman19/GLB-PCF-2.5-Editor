import {fitCircularArc,douglasPeucker} from './shape-fitters.js';
import {fitPartialEllipse} from './ordered-conic.js';
import {effectiveTolerance,simplifyTolerance} from './adaptive-tolerances.js';
import {measureSourceDeviation,projectConicSample} from './source-deviation.js';

// A conic fitted to snapped vertices is a hypothesis, not a replacement
// until the original finite chord samples support its geometry and direction.
export function assessConicSource(spec,byId,opts){
 spec.fitTolerance=effectiveTolerance(spec.type,opts);
 const quality=measureSourceDeviation([spec],byId,opts);
 if(!quality.sampleCount||quality.overTolerance)return 'source-deviation';
 const angleLimit=opts.curveChordAngleTolDeg*Math.PI/180;
 for(const id of spec.sourceIds){
  const e=byId.get(id);if(e?.type!=='LINE')continue;
  const {start:a,end:b}=e.geometry;
  const u=projectConicSample(spec.geometry,a,spec.type==='ELLIPSE',spec.type==='ARC');
  const v=projectConicSample(spec.geometry,b,spec.type==='ELLIPSE',spec.type==='ARC');
  if(!u||!v)return 'source-deviation';
  const dx=b.x-a.x,dy=b.y-a.y,ex=v.x-u.x,ey=v.y-u.y;
  if(!Math.hypot(ex,ey))return 'chord-direction';
  const angle=Math.atan2(Math.abs(dx*ey-dy*ex),dx*ex+dy*ey);
  if(angle>angleLimit)return 'chord-direction';
 }
 return null;
}
function polyline(pts,meta,opts){
 return {type:'LWPOLYLINE',category:'POLYLINE',geometry:{vertices:pts.map(p=>({x:p.x,y:p.y,z:p.z||0,bulge:0})),closed:false,elevation:pts[0]?.z||0},attributes:{flags:0},...meta,sourceCount:meta.sourceIds.length,rmsErr:0,fitTolerance:opts.polygonFitTol};
}
export function classifyOpenPath(pts,meta,byId,opts){
 const base={...meta,sourceCount:meta.sourceIds.length,attributes:{}};
 const reasons=[];
 const arc=opts.enableArcs?fitCircularArc(pts,opts):null;
 if(arc){
  const spec={...base,type:'ARC',category:'ARC',geometry:{center:{x:arc.cx,y:arc.cy,z:arc.z},radius:arc.r,startAngle:arc.startAngle,endAngle:arc.endAngle},rmsErr:arc.rmsErr};
  const reason=assessConicSource(spec,byId,opts);
  if(!reason)return {spec,reasons};reasons.push(reason);
 }
 const ellipse=opts.enableEllipses?fitPartialEllipse(pts,opts):null;
 if(ellipse){
  const spec={...base,type:'ELLIPSE',category:'ELLIPSE',geometry:ellipse.geometry,rmsErr:ellipse.rmsErr};
  const reason=assessConicSource(spec,byId,opts);
  if(!reason)return {spec,reasons};reasons.push(reason);
 }
 // Prefer a simplified native polyline, but preserve the complete path if
 // simplification exceeds the source limit. If snapping itself lost too much,
 // retain the original records; other independent paths are still converted.
 let spec=polyline(douglasPeucker(pts,simplifyTolerance(opts),false),meta,opts);
 if(measureSourceDeviation([spec],byId,opts).overTolerance){
  spec=polyline(pts,meta,opts);
  if(measureSourceDeviation([spec],byId,opts).overTolerance)return {spec:null,reasons:[...reasons,'polyline-deviation']};
 }
 return {spec,reasons};
}

import {fitEllipseAlgebraic} from './shape-fitters.js';
const TAU=2*Math.PI;
export const wrap=t=>((t%TAU)+TAU)%TAU;
export function orderedSweep(angles){
 if(angles.length<2||angles.some(a=>!Number.isFinite(a)))return null;
 let delta=0,sign=0;
 for(let i=1;i<angles.length;i++){
  const d=wrap(angles[i]-angles[i-1]+Math.PI)-Math.PI;
  if(Math.abs(d)<=64*Number.EPSILON)continue;
  if(sign&&Math.sign(d)!==sign)return null;
  sign=Math.sign(d);delta+=d;
 }
 return sign&&Math.abs(delta)<TAU?{delta,start:wrap(sign>0?angles[0]:angles.at(-1)),span:Math.abs(delta)}:null;
}
export function fitPartialEllipse(pts,opts){
 if(pts.length<Math.max(8,opts.minCircleSegments))return null;
 const f=fitEllipseAlgebraic(pts);
 if(!f||f.maxErr>opts.ellipseFitTol)return null;
 const c=Math.cos(f.rotRad),s=Math.sin(f.rotRad);
 const angles=pts.map(p=>{const x=p.x-f.cx,y=p.y-f.cy;return Math.atan2((-x*s+y*c)/f.b,(x*c+y*s)/f.a);});
 const sweep=orderedSweep(angles);
 if(!sweep||sweep.span<opts.minArcSweepDeg*Math.PI/180)return null;
 return {geometry:{center:{x:f.cx,y:f.cy,z:f.z},majorAxis:f.majorAxis,ratio:f.ratio,startParam:sweep.start,endParam:sweep.start+sweep.span},rmsErr:f.rmsErr,maxErr:f.maxErr};
}

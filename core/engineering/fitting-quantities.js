import {flangePhysicalProfile,teePhysicalProfile,valveBodyProfile} from '../../geometry/annular-wall-kernel.js';
import {teeUnion,isFlange,isTee,isValve} from '../../geometry/fitting-insulation-kernel.js';
import {ellipticalLateralArea,junctionLateralArea} from '../../geometry/physical-junction-surfaces.js';
// Analytic integral of π*a(z)*b(z) for linearly interpolated semiaxes.
// The authored sleeve contributes material once and removes only its
// material from the modeled internal void, not its through bore.
function axialVolume(rows,outer){
 const k=outer?'od':'id',v=outer?'odV':'idV';let volume=0;
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1],b=rows[i],A=a[k]*.0005,B=(a[v]??a[k])*.0005,C=b[k]*.0005,D=(b[v]??b[k])*.0005;
  volume+=Math.PI*(b.station-a.station)*.001*(2*A*B+A*D+C*B+2*C*D)/6;
 }
 return volume;
}
// External lateral skin, excluding bore, end faces and bolt holes.
const frustumArea=(r,s,l)=>Math.PI*(r+s)*Math.hypot(l,r-s);
function valveLateralArea(rows){
 let area=0;for(let i=1;i<rows.length;i++){const a=rows[i-1],b=rows[i],v=ellipticalLateralArea(a.od*.0005,(a.odV??a.od)*.0005,b.od*.0005,(b.odV??b.od)*.0005,(b.station-a.station)*.001);if(v===null)return null;area+=v;}return area;
}
export function fittingQuantities(c){
 if(isFlange(c)){
  const p=flangePhysicalProfile(c);if(!p)return null;
  const plate=Math.PI*(p.R*p.R-p.r*p.r-(p.bolted?p.boltCount*p.q*p.q:0))*p.plate;
  const hub=p.flatPlate?0:Math.PI*p.hubLength*((p.H*p.H+p.H*p.h+p.h*p.h)/3-p.r*p.r);
  return {metalVolumeM3:plate+hub,capacityM3:Math.PI*p.r*p.r*(p.plate+p.hubLength),externalAreaM2:2*Math.PI*p.R*p.plate+(p.flatPlate?0:frustumArea(p.H,p.h,p.hubLength))};
 }
 if(isTee(c)){
  const p=teePhysicalProfile(c);if(!p)return null;const outer=teeUnion(p.R,p.r,p.L,p.height,p.frame.sine),inner=teeUnion(p.I,p.j,p.L,p.height,p.frame.sine);
  return {metalVolumeM3:outer-inner,capacityM3:inner,externalAreaM2:junctionLateralArea(p.R,p.r,p.L,p.height,p.frame.sine)};
 }
 if(isValve(c)){
  const p=valveBodyProfile(c);if(!p)return null;
  const outer=axialVolume(p.rows,true),inner=axialVolume(p.rows,false),trim=p.trim?axialVolume(p.trim,true)-axialVolume(p.trim,false):0;
  return {metalVolumeM3:outer-inner+trim,capacityM3:inner-trim,externalAreaM2:valveLateralArea(p.rows)};
 }
 return null;
}

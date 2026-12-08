import {componentOutsideDiameter} from '../core/engineering/physical-dimensions.js';
import {taperedWallBuffers,teeBuffers,flangePlateBuffers,valveBodyProfile,valveProfileRings,annularSweepBuffers} from './annular-wall-kernel.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite),sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,mag=p=>Math.hypot(p.x,p.y,p.z),scale=(p,t)=>({x:p.x*t,y:p.y*t,z:p.z*t});
const scene=p=>({x:p.y*.001,y:p.z*.001,z:p.x*.001});
export const isReducer=c=>['REDUCER','CONCENTRIC-REDUCER','ECCENTRIC-REDUCER'].includes(c.type);
export const isTee=c=>['TEE','EQUAL-TEE','REDUCING-TEE'].includes(c.type);
export const isValve=c=>['VALVE','CHECK-VALVE','CONTROL-VALVE','SAFETY-VALVE'].includes(c.type);
export const isFlange=c=>['FLANGE','BLIND-FLANGE'].includes(c.type);
export const hasFittingInsulationKernel=c=>isReducer(c)||isTee(c)||isValve(c)||isFlange(c);
export function fittingInsulationProfile(c){
 const g=c.geometry||{},t=Number(c.attributes?.['INSULATION-THICKNESS'])*.001,od=componentOutsideDiameter(c);
 if(!(Number.isFinite(t)&&t>0&&finite(g.ep1)&&finite(g.ep2)))return null;
 if(isValve(c)){const body=valveBodyProfile(c);return body?{kind:'valve',body,t}:null;}
 if(isFlange(c)){
  // Radial plate jacket only. A stepped hub needs a separately authored
  // transition/cover; do not bridge the shoulder with an invented cone.
  if(['flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm'].some(k=>g[k]!=null&&g[k]!==''))return null;
  const R=Number(g.flangeOdMm)*.0005,L=Number(g.flangeThicknessMm)*.001,a=scene(g.ep1),b=scene(g.ep2);
  if(!(R>0&&L>0)||Math.abs(mag(sub(b,a))-L)>1e-6)return null;
  if(!flangePlateBuffers(c,{flangeRadialSegments:8}))return null;
  return {kind:'plate',a,b,R,t,length:L};
 }
 if(!(od>0))return null;
 const a=scene(g.ep1),b=scene(g.ep2),d=sub(b,a),length=mag(d),R=od*.0005;
 if(!(length>0))return null;
 if(isReducer(c)){
  const r=Number(g.reducerSmallOdMm)*.0005,eccentric=c.type==='ECCENTRIC-REDUCER'||String(c.attributes?.SUBTYPE||c.attributes?.TYPE||'').toUpperCase().includes('ECC');
  if(!(r>0&&r<=R))return null;
  const raw=eccentric&&finite(g.reducerAxis)?scene(g.reducerAxis):d,axis=mag(raw)>0?scale(raw,1/mag(raw)):null;
  if(!axis||eccentric&&!finite(g.reducerAxis))return null;
  const axial=dot(d,axis),offset=mag(sub(d,scale(axis,axial)));
  if(!(axial>0)||eccentric&&Math.abs(offset-(R-r))>1e-6)return null;
  return {kind:'reducer',a,b,axis,R,r,t,length:axial};
 }
 if(isTee(c)&&finite(g.bp)){
  const r=Number(g.branchOdMm)*.0005,axis=scale(d,1/length),v=sub(scene(g.bp),a),station=dot(v,axis),height=mag(sub(v,scale(axis,station)));
  if(!(r>0&&r<=R&&station>r+t&&length-station>r+t&&height>R+t))return null;
  return {kind:'tee',R,r,t,length,height};
 }
 return null;
}
export function fittingInsulationBuffers(c,policy){
 const p=fittingInsulationProfile(c);if(!p)return null;
 if(p.kind==='valve'){
  const rings=valveProfileRings(p.body).map(r=>({...r,inner:r.outer,innerV:r.outerV,outer:r.outer+p.t,outerV:r.outerV+p.t}));
  const out=annularSweepBuffers(rings,policy.valveRadialSegments);if(out)out.basis='radial valve body jacket; explicit section build-up, excludes bore, sleeve, bonnet and actuator';return out;
 }
 if(p.kind==='plate'){const out=taperedWallBuffers(p.a,p.b,p.R+p.t,p.R,p.R+p.t,p.R,policy.flangeRadialSegments);if(out)out.basis='radial flange plate rim jacket; faces and bolt holes not filled';return out;}
 if(p.kind==='reducer'){
  const out=taperedWallBuffers(p.a,p.b,p.R+p.t,p.R,p.r+p.t,p.r,policy.reducerRadialSegments,p.axis);
  if(out)out.basis='radial insulation build-up at reducer end sections; not a normal-offset cone';return out;
 }
 const t=p.t*1000,g=c.geometry,copy={...c,geometry:{...g,odMm:2*p.R*1000+2*t,wallThicknessMm:t,branchOdMm:2*p.r*1000+2*t,branchWallThicknessMm:t}};
 const out=teeBuffers(copy,policy);if(out)out.basis='connected perpendicular tee jacket; radial build-up, no inferred fillet';return out;
}
// Exact frustum section volume difference; tee union is run cylinder plus
// half-branch minus their overlap. Smooth theta substitution for Simpson quadrature.
function teeUnion(R,r,L,h){
 const n=256,step=Math.PI/n;let integral=0;
 for(let i=0;i<=n;i++){const theta=-Math.PI/2+i*step,s=Math.sin(theta),q=Math.cos(theta),v=2*r*r*q*q*Math.sqrt(Math.max(0,R*R-r*r*s*s));integral+=(i===0||i===n?1:i%2?4:2)*v;}
 return Math.PI*(R*R*L+r*r*h)-integral*step/3;
}
export function fittingInsulationVolume(c){
 const p=fittingInsulationProfile(c);if(!p)return null;
 if(p.kind==='valve'){
  // At each station: π[(a+t)(b+t)-ab]=πt(a+b+t).
  // Both semiaxes vary linearly; trapezoid integration is exact for
  // this authored radial section model, not a normal-offset ellipse.
  const area=r=>Math.PI*p.t*((r.od+(r.odV??r.od))*.0005+p.t);let volume=0;
  for(let j=1;j<p.body.rows.length;j++){const a=p.body.rows[j-1],b=p.body.rows[j];volume+=(area(a)+area(b))*.5*(b.station-a.station)*.001;}return volume;
 }
 const {R,r,t,length:L}=p;
 if(p.kind==='plate')return Math.PI*((R+t)**2-R*R)*L;
 if(p.kind==='reducer'){const cone=(a,b)=>Math.PI*L*(a*a+a*b+b*b)/3;return cone(R+t,r+t)-cone(R,r);}
 return teeUnion(R+t,r+t,L,p.height)-teeUnion(R,r,L,p.height);
}

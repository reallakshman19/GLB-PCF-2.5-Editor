// Finite flat-ended cylinder outer-envelope witness, not annular material
// volume or detailed fitting/insulation clash certification.
const axes=['x','y','z'],sub=(a,b)=>axes.map(k=>a[k]-b[k]),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),norm=a=>Math.hypot(...a),unit=a=>{const n=norm(a);return n>0?a.map(x=>x/n):null;},cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],eps=1e-6;
export function finitePipeEnvelope(a,b){
 const u=unit(sub(a.b,a.a)),v=unit(sub(b.b,b.a));if(!u||!v||![a.radius,b.radius].every(r=>Number.isFinite(r)&&r>0))return {classification:'UNRESOLVED_DIMENSIONS',basis:'Missing physical cylinder axis or radius'};
 const ap=[0,0,0],aq=sub(a.b,a.a),bp=sub(b.a,a.a),bq=sub(b.b,a.a);
 const projection=(p,q,w,r,n)=>{const t=Math.max(-1,Math.min(1,dot(w,n))),extension=r*Math.sqrt(Math.max(0,1-t*t)),x=dot(p,n),y=dot(q,n);return [Math.min(x,y)-extension,Math.max(x,y)+extension];};
 let best=-Infinity,witness=null;
 for(const n of [u,v,unit(cross(u,v)),unit(bp),unit(bq),unit(sub(b.a,a.b)),unit(sub(b.b,a.b))].filter(Boolean)){
  const A=projection(ap,aq,u,a.radius,n),B=projection(bp,bq,v,b.radius,n),gap=Math.max(B[0]-A[1],A[0]-B[1]);if(gap>best){best=gap;witness=n;}
 }
 if(best>eps)return {classification:'SEPARATED_FLAT_ENVELOPES',basis:'Positive separating plane for finite flat cylinders',separationMm:best,axis:witness};
 if(norm(cross(u,v))<=1e-10){
  const along=[dot(bp,u),dot(bq,u)].sort((x,y)=>x-y),length=norm(aq),axial=Math.min(length,along[1])-Math.max(0,along[0]),offset=norm(bp.map((x,i)=>x-dot(bp,u)*u[i])),radial=a.radius+b.radius-offset;
  if(axial< -eps||radial< -eps)return {classification:'SEPARATED_FLAT_ENVELOPES',basis:'Parallel exact axial/radial interval',separationMm:Math.max(-axial,-radial)};
  if(Math.abs(axial)<=eps||Math.abs(radial)<=eps)return {classification:Math.abs(axial)<=eps?'FLAT_END_FACE_CONTACT':'RADIAL_TANGENCY',basis:'Parallel finite cylinder boundaries, no resolved positive volume',axialOverlapMm:axial,radialOverlapMm:radial};
  return {classification:'POSITIVE_PARALLEL_ENVELOPE_OVERLAP',basis:'Parallel outer cylinders overlap axially and radially; material overlap needs wall/solid evaluation',axialOverlapMm:axial,radialOverlapMm:radial};
 }
 return {classification:'UNRESOLVED_NONPARALLEL_ENVELOPE',basis:'No tested separating plane; detailed solid contact required',maxTestedSeparationMm:best};
}

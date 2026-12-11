// Analytic cylinder intersection, with interval bounds for axial lane ordering.
// Bounds apply throughout an angular interval, not just at sampled mesh vertices.
const TAU=2*Math.PI,EPS=1e-7;
export function openingSection(j,radius,b){
 const R=j.shellRadiusMm,p=j.tangentialSlope??0,q=j.axialSlope??0,T=Math.hypot(1,p),theta=Math.atan(p),D=R*p/T,C=R/T,K=Math.hypot(1,q/T);
 const low=(-b-D)/radius,high=(b-D)/radius;
 if(!(low>-1&&high<1))return null;
 const phi=u=>theta+Math.asin((u-D)/radius),seam=u=>j.stationMm+q/T*(Math.sqrt(radius*radius-(u-D)**2)-C);
 const closest=low<=0&&high>=0?0:Math.min(Math.abs(low),Math.abs(high)),furthest=Math.max(Math.abs(low),Math.abs(high));
 const zmin=radius*Math.sqrt(1-furthest*furthest),zmax=radius*Math.sqrt(1-closest*closest),a=j.stationMm+q/T*(zmin-C),d=j.stationMm+q/T*(zmax-C);
 const inverse=a=>D+radius*Math.sin(a-theta);
 return {lo:phi(-b),hi:phi(b),phi,seam,K,b,theta,inverse,minStation:Math.min(a,d)-b*K,maxStation:Math.max(a,d)+b*K};
}
export function openingInterval(section,phi){
 const a=Math.atan2(Math.sin(phi),Math.cos(phi));
 if(a<section.lo-1e-10||a>section.hi+1e-10)return null;
 const u=Math.max(-section.b,Math.min(section.b,section.inverse(a))),t=Math.asin(u/section.b)+Math.PI/2;
 const w=Math.min(Math.abs(a-section.lo),Math.abs(a-section.hi))<1e-10?0:section.K*Math.sqrt(Math.max(0,section.b**2-u*u)),s=section.seam(u);
 return {l:s-w,h:s+w,t};
}
function bound(s,l,h){
 const a=Math.max(-s.b,Math.min(s.b,s.inverse(l))),b=Math.max(-s.b,Math.min(s.b,s.inverse(h)));
 const values=[s.seam(a),s.seam(b)];
 if(l<=s.theta&&s.theta<=h)values.push(s.seam(s.inverse(s.theta)));
 const d=a<=0&&b>=0?0:Math.min(Math.abs(a),Math.abs(b)),w=s.K*Math.sqrt(Math.max(0,s.b**2-d*d));
 return {lo:Math.min(...values)-w,hi:Math.max(...values)+w};
}
function orderedAtRadius(a,b,R,ar,br,shift){
 const A=openingSection(a,R,ar),B=openingSection(b,R,br);if(!A||!B)return 'UNRESOLVED';
 for(const angle of [shift-TAU,shift,shift+TAU]){
  const lo=Math.max(A.lo,B.lo+angle),hi=Math.min(A.hi,B.hi+angle);
  if(lo>hi)continue;
  const stack=[[lo,hi,0]];let work=0;
  while(stack.length){const [l,h,depth]=stack.pop();if(++work>4096)return 'UNRESOLVED';
   if(bound(A,l,h).hi+EPS<bound(B,l-angle,h-angle).lo)continue;
   const m=(l+h)/2,x=openingInterval(A,m),y=openingInterval(B,m-angle);
   if(!x||!y||x.h+EPS>=y.l||depth>=24||h-l<1e-11)return 'UNRESOLVED';
   stack.push([l,m,depth+1],[m,h,depth+1]);
  }
 }
 return 'SEPARATE';
}
export function orderedOpeningTrim(a,b){
 // Same deterministic station ordering as lane tessellation.
 if(a.stationMm>b.stationMm||a.stationMm===b.stationMm&&a.nozzleId.localeCompare(b.nozzleId)>0)[a,b]=[b,a];
 const n=a.normal,m=b.normal,z=a.axis,c={x:n.y*m.z-n.z*m.y,y:n.z*m.x-n.x*m.z,z:n.x*m.y-n.y*m.x};
 const shift=Math.atan2(c.x*z.x+c.y*z.y+c.z*z.z,n.x*m.x+n.y*m.y+n.z*m.z);
 // Keep both outer neck footprints and inner bore clear on the native surfaces.
 return orderedAtRadius(a,b,a.shellRadiusMm,a.neckOuterRadiusMm,b.neckOuterRadiusMm,shift)==='SEPARATE'&&orderedAtRadius(a,b,a.shellRadiusMm,a.neckInnerRadiusMm,b.neckInnerRadiusMm,shift)==='SEPARATE'&&orderedAtRadius(a,b,a.shellInnerRadiusMm,a.neckInnerRadiusMm,b.neckInnerRadiusMm,shift)==='SEPARATE';
}

// Euclidean distance between non-intersecting tessellated triangles; contact SAT is evaluated first.
export function vsub(a,b){return a.map((x,i)=>x-b[i]);}
export function vdot(a,b){return a.reduce((s,x,i)=>s+x*b[i],0);}
export function vadd(a,b,t){return a.map((x,i)=>x+b[i]*t);}
export function norm2(a){return vdot(a,a);}
export function clamp(x){return Math.min(1,Math.max(0,x));}
export function segmentDistanceSquared(a,b,c,d){
 const u=vsub(b,a),v=vsub(d,c),w=vsub(a,c),A=norm2(u),B=vdot(u,v),C=norm2(v),D=vdot(u,w),E=vdot(v,w);
 if(A===0&&C===0)return norm2(w);
 if(A===0)return norm2(vsub(a,vadd(c,v,clamp(E/C))));
 if(C===0)return norm2(vsub(vadd(a,u,clamp(-D/A)),c));
 const det=A*C-B*B;let s=det>Number.EPSILON*A*C?clamp((B*E-C*D)/det):0,t=(B*s+E)/C;
 if(t<0){t=0;s=clamp(-D/A);}else if(t>1){t=1;s=clamp((B-D)/A);}
 return norm2(vsub(vadd(a,u,s),vadd(c,v,t)));
}
export function pointTriangleDistanceSquared(p,a,b,c){
 const ab=vsub(b,a),ac=vsub(c,a),ap=vsub(p,a),aa=norm2(ab),bb=vdot(ab,ac),cc=norm2(ac),det=aa*cc-bb*bb;
 if(det>Number.EPSILON*aa*cc){
  const x=vdot(ap,ab),y=vdot(ap,ac),u=(cc*x-bb*y)/det,v=(aa*y-bb*x)/det;
  if(u>=0&&v>=0&&u+v<=1)return norm2(vsub(p,vadd(vadd(a,ab,u),ac,v)));
 }
 return Math.min(segmentDistanceSquared(p,p,a,b),segmentDistanceSquared(p,p,b,c),segmentDistanceSquared(p,p,c,a));
}
export function triangleDistanceSquared(a,b){
 let best=Infinity;for(const p of a)best=Math.min(best,pointTriangleDistanceSquared(p,...b));for(const p of b)best=Math.min(best,pointTriangleDistanceSquared(p,...a));
 for(let i=0;i<3;i++)for(let j=0;j<3;j++)best=Math.min(best,segmentDistanceSquared(a[i],a[(i+1)%3],b[j],b[(j+1)%3]));return best;
}
export function boundsDistanceSquared(a,b){let n=0;for(let i=0;i<3;i++)n+=Math.max(0,a[i]-b[i+3],b[i]-a[i+3])**2;return n;}

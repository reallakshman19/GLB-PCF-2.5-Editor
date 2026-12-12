// Arrow handles are presentation-space controls, not depth-ranked scene
// entities. Prefer the intended arrow tip where projected handles overlap.
export function nearestGizmoTip(handles,point,radius){
 let best=null,distance=radius;
 for(const h of handles){if(!Number.isFinite(h.x)||!Number.isFinite(h.y)||h.z < -1||h.z > 1)continue;const d=Math.hypot(h.x-point.x,h.y-point.y);if(d<distance){distance=d;best=h.mode;}}
 return best;
}

 // Ring curves are projected into CSS pixels, independent of GPU resolution.
export function nearestGizmoRing(rings,point,radius){
 let best=null,distance=radius;
 for(const ring of rings)for(let i=1;i<ring.points.length;i++){
  const a=ring.points[i-1],b=ring.points[i];if(![a,b].every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z)&&Math.abs(v.z)<=1))continue;
  const dx=b.x-a.x,dy=b.y-a.y,den=dx*dx+dy*dy,t=den?Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/den)):0;
  const d=Math.hypot(point.x-a.x-t*dx,point.y-a.y-t*dy);if(d<distance){distance=d;best=ring.mode;}
 }
 return best;
}

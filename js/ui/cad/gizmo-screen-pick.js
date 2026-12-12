// Arrow handles are presentation-space controls, not depth-ranked scene
// entities. Prefer the intended arrow tip where projected handles overlap.
export function nearestGizmoTip(handles,point,radius){
 let best=null,distance=radius;
 for(const h of handles){if(!Number.isFinite(h.x)||!Number.isFinite(h.y)||h.z < -1||h.z > 1)continue;const d=Math.hypot(h.x-point.x,h.y-point.y);if(d<distance){distance=d;best=h.mode;}}
 return best;
}

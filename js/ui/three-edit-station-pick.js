import {toThree} from '../../geometry/pipe-geometry.js';
// Closest point on the actual model-space host segment, not screen-linear
// interpolation. The same ray works for perspective and orthographic cameras.
export function stationFromRay(T,ray,a,b){
 const start=toThree(a),end=toThree(b),span=end.clone().sub(start),length=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);
 if(!Number.isFinite(length)||length<=0)return null;
 // A view aligned with the host axis cannot resolve a unique axial station.
 if(span.clone().normalize().cross(ray.direction).lengthSq()<1e-12)return null;
 const closest=new T.Vector3(),onRay=new T.Vector3();
 ray.distanceSqToSegment(start,end,onRay,closest);
 const fraction=closest.clone().sub(start).dot(span)/span.lengthSq();
 return Number.isFinite(fraction)?Math.max(0,Math.min(1,fraction))*length:null;
}
export function attachStationPick({stage,renderer,target,a,b,isCurrent,onStation,onMessage}){
 let armed=false,down=null;
 const canvas=renderer._renderer.domElement,T=renderer.getThree();
 function stop(e){e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();}
 let previousCursor='';function cancel(){if(armed)canvas.style.cursor=previousCursor;armed=false;down=null;}
 function start(){if(!isCurrent())return;if(!armed)previousCursor=canvas.style.cursor;armed=true;canvas.style.cursor='crosshair';onMessage('Click the selected pipe to choose its axial station; Esc cancels.');}
 function pointerdown(e){if(!armed||e.target!==canvas||e.button!==0)return;stop(e);down={id:e.pointerId,x:e.clientX,y:e.clientY};}
 function pointerup(e){
  if(!armed||!down||e.pointerId!==down.id)return;stop(e);const was=down;down=null;
  if(!isCurrent()){cancel();return;}if(Math.hypot(e.clientX-was.x,e.clientY-was.y)>4)return;
  const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*2-1,y=1-(e.clientY-r.top)/r.height*2;
  const hit=renderer.pick(x,y),id=hit?.comp?.sourceEntityId??hit?.comp?.id??hit?.comp?.compId;
  if(id!==target.id){onMessage('Click the selected host pipe, or enter its station numerically.');return;}
  const ray=new T.Raycaster();renderer._camera.updateMatrixWorld(true);ray.setFromCamera({x,y},renderer._camera);
  const station=stationFromRay(T,ray.ray,a,b);
  if(station===null){onMessage('Host station could not be resolved; enter it numerically.');return;}cancel();onStation(station);
 }
 function key(e){if(armed&&e.key==='Escape'){stop(e);cancel();onMessage('Station picking cancelled.');}}
 function pointercancel(){down=null;cancel();}
 const listeners=[['pointerdown',pointerdown],['pointerup',pointerup],['pointercancel',pointercancel],['keydown',key]];
 for(const [name,fn] of listeners)stage.addEventListener(name,fn,true);
 return {start,cancel,dispose(){cancel();for(const [name,fn] of listeners)stage.removeEventListener(name,fn,true);}};
}

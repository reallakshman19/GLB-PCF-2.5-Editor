// Adapted AA3 a8650bbe viewport-interaction/topology-edit-interaction-viewport-adapter.js
// CAD uses native WCS directly (AA3's engineering-to-render mapping is not applicable).
import {setPreciseCadRay,projectPreciseCadPoint} from '../../renderer/cad-camera-fit.js';
import {nearestGizmoTip,nearestGizmoRing} from './gizmo-screen-pick.js';
const MODES=['X','Y','Z','XY','YZ','XZ'];
const COLORS={X:0xef4444,Y:0x22c55e,Z:0x60a5fa,XY:0xeab308,YZ:0x22d3ee,XZ:0xe879f9};
export function attachNativeGizmo({stage,renderer,session,onDelta,onCancel,isActive,resolveSnap,getAnchor,getOperation,onRotation,onDragStart,onDragEnd,axisBasis=null,cadOnly=true}){
  const T=renderer.getThree(),canvas=renderer._renderer.domElement;
  const axes=axisBasis?Object.fromEntries(Object.entries(axisBasis).map(([k,v])=>[k,new T.Vector3(v.x,v.y,v.z)])):{X:new T.Vector3(1,0,0),Y:new T.Vector3(0,1,0),Z:new T.Vector3(0,0,1)};
  const group=new T.Group(),ray=new T.Raycaster();let drag=null,attached=false,worldSize=0;
  group.name='AA3-style CAD translation gizmo';
  function disposeChildren(){for(const c of [...group.children]){group.remove(c);c.traverse(o=>{o.geometry?.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material])m?.dispose();});}}
  function release(){const id=drag?.id;drag=null;delete group.userData.activeHandle;if(id!==undefined&&canvas.hasPointerCapture?.(id))canvas.releasePointerCapture(id);}
  function hide(){release();disposeChildren();group.scale.setScalar(1);if(attached){renderer.removeOverlayGroup(group);attached=false;renderer.invalidatePresentation();}}
  function refresh(){
    hide();if(!isActive()||!session.hasDocument())return;
    const ids=new Set(session.selectionManager?.getIds()||[]);if(!ids.size)return;
    const picked=getAnchor?.(),box=new T.Box3(),pages=renderer._cadLinePages;
    // A supplied source anchor is authoritative; don't enumerate all meshes.
    if(!picked&&pages)for(const id of ids)for(const e of pages.bySource.get(id)||[]){const p=e.prim;for(const q of p.points?.length>=2?p.points:[p.start,p.end])if(q)box.expandByPoint(new T.Vector3(q.x,q.y,q.z??0));}
    if(!picked){renderer._meshGroup.updateWorldMatrix(true,false);
    for(const object of renderer._meshGroup.children)if(object!==pages?.root)object.traverse(o=>{if(o.visible&&ids.has(o.userData?.sourceEntityId))box.expandByObject(o);});}
    if(box.isEmpty()&&!picked)return;
    const anchor=picked?new T.Vector3(picked.x,picked.y,picked.z):box.getCenter(new T.Vector3()),camera=renderer._camera;
    const height=camera.isOrthographicCamera?Math.abs(camera.top-camera.bottom)/camera.zoom:2*Math.max(anchor.clone().sub(camera.position).dot(camera.getWorldDirection(new T.Vector3())),1e-9)*Math.tan(camera.getEffectiveFOV()*Math.PI/360);
    const size=height*96/Math.max(canvas.clientHeight,1);if(!Number.isFinite(size)||size<=0)return;
    group.position.copy(anchor);worldSize=size;group.scale.setScalar(size);
    for(const mode of (getOperation?.()==='rotate'?['RX','RY','RZ']:MODES)){
      let handle;
      if(mode[0]==='R'){
        const axis=axes[mode[1]];handle=new T.Mesh(new T.TorusGeometry(.83,.025,10,96),new T.MeshBasicMaterial({color:COLORS[mode[1]],depthTest:false}));handle.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),axis);
      }else if(mode.length===1){
        handle=new T.ArrowHelper(axes[mode],new T.Vector3(),1,COLORS[mode],.22,.12);
      }else{
        const a=axes[mode[0]],b=axes[mode[1]],p=a.clone().multiplyScalar(.24).addScaledVector(b,.24);
        handle=new T.Mesh(new T.PlaneGeometry(.26,.26),new T.MeshBasicMaterial({color:COLORS[mode],side:T.DoubleSide,transparent:true,opacity:.5,depthTest:false}));
        handle.position.copy(p);handle.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),a.clone().cross(b).normalize());
      }
      handle.traverse(o=>{o.userData.threeEditHandle=mode;if(o.material)o.material.depthTest=false;o.renderOrder=1000;});
      group.add(handle);
    }
    renderer.addOverlayGroup(group,{cadOnly});attached=true;renderer.invalidatePresentation();
  }
  function rescale(){if(!attached||drag)return;const c=renderer._camera,depth=group.position.clone().sub(c.position).dot(c.getWorldDirection(new T.Vector3()));const h=c.isOrthographicCamera?Math.abs(c.top-c.bottom)/c.zoom:2*Math.max(depth,1e-9)*Math.tan(c.getEffectiveFOV()*Math.PI/360),size=h*96/Math.max(canvas.clientHeight,1);if(Number.isFinite(size)&&size>0&&Math.abs(size-worldSize)>Math.max(size,worldSize)*1e-10){worldSize=size;group.scale.setScalar(size);renderer.invalidatePresentation();}}
  renderer._controls.addEventListener('change',rescale);
  function context(ev){
    const r=canvas.getBoundingClientRect();if(!r.width||!r.height)return false;
    const x=(ev.clientX-r.left)/r.width*2-1,y=1-(ev.clientY-r.top)/r.height*2;renderer._camera.updateMatrixWorld(true);if(cadOnly)setPreciseCadRay(T,ray,renderer._camera,x,y);else ray.setFromCamera({x,y},renderer._camera);return true;
  }
  function dragPlane(mode,anchor,camera){
    if(mode[0]==='R')return new T.Plane().setFromNormalAndCoplanarPoint(axes[mode[1]],anchor);
    if(mode.length===2)return new T.Plane().setFromNormalAndCoplanarPoint(axes[mode[0]].clone().cross(axes[mode[1]]).normalize(),anchor);
    const axis=axes[mode],direction=camera.getWorldDirection(new T.Vector3());let side=direction.clone().cross(axis);
    if(side.lengthSq()<1e-10)side=(Math.abs(axis.y)<.9?axes.Y:axes.X).clone().cross(axis);
    return new T.Plane().setFromNormalAndCoplanarPoint(axis.clone().cross(side).normalize(),anchor);
  }
  function mark(ev){ev.preventDefault();ev.stopPropagation();ev.stopImmediatePropagation();}
  function down(ev){
    if(ev.target!==canvas||ev.button!==0||!attached||!isActive()||!context(ev))return;
    group.updateMatrixWorld(true);ray.params.Line.threshold=Math.max(worldSize*.045,1e-9);
    const rect=canvas.getBoundingClientRect(),tips=[];for(const h of group.children){if(!h.cone)continue;const q=h.cone.getWorldPosition(new T.Vector3()),p=cadOnly?projectPreciseCadPoint(T,renderer._camera,q):q.project(renderer._camera);tips.push({mode:h.cone.userData.threeEditHandle,x:rect.left+(p.x+1)*rect.width/2,y:rect.top+(1-p.y)*rect.height/2,z:p.z});}
    const rings=[];if(getOperation?.()==='rotate')for(const h of group.children){const mode=h.userData.threeEditHandle;if(!mode?.startsWith('R'))continue;const points=[];for(let i=0;i<=96;i++){const a=i*Math.PI/48,q=h.localToWorld(new T.Vector3(.83*Math.cos(a),.83*Math.sin(a),0)),p=cadOnly?projectPreciseCadPoint(T,renderer._camera,q):q.project(renderer._camera);points.push({x:rect.left+(p.x+1)*rect.width/2,y:rect.top+(1-p.y)*rect.height/2,z:p.z});}rings.push({mode,points});}
    const tip=nearestGizmoTip(tips,{x:ev.clientX,y:ev.clientY},14)||nearestGizmoRing(rings,{x:ev.clientX,y:ev.clientY},10),hit=tip?null:ray.intersectObjects(group.children,true).find(r=>r.object.userData.threeEditHandle);
    if(!tip&&!hit)return;
    const mode=tip||hit.object.userData.threeEditHandle,plane=dragPlane(mode,group.position,renderer._camera);
    if(Math.abs(plane.normal.dot(ray.ray.direction))<1e-7)return;
    const start=ray.ray.intersectPlane(plane,new T.Vector3());if(!start)return;
    mark(ev);drag={id:ev.pointerId,mode,plane,start,anchor:group.position.clone(),revision:session.document.revision,document:session.document,activeId:null,lastRotationVector:null,rotationRadians:0,moved:false};group.userData.activeHandle=mode;onDragStart?.();canvas.setPointerCapture?.(ev.pointerId);
  }
  function move(ev){
    if(!drag||drag.id!==ev.pointerId)return;mark(ev);if(drag.document!==session.document||drag.revision!==session.document?.revision){release();onCancel();return;}if(!context(ev))return;
    const hit=ray.ray.intersectPlane(drag.plane,new T.Vector3());if(!hit)return;
    const mode=drag.mode;if(mode[0]==='R'){const a=drag.lastRotationVector||drag.start.clone().sub(drag.anchor),b=hit.clone().sub(drag.anchor);if(a.lengthSq()>1e-16&&b.lengthSq()>1e-16){const radians=Math.atan2(axes[mode[1]].dot(a.clone().cross(b)),a.dot(b));drag.rotationRadians+=radians;drag.lastRotationVector=b;if(Math.abs(radians)<=1e-10)return;drag.moved=Math.abs(drag.rotationRadians)>1e-10;onRotation?.(mode[1],drag.rotationRadians*180/Math.PI,drag.anchor);}return;}
    const d=hit.sub(drag.start);
    if(mode.length===1)d.copy(axes[mode].clone().multiplyScalar(d.dot(axes[mode])));
    // A stationary click must not resolve a snap or invalidate an existing draft.
    if(!drag.moved&&d.lengthSq()<=1e-20&&!drag.activeId)return;
    const result=resolveSnap?.(d,drag),delta=result?.delta??{x:d.x,y:d.y,z:d.z},changed=delta.x*delta.x+delta.y*delta.y+delta.z*delta.z>1e-20;
    if(!drag.moved&&!changed)return;
    drag.moved=changed;drag.activeId=result?.candidate?.id??null;
    onDelta(delta,mode,result?.candidate??null);
  }
  function up(ev){if(!drag||drag.id!==ev.pointerId)return;move(ev);if(!drag)return;const completed=drag.moved,rotation=drag.mode[0]==='R',returned=rotation&&drag.lastRotationVector!==null&&!completed;release();if(completed)onDragEnd?.();else if(returned)onCancel();}
  function cancel(ev){if(!drag||drag.id!==ev.pointerId)return;mark(ev);release();onCancel();}
  const listeners=[['pointerdown',down],['pointermove',move],['pointerup',up],['pointercancel',cancel],['lostpointercapture',cancel]];for(const [name,fn] of listeners)stage.addEventListener(name,fn,true);
  function moveAnchor(point){if(!attached||!point||![point.x,point.y,point.z].every(Number.isFinite))return;group.position.set(point.x,point.y,point.z);if(!drag)rescale();renderer.invalidatePresentation();}
  return {refresh,hide,moveAnchor,destroy(){renderer._controls.removeEventListener('change',rescale);hide();for(const [name,fn] of listeners)stage.removeEventListener(name,fn,true);}};
}

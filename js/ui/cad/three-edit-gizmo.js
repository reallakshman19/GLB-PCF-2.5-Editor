// Adapted AA3 a8650bbe viewport-interaction/topology-edit-interaction-viewport-adapter.js
// CAD uses native WCS directly (AA3's engineering-to-render mapping is not applicable).
const MODES=['X','Y','Z','XY','YZ','XZ'];
const COLORS={X:0xef4444,Y:0x22c55e,Z:0x60a5fa,XY:0xeab308,YZ:0x22d3ee,XZ:0xe879f9};
export function attachNativeGizmo({stage,renderer,session,onDelta,onCancel,isActive}){
  const T=renderer.getThree(),canvas=renderer._renderer.domElement;
  const axes={X:new T.Vector3(1,0,0),Y:new T.Vector3(0,1,0),Z:new T.Vector3(0,0,1)};
  const group=new T.Group(),ray=new T.Raycaster();let drag=null,attached=false;
  group.name='AA3-style CAD translation gizmo';
  function disposeChildren(){for(const c of [...group.children]){group.remove(c);c.traverse(o=>{o.geometry?.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material])m?.dispose();});}}
  function release(){if(drag&&canvas.hasPointerCapture?.(drag.id))canvas.releasePointerCapture(drag.id);drag=null;}
  function hide(){release();disposeChildren();if(attached){renderer.removeOverlayGroup(group);attached=false;}renderer.renderNow();}
  function refresh(){
    hide();if(!isActive()||!session.hasDocument())return;
    const ids=new Set(session.selectionManager?.getIds()||[]);if(!ids.size)return;
    const box=new T.Box3();renderer._meshGroup.updateMatrixWorld(true);
    for(const object of renderer._meshGroup.children) object.traverse(o=>{if(o.visible&&ids.has(o.userData?.sourceEntityId))box.expandByObject(o);});
    if(box.isEmpty())return;
    const anchor=box.getCenter(new T.Vector3()),camera=renderer._camera;
    const height=camera.isOrthographicCamera?Math.abs(camera.top-camera.bottom)/camera.zoom:2*camera.position.distanceTo(anchor)*Math.tan(camera.getEffectiveFOV()*Math.PI/360);
    const size=height*96/Math.max(canvas.clientHeight,1);if(!Number.isFinite(size)||size<=0)return;
    group.position.copy(anchor);
    for(const mode of MODES){
      let handle;
      if(mode.length===1){
        handle=new T.ArrowHelper(axes[mode],new T.Vector3(),size,COLORS[mode],size*.22,size*.12);
      }else{
        const a=axes[mode[0]],b=axes[mode[1]],p=a.clone().multiplyScalar(size*.24).addScaledVector(b,size*.24);
        handle=new T.Mesh(new T.PlaneGeometry(size*.26,size*.26),new T.MeshBasicMaterial({color:COLORS[mode],side:T.DoubleSide,transparent:true,opacity:.5,depthTest:false}));
        handle.position.copy(p);handle.quaternion.setFromUnitVectors(axes.Z,a.clone().cross(b).normalize());
      }
      handle.traverse(o=>{o.userData.threeEditHandle=mode;if(o.material)o.material.depthTest=false;o.renderOrder=1000;});
      group.add(handle);
    }
    renderer.addOverlayGroup(group,{cadOnly:true});attached=true;renderer.renderNow();
  }
  function context(ev){
    const r=canvas.getBoundingClientRect();if(!r.width||!r.height)return false;
    renderer._camera.updateMatrixWorld(true);ray.setFromCamera({x:(ev.clientX-r.left)/r.width*2-1,y:1-(ev.clientY-r.top)/r.height*2},renderer._camera);return true;
  }
  function dragPlane(mode,anchor,camera){
    if(mode.length===2)return new T.Plane().setFromNormalAndCoplanarPoint(axes[mode[0]].clone().cross(axes[mode[1]]).normalize(),anchor);
    const axis=axes[mode],direction=camera.getWorldDirection(new T.Vector3());let side=direction.clone().cross(axis);
    if(side.lengthSq()<1e-10)side=(Math.abs(axis.y)<.9?axes.Y:axes.X).clone().cross(axis);
    return new T.Plane().setFromNormalAndCoplanarPoint(axis.clone().cross(side).normalize(),anchor);
  }
  function mark(ev){ev.preventDefault();ev.stopPropagation();ev.stopImmediatePropagation();}
  function down(ev){
    if(ev.target!==canvas||ev.button!==0||!attached||!isActive()||!context(ev))return;
    group.updateMatrixWorld(true);ray.params.Line.threshold=Math.max(group.children[0]?.cone?.scale?.x||0,1e-6);
    const hit=ray.intersectObjects(group.children,true).find(r=>r.object.userData.threeEditHandle);
    if(!hit)return;
    const mode=hit.object.userData.threeEditHandle,plane=dragPlane(mode,group.position,renderer._camera);
    const start=ray.ray.intersectPlane(plane,new T.Vector3());if(!start)return;
    mark(ev);drag={id:ev.pointerId,mode,plane,start};canvas.setPointerCapture?.(ev.pointerId);
  }
  function move(ev){
    if(!drag||drag.id!==ev.pointerId)return;mark(ev);if(!context(ev))return;
    const hit=ray.ray.intersectPlane(drag.plane,new T.Vector3());if(!hit)return;
    const d=hit.sub(drag.start),mode=drag.mode;
    if(mode.length===1)d.copy(axes[mode].clone().multiplyScalar(d.dot(axes[mode])));
    onDelta({x:d.x,y:d.y,z:d.z},mode);
  }
  function up(ev){if(!drag||drag.id!==ev.pointerId)return;move(ev);release();}
  function cancel(ev){if(!drag||drag.id!==ev.pointerId)return;mark(ev);release();onCancel();}
  for(const [name,fn] of [['pointerdown',down],['pointermove',move],['pointerup',up],['pointercancel',cancel]])stage.addEventListener(name,fn,true);
  return {refresh,hide,destroy(){hide();for(const [name,fn] of [['pointerdown',down],['pointermove',move],['pointerup',up],['pointercancel',cancel]])stage.removeEventListener(name,fn,true);}};
}

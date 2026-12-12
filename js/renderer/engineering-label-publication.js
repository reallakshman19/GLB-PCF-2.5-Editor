import * as THREE from 'three';
import {EngineeringCameraRevision} from './engineering-camera-revision.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';

// Support labels are presentation-only. Retain each authored CSS2DObject,
// mount only the visible screen-cell representatives, and always preserve
// explicit message labels. No engineering records are changed.
export class EngineeringLabelPublication{
 constructor(group){this.group=group;this.supports=new Map();this.active=new Set();this.camera=new EngineeringCameraRevision();this.dirty=true;this.policy=null;this.stats={passes:0,skipped:0,scanned:0,mounted:0};}
 add(id,label,type){if(type==='SUPPORT'&&label.isCSS2DObject){this.supports.set(id,label);this.active.add(label);}this.dirty=true;}
 remove(id){const label=this.supports.get(id);if(label){this.supports.delete(id);this.active.delete(label);}this.dirty=true;}
 invalidate(){this.dirty=true;}
 clear(dispose){for(const label of this.supports.values())if(label.parent!==this.group)dispose(label);this.supports.clear();this.active.clear();this.camera.invalidate();this.dirty=true;this.policy=null;this.stats.mounted=0;}
 update(renderer,protectedIds){
  const dedicated=!renderer._isCadMode&&!renderer.hasPipingOverlays()&&renderer._lastDomain?.name==='piping';
  const camera=renderer._camera,w=renderer._lastViewportW,h=renderer._lastViewportH,visible=this.group.visible;
  const spacing=renderer._engineeringSettings?.get().supportLabelSpacingPx??RUNTIME_SETTINGS.supportLabelSpacingPx.initial;
  const nativeStatic=renderer._isCadMode&&renderer._independentViewport&&renderer._externalOverlays?.size===0;
  const previous=this.policy,changed=!previous||previous.dedicated!==dedicated||previous.nativeStatic!==nativeStatic||previous.w!==w||previous.h!==h||previous.visible!==visible||previous.spacing!==spacing||previous.ids.size!==protectedIds.size||[...protectedIds].some(id=>!previous.ids.has(id));
  if((dedicated||nativeStatic)&&!this.dirty&&!changed&&!this.camera.changed(camera)){this.stats.skipped++;return false;}
  this.camera.capture(camera);this.policy={dedicated,nativeStatic,w,h,visible,spacing,ids:new Set(protectedIds)};this.dirty=false;
  const next=new Set(),cells=new Set(),v=new THREE.Vector3();
  this.group.updateWorldMatrix(true,false);
  if(!dedicated||spacing===0){for(const label of this.supports.values())next.add(label);}
  else if(visible&&w&&h){
   // Selected/hovered labels take precedence; keep all selected labels,
   // even if multiple selected objects occupy the same screen cell.
   const project=(id,label,protectedLabel)=>{
    if(!label.visible)return;
    v.copy(label.position).applyMatrix4(this.group.matrixWorld).project(camera);
    if(![v.x,v.y,v.z].every(Number.isFinite)||Math.abs(v.x)>1||Math.abs(v.y)>1||Math.abs(v.z)>1)return;
    const key=Math.floor((v.x+1)*w/2/spacing)+','+Math.floor((1-v.y)*h/2/spacing);
    if(protectedLabel||!cells.has(key)){next.add(label);cells.add(key);}
   };
   for(const id of protectedIds){const label=this.supports.get(id);if(label)project(id,label,true);}
   for(const [id,label] of this.supports)if(!protectedIds.has(id))project(id,label,false);
   this.stats.scanned+=this.supports.size;
  }
  for(const label of this.active)if(!next.has(label))this.group.remove(label);
  for(const label of next)if(label.parent!==this.group)this.group.add(label);
  this.active=next;this.stats.mounted=next.size;this.stats.passes++;
  renderer._css2dRenderer?.render?.(dedicated?this.group:renderer._scene,camera);
  return true;
 }
}

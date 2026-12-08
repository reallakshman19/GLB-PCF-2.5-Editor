import * as THREE from 'three';
import {translatedFittingShape} from '../../geometry/translated-fitting-shape.js';
import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
import {FittingShapeCache} from './fitting-shape-ownership.js';
import {workerGeometryType} from '../../geometry/annular-wall-kernel.js';
import {setUserData,themeColor} from '../vendor/buildDraftingScene.js';
import {EngineeringCameraRevision} from './engineering-camera-revision.js';
import {appLogger} from '../debug/logger.js';
// Only actual production wall geometry is published. Pending work is coalesced
// by component identity; no stale surface or speculative mesh is substituted.
// Save/export never waits on a worker: drain with the same local builder.
export class LiveFittingGeometry{
 constructor(renderer,client,settings){this.renderer=renderer;this.client=client;this.settings=settings;this.pending=new Map();this.running=false;this.scheduled=false;this.closed=false;this.fit=null;this.shapes=new FittingShapeCache();this.stats={worker:0,local:0,discarded:0,workerShapes:0,reused:0};}
 accept(comp,domain){
  if(this.closed||this.renderer._visualProfile!=='3d'||domain.name!=='piping'||!workerGeometryType(comp)||this.settings?.get().liveGeometryWorkers===0)return false;
  this.pending.set(comp.id,{comp,domain});this.renderer._compIndex.set(comp.id,comp);this.schedule();return true;
 }
 schedule(){if(this.running||this.scheduled||this.closed)return;this.scheduled=true;queueMicrotask(()=>{this.scheduled=false;this.drain();});}
 cancel(id){return this.pending.delete(id);}
 clear(){this.pending.clear();this.fit=null;this.shapes.clear();}
 markFit(){if(!this.pending.size)return;const revision=new EngineeringCameraRevision();revision.capture(this.renderer._camera);this.fit=revision;}
 current(entry){return !this.closed&&this.pending.get(entry.comp.id)===entry&&this.renderer._compIndex.get(entry.comp.id)===entry.comp&&this.renderer._visualProfile==='3d'&&!this.renderer._isCadMode;}
 publish(entry,geometry,origin,warning){
  if(!this.current(entry)){this.stats.discarded++;return false;}
  this.pending.delete(entry.comp.id);
  const r=this.renderer,c=entry.comp;let mesh;
  if(geometry){
   mesh=this.shapes.mesh(geometry,new THREE.MeshStandardMaterial({color:themeColor(r._theme,c.type.includes('VALVE')?'valve':c.type==='FLANGE'?'flange':'pipe')}),origin);setUserData(mesh,c);mesh.userData.engineeringGeometrySource='worker';this.stats.worker++;
  }else{mesh=entry.domain.buildMesh(c,r._theme,{lineDiagram:r._lineDiagram,visualProfile:r._visualProfile});this.stats.local++;if(warning)appLogger.warn('LIVE_GEOMETRY_FALLBACK',{compId:c.id,message:warning});}
  r._attachComponentRoots(c,entry.domain,mesh);return true;
 }
 finish(){
  const r=this.renderer,fit=this.fit;this.fit=null;
  if(fit&&!fit.changed(r._camera))r.fitAll();
  if(r._selectedEntityIds.length)r.highlightEntityIds(r._selectedEntityIds);
  if(r._activeHeatmapField!=='none')r.setHeatmap(r._activeHeatmapField,r._lastComponents);
 }
 async drain(){
  if(this.running||this.closed)return;this.running=true;
  try{
   while(this.pending.size&&!this.closed){
    const policy=normalizeRuntimeSettings(this.settings?.get()),size=policy.geometryBatchSize,entries=[],limit=size*this.client.pool.capacity(),cacheLimit=policy.fittingShapeCacheEntries;
    this.shapes.trim(cacheLimit);
    for(const entry of this.pending.values()){entries.push(entry);if(entries.length>=limit)break;}
    const groups=new Map(),byId=new Map();
    for(const entry of entries){
     if(!this.current(entry))continue;
     const shape=cacheLimit?translatedFittingShape(entry.comp,policy):null,key=shape?.key??null,cached=key&&this.shapes.get(key);
     if(cached){try{if(this.publish(entry,cached,shape.origin))this.stats.reused++;}catch(e){this.pending.delete(entry.comp.id);appLogger.error('LIVE_GEOMETRY_RENDER',{compId:entry.comp.id,message:e.message});}continue;}
     const groupKey=key??entry.comp.id;let group=groups.get(groupKey);
     if(!group){group={key,component:shape?.component||entry.comp,entries:[]};groups.set(groupKey,group);byId.set(group.component.id,group);this.shapes.misses++;}
     group.entries.push({entry,origin:shape?.origin});
    }
    try{if(groups.size)for await(const batch of this.client.batches([...groups.values()].map(g=>g.component),{render:true,isCurrent:()=>!this.closed,policy})){
     const records=new Map((batch.records||[]).map(r=>[r.id,r]));
     for(const c of batch.components){
      const group=byId.get(c.id);if(!group.entries.some(({entry})=>this.current(entry)))continue;const geometry=this.shapes.create(records.get(c.id));if(geometry){this.stats.workerShapes++;this.shapes.put(group.key,geometry,cacheLimit);}
      let users=0;
      for(const {entry,origin} of group.entries){try{if(this.publish(entry,geometry,origin,batch.warning)){if(users&&geometry)this.stats.reused++;users++;}}catch(e){if(this.pending.get(entry.comp.id)===entry)this.pending.delete(entry.comp.id);appLogger.error('LIVE_GEOMETRY_RENDER',{compId:entry.comp.id,message:e.message});}}
      if(geometry&&!users&&(!group.key||!this.shapes.shapes.has(group.key)))geometry.dispose();
     }
    }}catch(e){for(const entry of entries)if(this.current(entry))this.publish(entry,null,null,e.message);}
    // Do not monopolize the UI when multiple batches become ready together.
    if(this.pending.size)await new Promise(resolve=>setTimeout(resolve,0));
   }
  }finally{this.running=false;if(!this.closed&&!this.pending.size)this.finish();else if(this.pending.size)this.schedule();}
 }
 flushLocal(){
  if(!this.pending.size)return;
  for(const entry of [...this.pending.values()])if(this.current(entry))this.publish(entry,null);
  this.finish();
 }
 dispose(){this.closed=true;this.clear();}
}

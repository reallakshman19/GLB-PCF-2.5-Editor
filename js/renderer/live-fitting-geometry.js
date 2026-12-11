import {takeCurrentFittingEntries} from './pending-fitting-entries.js';
import {translatedFittingShape} from '../../geometry/translated-fitting-shape.js';
import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
import {FittingShapeCache,FittingMaterialPool,retainFittingGeometry,releaseFittingGeometry} from './fitting-shape-ownership.js';
import {workerGeometryType} from '../../geometry/annular-wall-kernel.js';
import {setUserData,themeColor} from '../vendor/buildDraftingScene.js';
import {EngineeringCameraRevision} from './engineering-camera-revision.js';
import {appLogger} from '../debug/logger.js';
// Only actual production wall geometry is published. Pending work is coalesced
// by component identity; no stale surface or speculative mesh is substituted.
// Save/export never waits on a worker: drain with the same local builder.
export class LiveFittingGeometry{
 constructor(renderer,client,settings){this.renderer=renderer;this.client=client;this.settings=settings;this.pending=new Map();this.running=false;this.scheduled=false;this.closed=false;this.generation=0;this.fit=null;this.shapes=new FittingShapeCache();this.materials=new FittingMaterialPool();this.stats={worker:0,local:0,discarded:0,workerShapes:0,reused:0,shapeKeyMs:0,geometryAwaitMs:0,geometryQueueMs:0,geometryComputeMs:0,geometryPostMs:0,geometryReplyMs:0,meshConstructionMs:0,rootAttachmentMs:0,publicationYieldMs:0,publicationYields:0};}
 accept(comp,domain){
  if(this.closed||this.renderer._visualProfile!=='3d'||domain.name!=='piping'||!workerGeometryType(comp)||this.settings?.get().liveGeometryWorkers===0)return false;
  this.pending.set(comp.id,{comp,domain});this.renderer._compIndex.set(comp.id,comp);this.schedule();return true;
 }
 schedule(){if(this.running||this.scheduled||this.closed)return;this.scheduled=true;queueMicrotask(()=>{this.scheduled=false;this.drain();});}
 cancel(id){return this.pending.delete(id);}
 clear(){this.generation++;this.pending.clear();this.fit=null;this.shapes.clear();}
 markFit(){if(!this.pending.size)return;const revision=new EngineeringCameraRevision();revision.capture(this.renderer._camera);this.fit=revision;}
 current(entry){return !this.closed&&this.pending.get(entry.comp.id)===entry&&this.renderer._compIndex.get(entry.comp.id)===entry.comp&&this.renderer._visualProfile==='3d'&&!this.renderer._isCadMode;}
 publish(entry,geometry,origin,warning){
  if(!this.current(entry)){this.stats.discarded++;return false;}
  this.pending.delete(entry.comp.id);
  const r=this.renderer,c=entry.comp,started=performance.now();let mesh;
  if(geometry){
   const hex=themeColor(r._theme,c.type.includes('VALVE')?'valve':c.type.includes('FLANGE')?'flange':c.type==='SUPPORT'?'generic':'pipe');mesh=this.shapes.mesh(geometry,this.materials.material(hex),origin);this.materials.retain(mesh,hex);setUserData(mesh,c);mesh.userData.engineeringGeometrySource='worker';this.stats.worker++;
  }else{mesh=entry.domain.buildMesh(c,r._theme,{lineDiagram:r._lineDiagram,visualProfile:r._visualProfile});this.stats.local++;if(warning)appLogger.warn('LIVE_GEOMETRY_FALLBACK',{compId:c.id,message:warning});}
  const constructed=performance.now();this.stats.meshConstructionMs+=constructed-started;
  try{r._attachComponentRoots(c,entry.domain,mesh);}catch(error){if(mesh&&!mesh.parent)r._disposeObjectTree(mesh);throw error;}this.stats.rootAttachmentMs+=performance.now()-constructed;return true;
 }
 finish(){
  const r=this.renderer,fit=this.fit;this.fit=null;
  if(fit&&!fit.changed(r._camera))r.fitAll();
  if(r._selectedEntityIds.length)r.highlightEntityIds(r._selectedEntityIds);
  if(r._activeHeatmapField!=='none')r.setHeatmap(r._activeHeatmapField,r._lastComponents);
 }
 async drain(){
  if(this.running||this.closed)return;this.running=true;let sliceStart=performance.now();
  try{
   while(this.pending.size&&!this.closed){
    const policy=normalizeRuntimeSettings(this.settings?.get()),size=policy.geometryBatchSize,limit=size*this.client.pool.capacity(),cacheLimit=policy.fittingShapeCacheEntries,cacheBytes=policy.fittingShapeCacheMiB*1024*1024;
    const entries=takeCurrentFittingEntries(this.pending,entry=>this.current(entry),Math.max(1,limit));if(!entries.length)break;
    this.shapes.trim(cacheLimit,cacheBytes);
    const groups=new Map(),byId=new Map();
    for(const entry of entries){
     if(!this.current(entry))continue;
     const keyStart=performance.now(),shape=cacheLimit?translatedFittingShape(entry.comp,policy):null,key=shape?.key??null,cached=key&&this.shapes.get(key);
     this.stats.shapeKeyMs+=performance.now()-keyStart;
     if(cached){try{if(this.publish(entry,cached,shape.origin))this.stats.reused++;}catch(e){if(this.pending.get(entry.comp.id)===entry)this.pending.delete(entry.comp.id);appLogger.error('LIVE_GEOMETRY_RENDER',{compId:entry.comp.id,message:e.message});}continue;}
     const groupKey=key===null?'occurrence:'+entry.comp.id:'shape:'+key;let group=groups.get(groupKey);
     if(!group){group={key,component:shape?.component||entry.comp,entries:[]};groups.set(groupKey,group);byId.set(group.component.id,group);this.shapes.misses++;}
     group.entries.push({entry,origin:shape?.origin});
    }
    let awaiting=performance.now();const generation=this.generation;
    try{if(groups.size)for await(const batch of this.client.batches([...groups.values()].map(g=>g.component),{render:true,visible:true,isCurrent:()=>!this.closed&&this.generation===generation,policy})){
     if(this.generation!==generation||this.closed)break;
     const arrived=performance.now();this.stats.geometryAwaitMs+=arrived-awaiting;sliceStart=arrived;
     const timing=batch.timing;if(timing){this.stats.geometryQueueMs+=timing.queueMs??0;this.stats.geometryComputeMs+=timing.workerMs??0;this.stats.geometryPostMs+=timing.postMs??0;this.stats.geometryReplyMs+=timing.replyDelayMs??0;}
     const records=new Map((batch.records||[]).map(r=>[r.id,r]));
     for(const c of batch.components){
      const group=byId.get(c.id);if(!group.entries.some(({entry})=>this.current(entry)))continue;const record=records.get(c.id),geometry=this.shapes.create(record),m=record?.parts?.[0]?.matrix,packetOrigin=m?{x:m[12],y:m[13],z:m[14]}:null;if(geometry)retainFittingGeometry(geometry);
      try{if(geometry){this.stats.workerShapes++;this.shapes.put(group.key,geometry,cacheLimit,cacheBytes);}
      let users=0;
      for(const {entry,origin} of group.entries){try{if(this.publish(entry,geometry,origin||packetOrigin,batch.warning)){if(users&&geometry)this.stats.reused++;users++;}}catch(e){if(this.pending.get(entry.comp.id)===entry)this.pending.delete(entry.comp.id);appLogger.error('LIVE_GEOMETRY_RENDER',{compId:entry.comp.id,message:e.message});}}
      }finally{if(geometry)releaseFittingGeometry(geometry);}
     }
     awaiting=performance.now();
    }}catch(e){for(const entry of entries)if(this.current(entry)){try{this.publish(entry,null,null,e.message);}catch(error){if(this.pending.get(entry.comp.id)===entry)this.pending.delete(entry.comp.id);appLogger.error('LIVE_GEOMETRY_RENDER',{compId:entry.comp.id,message:error.message});}}}
    // Cache hits need no worker turn. Coalesce cheap publication batches
    // until the configurable UI slice is exhausted instead of forcing a
    // complete browser render opportunity after every fixed-size group.
    if(this.pending.size&&performance.now()-sliceStart>=policy.fittingPublicationBudgetMs){
     const yielding=performance.now();this.stats.publicationYields++;await new Promise(resolve=>setTimeout(resolve,0));
     this.stats.publicationYieldMs+=performance.now()-yielding;sliceStart=performance.now();
    }
   }
  }finally{this.running=false;if(!this.closed&&!this.pending.size)this.finish();else if(this.pending.size)this.schedule();}
 }
 flushLocal(){
  if(!this.pending.size)return;
  const policy=normalizeRuntimeSettings(this.settings?.get());
  for(const entry of [...this.pending.values()]){if(!this.current(entry)){if(this.pending.get(entry.comp.id)===entry)this.pending.delete(entry.comp.id);continue;}
   const shape=policy.fittingShapeCacheEntries?translatedFittingShape(entry.comp,policy):null,cached=shape&&this.shapes.get(shape.key);
   if(cached){if(this.publish(entry,cached,shape.origin))this.stats.reused++;}else this.publish(entry,null);
  }
  this.finish();
 }
 dispose(){this.closed=true;this.clear();}
}

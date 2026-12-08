import * as THREE from 'three';
import {workerGeometryType} from '../../geometry/annular-wall-kernel.js';
import {setUserData,themeColor} from '../vendor/buildDraftingScene.js';
import {EngineeringCameraRevision} from './engineering-camera-revision.js';
import {appLogger} from '../debug/logger.js';
// Only actual production wall geometry is published. Pending work is coalesced
// by component identity; no stale surface or speculative mesh is substituted.
// Save/export never waits on a worker: drain with the same local builder.
export class LiveFittingGeometry{
 constructor(renderer,client,settings){this.renderer=renderer;this.client=client;this.settings=settings;this.pending=new Map();this.running=false;this.scheduled=false;this.closed=false;this.fit=null;this.stats={worker:0,local:0,discarded:0};}
 accept(comp,domain){
  if(this.closed||this.renderer._visualProfile!=='3d'||domain.name!=='piping'||!workerGeometryType(comp)||this.settings?.get().liveGeometryWorkers===0)return false;
  this.pending.set(comp.id,{comp,domain});this.renderer._compIndex.set(comp.id,comp);this.schedule();return true;
 }
 schedule(){if(this.running||this.scheduled||this.closed)return;this.scheduled=true;queueMicrotask(()=>{this.scheduled=false;this.drain();});}
 cancel(id){return this.pending.delete(id);}
 clear(){this.pending.clear();this.fit=null;}
 markFit(){if(!this.pending.size)return;const revision=new EngineeringCameraRevision();revision.capture(this.renderer._camera);this.fit=revision;}
 current(entry){return !this.closed&&this.pending.get(entry.comp.id)===entry&&this.renderer._compIndex.get(entry.comp.id)===entry.comp&&this.renderer._visualProfile==='3d'&&!this.renderer._isCadMode;}
 publish(entry,record,warning){
  if(!this.current(entry)){this.stats.discarded++;return;}
  this.pending.delete(entry.comp.id);
  const r=this.renderer,c=entry.comp,g=record?.geometries?.[0];let mesh;
  if(g&&g.positions instanceof Float32Array&&g.indices instanceof Uint32Array&&g.normals instanceof Float32Array&&record.parts?.length===1){
   const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(g.positions,3));geometry.setAttribute('normal',new THREE.BufferAttribute(g.normals,3));geometry.setIndex(new THREE.BufferAttribute(g.indices,1));
   geometry.boundingBox=new THREE.Box3(new THREE.Vector3(...g.bounds.slice(0,3)),new THREE.Vector3(...g.bounds.slice(3)));geometry.userData.physicalWall=true;
   if(record.geometryBasis)geometry.userData.geometryBasis=record.geometryBasis;
   mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:themeColor(r._theme,c.type.includes('VALVE')?'valve':c.type==='FLANGE'?'flange':'pipe')}));setUserData(mesh,c);mesh.userData.engineeringGeometrySource='worker';this.stats.worker++;
  }else{mesh=entry.domain.buildMesh(c,r._theme,{lineDiagram:r._lineDiagram,visualProfile:r._visualProfile});this.stats.local++;if(warning)appLogger.warn('LIVE_GEOMETRY_FALLBACK',{compId:c.id,message:warning});}
  r._attachComponentRoots(c,entry.domain,mesh);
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
    const size=this.settings?.get().geometryBatchSize??64,entries=[],limit=size*this.client.pool.capacity();for(const entry of this.pending.values()){entries.push(entry);if(entries.length>=limit)break;}const byId=new Map(entries.map(e=>[e.comp.id,e]));
    try{for await(const batch of this.client.batches(entries.map(e=>e.comp),{render:true,isCurrent:()=>!this.closed})){
     const records=new Map((batch.records||[]).map(r=>[r.id,r]));
     for(const c of batch.components){const entry=byId.get(c.id);try{this.publish(entry,records.get(c.id),batch.warning);}catch(e){if(this.pending.get(c.id)===entry)this.pending.delete(c.id);appLogger.error('LIVE_GEOMETRY_RENDER',{compId:c.id,message:e.message});}}
    }}catch(e){for(const entry of entries)if(this.current(entry))this.publish(entry,null,e.message);}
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

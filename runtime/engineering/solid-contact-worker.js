import {triangles} from '../../core/engineering/mesh-surface-contact.js';
import {createDerivedSolid} from '../../core/engineering/derived-solid.js';
import {solidMeshBoolean,booleanMeshObj} from '../../core/engineering/solid-mesh-boolean.js';
import {SolidContactIndex} from '../../core/engineering/solid-contact-index.js';
import {analyzeDraftContacts} from '../../core/engineering/draft-solid-contacts.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
import {SnapshotDeltaStore} from '../../core/engineering/solid-snapshot-delta.js';
let snapshot=null,index=null,store=new SnapshotDeltaStore(),meshBytes=0;
// One revision owns the registry until its analysis/Boolean completes.
let pending=Promise.resolve();
self.onmessage=({data:m})=>{pending=pending.then(()=>handle(m));};
async function handle(m){
 try{
  if(m.kind==='draft-contact'){const result=await analyzeDraftContacts(m.snapshot,m.changedIds,m.cellSize,{...m.options,yieldControl:()=>new Promise(r=>setTimeout(r,0))});self.postMessage({id:m.id,result});return;}
  if(m.kind==='boolean'){
   const input=m.snapshot||snapshot,find=id=>input?.findEntity?input.findEntity(id):input?.entities.find(e=>e.id===id),a=find(m.a),b=find(m.b);
   if(!a||!b||a.volumeEligible===false||b.volumeEligible===false)throw Error('Physical source pair unavailable; original model unchanged');
   const result=solidMeshBoolean(triangles(a,input.geometries),triangles(b,input.geometries),m.operation,m.options);
   if(!result.complete){self.postMessage({id:m.id,warning:result.warning});return;}
   if(m.output==='component'){
    const component=createDerivedSolid(result,{id:m.componentId,a:m.a,b:m.b,operation:m.operation,tolerance:m.options?.tolerance});
    if(!component){self.postMessage({id:m.id,warning:'Empty Boolean result; no derived object created'});return;}
    self.postMessage({id:m.id,component,volumeM3:result.volumeM3,triangles:result.indices.length/3,boundaryWarnings:result.boundaryWarnings});
   }else self.postMessage({id:m.id,obj:booleanMeshObj(result,m.operation),volumeM3:result.volumeM3,triangles:result.indices.length/3,boundaryWarnings:result.boundaryWarnings});return;
  }
  if(m.delta){const retired=m.delta.retired.reduce((n,id)=>{const g=store.assets.get(id);return n+(g?.positions.byteLength||0)+(g?.indices?.byteLength||0);},0),added=m.delta.addedAssets.reduce((n,[,g])=>n+g.positions.byteLength+(g.indices?.byteLength||0),0);snapshot=store.apply(m.delta);meshBytes+=added-retired;}else{snapshot=m.snapshot;store=new SnapshotDeltaStore();meshBytes=snapshot.geometries.reduce((n,g)=>n+g.positions.byteLength+(g.indices?.byteLength||0),0);}
  const cellSize=Number.isFinite(m.cellSize)&&m.cellSize>0?m.cellSize:RUNTIME_SETTINGS.solidContactCellMm.initial/1000;
  if(!index||index.grid.cellSize!==cellSize)index=new SolidContactIndex(cellSize);
  const result=await index.analyze(snapshot,{...m.options,reset:m.reset,yieldControl:()=>new Promise(r=>setTimeout(r,0))});const releaseWorker=Number.isFinite(m.retainedMeshBytes)&&(m.retainedMeshBytes===0||meshBytes>m.retainedMeshBytes);self.postMessage({id:m.id,result:{...result,workerMeshBytes:meshBytes,releaseWorker}});if(releaseWorker){snapshot=null;index=null;store=new SnapshotDeltaStore();meshBytes=0;}
 }catch(e){index=null;self.postMessage({id:m.id,error:String(e.message||e)});}
}

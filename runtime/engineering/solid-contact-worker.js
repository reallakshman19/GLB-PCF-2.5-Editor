import {triangles} from '../../core/engineering/mesh-surface-contact.js';
import {createDerivedSolid} from '../../core/engineering/derived-solid.js';
import {solidMeshBoolean,booleanMeshObj} from '../../core/engineering/solid-mesh-boolean.js';
import {SolidContactIndex} from '../../core/engineering/solid-contact-index.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
import {SnapshotDeltaStore} from '../../core/engineering/solid-snapshot-delta.js';
let snapshot=null,index=null,store=new SnapshotDeltaStore();
// One revision owns the registry until its analysis/Boolean completes.
let pending=Promise.resolve();
self.onmessage=({data:m})=>{pending=pending.then(()=>handle(m));};
async function handle(m){
 try{
  if(m.kind==='boolean'){
   const find=id=>snapshot?.findEntity?snapshot.findEntity(id):snapshot?.entities.find(e=>e.id===id),a=find(m.a),b=find(m.b);
   if(!a||!b||a.volumeEligible===false||b.volumeEligible===false)throw Error('Physical source pair unavailable; original model unchanged');
   const result=solidMeshBoolean(triangles(a,snapshot.geometries),triangles(b,snapshot.geometries),m.operation,m.options);
   if(!result.complete){self.postMessage({id:m.id,warning:result.warning});return;}
   if(m.output==='component'){
    const component=createDerivedSolid(result,{id:m.componentId,a:m.a,b:m.b,operation:m.operation,tolerance:m.options?.tolerance});
    if(!component){self.postMessage({id:m.id,warning:'Empty Boolean result; no derived object created'});return;}
    self.postMessage({id:m.id,component,volumeM3:result.volumeM3,triangles:result.indices.length/3});
   }else self.postMessage({id:m.id,obj:booleanMeshObj(result,m.operation),volumeM3:result.volumeM3,triangles:result.indices.length/3});return;
  }
  if(m.delta)snapshot=store.apply(m.delta);else{snapshot=m.snapshot;store=new SnapshotDeltaStore();}
  const cellSize=Number.isFinite(m.cellSize)&&m.cellSize>0?m.cellSize:RUNTIME_SETTINGS.solidContactCellMm.initial/1000;
  if(!index||index.grid.cellSize!==cellSize)index=new SolidContactIndex(cellSize);
  const result=await index.analyze(snapshot,{...m.options,reset:m.reset,yieldControl:()=>new Promise(r=>setTimeout(r,0))});self.postMessage({id:m.id,result});
 }catch(e){index=null;self.postMessage({id:m.id,error:String(e.message||e)});}
}

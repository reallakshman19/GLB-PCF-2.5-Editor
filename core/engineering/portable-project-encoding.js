import {encodeRecoveryRecord,decodeRecoveryStack} from './compact-recovery-history.js';
import {mapMeshRecord} from './project-mesh-assets.js';
import {derivedMeshRecord} from './derived-solid.js';
// The compact file format is explicit and self-contained. Hashes only
// accelerate candidate lookup: exact numeric comparison resolves collisions.
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
const fingerprint=(m,view)=>{
 let hash=2166136261;const add=x=>{hash=Math.imul(hash^x,16777619);};
 for(const v of m.positionsMm){view.setFloat64(0,v,true);add(view.getUint32(0,true));add(view.getUint32(4,true));}
 for(const v of m.indices)add(v);
 return m.positionsMm.length+':'+m.indices.length+':'+(hash>>>0);
};
export function packPortableProject(project){
 const assets=[],buckets=new Map(),identities=new WeakMap(),view=new DataView(new ArrayBuffer(8));let changed=false;
 const map=m=>{
  if(!derivedMeshRecord(m))return m;
  let byIndex=identities.get(m.positionsMm);if(!byIndex){byIndex=new WeakMap();identities.set(m.positionsMm,byIndex);}
  let id=byIndex.get(m.indices);
  if(id===undefined){
   const key=fingerprint(m,view),bucket=buckets.get(key)||[];
   id=bucket.find(i=>same(assets[i].positionsMm,m.positionsMm)&&same(assets[i].indices,m.indices));
   if(id===undefined){id=assets.length;assets.push({positionsMm:m.positionsMm,indices:m.indices});bucket.push(id);buckets.set(key,bucket);}
   byIndex.set(m.indices,id);
  }
  const {positionsMm,indices,...rest}=m;changed=true;return {...rest,portableMeshIndex:id};
 };
 const components=project.model.components?.map(c=>mapMeshRecord('components',c,map));
 const history=project.history?{...project.history}:undefined;
 if(history)for(const k of ['undoStack','redoStack'])history[k]=history[k].map(r=>{const compact=encodeRecoveryRecord(r);if(compact!==r)changed=true;return mapMeshRecord('history',compact,map);});
 if(!changed)return project;
 return {...project,version:2,storageEncoding:'compact-project-v1',meshAssets:assets,model:{...project.model,...(components?{components}:{})},...(history?{history}:{})};
}
export function unpackPortableProject(source){
 if(source?.version!==2||source.storageEncoding!=='compact-project-v1')return {project:source,warnings:[]};
 const warnings=[],{meshAssets,storageEncoding,...rest}=source,assets=Array.isArray(meshAssets)?meshAssets:[],valid=new Map();
 const map=m=>{
  if(!Object.hasOwn(m,'portableMeshIndex'))return m;
  const {portableMeshIndex:id,...fields}=m,a=assets[id],value={...fields,positionsMm:a?.positionsMm,indices:a?.indices};
  if(!Number.isSafeInteger(id)||id<0||!a||!(valid.has(id)?valid.get(id):derivedMeshRecord(value))){valid.set(id,false);warnings.push('Portable mesh '+id+' missing or malformed; authored record retained');return m;}
  valid.set(id,true);return value;
 };
 const model={...rest.model};if(Array.isArray(model.components))model.components=model.components.map(c=>mapMeshRecord('components',c,map));
 let history=rest.history;
 if(history)try{
  const before=warnings.length;history={...history};
  for(const [k,side] of [['undoStack','before'],['redoStack','after']]){
   const rows=history[k].map(r=>mapMeshRecord('history',r,map));
   if(warnings.length!==before)throw Error('Missing historical mesh');
   history[k]=rows.some(r=>r.storageEncoding==='route-local-v1')?decodeRecoveryStack(rows,model,side):rows;
  }
 }catch(e){history=undefined;warnings.push('Portable history incomplete; model retained: '+e.message);}
 const project={...rest,version:1,model};if(history)project.history=history;else delete project.history;
 return {project,warnings};
}

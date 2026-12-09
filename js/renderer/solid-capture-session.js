import {CanonicalSolidCapture} from './canonical-solid-capture.js';
import {captureSolidContactSnapshot} from './engineering-solid-snapshot.js';
import {createContactTopology} from '../../core/engineering/authored-port-index.js';
import {insulationRecordId} from './engineering-insulation-solid.js';
// Cache only complete captured component occurrences. Reference GLB meshes
// are always re-read. Geometry buffers remain owned by the capture session.
const geometryBytes=g=>g.positions.byteLength+(g.indices?.byteLength||0);
const signature=c=>{try{return JSON.stringify(c);}catch{return null;}};
function groupSnapshot(snapshot,ids){
 const groups=new Map(ids.map(id=>[id,{entities:[],excluded:[],warnings:[]}]));
 for(const e of snapshot.entities){const group=groups.get(e.ownerId||e.id);if(group)group.entities.push({...e,parts:e.parts.map(p=>({...p,geometry:snapshot.geometries[p.geometry]}))});}
 for(const e of snapshot.excluded)groups.get(e.id)?.excluded.push(e);
 return groups;
}
function assemble(groups,reference,connectionPairs,warnings,stats){
 const geometries=[],entities=[],excluded=[],ids=new Map();
 const add=g=>{if(!ids.has(g)){ids.set(g,geometries.length);geometries.push(g);}return ids.get(g);};
 for(const group of groups){for(const e of group.entities)entities.push({...e,parts:e.parts.map(p=>({...p,geometry:add(p.geometry)}))});excluded.push(...group.excluded);}
 for(const e of reference.entities)entities.push({...e,parts:e.parts.map(p=>({...p,geometry:add(reference.geometries[p.geometry])}))});
 return {geometries,entities,excluded:[...excluded,...reference.excluded],warnings:[...warnings,...reference.warnings],connectionPairs,captureStats:stats};
}
export class SolidCaptureSession{
 constructor(){this.cache=new Map();this.policy=null;this.domain=null;this.canonical=new CanonicalSolidCapture();}
 async captureModel(source,model,readAll,domain,referenceRoot,options={}){
  if(!source.length&&!referenceRoot&&model){const result=await this.canonical.capture(model,domain,options);if(result){this.cache.clear();return result;}}
  this.canonical.reset();return this.capture(readAll(),domain,referenceRoot,{...options,engineeringModel:model});
 }
 async capture(components,domain,referenceRoot,options={}){
  const {policy={},engineeringModel,isCurrent=()=>true}=options;
  const topo=createContactTopology(engineeringModel),used=new Set(components.map(c=>c.id)),insulationIds=new Map();
  if(used.size!==components.length){this.cache.clear();return captureSolidContactSnapshot(components,domain,referenceRoot,options);}
  const policyKey=JSON.stringify(policy),compatible=this.policy===policyKey&&this.domain===domain;
  const old=compatible?this.cache:new Map(),next=new Map(),changed=[],signatures=new Map();
  for(const c of components)if(policy.analyzePhysicalInsulation!==0&&Number(c.attributes?.['INSULATION-THICKNESS'])>0)insulationIds.set(c.id,insulationRecordId(c,used));
  for(const [i,c] of components.entries()){
   if(!isCurrent())throw Error('Solid contact analysis cancelled');
   const raw=signature(c),sig=raw===null?null:JSON.stringify([raw,topo.keysFor(c),insulationIds.get(c.id)]),prior=old.get(c.id);signatures.set(c.id,sig);
   if(sig!==null&&prior?.signature===sig)next.set(c.id,prior);else changed.push(c);
   if(i%1024===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  const captured=await captureSolidContactSnapshot(changed,domain,null,{...options,sharedTopology:topo,insulationIds});
  for(const [id,group] of groupSnapshot(captured,changed.map(c=>c.id)))next.set(id,{signature:signatures.get(id),group});
  const reference=await captureSolidContactSnapshot([],domain,referenceRoot,{...options,sharedTopology:topo});
  if(!isCurrent())throw Error('Solid contact analysis cancelled');
  const ordered=components.map(c=>next.get(c.id).group),cap=(policy.solidContactCaptureCacheMiB??64)*1048576,retained=new Map(),assets=new Set();let bytes=0;
  for(const [id,entry] of next){const unique=new Set(entry.group.entities.flatMap(e=>e.parts.map(p=>p.geometry)).filter(g=>!assets.has(g)));const size=(entry.signature?.length||0)*2+256+[...unique].reduce((n,g)=>n+geometryBytes(g),0);if(entry.signature!==null&&bytes+size<=cap){retained.set(id,entry);bytes+=size;for(const g of unique)assets.add(g);}}
  this.cache=retained;this.policy=policyKey;this.domain=domain;
  return assemble(ordered,reference,topo.connectionPairs,captured.warnings,{reusedComponents:components.length-changed.length,capturedComponents:changed.length,retainedBytes:bytes});
 }
}

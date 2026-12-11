import {recoveryCollectionOrder,visitRecoveryCollectionChanges} from './project-collection-delta.js';
import {uxmlSourceChanges,restoreUxmlSource} from './uxml-recovery-records.js';
import {nativeCopyConnectionStatus} from './native-copy-port-binding.js';
import {equipmentConnectionWarnings} from './equipment-edit.js';
import {packPortableProject,unpackPortableProject} from './portable-project-encoding.js';
import {derivedMeshRecord} from './derived-solid.js';
import {validGlbReference,portableGlbReference,binaryGlbReference,glbReferenceBytes} from './glb-reference.js';
import {routeAppendChange} from './route-append-change.js';
import {localRouteChange} from './route-dependencies.js';
import {routeRecordDelta} from './route-record-delta.js';
import {assembleStoredHistory} from './history-storage.js';
export const PROJECT_FORMAT='engineering-2.5d-project';
export const PROJECT_VERSION=1;
const kinds=['routes','components','guides'];
const finitePoint=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
function unique(items,label){
 if(!Array.isArray(items))throw Error(label+' must be an array');
 const seen=new Set();
 for(const v of items){if(typeof v?.id!=='string'||!v.id||seen.has(v.id))throw Error('Invalid or duplicate '+label+' ID');seen.add(v.id);}
 return seen;
}
export function validateProject(project){
 if(project?.format!==PROJECT_FORMAT||project.version!==PROJECT_VERSION)throw Error('Unsupported engineering project format');
 const model=project.model;
 if(!model||typeof model!=='object')throw Error('Missing engineering model');
 for(const k of kinds)unique(model[k]||[],k);
 const warnings=[];
 if(model.reference&&!(validGlbReference(model.reference)||(Array.isArray(model.reference.components)&&['pcf','uxml','dxf'].includes(model.reference.kind)))){warnings.push('Unsupported imported reference record; authored model retained');project={...project,model:{...model}};delete project.model.reference;}
 for(const c of model.components||[])if(c.type==='DERIVED-SOLID'&&!derivedMeshRecord(c.geometry?.solidMesh))warnings.push('Derived solid '+c.id+': mesh unavailable or malformed; authored record retained');
 const nodeIndex=new Map();
 const specs=unique(model.specifications||[],'specification');
 for(const r of model.routes||[])if(r.specTemplateId&&!specs.has(r.specTemplateId))warnings.push('Missing specification '+r.specTemplateId+'; effective route values retained');
 for(const route of model.routes||[]){
  const nodes=unique(route.nodes,'node'),segments=unique(route.segments,'segment');nodeIndex.set(route.id,nodes);
  unique(route.engineering||[],'attachment');
  for(const n of route.nodes)if(!finitePoint(n))throw Error('Invalid node coordinates: '+n.id);
  for(const s of route.segments)if(!nodes.has(s.from)||!nodes.has(s.to))throw Error('Missing segment endpoint: '+s.id);
  for(const e of route.engineering||[]){
   if(e.ports&&Object.values(e.ports).some(id=>!nodes.has(id)))warnings.push('Unresolved fitting port: '+e.id);
   if(e.anchor&&(!segments.has(e.anchor.segmentId)||!Number.isFinite(e.anchor.fraction)||e.anchor.fraction<0||e.anchor.fraction>1))warnings.push('Unresolved support station: '+e.id);
  }
 }
 if(model.connections!==undefined){
  unique(model.connections,'connection');
  for(const link of model.connections){
   if(!link.a||!link.b||typeof link.a.routeId!=='string'||typeof link.a.nodeId!=='string'||typeof link.b.routeId!=='string'||typeof link.b.nodeId!=='string')throw Error('Malformed network connection');
   if(!nodeIndex.get(link.a.routeId)?.has(link.a.nodeId)||!nodeIndex.get(link.b.routeId)?.has(link.b.nodeId))warnings.push('Unresolved network connection: '+link.id);
  }
 }
 for(const c of model.components||[]){if(!c.metadata?.nativeSource?.copyOnly||!['VALVE','FLANGE'].includes(c.type)||!Object.keys(c.metadata?.portRefs||{}).length)continue;for(const port of nativeCopyConnectionStatus(model,c))if(port.status==='UNRESOLVED')warnings.push('Native fitting copy '+c.id+' / '+port.role+' connection unresolved; source and authored geometry retained');}
 warnings.push(...equipmentConnectionWarnings((model.components||[]).filter(c=>c.metadata?.nozzleDefinition==='face-axis-v1'),model.routes||[]));
 if(project.history!==undefined){
  const h=project.history;
  const safeStack=stack=>Array.isArray(stack)&&stack.length<=200&&stack.every(r=>r?.meta?.deltaFormat===1&&r.patch?.model&&r.patch?.values&&r.patch?.selection&&Object.values(r.patch.model).every(a=>Array.isArray(a)&&a.every(c=>typeof c.id==='string'&&['before','after'].every(k=>c[k]===null||(Number.isSafeInteger(c[k]?.i)&&c[k].i>=0&&c[k].v?.id===c.id)))));
  if(!h||!safeStack(h.undoStack)||!safeStack(h.redoStack)){warnings.push('Unrecognized history format; model retained, history reset');project={...project};delete project.history;}
 }
 return {project,warnings};
}
export function createProject(state,name='Piping project'){
 return {format:PROJECT_FORMAT,version:PROJECT_VERSION,name,model:state.model,selection:state.selection||{ids:[]},...(state.history?{history:state.history}:{})};
}
export function portableProjectHistory(history){
 if(!history)return history;
 return {...history,...Object.fromEntries(['undoStack','redoStack'].map(k=>[k,history[k].map(r=>{const change=r.patch?.values?.reference;if(!change)return r;return {...r,patch:{...r.patch,values:{...r.patch.values,reference:{before:portableGlbReference(change.before),after:portableGlbReference(change.after)}}}};})]))};
}
export function serializeProject(project,{compact=false}={}){
 const {project:valid}=validateProject(project),reference=portableGlbReference(valid.model.reference),history=portableProjectHistory(valid.history),portable={...valid,model:{...valid.model,reference},...(history?{history}:{})};
 return JSON.stringify(compact?packPortableProject(portable):portable);
}
export function parseProject(text){const decoded=unpackPortableProject(JSON.parse(text)),result=validateProject(decoded.project);result.warnings.push(...decoded.warnings);return result;}
export function useBinaryProjectReference(project){const ref=project.model.reference;if(ref?.kind!=='glb'||ref.bytes instanceof ArrayBuffer)return project;return {...project,model:{...project.model,reference:binaryGlbReference(ref.name,glbReferenceBytes(ref))}};}
export function projectChangeSet(previous,next,{compact=false}={}){
 const changes=[];
 for(const kind of kinds){
  const a=previous?.[kind]||[],b=next[kind]||[];
  visitRecoveryCollectionChanges(a,b,(id,old,v)=>{
   if(v&&compact&&kind==='routes'&&(localRouteChange(old,v)||routeAppendChange(old,v)))changes.push({kind,id,routeDelta:routeRecordDelta(old,v)});
   else changes.push({kind,id,value:v});
  });
 }
 const order=Object.fromEntries(kinds.map(k=>[k,recoveryCollectionOrder(next[k]||[])]));
 if(previous?.reference!==next.reference)changes.push({kind:'reference',id:'source',value:next.reference??null});
 changes.push(...uxmlSourceChanges(previous?.uxmlSource,next.uxmlSource));
 const extra=Object.fromEntries(Object.entries(next).filter(([k])=>!kinds.includes(k)&&k!=='reference'&&k!=='uxmlSource'));
 return {changes,order,extra};
}
export function assembleProject(meta,records){
 const model={...meta.extra},byKind=new Map(kinds.map(k=>[k,new Map()]));
 const reference=records.find(r=>r.kind==='reference'&&r.id==='source');if(reference?.value)model.reference=reference.value;
 for(const r of records)byKind.get(r.kind)?.set(r.id,r.value);
 for(const k of kinds)model[k]=(meta.order[k]||[]).map(id=>{
  const value=byKind.get(k).get(id);if(!value)throw Error('Missing stored '+k+' record: '+id);return value;
 });
 let sourceWarning;try{const source=restoreUxmlSource(records);if(source!==undefined)model.uxmlSource=source;}catch(e){sourceWarning=e.message+'; editable model retained, original source identity may be incomplete';}
 let history=meta.history,warning;
 if(Object.hasOwn(meta,'historyManifest'))try{history=assembleStoredHistory(meta.historyManifest,records,model);}catch(e){history=undefined;warning='Recovery history incomplete; model retained: '+e.message;}
 const result=validateProject({format:PROJECT_FORMAT,version:PROJECT_VERSION,name:meta.name,model,selection:meta.selection,...(history?{history}:{})});
 if(warning)result.warnings.push(warning);if(sourceWarning)result.warnings.push(sourceWarning);return result;
}

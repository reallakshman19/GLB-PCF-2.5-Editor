import {attachEquipmentWorkspace} from './equipment-3d-workspace.js';
import {attachLafeaExport} from './engineering-lafea-export-dialog.js';
import {attachMaterialRegistry} from './engineering-material-registry.js';
import {attachPropertySchema} from './engineering-property-schema.js';
import {attachProjectDefaults} from './engineering-project-defaults.js';
import {attachRuntimeSettings} from './engineering-runtime-settings.js';
import {attachDiagnosticsPanel} from './engineering-diagnostics-panel.js';
import {readEngineeringDxfProject} from '../../formats/dxf/engineering-project-record.js';
import {EngineeringProjectClient} from '../../runtime/engineering/project-client.js';
import {attachInventoryPanel} from './engineering-inventory-panel.js';
const download=(text,name,mime='application/json')=>{
 const url=URL.createObjectURL(text instanceof Blob?text:new Blob(Array.isArray(text)?text:[text],{type:mime})),a=document.createElement('a');
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
export function attachEngineeringWorkspace({engine,activate,isCadActive,status,onRestore,restoreReference,scheduler,getExportSnapshot,getSolidSnapshot,runtimeSettings,getSelectedId,onSelectContactSource,onEquipmentView,onEquipmentSelect,onEquipmentFit}){
 const nodes=['hifi-btn-piping','hifi-btn-project-save','hifi-btn-project-open','hifi-btn-project-recover','hifi-input-project','hifi-project-state'].map(id=>document.getElementById(id));
 const [piping,save,open,recover,file,label]=nodes;
 if(nodes.some(n=>!n))return {dispose(){},isPiping:()=>false};
 const disposeSettings=runtimeSettings?attachRuntimeSettings(piping,runtimeSettings,status):()=>{};
 const disposeProjectDefaults=attachProjectDefaults(piping,engine,status);
 const settings=document.createElement('details'),summary=document.createElement('summary'),anchor=document.createElement('span');summary.textContent='Project settings';summary.className='hifi-btn';settings.className='designer-project-settings';anchor.className='engineering-settings-anchor';settings.append(summary,anchor);piping.insertAdjacentElement('afterend',settings);
 const disposePropertySchema=attachPropertySchema(anchor,engine,status,runtimeSettings),disposeMaterials=attachMaterialRegistry(anchor,engine,status);
 let active=false,closed=false,epoch=0;
 const client=new EngineeringProjectClient({deferWrites:true,scheduler,settings:runtimeSettings,onStatus:s=>{
  label.textContent=s.state==='saved'?(s.recoveryWarning?'Recovery copy saved r':'Recovery saved r')+s.revision:s.state==='pending'?'Recovery saving…':'Recovery unavailable — use Save project';
  label.title=s.recoveryWarning||s.message||'Local recovery contains authored engineering routes, fittings and supports';
 }});
 const listeners=[];
 const on=(n,event,fn)=>{n.addEventListener(event,fn);listeners.push(()=>n.removeEventListener(event,fn));};
 const switchPiping=()=>{
  if(isCadActive()&&!activate())return false;
  active=true;piping.classList.add('active');piping.setAttribute('aria-pressed','true');return true;
 };
 const restore=async({project,warnings=[],recovery,takeUxmlSourceOwnership=false,takeFreshUxmlModelOwnership=false,restoreMeta=null},resume=false)=>{
  if(closed)return false;
  const model=engine.getState().model;
  if((model.routes?.length||model.components?.length||model.guides?.length)&&!globalThis.confirm('Replace current authored engineering model? Save a project copy first if needed.'))return false;
  if(!switchPiping())return false;
  const restoring=++epoch;if(resume&&recovery)client.resume({project,recovery});else client.fork(project.name,recovery);engine.replaceProject(project,{takeUxmlSourceOwnership,takeFreshUxmlModelOwnership:takeFreshUxmlModelOwnership&&!resume});client.sync(engine.getState());let notes=[...warnings];try{await restoreReference?.(project.model.reference||null);}catch(e){notes.push('Reference rendering unavailable; source retained: '+e.message);}if(!closed&&restoring===epoch)onRestore?.(notes,restoreMeta);return !closed&&restoring===epoch;
 };
 on(piping,'click',()=>{if(switchPiping())status('Piping 2.5D mode — plan input creates engineering pipes','ok');});
 on(save,'click',async()=>{try{const text=await client.serialize(engine.getState());if(!closed)download(text,'piping-project.eng25d');client.retry();}catch(e){status(e.message,'error');}});
 on(open,'click',()=>file.click());
 on(file,'change',async()=>{const f=file.files?.[0],id=++epoch;file.value='';if(!f)return;try{const text=await f.text(),result=/\.dxf$/i.test(f.name)?readEngineeringDxfProject(text):await client.parse(text);if(!closed&&id===epoch){if(result.project)await restore(result);else status(result.warnings.join('; '),'active');}}catch(e){status(e.message,'error');}});
 on(recover,'click',async()=>{
  try{
   const rows=await client.list();if(closed)return;
   if(!rows.length){status('No locally saved engineering recovery projects','idle');return;}
   const dialog=document.createElement('dialog'),heading=document.createElement('h3');dialog.className='engineering-dialog engineering-dialog--compact';heading.textContent='Recover authored piping project';dialog.append(heading);
   const select=document.createElement('select');
   for(const r of rows){const o=document.createElement('option');o.value=r.id;o.textContent=r.name+' · '+new Date(r.updatedAt).toLocaleString()+' · r'+r.revision+(r.recoveryLineage?' · recovered copy':'');select.append(o);}
   const load=document.createElement('button'),resume=document.createElement('button'),cancel=document.createElement('button');load.textContent='Restore copy';resume.textContent='Resume recovery';cancel.textContent='Cancel';dialog.append(select,load,resume,cancel);
   document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});cancel.onclick=()=>dialog.close();
   const recoverSelected=async resume=>{try{const result=await client.load(select.value);dialog.close();if(!closed)await restore(result,resume);}catch(e){status(e.message,'error');}};
   load.onclick=()=>recoverSelected(false);resume.onclick=()=>recoverSelected(true);
   dialog.showModal();
  }catch(e){status('Recovery unavailable: '+e.message,'error');}
 });
 const pcf=document.getElementById('hifi-btn-export-pcf'),nativeJobs=new Set(),cancelNative=document.createElement('button');
 cancelNative.className='hifi-btn engineering-cancel-export';cancelNative.type='button';cancelNative.textContent='Cancel native exports';cancelNative.hidden=true;cancelNative.id='hifi-btn-cancel-native-exports';(pcf||save).insertAdjacentElement('afterend',cancelNative);
 const cancelExports=()=>{for(const controller of nativeJobs)controller.abort();};
 on(cancelNative,'click',cancelExports);listeners.push(()=>{cancelExports();cancelNative.remove();});
 async function exportNative(kind,snapshot){
  const controller=new AbortController();nativeJobs.add(controller);cancelNative.hidden=false;
  try{const result=await client.exportFile(kind,{...snapshot,policy:runtimeSettings?.get()},{signal:controller.signal,parts:kind==='pcf'});if(!closed&&!controller.signal.aborted){download(result.blob??result.fileParts??result.bytes??result.text,result.filename,result.mime);status(result.warning+(result.warnings?.length?' · '+result.warnings.slice(0,3).join('; '):''),'active');}}
  catch(e){if(e.name==='AbortError'){if(!closed)status('Native export cancelled','active');return;}throw e;}
  finally{nativeJobs.delete(controller);cancelNative.hidden=!nativeJobs.size;}
 }
 if(pcf)on(pcf,'click',async()=>{try{await exportNative('pcf',getExportSnapshot());}catch(e){if(!closed)status(e.message,'error');}});
 const lafea=document.createElement('button');lafea.className='hifi-btn';lafea.type='button';lafea.textContent='Export LAFEA JSON';lafea.id='hifi-btn-export-lafea';
 (pcf||save).insertAdjacentElement('afterend',lafea);
 const disposeLafea=attachLafeaExport(lafea,{getModel:()=>engine.getState().model,getSelectedId,download,status});
 listeners.push(()=>{disposeLafea();lafea.remove();});
 const disposeEquipment=attachEquipmentWorkspace(document.getElementById('hifi-btn-equipment-3d'),engine,{activate:()=>{if(!switchPiping())return false;onEquipmentView?.();return true;},isCurrent:()=>!closed&&!isCadActive(),getSelectedId,select:onEquipmentSelect,fit:onEquipmentFit,exportLafea:()=>lafea.click(),status});
 listeners.push(disposeEquipment);
 const disposeDiagnostics=attachDiagnosticsPanel(document.getElementById('hifi-btn-engineering-diagnostics'),engine,scheduler,getSolidSnapshot,runtimeSettings,onSelectContactSource);
 const disposeInventory=attachInventoryPanel(document.getElementById('hifi-btn-engineering-inventory'),engine,scheduler,status,runtimeSettings);
 const unsubscribe=engine.subscribe(state=>{if(state.model.routes?.length||state.model.components?.length||state.model.guides?.length||state.model.reference||state.model.projectDefaults||state.model.propertySchema||state.model.materials||active||client.latest)client.sync(state);});
 return {restoreProject:restore,encodeGlbProject:(buffer,state)=>client.embedGlb(buffer,state),readGlbProject:buffer=>client.readGlb(buffer),isPiping:()=>active&&!isCadActive(),export:exportNative,dispose(){closed=true;epoch++;unsubscribe();listeners.forEach(fn=>fn());disposeProjectDefaults();disposePropertySchema();disposeMaterials();settings.remove();disposeSettings();disposeInventory();disposeDiagnostics();client.dispose();}};
}

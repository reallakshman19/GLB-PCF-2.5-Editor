import {contactReport} from '../../core/engineering/contact-assessment.js';
import {selectSolidContactPair} from '../../core/engineering/solid-pair-snapshot.js';
import {SolidCaptureSession} from '../renderer/solid-capture-session.js';
import {SnapshotDeltaEncoder} from '../../core/engineering/solid-snapshot-delta.js';
import {solidSnapshotTransfers} from '../renderer/engineering-solid-snapshot.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function attachSolidContactAction(container,{getSnapshot,scheduler,isCurrent,settings,commitSolid,getModel}){
 if(!getSnapshot)return ()=>{};
 const button=el('button','Detailed physical contacts'),cancelButton=el('button','Cancel contact analysis'),reset=el('input'),resetLabel=el('label',' Rebuild all pairs'),summary=el('p',''),body=el('div');reset.type='checkbox';resetLabel.prepend(reset);
 cancelButton.hidden=true;container.append(button,cancelButton,resetLabel,summary,body);let captureSession=new SolidCaptureSession(),encoder=new SnapshotDeltaEncoder(),worker=null,cancel=null,release=null,closed=false,epoch=0,timer=null,busy=false,booleanButtons=[],capturedModel=null,released=false,capturedPolicy=null,capturedAt=null;
 cancelButton.onclick=()=>{if(!busy)return;epoch++;cancel?.();cancel=null;finish();released=false;summary.textContent='Contact operation cancelled; source model unchanged';};
 const dispose=()=>{closed=true;epoch++;clearTimeout(timer);worker?.terminate();worker=null;cancel?.();release?.();};
 button.onclick=async()=>{
  if(busy||closed)return;
  busy=true;booleanButtons=[];released=false;
  const id=++epoch,current=()=>!closed&&id===epoch&&isCurrent();
  button.disabled=true;cancelButton.hidden=false;summary.textContent='Preparing solid geometry snapshot…';body.replaceChildren();
  try{
   capturedModel=getModel?.();capturedPolicy={...settings?.get()};capturedAt=new Date().toISOString();const snapshot=await getSnapshot(current,captureSession);if(!current())return;
   const snapshotWarnings=snapshot.warnings||[],captureStats=snapshot.captureStats;summary.textContent='Analyzing actual tessellated solid surfaces…';
   const dispatch=done=>{
    if(!current()){done();return;}release=done;
    try{
     worker??=new Worker(new URL('../../runtime/engineering/solid-contact-worker.js',import.meta.url),{type:'module'});
     const encoded=encoder.prepare(snapshot);if(!encoded&&snapshot.canonicalDelta)throw Error('Canonical contact revision unavailable; repeat analysis to recapture');let transportStats=encoded?.stats;
     worker.onmessage=({data:m})=>{if(!current()||m.id!==id)return;worker.onmessage=null;worker.onerror=null;finish(!m.error);if(m.error){summary.textContent=m.error;return;}encoded?.commit();render({...m.result,captureStats,transportStats});if(m.result.releaseWorker){released=true;worker?.terminate();worker=null;encoder=new SnapshotDeltaEncoder();captureSession=new SolidCaptureSession();}for(const warning of snapshotWarnings)body.append(el('p',warning));};
     worker.onerror=e=>{finish();if(current())summary.textContent=e.message||'Solid analysis worker unavailable';};
     timer=setTimeout(()=>{finish();if(current())summary.textContent='Solid contact analysis timed out; no complete result available';},settings?.get().solidContactTimeoutMs??60000);
     const policy=settings?.get();worker.postMessage({id,...(encoded?{delta:encoded.delta}:{snapshot}),reset:reset.checked,retainedMeshBytes:(policy?.solidContactWorkerMeshMiB??256)*1048576,cellSize:(policy?.solidContactCellMm??20000)/1000,options:{includePipePairs:policy?.solidContactIncludePipePairs!==0,tolerance:(policy?.solidContactToleranceTenthsMicrometre??1)*1e-7,maxPairs:policy?.solidContactMaxPairs??100000,maxRows:policy?.solidContactMaxRows??2000,maxCachedTriangles:policy?.solidContactCachedTriangles??250000,clearance:(policy?.solidContactClearanceMm??0)/1000}},encoded?encoded.transfer:solidSnapshotTransfers(snapshot));if(!encoded){encoder=new SnapshotDeltaEncoder();captureSession=new SolidCaptureSession();}reset.checked=false;
    }catch(e){finish();if(current())summary.textContent=e.message;}
   };
   if(scheduler){scheduler.markInteractive();cancel=scheduler.acquire({priority:1,background:false,service:'solid-contact'},dispatch);}else dispatch(()=>{});
  }catch(e){if(current()){summary.textContent=e.message;button.disabled=false;cancelButton.hidden=true;busy=false;}}
 };
 function releaseWork(){clearTimeout(timer);timer=null;release?.();release=null;cancel=null;}
 function finish(keep=false){if(!keep){worker?.terminate();worker=null;encoder=new SnapshotDeltaEncoder();captureSession=new SolidCaptureSession();}releaseWork();busy=false;button.disabled=false;cancelButton.hidden=true;for(const b of booleanButtons)b.disabled=!worker&&!released;}
 async function exportBoolean(row,operation,status,addToModel=false){
  if(busy||(!worker&&!released)||closed)return;busy=true;button.disabled=true;cancelButton.hidden=false;for(const b of booleanButtons)b.disabled=true;
  const id=++epoch,current=()=>!closed&&id===epoch&&isCurrent(),policy=settings?.get();status.textContent='Computing '+operation+' on the captured physical pair…';
  const oneShot=!worker;let fresh=null,booleanModel=capturedModel;if(oneShot){try{booleanModel=getModel?.();status.textContent='Recapturing current source pair after memory release…';fresh=selectSolidContactPair(await getSnapshot(current,null,[row.entityId,row.otherId]),row.entityId,row.otherId);if(!current())return;}catch(e){finish();status.textContent=e.message;return;}}
  const dispatch=done=>{if(!current()){done();return;}release=done;try{worker??=new Worker(new URL('../../runtime/engineering/solid-contact-worker.js',import.meta.url),{type:'module'});
   worker.onmessage=async({data:m})=>{if(!current()||m.id!==id)return;worker.onmessage=null;worker.onerror=null;if(m.error||m.warning){finish(!m.error&&!oneShot);status.textContent=m.error||m.warning;return;}
    if(addToModel){releaseWork();try{const stale=!!getModel&&getModel()!==booleanModel;if(stale)m.component.metadata.warnings.push('Source model changed since capture; retained captured geometry');if(oneShot)m.component.metadata.warnings.push('Pair recaptured from current source after worker memory release');const saved=await commitSolid(m.component,current);if(current())status.textContent=saved?'Added independent derived solid: '+m.triangles+' triangles · '+m.volumeM3.toPrecision(6)+' m³; operands retained'+(stale?' · Captured earlier model':'')+(m.boundaryWarnings?.length?' · '+m.boundaryWarnings.join('; '):''):'Derived solid not added';}catch(e){if(current())status.textContent=e.message;}finally{finish(!oneShot);}return;}
    finish(!oneShot);const url=URL.createObjectURL(new Blob([m.obj],{type:'text/plain'})),a=el('a');a.href=url;a.download='solid-'+operation+'.obj';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);status.textContent='Export requested: '+m.triangles+' triangles · '+m.volumeM3.toPrecision(6)+' m³; source model unchanged'+(oneShot?' · Pair recaptured from current model':'')+(m.boundaryWarnings?.length?' · '+m.boundaryWarnings.join('; '):'');};
   worker.onerror=e=>{finish();if(current())status.textContent=e.message||'Boolean worker unavailable';};
   timer=setTimeout(()=>{finish();if(current())status.textContent='Boolean response timed out; source model unchanged';},policy?.solidContactTimeoutMs??60000);
   worker.postMessage({id,kind:'boolean',operation,a:row.entityId,b:row.otherId,...(fresh?{snapshot:fresh}:{}),...(addToModel?{output:'component',componentId:'solid-'+crypto.randomUUID()}:{}),options:{tolerance:(policy?.solidBooleanToleranceMicrometres??1)*1e-6,maxWork:policy?.solidBooleanMaxWork??2000000}},fresh?solidSnapshotTransfers(fresh):[]);
  }catch(e){finish();status.textContent=e.message;}};
  if(scheduler){scheduler.markInteractive();cancel=scheduler.acquire({priority:1,background:false,service:'solid-boolean'},dispatch);}else dispatch(()=>{});
 }
 function render(result){
  summary.textContent=result.objects+' solids · '+result.pairs+' candidate pairs · '+result.triangleTests+' triangle tests'+(result.partial?' · Partial scan: analysis budget reached':'')+' · '+result.excluded.length+' excluded entries'+(result.reusedPairs!=null?' · '+result.reusedPairs+' reused / '+result.recomputedPairs+' recomputed pairs · '+result.changedObjects+' changed solids · '+(result.scannedObjects??result.objects)+' occurrence records scanned':'')+(getModel&&getModel()!==capturedModel?' · Captured earlier model':'');if(result.captureStats)body.append(el('p',result.captureStats.reusedComponents+' capture reused / '+result.captureStats.capturedComponents+' captured components'));if(result.transportStats)body.append(el('p',result.transportStats.transferredBytes+' mesh bytes transferred · '+result.transportStats.upserts+' changed occurrences · '+result.transportStats.scannedOccurrences+' sender occurrences scanned'));if(result.workerMeshBytes!=null)body.append(el('p',result.workerMeshBytes+' captured mesh bytes'+(result.releaseWorker?' · retention budget exceeded: analysis completed, worker released; Boolean actions recapture current operands':'')));if(result.cacheWarning)body.append(el('p',result.cacheWarning));
  body.append(el('p','Surface-contact and closed-shell containment screening of rendered tessellation. Connected contacts may be intentional. Open, non-manifold or ambiguous shells cannot establish containment. Closed convex solids use clipped intersection volume; supported non-convex closed tessellations use signed tetrahedral integration. Unresolved volumes may report a bounded cell estimate; unresolved boundary cells remain in the upper estimate. Assumes valid non-self-intersecting tessellation, not certified engineering clearance.'));
  body.append(el('p',Object.entries(result.counts).map(([k,v])=>k+': '+v).join(' · ')||'No surface contacts found in checked pairs'));
  const report=()=>contactReport(result,{stale:!!getModel&&getModel()!==capturedModel,policy:capturedPolicy,capturedAt}),initial=report();
  body.append(el('p','Listed engineering assessments: '+(Object.entries(initial.listedAssessments).map(([k,v])=>k+': '+v).join(' · ')||'none')+(initial.coverage.incomplete?' · Coverage incomplete; unchecked geometry is not cleared':'')));
  const downloadReport=el('button','Download contact report JSON');downloadReport.onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(report(),null,2)],{type:'application/json'})),a=el('a');a.href=url;a.download='engineering-contact-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};body.append(downloadReport);
  const operation=el('select'),status=el('p','Export OBJ or add an independent, undoable derived solid. Original operands remain unchanged; derived copies are excluded from piping material inventory.');
  for(const [value,label] of [['intersection','Intersection'],['union','Union'],['difference','Component minus other component']]){const o=el('option',label);o.value=value;operation.append(o);}body.append(operation,status);
  const table=el('table'),header=el('tr');for(const h of ['Finding','Engineering assessment','Connection intent','Component','Other component','Intersection volume (m³)','Clearance (mm)','Boolean output'])header.append(el('th',h));table.append(header);body.append(table);
  let offset=0;const more=el('button','Show next 100');const add=()=>{for(const row of result.rows.slice(offset,offset+100)){const tr=el('tr');for(const k of ['code','assessment','intent','entityId','otherId'])tr.append(el('td',String(row[k])));tr.append(el('td',row.intersectionVolumeM3==null?(row.intersectionEstimate?row.intersectionEstimate.lowerM3.toPrecision(4)+' – '+row.intersectionEstimate.upperM3.toPrecision(4)+' (estimate)':(row.volumeReason||'Not quantified')):row.intersectionVolumeM3.toPrecision(6)+(row.intersectionBasis?' ('+row.intersectionBasis+')':'')));tr.append(el('td',row.clearanceM==null?'—':(row.clearanceM*1000).toPrecision(6)));const action=el('td');if(row.clearanceM>0)action.textContent='Separated surfaces';else if(!row.volumeReason){const exportBtn=el('button','Export OBJ');exportBtn.onclick=()=>exportBoolean(row,operation.value,status);booleanButtons.push(exportBtn);exportBtn.disabled=busy||(!worker&&!released);action.append(exportBtn);if(commitSolid){const addBtn=el('button','Add derived solid');addBtn.onclick=()=>exportBoolean(row,operation.value,status,true);booleanButtons.push(addBtn);addBtn.disabled=busy||(!worker&&!released);action.append(addBtn);}}else action.textContent='Physical dimensions unresolved';tr.append(action);table.append(tr);}offset+=100;more.hidden=offset>=result.rows.length;};more.onclick=add;add();body.append(more);
  if(result.volumeUnchecked)body.append(el('p',result.volumeUnchecked+' intersection volumes unquantified (unresolved dimensions, non-convex/open shell or analysis budget)'));
  if(result.containmentUnchecked)body.append(el('p',result.containmentUnchecked+' containment checks inconclusive (open/non-manifold or ambiguous shell)'));
  if(result.omittedRows)body.append(el('p',result.omittedRows+' additional contact pairs not listed'));
  if(result.excluded.length){const details=el('details'),heading=el('summary','Excluded geometry examples');details.append(heading);for(const x of result.excluded.slice(0,100))details.append(el('p',String(x.id)+' — '+x.reason));if(result.excluded.length>100)details.append(el('p',(result.excluded.length-100)+' more exclusions'));body.append(details);}
 }
 return dispose;
}

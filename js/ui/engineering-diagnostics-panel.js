import {engineeringTableViewport} from './engineering-ui-layout.js';
import {attachSolidContactAction} from './engineering-solid-contact-panel.js';
import {EngineeringInventoryClient} from '../../runtime/engineering/inventory-client.js';
import {EngineeringDiagnostics} from '../../core/engineering/network-diagnostics.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function attachDiagnosticsPanel(button,engine,scheduler,getSolidSnapshot,runtimeSettings,onSelectSource){
 if(!button)return ()=>{};
 const client=new EngineeringInventoryClient({scheduler,service:'diagnostics',workerFactory:()=>new Worker(new URL('../../runtime/engineering/diagnostics-worker.js',import.meta.url),{type:'module'}),createLocal:()=>new EngineeringDiagnostics()});
 let dialog=null,epoch=0,closed=false,disposeSolid=()=>{},reportController=null;
 async function open(){
  if(dialog?.open)return;
  const id=++epoch,snapshot=engine.getState().model,controller=new AbortController();reportController=controller;
  dialog=el('dialog');dialog.className='engineering-dialog engineering-dialog--wide engineering-dialog--diagnostics';
  const title=el('h3','Engineering connectivity and pipe clearance'),summary=el('p','Analyzing snapshot…'),body=el('div'),close=el('button','Close');
  body.className='engineering-report-body';close.onclick=()=>dialog.close();
  const content=el('div'),actions=el('footer');content.className='engineering-diagnostics-content';actions.className='engineering-dialog-actions';summary.className='engineering-report-summary';content.append(summary,body);actions.append(close);dialog.append(title,content,actions);document.body.append(dialog);dialog.addEventListener('close',()=>{epoch++;reportController?.abort();reportController=null;disposeSolid();dialog?.remove();dialog=null;},{once:true});dialog.show();
  disposeSolid=attachSolidContactAction(content,{getSnapshot:getSolidSnapshot,scheduler,settings:runtimeSettings,getModel:()=>engine.getState().model,onSelectSource,subscribeModel:fn=>engine.subscribe(fn),commitSolid:(component,isCurrent)=>engine.executeAsync({type:'ADD_AUTHORED_COMPONENTS',payload:{components:[component]},meta:{source:'solid-boolean'}},{isCurrent}),isCurrent:()=>!closed&&id===epoch});
  const recover=el('button','Recover historical fitting ports'),recovery=el('p','');content.append(recover,recovery);recover.onclick=async()=>{recover.disabled=true;try{const result=await engine.executeAsync({type:'RECOVER_LEGACY_FITTINGS',payload:{},meta:{source:'engineering-diagnostics'}},{isCurrent:()=>!closed&&id===epoch});if(result&&!closed&&id===epoch){const d=engine.getState().diagnostics;recovery.textContent=(d.legacyFittingRecovery||0)+' historical fittings recovered. '+(d.networkWarnings||[]).slice(0,8).join('; ');}}catch(e){recovery.textContent=e.message;}finally{recover.disabled=false;}};
  try{
   const result=await client.report(snapshot,{signal:controller.signal});if(closed||id!==epoch)return;
   summary.textContent=result.networkCount+' connected groups · '+result.pipeCount+' pipe segments · '+result.missingOD+' missing OD · '+result.source+(result.partial?' · Partial clearance scan (comparison budget reached)':'')+(result.legacyInlineCount?' · '+result.legacyInlineCount+' legacy inline components not checked':'')+(engine.getState().model!==snapshot?' · Snapshot is older than current model':'')+(result.warning?' · '+result.warning:'');
   const counts=el('p',Object.entries(result.counts).map(([k,v])=>k+': '+v).join(' · ')||'No listed findings in checked geometry');
   body.append(counts,el('p','Pipe envelope screening only; finite flat-ended cylinder witnesses distinguish separated envelopes and boundary contact from possible positive overlap. Fitting and material clash checks are separate. Open ends can be intentional.'));const envelope=result.pipeEnvelopeAssessment;if(envelope)body.append(el('p','Capsule candidates: '+envelope.capsuleCandidates+' · '+Object.entries(envelope.counts).map(([k,n])=>k+': '+n).join(' · ')));
   const table=el('table'),head=el('tr');for(const key of ['Finding','Route','Entity','Detail'])head.append(el('th',key));const thead=el('thead');thead.append(head);table.append(thead);body.append(engineeringTableViewport(table,'Engineering connectivity findings'));
   let offset=0;const more=el('button','Show next 100');function add(){for(const row of result.rows.slice(offset,offset+100)){const tr=el('tr');for(const k of ['code','routeId','entityId','detail'])tr.append(el('td',String(row[k]??'')));table.append(tr);}offset+=100;more.hidden=offset>=result.rows.length;}
   more.onclick=add;add();body.append(more);if(result.omittedRows)body.append(el('p',result.omittedRows+' additional findings not listed'));
  }catch(e){if(!closed&&id===epoch&&e.name!=='AbortError')summary.textContent=e.message;}
 }
 button.addEventListener('click',open);return ()=>{closed=true;epoch++;reportController?.abort();button.removeEventListener('click',open);disposeSolid();dialog?.remove();client.dispose();};
}

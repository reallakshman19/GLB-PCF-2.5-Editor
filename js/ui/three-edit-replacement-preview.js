import {createCommand,CommandTypes} from '../../editor/command-types.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
// Keep a single command and its captured source revision through preview and
// apply. No new model authority, no required preview gate.
export function openThreeEditReplacement(host,payload,target,engine,{isCurrent,status,onChange,onPreview,onClear}){
 const model=engine.getState().model,cmd=createCommand(CommandTypes.REPLACE_PIPE_FITTING,payload,{source:'3d-edit-physical-replacement'}),form=el('form');
 form.className='viewport-endpoint-editor';form.setAttribute('aria-label','3D physical replacement');const msg=el('p','Preparing physical replacement…'),preview=el('button','Refresh replacement preview'),apply=el('button','Apply replacement'),cancel=el('button','Cancel replacement');
 preview.type=cancel.type='button';apply.type='submit';form.append(el('strong','Replace '+target.type+' with '+payload.component),el('p','Source occurrence '+target.id+' · '+(payload.fields?.catalogueRecordId||'explicit dimensions')),msg,preview,apply,cancel);host.replaceChildren(form);
 let ticket=0,applying=false;const live=()=>form.isConnected&&isCurrent()&&engine.getState().model===model;
 const clear=()=>{ticket++;onClear?.();};
 const dispose=()=>{clear();form.remove();};
 async function prepare(){if(applying||!live())return;clear();const t=ticket;try{const result=await engine.previewFitting(cmd);if(t!==ticket||!live())return;const warnings=onPreview?.({routes:result.beforeRoutes||[]},{routes:result.preparedRoutes||[]},payload.routeId)||[];const g=result.geometry||{},dimensions=payload.component==='REDUCER'?['odMm','reducerSmallOdMm','wallThicknessMm','reducerSmallWallThicknessMm'].filter(k=>Number.isFinite(g[k])).map(k=>k+' '+g[k]+' mm'):[];const a=g.ep1,b=g.ep2,span=a&&b?Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z):NaN;msg.textContent=[result.portCount+' ports',result.geometryStatus,Number.isFinite(span)?'Installed span '+span.toFixed(3)+' mm':null,...dimensions,...(result.warnings||[]),...warnings].filter(Boolean).join('; ');}catch(e){if(live()&&t===ticket)msg.textContent=e.message;}}
 preview.onclick=prepare;cancel.onclick=dispose;
 form.onsubmit=async e=>{e.preventDefault();if(applying)return;if(!live()){msg.textContent='Source or selection changed; reopen catalogue for the current occurrence.';return;}applying=true;clear();const t=ticket;try{const result=await engine.executePrepared([cmd],{isCurrent:()=>live()&&t===ticket});if(result){dispose();status('Replacement applied to shared engineering model');onChange?.();}else msg.textContent='Source unchanged; review current placement.';}catch(err){msg.textContent=err.message;}finally{applying=false;}};
 form.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();dispose();}});prepare();return dispose;
}

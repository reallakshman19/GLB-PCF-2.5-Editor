import {attachStationPick} from './three-edit-station-pick.js';
import {catalogueOccurrencePayload} from '../../core/engineering/catalogue-authoring.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {resolveViewportEndpoints} from '../../editor/viewport-endpoint-intent.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const supported=new Set(['VALVE','FLANGE','TEE','REDUCER','SUPPORT']);
export function openThreeEditCatalogueInsertion(host,row,target,engine,{isCurrent,status,onChange,onPreview,stage,renderer}){
 const model=engine.getState().model,context=resolveViewportEndpoints(model,target);
 if(!context||!supported.has(row.component)){status('Select a connected pipe span. Elbow authoring requires a route vertex; use the existing route authoring workflow.');return ()=>{};}
 const [a,b]=context.nodes,length=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);
 const form=el('form');form.className='designer-context-menu viewport-endpoint-editor';form.setAttribute('aria-label','3D catalogue insertion');
 const heading=el('strong',row.component+' '+row.subtype+' · '+row.id),stationLabel=el('label','Station from start (mm) '),station=el('input');station.type='number';station.step='any';station.setAttribute('aria-label','Catalogue insertion station mm');stationLabel.append(station);
 const msg=el('p','Host length '+length.toFixed(3)+' mm'),direction=el('select'),needsDirection=row.component==='TEE'||(row.component==='REDUCER'&&/ECC/i.test(row.subtype));
 direction.setAttribute('aria-label','Catalogue insertion orientation');for(const key of ['','X+','X-','Y+','Y-','Z+','Z-']){const o=el('option',key||'Choose WCS direction');o.value=key;direction.append(o);}
 const preview=el('button','Preview insertion'),apply=el('button','Apply insertion'),cancel=el('button','Cancel');preview.type=cancel.type='button';form.append(heading,stationLabel);const envelope=[['Source overall height',row.valveOverallHeightMm],['Source handwheel diameter',row.valveHandwheelDiaMm],['Source body width',row.valveBodyWidthMm]].filter(([,v])=>Number.isFinite(v)&&v>0);if(row.component==='VALVE'&&envelope.length){const info=el('p',envelope.map(([k,v])=>k+' '+v+' mm').join(' · ')+' — envelope dimensions only, not a complete body section.');form.append(info);}if(needsDirection)form.append(direction);form.append(preview,apply,cancel,msg);host.replaceChildren(form);
 let ticket=0,prepared=null,applying=false;const live=()=>form.isConnected&&isCurrent()&&engine.getState().model===model;
 function command(){
  const n=station.value.trim()?Number(station.value):NaN;if(!Number.isFinite(n)||n<0||n>length||!(length>0))throw Error('Enter a station within the selected pipe span');
  if(needsDirection&&!direction.value)throw Error('Choose an explicit WCS orientation');
  const payload={...catalogueOccurrencePayload(row),component:row.component,routeId:context.route.id,segmentId:context.segment.id,stationMm:n,point:{x:a.x+(b.x-a.x)*n/length,y:a.y+(b.y-a.y)*n/length,z:a.z+(b.z-a.z)*n/length},...(row.component==='TEE'?{facing:direction.value}:{}),...(row.component==='REDUCER'&&needsDirection?{eccentricFacing:direction.value}:{}),...(row.component==='SUPPORT'?{supportType:row.subtype}:{})};
  const cmd=createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,payload,{source:'3d-edit-catalogue-insert'});cmd.payload.id=cmd.id;return cmd;
 }
 const invalidate=()=>{ticket++;prepared=null;onPreview?.(model,{routes:[]},context.route.id);};station.oninput=()=>{picker?.cancel();invalidate();};direction.onchange=invalidate;
 const picker=stage&&renderer?attachStationPick({stage,renderer,target,a,b,isCurrent:live,onMessage:m=>msg.textContent=m,onStation:n=>{station.value=String(n);invalidate();msg.textContent='Selected station '+n.toFixed(3)+' mm — preview or apply.';}}):null;
 if(picker){const pick=el('button','Pick station in 3D');pick.type='button';pick.onclick=()=>{invalidate();picker.start();stage.focus({preventScroll:true});};form.insertBefore(pick,preview);}
 preview.onclick=async()=>{if(applying)return;picker?.cancel();invalidate();const t=ticket;try{const cmd=command(),r=await engine.previewFitting(cmd);if(t!==ticket||!live())return;prepared=cmd;const previewWarnings=onPreview?.({routes:r.beforeRoutes||[]},{routes:r.preparedRoutes||[]},context.route.id)||[];msg.textContent=[r.portCount+' ports',r.geometryStatus,...(r.warnings||[]),...previewWarnings].filter(Boolean).join('; ');}catch(e){if(live())msg.textContent=e.message;}};
 form.onsubmit=async ev=>{ev.preventDefault();if(applying)return;if(!live()){msg.textContent='Selection or model changed; reopen insertion';return;}try{applying=true;picker?.cancel();const generation=ticket,cmd=prepared??command(),result=await engine.executePrepared([cmd],{isCurrent:()=>live()&&generation===ticket}),route=engine.getRoutes().find(r=>r.id===context.route.id);if(!result||!route?.engineering?.some(e=>e.id===cmd.id)){msg.textContent='Source geometry unchanged; review insertion constraints';return;}status((engine.getState().diagnostics?.networkWarnings||[]).join('; ')||'Catalogue component inserted');dispose();onChange?.();}catch(e){msg.textContent=e.message;}finally{applying=false;}};
 const dispose=()=>{picker?.dispose();invalidate();form.remove();};cancel.onclick=dispose;return dispose;
}

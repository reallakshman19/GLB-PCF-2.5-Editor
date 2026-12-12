import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {appendEngineeringNetworkEditor} from './engineering-network-editor.js';
import {appendFittingReplacement} from './engineering-fitting-replacement.js';
import {appendRestraintEditor} from './engineering-restraint-editor.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
function input(label,type='number',value=''){
 const wrap=el('label',label+' '),control=el('input');control.type=type;control.value=String(value??'');control.style.width='100%';wrap.append(control);return {wrap,control};
}
export function appendEngineeringAttachmentEditor(container,component,engine,{onChange=()=>{},isCurrent=()=>true,querySpatial,onPreview,onResult=()=>{}}={}){
 appendEngineeringNetworkEditor(container,component,engine,{onChange,isCurrent,querySpatial,onPreview,onResult});
 const routeId=component?.attributes?.ROUTE_ID,id=component?.attributes?.ENGINEERING_ATTACHMENT_ID;
 if(!engine?.executePrepared)return;
 const inline=!id&&component?.type==='SUPPORT',record=inline?engine.getInlineComponents().find(c=>c.id===component.id):engine.getRoutes().find(r=>r.id===routeId)?.engineering?.find(e=>e.id===id);
 if(!record)return;
 const root=el('div');root.className='panel-section';const openedModel=engine.getState().model;const status=el('div');status.setAttribute('aria-live','polite');const publish=(kind,message)=>{status.textContent=message;onResult({kind,message});};
 const button=(title,fn)=>{const b=el('button',title);b.type='button';b.addEventListener('click',fn);return b;};
 async function run(type,payload){
  try{if(engine.getState().model!==openedModel||!root.isConnected||!isCurrent())throw Error('Model changed; reopen attachment editor');const model=openedModel,current=()=>root.isConnected&&isCurrent()&&engine.getState().model===model,command=createCommand(type,{routeId,id:id||component.id,...payload},{source:'engineering-attachment-inspector'}),result=inline||type===CommandTypes.EDIT_INLINE_COMPONENT?await engine.executeAsync(command,{isCurrent:current}):await engine.executePrepared([command],{isCurrent:current});
   if(result&&engine.getState().model!==model){const warnings=engine.getState().diagnostics?.networkWarnings||[];publish(warnings.length?'warning':'notice',warnings.join('; ')||'Attachment edit applied');onChange();}else if(root.isConnected)publish('warning','No attachment change applied');
  }catch(e){publish('error',e.message);}
 }
 if(record.type==='TEE'&&record.ports?.branch){
  root.append(el('div','Extend tee branch (relative XYZ mm)'));
  const v=['X','Y','Z'].map(k=>input(k,'number',0));v.forEach(f=>root.append(f.wrap));
  root.append(button('Connect branch pipe',()=>run(CommandTypes.EXTEND_TEE_BRANCH,{dx:v[0].control.value,dy:v[1].control.value,dz:v[2].control.value})));
 }
 if(!inline&&!record.payload?.assemblyId)appendFittingReplacement(root,record,run);
 if(record.payload?.assemblyId){root.append(el('div','Catalogue assembly · '+record.payload.assemblyKind),el('p','Select a member and open Component catalogue to replace the whole assembly at its centre or terminal back face.'),button('Remove entire assembly; retain pipe ends',()=>run(CommandTypes.DELETE_PIPE_ATTACHMENT,{heal:false})),button('Remove entire assembly and heal pipe',()=>run(CommandTypes.DELETE_PIPE_ATTACHMENT,{heal:true,removeOnHealFailure:true})));}
 else if(record.ports)root.append(button('Remove fitting and heal straight pipe',()=>run(CommandTypes.DELETE_PIPE_ATTACHMENT,{heal:true,removeOnHealFailure:true})));
 if(record.type==='SUPPORT'&&!record.payload?.assemblyId&&!record.ports){
  const routeSelect=el('select'),spanSelect=el('select'),placement=el('select'),station=input('Explicit support station (mm)');station.control.step='any';station.control.setAttribute('aria-label','Support host station (mm)');
  const choice=(v,t)=>{const o=el('option',t);o.value=v;return o;};
  const label=(text,c)=>{const l=el('label',text+' ');c.style.width='100%';l.append(c);return l;};
  const routes=engine.getRoutes().filter(r=>r.segments.some(s=>['PIPE','LINE'].includes(s.kind||'PIPE')));
  routeSelect.append(choice('','Choose host route'),...routes.map(r=>choice(r.id,r.spec?.pipelineRef?r.spec.pipelineRef+' · '+r.id:r.id)));routeSelect.setAttribute('aria-label','Support host route');spanSelect.setAttribute('aria-label','Support host span');placement.setAttribute('aria-label','Support placement');placement.append(choice('','Choose placement'),choice('KEEP_POSITION','Keep original XYZ (must match station)'),choice('MOVE_TO_STATION','Move explicitly to selected station'),choice('KEEP_OFFSET_POSITION','Keep XYZ with explicit transverse offset'),choice('MOVE_WITH_OFFSET','Move with specified transverse XYZ offset'));
  const offsetFields=['X','Y','Z'].map((axis)=>{const f=input('Support offset '+axis+' (mm)');f.control.step='any';f.control.setAttribute('aria-label','Support offset '+axis+' (mm)');return f;});const offsetBox=el('div');offsetBox.hidden=true;offsetFields.forEach(f=>offsetBox.append(f.wrap));placement.onchange=()=>{offsetBox.hidden=placement.value!=='MOVE_WITH_OFFSET';};
  if(record.anchor?.offsetMm){const d=record.anchor.offsetMm;root.append(el('div','Current offset XYZ (mm): '+[d.x,d.y,d.z].join(', ')));}
  const refresh=()=>{const r=routes.find(r=>r.id===routeSelect.value);spanSelect.replaceChildren(choice('','Choose host span'),...(r?.segments||[]).filter(s=>['PIPE','LINE'].includes(s.kind||'PIPE')).map(s=>choice(s.id,s.uxmlSourceId||s.id)));};routeSelect.onchange=refresh;refresh();
  root.append(el('div',inline?'Attach standalone support to pipe':'Change support host or station'),label('Host route',routeSelect),label('Host span',spanSelect),station.wrap,label('Placement',placement),offsetBox,button(inline?'Attach existing support':'Move existing support',()=>{if(!routeSelect.value||!spanSelect.value||station.control.value.trim()===''||!placement.value){status.textContent='Choose host route, span, explicit station and placement';return;}let offsetMm;if(placement.value==='MOVE_WITH_OFFSET'){if(offsetFields.some(f=>f.control.value.trim()===''||!Number.isFinite(f.control.valueAsNumber))){status.textContent='Enter explicit X, Y and Z offset values';return;}offsetMm=Object.fromEntries(offsetFields.map((f,i)=>[['x','y','z'][i],f.control.valueAsNumber]));}return run(CommandTypes.EDIT_INLINE_COMPONENT,{...(inline?{operation:'attachSupport',routeId:routeSelect.value}:{operation:'moveHostedSupport',targetRouteId:routeSelect.value}),segmentId:spanSelect.value,stationMm:station.control.valueAsNumber,placement:placement.value,...(offsetMm?{offsetMm}:{})});}));
  if(!inline)root.append(button('Detach support; retain XYZ and restraints',()=>run(CommandTypes.EDIT_INLINE_COMPONENT,{operation:'detachSupport'})));
 }
 if(record.type==='SUPPORT')appendRestraintEditor(root,inline?record.metadata?.restraints||[]:record.restraints||[],inline?null:component.geometry?.pipeAxis,run,{type:inline?CommandTypes.SET_INLINE_SUPPORT_RESTRAINT:CommandTypes.SET_SUPPORT_RESTRAINT});
 root.append(status);if(root.children.length>1)container.append(root);
}

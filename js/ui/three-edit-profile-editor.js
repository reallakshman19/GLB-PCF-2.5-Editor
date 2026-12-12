import {VALVE_BODY_FIELDS,SUPPORT_BODY_FIELDS} from '../../core/engineering/catalogue-body-authoring.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {supportPlateProfile} from '../../core/engineering/support-plate.js';
import {valveBodyProfile} from '../../geometry/annular-wall-kernel.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function appendThreeEditProfileEditor(host,component,engine,{isCurrent,onChange,status,onPreview,onClear}){
 const routeId=component.attributes?.ROUTE_ID,id=component.attributes?.ENGINEERING_ATTACHMENT_ID,model=engine.getState().model;
 const record=engine.getRoutes().find(r=>r.id===routeId)?.engineering?.find(e=>e.id===id),defs=component.type==='VALVE'?VALVE_BODY_FIELDS:component.type==='SUPPORT'?SUPPORT_BODY_FIELDS:null;
 if(!record||!defs)return false;
 const fields=Object.entries(defs).filter(([k])=>Object.hasOwn(record.payload?.catalogueOverrides||{},k)&&!Object.hasOwn(record.payload?.catalogueFieldSources||{},k));
 if(!fields.length)return false;
 const form=el('form'),note=el('p'),inputs=new Map();form.className='viewport-endpoint-editor';form.setAttribute('aria-label','Edit authored physical profile');form.append(el('strong','Edit designer-authored physical profile'),el('p','Pinned source dimensions and installed ports remain unchanged.'));
 for(const [k,label] of fields){const wrap=el('label',label+' (mm)'),input=el('input');input.type='number';input.step='any';input.value=String(component.geometry[k]??record.payload.catalogueOverrides[k]);input.setAttribute('aria-label','Edit authored '+label+' mm');wrap.append(input);form.append(wrap);inputs.set(k,input);}
 note.setAttribute('role','status');const apply=el('button','Apply physical profile'),preview=el('button','Preview physical profile'),cancel=el('button','Cancel profile edit');apply.type='submit';preview.type=cancel.type='button';form.append(note,preview,apply,cancel);host.append(form);
 const live=()=>form.isConnected&&isCurrent()&&engine.getState().model===model;
 function read(){const entries=[...inputs].map(([k,n])=>[k,n.value.trim()?n.valueAsNumber:NaN]);if(entries.some(([k,v])=>!Number.isFinite(v)||k!=='supportPlateOffsetMm'&&v<=0))throw Error('Enter valid authored dimensions');return Object.fromEntries(entries);}
 function describe(){try{const c={...component,geometry:{...component.geometry,...read()}},valid=component.type==='VALVE'?valveBodyProfile(c):supportPlateProfile(c);note.textContent=valid?'Physical profile resolved.':'Profile unresolved; schematic or support source position retained with warning.';}catch(e){note.textContent=e.message;}}
 let generation=0,applying=false;form.addEventListener('input',()=>{generation++;onClear?.();describe();});describe();
 preview.onclick=()=>{if(!live()||applying)return;try{const c={...component,geometry:{...component.geometry,...read()}};const measured=onPreview?.(c);if(!measured)note.textContent='Physical preview unavailable; review dimensions. Save remains available with warning.';else note.textContent='Physical preview — source unchanged until Apply.'+(typeof measured==='object'?' Actual mesh: '+Object.entries(measured).filter(([k])=>k!=='vertices').map(([k,v])=>k+' '+v.toFixed(3)+' mm').join('; '):'');}catch(e){note.textContent=e.message;}};
 const close=()=>{generation++;onClear?.();form.remove();};cancel.onclick=close;form.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();}});
 form.onsubmit=async e=>{e.preventDefault();if(applying||!live()){status?.('Profile editor is busy or stale','warning');return;}try{const values=read(),commands=Object.entries(values).filter(([k,v])=>v!==component.geometry[k]).map(([key,value])=>createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId,id,key,value,designerProfileEdit:true},{source:'3d-edit-authored-profile'}));if(!commands.length){note.textContent='No dimensional change';return;}applying=true;const ticket=generation;const result=await engine.executePrepared(commands,{isCurrent:()=>live()&&ticket===generation});if(result&&engine.getState().model!==model){onClear?.();const warnings=engine.getState().diagnostics?.networkWarnings||[];status?.(warnings.join('; ')||'Physical profile applied',warnings.length?'warning':'notice');onChange?.();}else if(form.isConnected){note.textContent='Source or selection changed; profile was not applied.';status?.(note.textContent,'warning');}}catch(err){note.textContent=err.message;status?.(err.message,'error');}finally{applying=false;}};
 return true;
}

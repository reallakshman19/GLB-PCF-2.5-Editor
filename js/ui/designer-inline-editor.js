import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {editableInlinePortRoles,inlinePortCandidates} from '../../core/engineering/explicit-inline-port-edit.js';
import {engineeringPropertiesFromAttributes} from '../../core/engineering/engineering-properties.js';
import {fittingAnalysisFields} from '../../core/engineering/fitting-analysis-properties.js';
import {PROCESS_NUMERIC_KEYS,PROCESS_LABELS,PRESSURE_BASIS_KEYS,PRESSURE_BASES} from '../../core/engineering/process-properties.js';
const el=(t,s)=>{const n=document.createElement(t);if(s!==undefined)n.textContent=s;return n;};
const xyz=['x','y','z'];
export function appendInlineEditor(root,component,engine,{isCurrent,onChange,onStatus}){
 const model=engine.getState().model,c=model.components?.find(x=>x.id===component.id);
 if(!c||['DERIVED-SOLID','EQUIPMENT-SHELL','NOZZLE','GUIDE'].includes(c.type))return;
 const refs=Object.values(c.metadata?.portRefs||{}),rid=refs.find(r=>r?.routeId)?.routeId;
 const detail=el('details'),status=el('p');detail.append(el('summary','Edit component properties and placement'));status.setAttribute('aria-live','polite');
 const {values}=engineeringPropertiesFromAttributes(c.attributes),fields=[];
 function field(label,value,type='text'){const w=el('label',label+' '),input=el(type==='basis'?'select':'input');if(type==='basis'){for(const v of ['',...PRESSURE_BASES,...(value&&!PRESSURE_BASES.includes(value)?[value]:[])]){const o=el('option',v||'Not specified');o.value=v;input.append(o);}}else input.type=type;if(type==='number')input.step='any';input.value=value==null?'':String(value);input.setAttribute('aria-label',label);w.append(input);detail.append(w);return input;}
 const live=()=>isCurrent()&&engine.getState().model===model;
 async function run(action){if(!live())return;try{const r=await action();if(r){onStatus?.(r.warnings?.join('; ')||'Component updated');onChange?.();}}catch(e){status.textContent=e.message;onStatus?.(e.message);}}
 const apply=payload=>engine.executeAsync(createCommand(CommandTypes.EDIT_INLINE_COMPONENT,{id:c.id,...payload},{source:'designer-inline'}),{isCurrent:live});
 function button(label,fn){const b=el('button',label);b.type='button';b.onclick=()=>run(fn);detail.append(b);}
 for(const [key,label] of [['pipingClass','Piping class'],['material','Material'],['insulation','Insulation'],['isonote','Tag / note'],...PROCESS_LABELS,...fittingAnalysisFields(c.type).map(([k,,label])=>[k,label])])fields.push([key,field('Inline '+label,values[key],PRESSURE_BASIS_KEYS.includes(key)?'basis':[...PROCESS_NUMERIC_KEYS,'padThicknessMm','reducerAngleDeg'].includes(key)?'number':'text')]);
 button('Apply component properties',()=>{const changed=Object.fromEntries(fields.filter(([k,i])=>i.value!==String(values[k]??'')).map(([k,i])=>[k,i.value===''?null:i.type==='number'?Number(i.value):i.value]));return Object.keys(changed).length?apply({operation:'properties',values:changed}):null;});
 const roles=editableInlinePortRoles(c);
 if(roles.length){const group=el('details');group.append(el('summary','Explicit fitting port connections'));const opt=(v,t)=>{const o=el('option',t);o.value=v;return o;};const roleSelect=el('select'),target=el('select'),note=el('p');roleSelect.setAttribute('aria-label','Fitting physical port');target.setAttribute('aria-label','Fitting pipe terminal');roleSelect.append(opt('','Choose physical port'),...roles.map(k=>opt(k,k.toUpperCase())));let candidates=[];const refresh=()=>{const role=roleSelect.value;const ref=c.metadata?.portRefs?.[role];candidates=inlinePortCandidates(model,c,role);target.replaceChildren(opt('','Choose coincident pipe terminal'),...candidates.map((v,i)=>opt(String(i),v.routeId+' / '+v.nodeId+(v.warnings.length?' · '+v.warnings.join('; '):''))));note.textContent=ref?'Bound to '+ref.routeId+' / '+ref.nodeId:'No active binding for selected port';};roleSelect.onchange=refresh;refresh();const action=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=()=>run(fn);return b;};group.append(roleSelect,target,note,action('Bind selected fitting port',()=>{const selected=target.value===''?null:candidates[Number(target.value)];if(!selected){note.textContent='Choose an explicit pipe terminal';return null;}return apply({operation:'bindPort',role:roleSelect.value,routeId:selected.routeId,nodeId:selected.nodeId});}),action('Release selected fitting port',()=>apply({operation:'releasePort',role:roleSelect.value})));detail.append(group);}
 const d=Object.fromEntries(xyz.map(k=>[k,field('Component displacement '+k.toUpperCase()+' (mm)',undefined,'number')]));
 const read=i=>i.value.trim()===''?NaN:Number(i.value),delta=()=>Object.fromEntries(xyz.map(k=>[k,read(d[k])]));
 if(rid)detail.append(el('p','Placement uses the existing connected network transaction; connected pipes and fittings move together.'));
 button(rid?'Translate connected network':'Translate component',()=>{const v=delta();return rid?engine.executeNetwork({type:'translate',routeId:rid,dx:v.x,dy:v.y,dz:v.z},{isCurrent:live}):apply({operation:'translate',delta:v});});
 const pivot=Object.fromEntries(xyz.map(k=>[k,field('Rotation pivot '+k.toUpperCase()+' (mm)',c.geometry?.origin?.[k],'number')]));
 const axis=el('select');axis.setAttribute('aria-label','Rotation axis');for(const k of ['','X','Y','Z']){const o=el('option',k||'Choose axis');o.value=k;axis.append(o);}detail.append(axis);const angle=field('Rotation angle (deg)',undefined,'number');
 button(rid?'Rotate connected network':'Rotate component',()=>{const p=Object.fromEntries(xyz.map(k=>[k,read(pivot[k])])),args={pivot:p,axis:axis.value,angle:read(angle)};return rid?engine.executeNetwork({type:'rotateNetwork',routeId:rid,...args},{isCurrent:live}):apply({operation:'rotate',...args});});
 detail.append(status);root.append(detail);
}

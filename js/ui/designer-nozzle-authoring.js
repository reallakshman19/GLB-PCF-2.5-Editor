import {radialFaceFromShell,shellNozzleFrame} from '../../core/engineering/shell-nozzle-placement.js';
import {createAuthoredNozzle,createAuthoredEquipmentShell} from '../../core/engineering/authored-nozzle.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {uid} from '../../editor/route-engine-utils.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function appendNozzleAuthoring(parent,engine,{isCurrent,onCreated,onError,preferredShellId,allowShellCoordinates=false}){
 const d=el('details');d.className='equipment-authoring-fields';d.append(el('summary','Author fixed equipment nozzle'));const fields={};
 const shell=el('select');shell.setAttribute('aria-label','Nozzle shell attachment');const free=el('option','Independent authored root');free.value='';shell.append(free);
 for(const c of engine.getState().model.components||[]){if(c.type!=='EQUIPMENT-SHELL'||!c.fixed)continue;const o=el('option',c.label+' · '+c.id);o.value=c.id;shell.append(o);}
 const mode=el('select');mode.setAttribute('aria-label','Shell nozzle axis mode');for(const [v,t] of [['radial','Radial — derive root'],['inclined','Inclined — explicit root and face']]){const o=el('option',t);o.value=v;mode.append(o);}const modeLabel=el('label','Nozzle axis ');modeLabel.append(mode);
 const shellLabel=el('label','Attach nozzle to shell ');shellLabel.append(shell);d.append(shellLabel,modeLabel,el('p','Radial or spatially inclined axes receive physical bore/saddle geometry for separated trim windows. Enter actual dimensions; unresolved overlaps or grazing axes retain authored geometry with warnings. Welds are not inferred.'));
 for(const [key,label] of [['equipment','Equipment ID'],['tag','Nozzle tag'],['rx','Neck root X (mm)'],['ry','Neck root Y (mm)'],['rz','Neck root Z (mm)'],['fx','Face X (mm)'],['fy','Face Y (mm)'],['fz','Face Z (mm)'],['od','Actual OD (mm)'],['wall','Actual wall (mm, optional)'],['size','Nominal size (DN, optional)']]){
  const w=el('label',label+' '),v=el('input');v.setAttribute('aria-label',label);if(!['equipment','tag','size'].includes(key)){v.type='number';v.step='any';}fields[key]=v;w.append(v);d.append(w);
 }
 if(preferredShellId&&[...shell.options].some(o=>o.value===preferredShellId))shell.value=preferredShellId;
 const placement=el('select'),placementLabel=el('label','Radial position input '),localFields={},reference=el('p');
 placement.setAttribute('aria-label','Radial position input');
 for(const [v,t] of [['xyz','World XYZ face'],['shell','Shell station / azimuth / projection']]){const o=el('option',t);o.value=v;placement.append(o);}
 placementLabel.append(placement);
 if(allowShellCoordinates){d.insertBefore(placementLabel,fields.fx.parentElement);for(const [key,label] of [['stationMm','Station from shell start (mm)'],['azimuthDeg','Circumferential azimuth (deg)'],['projectionMm','Projection beyond shell OD (mm)']]){
  const w=el('label',label+' '),v=el('input');v.type='number';v.step='any';v.setAttribute('aria-label',label);w.append(v);localFields[key]=v;d.insertBefore(w,fields.fx.parentElement);
 }d.insertBefore(reference,fields.fx.parentElement);}
 let missingShellId='';
 const refreshShells=()=>{
  const previous=missingShellId||shell.value,hosts=(engine.getState().model.components||[]).filter(c=>c.type==='EQUIPMENT-SHELL'&&c.fixed);
  shell.replaceChildren(free);
  for(const c of hosts){const o=el('option',c.label+' · '+c.id);o.value=c.id;shell.append(o);}
  missingShellId=previous&&!hosts.some(c=>c.id===previous)?previous:'';
  if(missingShellId){const o=el('option','Missing shell · '+missingShellId);o.value=missingShellId;shell.append(o);}
  shell.value=previous;sync();
 };
 const useLocal=()=>allowShellCoordinates&&Boolean(shell.value)&&mode.value==='radial'&&placement.value==='shell';
 const sync=()=>{const attached=Boolean(shell.value),radial=attached&&mode.value==='radial',local=useLocal();fields.equipment.disabled=attached;mode.disabled=!attached;
  for(const k of ['rx','ry','rz'])fields[k].disabled=radial;
  if(allowShellCoordinates){placementLabel.hidden=!radial;for(const v of Object.values(localFields))v.parentElement.hidden=!local;for(const k of ['fx','fy','fz'])fields[k].parentElement.hidden=local;reference.hidden=!local;
   if(local)try{const f=shellNozzleFrame(engine.getState().model.components.find(c=>c.id===shell.value));reference.textContent='0° = projected +'+f.reference+'; positive right-hand about start → end. Shell length '+f.lengthMm.toFixed(3)+' mm.';}catch(e){reference.textContent=e.message;}}
 };
 shell.onchange=()=>{missingShellId='';sync();};mode.onchange=placement.onchange=sync;sync();
 d.refreshShellChoices=refreshShells;
 const b=el('button','Create fixed nozzle');b.type='button';b.onclick=async()=>{
  if(b.disabled||!isCurrent())return;b.disabled=true;
  try{const read=k=>fields[k].value.trim(),num=k=>read(k)===''?NaN:Number(read(k)),point=prefix=>({x:num(prefix+'x'),y:num(prefix+'y'),z:num(prefix+'z')});
   const selectedShell=shell.value?(engine.getState().model.components||[]).find(c=>c.id===shell.value):null;if(shell.value&&!selectedShell)throw Error('Selected shell no longer exists');
   const c=createAuthoredNozzle({shell:selectedShell,attachmentMode:mode.value,id:uid('nozzle'),equipment:read('equipment'),tag:read('tag'),root:point('r'),face:useLocal()?radialFaceFromShell(selectedShell,Object.fromEntries(Object.entries(localFields).map(([k,v])=>[k,v.value.trim()===''?NaN:Number(v.value)]))):point('f'),odMm:num('od'),wallThicknessMm:read('wall')===''?null:num('wall'),size:read('size')});
   if(!isCurrent())return;
   const result=await engine.executeAsync(createCommand(CommandTypes.ADD_AUTHORED_COMPONENTS,{components:[c]},{source:'designer-nozzle'}),{isCurrent});
   if(result&&isCurrent())onCreated(c);
  }catch(e){if(isCurrent())onError(e.message);}finally{b.disabled=false;}
 };d.append(b);parent.append(d);return d;
}

export function appendEquipmentShellAuthoring(parent,engine,{isCurrent,onCreated,onError}){
 const d=el('details');d.className='equipment-authoring-fields';d.append(el('summary','Author equipment shell (open cylinder)'));
 const fields={};
 for(const [key,label] of [['equipment','Shell equipment ID'],['ax','Shell start X (mm)'],['ay','Shell start Y (mm)'],['az','Shell start Z (mm)'],['bx','Shell end X (mm)'],['by','Shell end Y (mm)'],['bz','Shell end Z (mm)'],['od','Shell actual OD (mm)'],['wall','Shell actual wall (mm, optional)']]){
  const w=el('label',label+' '),v=el('input');v.setAttribute('aria-label',label);if(key!=='equipment'){v.type='number';v.step='any';}fields[key]=v;w.append(v);d.append(w);
 }
 d.append(el('p','Open cylindrical shell; actual radial openings are derived from attached nozzles with valid dimensions. No end heads or weld qualification inferred.'));
 const b=el('button','Create equipment shell');b.type='button';b.onclick=async()=>{
  if(b.disabled||!isCurrent())return;b.disabled=true;
  try{const read=k=>fields[k].value.trim(),num=k=>read(k)===''?NaN:Number(read(k)),point=prefix=>({x:num(prefix+'x'),y:num(prefix+'y'),z:num(prefix+'z')});
   const c=createAuthoredEquipmentShell({id:uid('equipment'),equipment:read('equipment'),start:point('a'),end:point('b'),odMm:num('od'),wallThicknessMm:read('wall')===''?null:num('wall')});
   if(!isCurrent())return;
   const result=await engine.executeAsync(createCommand(CommandTypes.ADD_AUTHORED_COMPONENTS,{components:[c]},{source:'designer-equipment'}),{isCurrent});if(result&&isCurrent())onCreated(c);
  }catch(e){if(isCurrent())onError(e.message);}finally{b.disabled=false;}
 };d.append(b);parent.append(d);return d;
}

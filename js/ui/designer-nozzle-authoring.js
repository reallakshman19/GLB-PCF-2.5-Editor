import {createAuthoredNozzle,createAuthoredEquipmentShell} from '../../core/engineering/authored-nozzle.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {uid} from '../../editor/route-engine-utils.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function appendNozzleAuthoring(parent,engine,{isCurrent,onCreated,onError}){
 const d=el('details');d.append(el('summary','Author fixed equipment nozzle'));const fields={};
 const shell=el('select');shell.setAttribute('aria-label','Nozzle shell attachment');const free=el('option','Independent authored root');free.value='';shell.append(free);
 for(const c of engine.getState().model.components||[]){if(c.type!=='EQUIPMENT-SHELL'||!c.fixed)continue;const o=el('option',c.label+' · '+c.id);o.value=c.id;shell.append(o);}
 const shellLabel=el('label','Attach radial nozzle to shell ');shellLabel.append(shell);d.append(shellLabel,el('p','For a selected shell, enter actual wall and OD. Radial openings with separated axial footprints receive physical bore and saddle geometry; overlapping bands and missing wall are flagged. Welds are not inferred.'));
 for(const [key,label] of [['equipment','Equipment ID'],['tag','Nozzle tag'],['rx','Neck root X (mm)'],['ry','Neck root Y (mm)'],['rz','Neck root Z (mm)'],['fx','Face X (mm)'],['fy','Face Y (mm)'],['fz','Face Z (mm)'],['od','Actual OD (mm)'],['wall','Actual wall (mm, optional)'],['size','Nominal size (DN, optional)']]){
  const w=el('label',label+' '),v=el('input');v.setAttribute('aria-label',label);if(!['equipment','tag','size'].includes(key)){v.type='number';v.step='any';}fields[key]=v;w.append(v);d.append(w);
 }
 shell.onchange=()=>{for(const k of ['equipment','rx','ry','rz'])fields[k].disabled=Boolean(shell.value);};
 const b=el('button','Create fixed nozzle');b.type='button';b.onclick=async()=>{
  try{const read=k=>fields[k].value.trim(),num=k=>read(k)===''?NaN:Number(read(k)),point=prefix=>({x:num(prefix+'x'),y:num(prefix+'y'),z:num(prefix+'z')});
   const selectedShell=shell.value?(engine.getState().model.components||[]).find(c=>c.id===shell.value):null;if(shell.value&&!selectedShell)throw Error('Selected shell no longer exists');
   const c=createAuthoredNozzle({shell:selectedShell,id:uid('nozzle'),equipment:read('equipment'),tag:read('tag'),root:point('r'),face:point('f'),odMm:num('od'),wallThicknessMm:read('wall')===''?null:num('wall'),size:read('size')});
   if(!isCurrent())return;
   const result=await engine.executeAsync(createCommand(CommandTypes.ADD_AUTHORED_COMPONENTS,{components:[c]},{source:'designer-nozzle'}),{isCurrent});
   if(result&&isCurrent())onCreated(c);
  }catch(e){onError(e.message);}
 };d.append(b);parent.append(d);
}

export function appendEquipmentShellAuthoring(parent,engine,{isCurrent,onCreated,onError}){
 const d=el('details');d.append(el('summary','Author equipment shell (open cylinder)'));
 const fields={};
 for(const [key,label] of [['equipment','Shell equipment ID'],['ax','Shell start X (mm)'],['ay','Shell start Y (mm)'],['az','Shell start Z (mm)'],['bx','Shell end X (mm)'],['by','Shell end Y (mm)'],['bz','Shell end Z (mm)'],['od','Shell actual OD (mm)'],['wall','Shell actual wall (mm, optional)']]){
  const w=el('label',label+' '),v=el('input');v.setAttribute('aria-label',label);if(key!=='equipment'){v.type='number';v.step='any';}fields[key]=v;w.append(v);d.append(w);
 }
 d.append(el('p','Open cylindrical shell; actual radial openings are derived from attached nozzles with valid dimensions. No end heads or weld qualification inferred.'));
 const b=el('button','Create equipment shell');b.type='button';b.onclick=async()=>{
  try{const read=k=>fields[k].value.trim(),num=k=>read(k)===''?NaN:Number(read(k)),point=prefix=>({x:num(prefix+'x'),y:num(prefix+'y'),z:num(prefix+'z')});
   const c=createAuthoredEquipmentShell({id:uid('equipment'),equipment:read('equipment'),start:point('a'),end:point('b'),odMm:num('od'),wallThicknessMm:read('wall')===''?null:num('wall')});
   if(!isCurrent())return;
   const result=await engine.executeAsync(createCommand(CommandTypes.ADD_AUTHORED_COMPONENTS,{components:[c]},{source:'designer-equipment'}),{isCurrent});if(result&&isCurrent())onCreated(c);
  }catch(e){onError(e.message);}
 };d.append(b);parent.append(d);
}

import {createAuthoredNozzle} from '../../core/engineering/authored-nozzle.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {uid} from '../../editor/route-engine-utils.js';
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function appendNozzleAuthoring(parent,engine,{isCurrent,onCreated,onError}){
 const d=el('details');d.append(el('summary','Author fixed equipment nozzle'));const fields={};
 for(const [key,label] of [['equipment','Equipment ID'],['tag','Nozzle tag'],['rx','Neck root X (mm)'],['ry','Neck root Y (mm)'],['rz','Neck root Z (mm)'],['fx','Face X (mm)'],['fy','Face Y (mm)'],['fz','Face Z (mm)'],['od','Actual OD (mm)'],['wall','Actual wall (mm, optional)'],['size','Nominal size (DN, optional)']]){
  const w=el('label',label+' '),v=el('input');v.setAttribute('aria-label',label);if(!['equipment','tag','size'].includes(key)){v.type='number';v.step='any';}fields[key]=v;w.append(v);d.append(w);
 }
 const b=el('button','Create fixed nozzle');b.type='button';b.onclick=async()=>{
  try{const read=k=>fields[k].value.trim(),num=k=>read(k)===''?NaN:Number(read(k)),point=prefix=>({x:num(prefix+'x'),y:num(prefix+'y'),z:num(prefix+'z')});
   const c=createAuthoredNozzle({id:uid('nozzle'),equipment:read('equipment'),tag:read('tag'),root:point('r'),face:point('f'),odMm:num('od'),wallThicknessMm:read('wall')===''?null:num('wall'),size:read('size')});
   if(!isCurrent())return;
   const result=await engine.executeAsync(createCommand(CommandTypes.ADD_AUTHORED_COMPONENTS,{components:[c]},{source:'designer-nozzle'}),{isCurrent});
   if(result&&isCurrent())onCreated(c);
  }catch(e){onError(e.message);}
 };d.append(b);parent.append(d);
}

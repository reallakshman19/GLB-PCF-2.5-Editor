import {CommandTypes} from '../../editor/command-types.js';
export function appendFittingReplacement(root,record,run){
 if(!['VALVE','FLANGE','TEE','REDUCER'].includes(record.type))return;
 const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
 const section=el('div'),select=el('select'),retain=el('input'),fields=new Map();
 section.append(el('div','Replace fitting at existing ports'));
 for(const type of ['VALVE','FLANGE','TEE','REDUCER']){const option=el('option',type);option.value=type;select.append(option);}
 select.value=record.type;retain.type='checkbox';
 const keep=el('label','Retain existing dimensions (same type only) ');keep.append(retain);
 const placement=el('select');placement.setAttribute('aria-label','Replacement placement');
 for(const [value,label] of [['keep','Keep existing ports'],['auto','Automatic feasible fit'],['inlet','Fix inlet'],['centre','Fix centre'],['outlet','Fix outlet']]){const o=el('option',label);o.value=value;placement.append(o);}
 {const o=el('option','Close inlet with blind flange');o.value='close-inlet';placement.append(o);}
 section.append(select,keep,placement);
 function input(key,label,type='number'){
  const wrap=el('label',label+' '),control=el('input');control.type=type;control.step='any';control.style.width='100%';wrap.append(control);section.append(wrap);fields.set(key,{control,wrap});return control;
 }
 input('subtype','Subtype','text');input('length','Nominal face-to-face (mm)');input('flangeThicknessMm','Blind / flange plate thickness (mm)');input('flangeOdMm','Flange OD (mm)');input('odMm','Run OD (mm)');input('wallThicknessMm','Run wall (mm)');input('branchSize','Outlet / branch nominal size','text');input('branchOdMm','Tee branch OD (mm)');input('branchWallThicknessMm','Tee branch wall (mm)');input('reducerSmallOdMm','Reducer outlet OD (mm)');input('reducerSmallWallThicknessMm','Reducer outlet wall (mm)');input('reducerFlatSide','Eccentric flat side (X+/Y+/Z+ or vector)','text');input('reducerSchedule','Outlet schedule','text');input('branchX','New tee branch X (mm)');input('branchY','New tee branch Y (mm)');input('branchZ','New tee branch Z (mm)');
 function refresh(){
  retain.disabled=select.value!==record.type;if(retain.disabled)retain.checked=false;
  for(const [k,{wrap}] of fields)wrap.hidden=k.startsWith('reducer')?select.value!=='REDUCER':k.startsWith('branch')&&k!=='branchSize'?select.value!=='TEE':k==='branchSize'?!['TEE','REDUCER'].includes(select.value):false;
 }
 select.onchange=refresh;refresh();
 const status=el('div'),button=el('button','Replace fitting');button.type='button';
 button.onclick=()=>{
  const values={};for(const [key,{control,wrap}] of fields)if(!wrap.hidden&&control.value.trim()!=='')values[key]=control.type==='number'?control.valueAsNumber:control.value.trim();
  const branchKeys=['branchX','branchY','branchZ'],has=branchKeys.some(k=>Object.hasOwn(values,k)),branchPoint=has?Object.fromEntries(branchKeys.map((k,i)=>[['x','y','z'][i],values[k]])):undefined;
  for(const k of branchKeys)delete values[k];if(values.reducerFlatSide){values.eccentricFacing=values.reducerFlatSide;delete values.reducerFlatSide;}if(values.reducerSchedule){values.smallSchedule=values.reducerSchedule;delete values.reducerSchedule;}
  if(Object.values(values).some(v=>typeof v==='number'&&!Number.isFinite(v))||has&&!Object.values(branchPoint).every(Number.isFinite)){status.textContent='Enter valid numbers and all three coordinates for a new branch';return;}
  status.textContent='';run(CommandTypes.REPLACE_PIPE_FITTING,{component:select.value,fields:values,retainDimensions:retain.checked,branchPoint,placementMode:placement.value});
 };
 section.append(button,status);root.append(section);
}

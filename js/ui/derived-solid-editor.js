import {createCommand,CommandTypes} from '../../editor/command-types.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function appendDerivedSolidEditor(container,c,engine,{onChange=()=>{},isCurrent=()=>true}={}){
 if(c?.type!=='DERIVED-SOLID'||!engine?.getInlineComponents?.().some(v=>v.id===c.id))return;
 const root=el('div'),title=el('div','Derived solid position'),mode=el('select'),fields=el('div'),angleRow=el('label','Angle (degrees) '),angle=el('input'),status=el('p'),apply=el('button','Apply rigid transform');
 root.className='panel-section';title.className='panel-section-title';apply.type='button';status.setAttribute('aria-live','polite');
 for(const [v,l] of [['translate','Translate XYZ (mm)'],['rotate','Rotate about own origin']]){const o=el('option',l);o.value=v;mode.append(o);}
 const inputs=['X','Y','Z'].map(k=>{const label=el('label',k+' '),n=el('input');n.type='number';n.step='any';n.setAttribute('aria-label','Transform '+k);label.append(n);fields.append(label);return n;});
 angle.type='number';angle.step='any';angleRow.append(angle);angleRow.hidden=true;mode.onchange=()=>{angleRow.hidden=mode.value!=='rotate';};
 apply.onclick=async()=>{
  if(inputs.some(n=>n.value.trim()==='')||(!angleRow.hidden&&angle.value.trim()==='')){status.textContent='Enter all three XYZ values'+(!angleRow.hidden?' and rotation angle':'');return;}
  const [x,y,z]=inputs.map(n=>Number(n.value)),vector={x,y,z},operation=mode.value;
  const payload={id:c.id,operation,...(operation==='translate'?{delta:vector}:{axis:vector,angle:Number(angle.value)})};
  apply.disabled=true;
  try{const result=await engine.executeAsync(createCommand(CommandTypes.TRANSFORM_DERIVED_SOLID,payload,{source:'derived-solid-inspector'}),{isCurrent});if(result&&isCurrent()){status.textContent='Transform saved';onChange();}}
  catch(e){status.textContent=e.message;}finally{apply.disabled=false;}
 };
 root.append(title,el('p','Original operands are retained. This independent mesh is moved or rotated without altering material inventory.'),mode,fields,angleRow,apply,status);container.append(root);
}

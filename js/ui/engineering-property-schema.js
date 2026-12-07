import {PROPERTY_TYPES,PROPERTY_TARGETS} from '../../core/engineering/property-schema.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function attachPropertySchema(anchor,engine,status){
 const button=el('button','Property definitions');button.type='button';anchor.insertAdjacentElement('afterend',button);let dialog;
 button.onclick=()=>{
  if(dialog?.open)return;
  const d=dialog=el('dialog'),rows=[],table=el('table'),head=el('tr'),message=el('p','');
  d.style.maxWidth='90vw';d.style.maxHeight='80vh';d.style.overflow='auto';
  d.append(el('h3','Project property definitions'),el('p','Declare custom property types, units and applicable components. Existing values are preserved. No engineering values are supplied automatically.'),table);
  for(const label of ['Key','Label','Type','Unit','Applies to','Enum choices (comma separated)',''])head.append(el('th',label));table.append(head);
  function append(row={}){
   const tr=el('tr'),controls={};
   for(const key of ['key','label','type','unit','appliesTo','choices']){
    const c=el(key==='type'||key==='appliesTo'?'select':'input');c.setAttribute('aria-label',key);
    if(c.tagName==='SELECT')for(const v of (key==='type'?PROPERTY_TYPES:PROPERTY_TARGETS)){const o=el('option',v);o.value=v;c.append(o);}
    c.value=key==='choices'?(row.choices||[]).join(', '):row[key]??(key==='type'?'text':key==='appliesTo'?'ANY':'');const td=el('td');td.append(c);tr.append(td);controls[key]=c;
   }
   const r={tr,controls},remove=el('button','Remove');remove.type='button';remove.onclick=()=>{rows.splice(rows.indexOf(r),1);tr.remove();};const td=el('td');td.append(remove);tr.append(td);table.append(tr);rows.push(r);
  }
  for(const row of engine.getState().model.propertySchema||[])append(row);
  const add=el('button','Add definition'),save=el('button','Apply property definitions'),close=el('button','Close');
  add.onclick=()=>append();close.onclick=()=>d.close();
  save.onclick=async()=>{try{await engine.executeNetwork({type:'setPropertySchema',rows:rows.map(({controls:c})=>({key:c.key.value,label:c.label.value,type:c.type.value,unit:c.unit.value,appliesTo:c.appliesTo.value,choices:c.choices.value.split(',')}))});message.textContent='Property definitions saved in project';status?.(message.textContent,'ok');}catch(e){message.textContent=e.message;}};
  d.append(add,save,close,message);document.body.append(d);d.addEventListener('close',()=>{d.remove();dialog=null;},{once:true});d.show();
 };return ()=>{dialog?.remove();button.remove();};
}

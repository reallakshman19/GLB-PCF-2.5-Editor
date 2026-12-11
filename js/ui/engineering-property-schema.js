import {PROPERTY_TYPES,PROPERTY_TARGETS} from '../../core/engineering/property-schema.js';
import {RUNTIME_SETTINGS} from '../../core/engineering/runtime-settings.js';
import {engineeringTablePages} from './engineering-table-pages.js';
import {engineeringTableViewport} from './engineering-ui-layout.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const keys=['key','label','type','unit','appliesTo','choices'];
function draft(row={}){return {key:row.key??'',label:row.label??'',type:row.type??'text',unit:row.unit??'',appliesTo:row.appliesTo??'ANY',choices:(row.choices||[]).join(', ')};}
export function attachPropertySchema(anchor,engine,status,settings){
 const button=el('button','Property definitions');button.className='hifi-btn';button.type='button';anchor.insertAdjacentElement('afterend',button);let dialog;
 button.onclick=()=>{
  if(dialog?.open)return;
  const d=dialog=el('dialog'),rows=(engine.getState().model.propertySchema||[]).map(draft),table=el('table'),head=el('tr'),message=el('p','');
  d.className='engineering-dialog engineering-dialog--wide';
  d.append(el('h3','Project property definitions'),el('p','Declare custom property types, units and applicable components. Existing values are preserved. No engineering values are supplied automatically.'),engineeringTableViewport(table,'Property definitions'));
  for(const label of ['Key','Label','Type','Unit','Applies to','Enum choices (comma separated)',''])head.append(el('th',label));const thead=el('thead');thead.append(head);table.append(thead);
  const pages=engineeringTablePages({table,count:()=>rows.length,pageSize:()=>settings?.get().propertyEditorPageSize??RUNTIME_SETTINGS.propertyEditorPageSize.initial,label:'Definitions',renderRow(index){
   const row=rows[index],tr=el('tr');
   for(const key of keys){
    const c=el(key==='type'||key==='appliesTo'?'select':'input');c.setAttribute('aria-label',key);
    if(c.tagName==='SELECT')for(const v of (key==='type'?PROPERTY_TYPES:PROPERTY_TARGETS)){const o=el('option',v);o.value=v;c.append(o);}
    c.value=row[key];c.oninput=c.onchange=()=>{row[key]=c.value;};const td=el('td');td.append(c);tr.append(td);
   }
   const remove=el('button','Remove');remove.type='button';remove.onclick=()=>{rows.splice(index,1);pages.refresh();};const td=el('td');td.append(remove);tr.append(td);return tr;
  }});
  const add=el('button','Add definition'),save=el('button','Apply property definitions'),close=el('button','Close');
  add.onclick=()=>{rows.push(draft());pages.last();};close.onclick=()=>d.close();
  save.onclick=async()=>{try{await engine.executeNetwork({type:'setPropertySchema',rows:rows.map(row=>({...row,choices:row.choices.split(',')}))});message.textContent='Property definitions saved in project';status?.(message.textContent,'ok');}catch(e){message.textContent=e.message;}};
  d.append(pages.nav,add,save,close,message);document.body.append(d);d.addEventListener('close',()=>{d.remove();dialog=null;},{once:true});d.show();
 };return ()=>{dialog?.remove();button.remove();};
}

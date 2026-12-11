import {engineeringTableViewport} from './engineering-ui-layout.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function attachMaterialRegistry(anchor,engine,status){
 const button=el('button','Materials');button.className='hifi-btn';button.type='button';anchor.insertAdjacentElement('afterend',button);let dialog;
 button.onclick=()=>{
  if(dialog?.open)return;
  const d=dialog=el('dialog'),rows=[],table=el('table'),head=el('tr'),message=el('p',''),select=el('select');
  d.className='engineering-dialog engineering-dialog--wide';
  d.append(el('h3','Project material registry'),el('p','Enter actual density, exact ASME specification, edition, grade, product form, condition and source locator. Incomplete records are retained as project-authored, not certified ASME data. Saving the registry does not modify existing pipes. Apply a saved material explicitly to the active route; component overrides are retained.'),engineeringTableViewport(table,'Material registry'));
  for(const h of ['Material ID','Description','ASME specification','Edition','Grade','Product form','Condition','Density (kg/m³)','Source / reference','Table / locator',''])head.append(el('th',h));table.append(head);
  function append(row={}){
   const tr=el('tr'),controls={};
   for(const key of ['id','description','specification','specificationEdition','grade','productForm','condition','densityKgM3','source','locator']){
    const input=el('input');input.setAttribute('aria-label',key);input.value=row[key]??'';if(key==='densityKgM3'){input.type='number';input.step='any';input.min='0';}
    const td=el('td');td.append(input);tr.append(td);controls[key]=input;
   }
   const item={tr,controls},remove=el('button','Remove');remove.onclick=()=>{rows.splice(rows.indexOf(item),1);tr.remove();};const td=el('td');td.append(remove);tr.append(td);table.append(tr);rows.push(item);
  }
  function refresh(){select.replaceChildren();for(const m of engine.getState().model.materials||[]){const o=el('option',m.id+' · '+(m.densityKgM3??'density unknown'));o.value=m.id;select.append(o);}}
  for(const row of engine.getState().model.materials||[])append(row);refresh();
  const add=el('button','Add material'),save=el('button','Save registry'),apply=el('button','Apply material to active route'),close=el('button','Close');
  add.onclick=()=>append();close.onclick=()=>d.close();
  save.onclick=async()=>{try{await engine.executeNetwork({type:'setMaterialRegistry',rows:rows.map(({controls:c})=>Object.fromEntries(Object.entries(c).map(([k,v])=>[k,v.value])))});refresh();message.textContent='Material registry saved';}catch(e){message.textContent=e.message;}};
  apply.onclick=async()=>{try{const routeId=engine.getState().selection.activeRouteId;if(!routeId||!select.value){message.textContent='Select a route and saved material';return;}const result=await engine.executeNetwork({type:'applyMaterial',routeId,materialId:select.value});message.textContent=result?.warnings?.join('; ')||'Material applied to route '+routeId;status?.(message.textContent,'active');}catch(e){message.textContent=e.message;}};
  d.append(add,save,el('p','Saved materials'),select,apply,message,close);document.body.append(d);d.addEventListener('close',()=>{d.remove();dialog=null;},{once:true});d.show();
 };return ()=>{dialog?.remove();button.remove();};
}

import {appendEquipmentShellAuthoring,appendNozzleAuthoring} from './designer-nozzle-authoring.js';
import {appendEquipmentEditor} from './designer-equipment-editor.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const button=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=fn;return b;};
const equipment=c=>c.fixed&&['EQUIPMENT-SHELL','NOZZLE'].includes(c.type);
// Navigation only: all geometry, history and publication remain in the existing engine.
export function attachEquipmentWorkspace(trigger,engine,{activate,isCurrent,getSelectedId,select,fit,exportLafea,status}){
 if(!trigger)return ()=>{};
 let dialog=null,unsubscribe=null,refreshTimer=null;
 function close(){unsubscribe?.();unsubscribe=null;clearTimeout(refreshTimer);refreshTimer=null;const d=dialog;dialog=null;trigger.setAttribute('aria-expanded','false');if(d?.open)d.close();d?.remove();}
 function open(){
  if(dialog?.open){dialog.focus();return;}
  if(!activate())return;
  const d=el('dialog');dialog=d;d.className='engineering-dialog equipment-3d-dialog';
  d.setAttribute('aria-label','Equipment 3D modeller');d.tabIndex=-1;
  const records=()=>engine.getState().model.components.filter(equipment);
  let selected=records().find(c=>c.id===getSelectedId?.())?.id||'',mode=selected?'edit':'shell',generation=0,renderedModel=null;
  const current=()=>dialog===d&&d.open&&isCurrent();
  const heading=el('h3','Equipment 3D modeller'),description=el('p','Create open cylindrical shells and radial or inclined nozzles on the existing 3D canvas. No pipe is required.');
  const nav=el('div');nav.className='equipment-3d-nav';nav.setAttribute('role','group');nav.setAttribute('aria-label','Equipment modelling tools');
  const listLabel=el('label','Equipment in model '),list=el('select');list.setAttribute('aria-label','Equipment in model');listLabel.className='engineering-form-field';listLabel.append(list);
  const body=el('section');body.className='equipment-3d-body';const message=el('p');message.setAttribute('role','status');
  const footer=el('footer');footer.className='engineering-dialog-actions';
  const notify=(text,kind='active')=>{if(!current())return;message.textContent=text;status?.(text,kind);};
  const selectedRecord=()=>records().find(c=>c.id===selected);
  const choose=id=>{selected=id;select?.(id);};
  const tabs=[['shell','Create shell'],['nozzle','Create nozzle'],['edit','Edit equipment']].map(([key,label])=>{const b=button(label,()=>{mode=key;render();});nav.append(b);return [key,b];});
  function refreshList(){
   const items=records();if(!items.some(c=>c.id===selected))selected='';
   list.replaceChildren();const none=el('option','Choose equipment');none.value='';list.append(none);
   for(const c of items){const o=el('option',c.type==='EQUIPMENT-SHELL'?'Shell · '+c.label:'Nozzle · '+c.attributes?.['EQUIPMENT-ID']+' / '+c.label);o.value=c.id;list.append(o);}list.value=selected;
  }
  function render(){
   if(!current())return;refreshList();
   for(const [key,b] of tabs)b.setAttribute('aria-pressed',String(mode===key));
   body.replaceChildren();renderedModel=engine.getState().model;const formGeneration=++generation,formCurrent=()=>current()&&formGeneration===generation;
   const created=c=>{if(!current())return;choose(c.id);fit?.();mode=c.type==='EQUIPMENT-SHELL'?'nozzle':'edit';render();notify(c.label+' created. '+(c.type==='EQUIPMENT-SHELL'?'Add a nozzle or edit the shell.':'Review the physical opening and dimensions.'));};
   const callbacks={isCurrent:formCurrent,onCreated:created,onError:m=>{if(formCurrent())notify(m,'error');}};
   if(mode==='shell'){appendEquipmentShellAuthoring(body,engine,callbacks).open=true;return;}
   if(mode==='nozzle'){const c=selectedRecord(),shellId=c?.type==='EQUIPMENT-SHELL'?c.id:c?.metadata?.shellJoint?.shellId;appendNozzleAuthoring(body,engine,{...callbacks,preferredShellId:shellId,allowShellCoordinates:true}).open=true;return;}
   const c=selectedRecord();if(!c){body.append(el('p','Choose an existing shell or nozzle above, or create one.'));return;}
   appendEquipmentEditor(body,c,engine,{isCurrent:()=>formCurrent()&&selected===c.id,onChange:()=>{if(current()){select?.(c.id);render();}},onStatus:m=>notify(m)});
   const details=body.querySelector('details');if(details)details.open=true;
  }
  list.onchange=()=>{choose(list.value);if(mode==='edit'||mode==='nozzle')render();};
  footer.append(button('Fit 3D view',()=>fit?.()),button('Show in canvas',()=>{if(selected)select?.(selected);close();}),button('Export LAFEA JSON',()=>{if(selected)select?.(selected);close();exportLafea?.();}),button('Close',close));
  d.append(heading,description,nav,listLabel,body,message,footer);
  d.addEventListener('close',()=>{if(dialog===d)close();},{once:true});
  document.body.append(d);d.show();trigger.setAttribute('aria-expanded','true');render();d.focus();
  unsubscribe=engine.subscribe(state=>{if(state.model===renderedModel)return;clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>{if(dialog!==d)return;if(!isCurrent()){close();return;}if(engine.getState().model===renderedModel)return;if(mode==='edit'){render();notify('Equipment properties refreshed after model change');}else{refreshList();body.querySelector('details')?.refreshShellChoices?.();renderedModel=engine.getState().model;notify('Equipment list refreshed; existing form inputs retained.');}},0);});
 }
 trigger.addEventListener('click',open);
 return ()=>{trigger.removeEventListener('click',open);close();};
}

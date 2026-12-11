import {PROJECT_DEFAULT_FIELDS} from '../../core/engineering/project-defaults.js';
export function attachProjectDefaults(anchor,engine,status){
 const b=document.createElement('button');b.className='hifi-btn';b.type='button';b.textContent='Project defaults';anchor.insertAdjacentElement('afterend',b);let dialog;
 b.onclick=()=>{
  if(dialog?.open){dialog.focus();return;}
  const d=dialog=document.createElement('dialog'),h=document.createElement('h3'),note=document.createElement('p'),form=document.createElement('form');
  d.className='engineering-dialog engineering-dialog--form';h.textContent='Project engineering defaults';note.textContent='Optional values for new routes and fitting insertion. Blank means not configured. Existing engineering records are unchanged.';d.append(h,note,form);
  const fields=new Map(),current=engine.getProjectDefaults();
  for(const [key,def] of Object.entries(PROJECT_DEFAULT_FIELDS)){
   const label=document.createElement('label'),control=document.createElement(def.kind==='choice'?'select':'input');label.className='engineering-form-field';label.textContent=def.label+' ';
   if(def.kind==='choice'){for(const value of ['',...def.choices]){const o=document.createElement('option');o.value=value;o.textContent=value||'Not configured';control.append(o);}}
   else{control.type=def.kind==='text'?'text':'number';if(control.type==='number'){control.step='any';if(def.kind==='nonnegative')control.min='0';if(def.kind==='positive')control.min='0';}}
   control.value=current[key]??'';label.append(control);form.append(label);fields.set(key,control);
  }
  const apply=document.createElement('button'),close=document.createElement('button'),info=document.createElement('div');apply.type='submit';apply.textContent='Apply project defaults';close.type='button';close.textContent='Close';info.setAttribute('aria-live','polite');form.append(apply,close,info);
  form.onsubmit=async e=>{e.preventDefault();try{await engine.executeNetwork({type:'setProjectDefaults',values:Object.fromEntries([...fields].map(([k,v])=>[k,v.value]))});info.textContent='Saved in project; applies to new entities';status?.(info.textContent,'ok');}catch(e){info.textContent=e.message;}};
  close.onclick=()=>d.close();d.addEventListener('close',()=>{d.remove();dialog=null;},{once:true});document.body.append(d);d.show();
 };return ()=>{dialog?.remove();b.remove();};
}

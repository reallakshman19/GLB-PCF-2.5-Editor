// Presentation command registry; authority and transaction history stay in existing engines.
export function createThreeEditCommandPlane(publish,context=()=> ''){
 const entries=new Map(),pending=new Set(),latest=new Map();
 const emit=r=>{latest.set(r.id,{...r});publish(r);return r;};
 const result=(id,kind,message)=>({id,kind,message});
 const describe=id=>{const entry=entries.get(id);return {id,label:entry?.element?.textContent||id,advisory:entry?context(id)||'':'Unknown command',running:pending.has(id)};};
 const refresh=()=>{for(const [id,e] of entries){if(!e.element)continue;const d=describe(id);e.element.title=d.advisory||d.label;e.element.setAttribute('aria-busy',String(d.running));if(d.advisory)e.element.setAttribute('aria-description',d.advisory);else e.element.removeAttribute('aria-description');}};
 return {
  register(id,handler,element=null){if(entries.has(id))throw Error('Duplicate command '+id);entries.set(id,{handler,element});},
  replace(id,handler){if(!entries.has(id))throw Error('Unknown command '+id);entries.get(id).handler=handler;},
  describe,refresh,lastResult:id=>latest.has(id)?{...latest.get(id)}:null,list:()=>[...entries.keys()].map(describe),
  async dispatch(id){
   if(!entries.has(id)){const r=result(id,'error','Unknown command: '+id);return emit(r);}
   if(pending.has(id)){const r=result(id,'notice','Command already running: '+id);return emit(r);}
   pending.add(id);refresh();
   try{const value=await entries.get(id).handler();const r=value?.kind&&typeof value.message==='string'?result(id,value.kind,value.message):result(id,'invoked','');return emit(r);}
   catch(e){const r=result(id,'error',e instanceof Error?e.message:String(e));return emit(r);}
   finally{pending.delete(id);refresh();}
  }
 };
}
export const commandId=label=>'3d.'+label.toLowerCase().replace(/[^a-z0-9]+/g,'-');

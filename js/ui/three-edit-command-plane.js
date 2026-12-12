// Stable command identifiers; no model or second history is stored here.
export function createThreeEditCommandPlane(publish){
 const entries=new Map(),pending=new Set();
 const result=(id,kind,message)=>({id,kind,message});
 return {
  register(id,handler){if(entries.has(id))throw Error('Duplicate command '+id);entries.set(id,handler);},
  replace(id,handler){if(!entries.has(id))throw Error('Unknown command '+id);entries.set(id,handler);},
  async dispatch(id){
   if(!entries.has(id)){const r=result(id,'error','Unknown command: '+id);publish(r);return r;}
   if(pending.has(id)){const r=result(id,'notice','Command already running: '+id);publish(r);return r;}
   pending.add(id);
   try{const value=await entries.get(id)();const r=value?.kind&&typeof value.message==='string'?result(id,value.kind,value.message):result(id,'invoked','');publish(r);return r;}
   catch(e){const r=result(id,'error',e instanceof Error?e.message:String(e));publish(r);return r;}
   finally{pending.delete(id);}
  }
 };
}
export const commandId=label=>'3d.'+label.toLowerCase().replace(/[^a-z0-9]+/g,'-');

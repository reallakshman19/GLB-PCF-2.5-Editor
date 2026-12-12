import {resolveViewportEndpoints} from '../../editor/viewport-endpoint-intent.js';
import {uid} from '../../editor/route-engine-utils.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function openThreeEditScopeEditor(host,component,engine,operation,{isCurrent,onPreview,onClear,onChange,onResult,onCancel}){
 const model=engine.getState().model,context=resolveViewportEndpoints(model,component),a=component.attributes||{};
 const route=model.routes.find(r=>r.id===a.ROUTE_ID),attachment=route?.engineering?.find(e=>e.id===a.ENGINEERING_ATTACHMENT_ID);
 const inline=(model.components||[]).find(c=>c.id===component.id);
 if(operation==='copy'&&!context)throw Error('Select a source-backed pipe span to copy its connected network.');
 if(operation==='delete'&&!context&&!attachment&&!inline)throw Error('Selected geometry has no editable deletion owner.');
 if(operation==='delete'&&inline&&Object.values(inline.metadata?.portRefs||{}).some(Boolean)&&!attachment&&!context)throw Error('Bound component deletion requires its explicit connection disposition; use the attachment workflow.');
 const root=el('section'),status=el('p'),scope=el('p');root.className='panel-section';root.setAttribute('role','region');root.setAttribute('aria-label',operation==='copy'?'Copy connected network':'Delete engineering scope');status.setAttribute('role','status');
 root.append(el('h3',operation==='copy'?'Copy connected network':'Delete engineering scope'),scope);
 scope.textContent=component.type+' · '+(a['SOURCE-ID']||component.id)+(context?' · '+context.route.id+'/'+context.segment.id:'');
 const live=()=>root.isConnected&&isCurrent()&&engine.getState().model===model;
 let generation=0,busy=false,prepared=null;
 const button=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=fn;root.append(b);return b;};
 const invalidate=()=>{generation++;prepared=null;onClear();};
 const report=(kind,message)=>{status.textContent=message;onResult?.({kind,message});};
 const run=async(fn)=>{if(busy){report('notice','Operation already running');return;}if(!live()){report('error','Selection or model changed; reopen command');return;}busy=true;try{await fn();}catch(e){report('error',e.message);}finally{busy=false;}};
 if(operation==='copy'){
  root.append(el('p','Copies the connected network with new engineering identities and internal connections. Enter explicit displacement in mm.'));
  const fields=Object.fromEntries(['x','y','z'].map(k=>{const l=el('label','Δ'+k.toUpperCase()+' (mm) '),i=el('input');i.type='number';i.step='any';i.setAttribute('aria-label','Copy delta '+k.toUpperCase()+' mm');l.append(i);root.append(l);i.oninput=invalidate;return [k,i];}));
  const command=()=>{const values=Object.fromEntries(Object.entries(fields).map(([k,i])=>[k,i.value.trim()?Number(i.value):NaN]));if(!Object.values(values).every(Number.isFinite)||!Math.hypot(...Object.values(values)))throw Error('Enter finite XYZ and nonzero displacement');return {type:'copyNetwork',copyId:uid('copy'),routeId:context.route.id,dx:values.x,dy:values.y,dz:values.z};};
  button('Preview copy',()=>run(async()=>{invalidate();const g=generation,c=command(),r=await engine.previewNetwork(c);if(!live()||g!==generation)return;prepared=c;onPreview(model,r,context.route.id);report(r.warnings?.length?'warning':'notice',['Copy preview: '+r.routes.length+' route(s)',...(r.warnings||[])].join('; '));}));
  button('Apply copy',()=>run(async()=>{const c=prepared||command(),g=generation,r=await engine.executeNetwork(c,{isCurrent:()=>live()&&g===generation});if(!r||engine.getState().model===model){report('warning','Copy not applied; inspect current selection and model');return;}report(r.warnings?.length?'warning':'notice',['Copied connected network',...(r.warnings||[])].join('; '));onChange();}));
 }else{
  const payload=context?{routeId:context.route.id,segmentId:context.segment.id}:attachment?{routeId:route.id,id:attachment.id,heal:false}:{id:inline.id};
  const type=context?CommandTypes.ROUTE_DELETE:attachment?CommandTypes.DELETE_PIPE_ATTACHMENT:CommandTypes.DELETE_COMPONENT;
  const deleteCommand=context?{type:'deletePipeScope',...payload}:null;
  if(deleteCommand)button('Preview deletion',()=>run(async()=>{invalidate();const g=generation,r=await engine.previewNetwork(deleteCommand);if(!live()||g!==generation)return;prepared=deleteCommand;onPreview(model,r,context.route.id);report(r.warnings?.length?'warning':'notice',['Deletion preview: selected span highlighted for removal',...(r.warnings||[])].join('; '));}));
  root.append(el('p',context?'Remove selected span only; detach obsolete port references, retain surviving fittings and support positions. Undo restores the whole transaction.':attachment?'Remove selected fitting/assembly without stretching the adjacent pipes.':'Remove selected standalone component.'));
  button('Apply deletion',()=>run(async()=>{const g=generation,c=createCommand(type,payload,{source:'3d-edit-scope'});const r=context?await engine.executeNetwork(prepared||deleteCommand,{isCurrent:()=>live()&&g===generation}):await engine.executeAsync(c,{isCurrent:()=>live()&&g===generation});if(!r||engine.getState().model===model){report('warning','Deletion not applied');return;}const warnings=engine.getState().diagnostics?.networkWarnings||[];report(warnings.length?'warning':'notice',['Deletion applied',...warnings].join('; '));onChange();}));
 }
 button('Cancel',()=>{invalidate();root.remove();onCancel?.();});root.append(status);host.append(root);
 return ()=>{invalidate();root.remove();};
}

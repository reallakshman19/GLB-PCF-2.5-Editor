import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {appendEngineeringNetworkEditor} from './engineering-network-editor.js';
import {appendFittingReplacement} from './engineering-fitting-replacement.js';
import {appendRestraintEditor} from './engineering-restraint-editor.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
function input(label,type='number',value=''){
 const wrap=el('label',label+' '),control=el('input');control.type=type;control.value=String(value??'');control.style.width='100%';wrap.append(control);return {wrap,control};
}
export function appendEngineeringAttachmentEditor(container,component,engine,{onChange=()=>{},isCurrent=()=>true,querySpatial}={}){
 appendEngineeringNetworkEditor(container,component,engine,{onChange,isCurrent,querySpatial});
 const routeId=component?.attributes?.ROUTE_ID,id=component?.attributes?.ENGINEERING_ATTACHMENT_ID;
 if(!engine?.executePrepared)return;
 const inline=!id&&component?.type==='SUPPORT',record=inline?engine.getInlineComponents().find(c=>c.id===component.id):engine.getRoutes().find(r=>r.id===routeId)?.engineering?.find(e=>e.id===id);
 if(!record)return;
 const root=el('div');root.className='panel-section';const status=el('div');status.setAttribute('aria-live','polite');
 const button=(title,fn)=>{const b=el('button',title);b.type='button';b.addEventListener('click',fn);return b;};
 async function run(type,payload){
  try{const command=createCommand(type,{routeId,id:id||component.id,...payload},{source:'engineering-attachment-inspector'}),result=inline?await engine.executeAsync(command,{isCurrent}):await engine.executePrepared([command],{isCurrent});
   if(result&&isCurrent()){status.textContent=engine.getState().diagnostics?.networkWarnings?.join('; ')||'Applied';onChange();}
  }catch(e){status.textContent=e.message;}
 }
 if(record.type==='TEE'&&record.ports?.branch){
  root.append(el('div','Extend tee branch (relative XYZ mm)'));
  const v=['X','Y','Z'].map(k=>input(k,'number',0));v.forEach(f=>root.append(f.wrap));
  root.append(button('Connect branch pipe',()=>run(CommandTypes.EXTEND_TEE_BRANCH,{dx:v[0].control.value,dy:v[1].control.value,dz:v[2].control.value})));
 }
 if(!inline&&!record.payload?.assemblyId)appendFittingReplacement(root,record,run);
 if(record.payload?.assemblyId){root.append(el('div','Catalogue assembly · '+record.payload.assemblyKind),el('p','Select a member and open Component catalogue to replace the whole assembly at its centre or terminal back face.'),button('Remove entire assembly; retain pipe ends',()=>run(CommandTypes.DELETE_PIPE_ATTACHMENT,{heal:false})),button('Remove entire assembly and heal pipe',()=>run(CommandTypes.DELETE_PIPE_ATTACHMENT,{heal:true,removeOnHealFailure:true})));}
 else if(record.ports)root.append(button('Remove fitting and heal straight pipe',()=>run(CommandTypes.DELETE_PIPE_ATTACHMENT,{heal:true,removeOnHealFailure:true})));
 if(record.type==='SUPPORT')appendRestraintEditor(root,inline?record.metadata?.restraints||[]:record.restraints||[],inline?null:component.geometry?.pipeAxis,run,{type:inline?CommandTypes.SET_INLINE_SUPPORT_RESTRAINT:CommandTypes.SET_SUPPORT_RESTRAINT});
 root.append(status);if(root.children.length>1)container.append(root);
}

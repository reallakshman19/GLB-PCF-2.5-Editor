import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {appendEngineeringNetworkEditor} from './engineering-network-editor.js';
import {appendFittingReplacement} from './engineering-fitting-replacement.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
function input(label,type='number',value=''){
 const wrap=el('label',label+' '),control=el('input');control.type=type;control.value=String(value??'');control.style.width='100%';wrap.append(control);return {wrap,control};
}
export function appendEngineeringAttachmentEditor(container,component,engine,{onChange=()=>{},isCurrent=()=>true,querySpatial}={}){
 appendEngineeringNetworkEditor(container,component,engine,{onChange,isCurrent,querySpatial});
 const routeId=component?.attributes?.ROUTE_ID,id=component?.attributes?.ENGINEERING_ATTACHMENT_ID;
 if(!id||!engine?.executePrepared)return;
 const record=engine.getRoutes().find(r=>r.id===routeId)?.engineering?.find(e=>e.id===id);
 if(!record)return;
 const root=el('div');root.className='panel-section';const status=el('div');status.setAttribute('aria-live','polite');
 const button=(title,fn)=>{const b=el('button',title);b.type='button';b.addEventListener('click',fn);return b;};
 async function run(type,payload){
  try{const result=await engine.executePrepared([createCommand(type,{routeId,id,...payload},{source:'engineering-attachment-inspector'})],{isCurrent});
   if(result&&isCurrent()){status.textContent=engine.getState().diagnostics?.networkWarnings?.join('; ')||'Applied';onChange();}
  }catch(e){status.textContent=e.message;}
 }
 if(record.type==='TEE'&&record.ports?.branch){
  root.append(el('div','Extend tee branch (relative XYZ mm)'));
  const v=['X','Y','Z'].map(k=>input(k,'number',0));v.forEach(f=>root.append(f.wrap));
  root.append(button('Connect branch pipe',()=>run(CommandTypes.EXTEND_TEE_BRANCH,{dx:v[0].control.value,dy:v[1].control.value,dz:v[2].control.value})));
 }
 appendFittingReplacement(root,record,run);
 if(record.ports)root.append(button('Remove fitting and heal straight pipe',()=>run(CommandTypes.DELETE_PIPE_ATTACHMENT,{heal:true,removeOnHealFailure:true})));
 if(record.type==='SUPPORT'){
  root.append(el('div','Support restraints'));
  for(const [index,restraint] of (record.restraints||[]).entries()){
   const section=el('div',restraint.kind+' · '+restraint.frame);
   for(const [field,label] of [['gap','Gap (mm)'],['stiffness','Stiffness (N/mm)'],['load','Load (N)']]){
    const f=input(label,'number',restraint[field]);section.append(f.wrap,button('Apply '+field,()=>{
     const raw=f.control.value.trim();run(CommandTypes.SET_SUPPORT_RESTRAINT,{index,field,value:raw===''?null:Number(raw)});
    }));
   }
   if(restraint.kind==='LIMITSTOP'){
    const direction=el('select');
    for(const k of ['','AXIAL','LATERAL']){const o=el('option',k||'Choose restraint direction');o.value=k;direction.append(o);}
    direction.value=restraint.direction||'';
    section.append(direction,button('Apply direction',()=>run(CommandTypes.SET_SUPPORT_RESTRAINT,{index,field:'direction',value:direction.value})));
   }
   root.append(section);
  }
 }
 root.append(status);if(root.children.length>1)container.append(root);
}

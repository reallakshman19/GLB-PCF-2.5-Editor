import {equipmentConnectionWarnings} from '../../core/engineering/equipment-edit.js';
import {deriveRadialEquipmentJoint,equipmentOpeningConflicts,projectEquipmentJoints} from '../../core/engineering/equipment-joint-projection.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
const expandedEquipment=new WeakMap();
const el=(t,s)=>{const n=document.createElement(t);if(s!==undefined)n.textContent=s;return n;};
function field(root,label,value){const w=el('label',label+' '),input=el('input');input.type='number';input.step='any';input.setAttribute('aria-label',label);input.value=value==null?'':String(value);w.append(input);root.append(w);return input;}
const num=i=>i.value.trim()===''?NaN:Number(i.value);
function pointFields(root,label,p={}){const fields=Object.fromEntries(['x','y','z'].map(k=>[k,field(root,label+' '+k.toUpperCase()+' (mm)',p[k])]));return ()=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,num(v)]));}
export function appendEquipmentEditor(root,component,engine,{isCurrent,onChange,onStatus}){
 const model=engine.getState().model,c=(model.components||[]).find(x=>x.id===component.id);
 if(!c||!c.fixed||!['NOZZLE','EQUIPMENT-SHELL'].includes(c.type))return;
 const detail=el('details');detail.append(el('summary','Edit physical equipment'));const status=el('p');status.setAttribute('aria-live','polite');
 const release=el('input');release.type='checkbox';release.setAttribute('aria-label','Release connected pipe explicitly');const label=el('label','Release affected pipe connection (pipe remains in place) ');label.append(release);detail.append(label);
 async function run(operation,values,id=c.id){if(!isCurrent()||engine.getState().model!==model){status.textContent='Selection changed; reopen properties';return;}
  try{const result=await engine.executeAsync(createCommand(CommandTypes.EDIT_AUTHORED_EQUIPMENT,{id,operation,...values,releasePipe:release.checked},{source:'designer-equipment-edit'}),{isCurrent:()=>isCurrent()&&engine.getState().model===model});if(!result)return;
   const message=(engine.getState().diagnostics?.networkWarnings||[]).join('; ')||'Equipment geometry updated';status.textContent=message;onStatus?.(message);onChange();
  }catch(e){status.textContent=e.message;}
 }
 function button(text,fn){const b=el('button',text);b.type='button';b.onclick=fn;detail.append(b);}
 const od=field(detail,'Actual equipment OD (mm)',c.geometry.odMm),wall=field(detail,'Actual equipment wall (mm)',c.geometry.wallThicknessMm);
 button('Apply OD / wall',()=>run('dimensions',{odMm:num(od),wallThicknessMm:wall.value.trim()===''?null:num(wall)}));
 if(c.type==='EQUIPMENT-SHELL'){
  detail.append(el('p','Diameter changes re-seat nozzle roots along their existing axes; connected faces remain fixed. Assembly translation retains bound nozzles unless explicitly released.'));
  const attached=(model.components||[]).filter(n=>n.type==='NOZZLE'&&n.metadata?.shellJoint?.shellId===c.id);if(attached.length){const projected=projectEquipmentJoints([c,...attached]),list=el('details');list.append(el('summary','Physical nozzle opening status'));for(const n of projected.slice(1)){const j=n.geometry.equipmentJoint;const row=el('div'),action=el('button','Re-seat '+n.id+' root'),binding=n.metadata?.portRefs?.EP2,connectionWarnings=equipmentConnectionWarnings([n],model.routes||[]);action.type='button';action.onclick=()=>run('reseatNozzle',{},n.id);row.append(el('p',n.id+' · '+(j?'Physical opening · station '+j.stationMm.toFixed(3)+' mm':'Unresolved opening · '+(n.metadata?.warnings||[]).join('; '))),action);row.append(el('small',binding?(connectionWarnings.length?'Pipe connection warning: '+connectionWarnings.join('; '):'Connected face · '+binding.routeId+' / '+binding.nodeId):'No explicit pipe face connection'));list.append(row);}const conflicts=equipmentOpeningConflicts(attached.map(n=>deriveRadialEquipmentJoint(c,n)));for(const pair of conflicts)list.append(el('p',pair.a+' / '+pair.b+' — '+(pair.status==='SEPARATE_CONTOURS'?'Separate physical contours; combined trim mesh unresolved':pair.status==='INTERSECTING_CONTOURS'?'Intersecting radial opening contours':'Opening contour relation unresolved')));detail.append(list);detail.append(el('p',attached.length+' attached nozzle(s). Re-seat all roots along their existing axes; faces and pipe references remain unchanged.'));button('Re-seat all nozzle roots',()=>run('reseatAllNozzles',{}));}
  const start=pointFields(detail,'Shell start',c.geometry.ep1),end=pointFields(detail,'Shell end',c.geometry.ep2);
  button('Apply shell axis / length',()=>run('shellAxis',{start:start(),end:end()}));
  const delta=pointFields(detail,'Assembly displacement');button('Translate shell and nozzles',()=>run('translate',{delta:delta()}));
 }else{
  const r=pointFields(detail,'Nozzle root',c.geometry.ep1),f=pointFields(detail,'Nozzle face',c.geometry.ep2);
  button('Apply nozzle axis / face',()=>run('nozzleAxis',{root:r(),face:f()}));
  if(c.metadata?.shellJoint?.shellId){detail.append(el('p','Re-seat the root on its current shell using the existing nozzle approach axis and fixed face.'));button('Re-seat root on shell',()=>run('reseatNozzle',{}));}
 }
 detail.append(status);root.append(detail);let state=expandedEquipment.get(engine);if(!state){state={};expandedEquipment.set(engine,state);}const opening=detail.querySelector('details');if(state.id===c.id){detail.open=!!state.open;if(opening)opening.open=!!state.openings;}detail.addEventListener('toggle',()=>{if(detail.isConnected&&isCurrent()){state.id=c.id;state.open=detail.open;}});opening?.addEventListener('toggle',()=>{if(opening.isConnected&&isCurrent()){state.id=c.id;state.openings=opening.open;}});
}

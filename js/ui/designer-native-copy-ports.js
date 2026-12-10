import {nativeCopyPortCandidates} from '../../core/engineering/native-copy-port-binding.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
const el=(t,s)=>{const n=document.createElement(t);if(s!==undefined)n.textContent=s;return n;};
export function appendNativeCopyPorts(root,component,engine,{isCurrent,onChange,onStatus}){
 const model=engine.getState().model,c=model.components?.find(x=>x.id===component.id),source=c?.metadata?.nativeSource;
 if(!source?.copyOnly||!['VALVE','FLANGE'].includes(c.type)||c.fixed||c.locked)return;
 const detail=el('details'),content=el('div'),status=el('p');status.setAttribute('aria-live','polite');detail.append(el('summary','Connect native fitting copy'),el('p','Native source '+source.documentId+' / '+(source.handle||source.cadEntityId)+' · revision '+source.sourceRevision+'. Body profile remains unresolved; source drawing is not modified.'),content,status);root.append(detail);
 const live=()=>isCurrent()&&engine.getState().model===model;let built=false,pending=false;
 async function apply(bindPorts){if(!live()||pending)return;pending=true;try{const result=await engine.executeAsync(createCommand(CommandTypes.ADD_NATIVE_PIPING,{id:c.id,bindPorts},{source:'designer-native-copy-ports'}),{isCurrent:live});if(result){const message=bindPorts?'Native fitting faces connected to explicitly selected pipe ends. Source retained.':'Native copy pipe connections released; geometry retained.';status.textContent=message;onStatus?.(message);onChange?.();}}catch(e){status.textContent=e.message;}finally{pending=false;}}
 detail.addEventListener('toggle',()=>{if(!detail.open||built||!live())return;built=true;const refs=c.metadata.portRefs||{},candidates=nativeCopyPortCandidates(model,c),fields={};
  for(const role of ['ep1','ep2']){const label=el('label',role==='ep1'?'Inlet pipe end ':'Outlet pipe end '),select=el('select'),empty=el('option','Choose explicit pipe end');empty.value='';select.setAttribute('aria-label',role==='ep1'?'Native inlet pipe end':'Native outlet pipe end');select.append(empty);for(const r of candidates[role]){const o=el('option',r.routeId+' / '+r.nodeId);o.value=JSON.stringify({routeId:r.routeId,nodeId:r.nodeId});select.append(o);if(refs[role]?.routeId===r.routeId&&refs[role]?.nodeId===r.nodeId)select.value=o.value;}label.append(select);content.append(label,el('small',candidates[role].length+' coincident compatible terminal(s)'));fields[role]=select;}
  const button=el('button','Connect selected pipe ends');button.type='button';button.onclick=()=>{if(Object.values(fields).some(s=>!s.value)){status.textContent='Choose both actual pipe ends; copy remains editable.';return;}apply(Object.fromEntries(Object.entries(fields).map(([role,s])=>[role,JSON.parse(s.value)])));};content.append(button);
  if(Object.keys(refs).length){const release=el('button','Release both fitting connections');release.type='button';release.onclick=()=>apply(null);content.append(release);}
 });
}

import {EditGeometryCommand} from '../../../core/commands/cad/index.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const append=(parent,...children)=>{for(const child of children)parent.appendChild(child);};
export function appendNativeBlockDefinitionEditor(root,occurrence,session,apply){
 const doc=session.document,revision=doc.revision,name=occurrence.attributes?.blockName??occurrence.geometry?.blockName,block=doc.getBlock?.(name);
 if(!block||String(block.name).startsWith('*'))return;
 const lines=block.entities.filter(e=>e.type==='LINE'&&!e.state?.deleted&&e.definitionId===block.id&&[e.geometry?.start,e.geometry?.end].every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z??0)));
 if(!lines.length)return;
 const detail=el('details'),picker=el('select'),panel=el('div'),status=el('p'),button=el('button','Apply definition edit to all occurrences');
 button.type='button';picker.setAttribute('aria-label','Native block LINE member');status.setAttribute('aria-live','polite');
 append(detail,el('summary','Edit shared BLOCK definition'),el('p','Definition-local native coordinates. Changes apply to every occurrence of '+block.name+', including nested instances. Occurrence positions and rotations are not changed.'));
 for(const line of lines){const o=el('option','LINE · '+(line.handle||line.id));o.value=line.id;append(picker,o);}
 let fields={};
 function show(){const line=lines.find(e=>e.id===picker.value);if(!line)return;panel.innerHTML='';fields={};for(const key of ['start','end']){fields[key]={};for(const axis of ['x','y','z']){const name='Definition '+key+' '+axis.toUpperCase(),label=el('label',name+' '),input=el('input');input.type='number';input.step='any';input.value=String(line.geometry[key][axis]??0);input.setAttribute('aria-label',name);fields[key][axis]=input;append(label,input);append(panel,label);}}}
 picker.onchange=show;show();
 button.onclick=async()=>{try{const line=lines.find(e=>e.id===picker.value);if(session.document!==doc||doc.revision!==revision||session.getEntity(occurrence.id)!==occurrence||doc.getBlock(name)!==block||!line||doc.getEntity(line.id)!==line)throw Error('Source changed; reopen definition selection');const coords=Object.fromEntries(Object.entries(fields).map(([k,row])=>[k,Object.fromEntries(Object.entries(row).map(([axis,input])=>{if(input.value.trim()===''||!Number.isFinite(Number(input.value)))throw Error('Enter finite definition coordinates');return [axis,Number(input.value)];}))]));button.disabled=true;const result=await apply(new EditGeometryCommand(line.id,{...coords,blockDefinitionId:block.id}));if(result===false)throw Error('Definition edit not applied');status.textContent='Shared definition updated; occurrence transforms retained.';}catch(error){status.textContent=error.message;}finally{button.disabled=false;}};
 append(detail,picker,panel,button,status);append(root,detail);
}

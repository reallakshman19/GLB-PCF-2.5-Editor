import {EditGeometryCommand} from '../../../core/commands/cad/index.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const append=(parent,...children)=>{for(const child of children)parent.appendChild(child);};
const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z??0);
export function definitionGeometryFields(entity){
 const g=entity.geometry||{},type=entity.type;
 if(type==='LINE'&&finite(g.start)&&finite(g.end))return {start:g.start,end:g.end};
 if(['CIRCLE','ARC'].includes(type)&&finite(g.center)&&g.radius>0&&(type==='CIRCLE'||[g.startAngle,g.endAngle].every(Number.isFinite)))return {center:g.center,radius:g.radius,...(type==='ARC'?{startAngle:g.startAngle,endAngle:g.endAngle}:{})};
 if(type==='INSERT'&&finite(g.insertionPoint)&&Number.isFinite(g.rotation??0))return {insertionPoint:g.insertionPoint,rotation:g.rotation??0,...(finite(g.scale)?{scale:g.scale}:{})};
 return null;
}
export function appendNativeBlockDefinitionEditor(root,occurrence,session,apply){
 const doc=session.document,revision=doc.revision,name=occurrence.attributes?.blockName??occurrence.geometry?.blockName,block=doc.getBlock?.(name);
 if(!block||String(block.name).startsWith('*'))return;
 const members=block.entities.filter(e=>!e.state?.deleted&&e.definitionId===block.id&&definitionGeometryFields(e));
 if(!members.length)return;
 const detail=el('details'),picker=el('select'),panel=el('div'),status=el('p'),button=el('button','Apply definition edit to all occurrences');
 button.type='button';picker.setAttribute('aria-label','Native block member');status.setAttribute('aria-live','polite');
 append(detail,el('summary','Edit shared BLOCK definition'),el('p','Definition-local native coordinates and angles. Changes apply to every occurrence of '+block.name+', including nested instances. Root occurrence positions and rotations are not changed.'));
 for(const member of members){const o=el('option',member.type+' · '+(member.handle||member.id));o.value=member.id;append(picker,o);}
 let fields={};
 function input(name,value){const label=el('label',name+' '),control=el('input');control.type='number';control.step='any';control.value=String(value);control.setAttribute('aria-label',name);append(label,control);append(panel,label);return control;}
 function show(){const member=members.find(e=>e.id===picker.value);if(!member)return;panel.innerHTML='';fields={};for(const [key,value] of Object.entries(definitionGeometryFields(member))){fields[key]=typeof value==='number'?input('Definition '+key,value):Object.fromEntries(['x','y','z'].map(axis=>[axis,input('Definition '+key+' '+axis.toUpperCase(),value[axis]??0)]));}}
 function read(control){if(control.value.trim()===''||!Number.isFinite(Number(control.value)))throw Error('Enter finite definition coordinates and dimensions');return Number(control.value);}
 picker.onchange=show;show();
 button.onclick=async()=>{try{const member=members.find(e=>e.id===picker.value);if(session.document!==doc||doc.revision!==revision||session.getEntity(occurrence.id)!==occurrence||doc.getBlock(name)!==block||!member||doc.getEntity(member.id)!==member)throw Error('Source changed; reopen definition selection');const values=Object.fromEntries(Object.entries(fields).map(([k,row])=>[k,row.tagName==='INPUT'?read(row):Object.fromEntries(Object.entries(row).map(([axis,control])=>[axis,read(control)]))]));button.disabled=true;const result=await apply(new EditGeometryCommand(member.id,{...values,blockDefinitionId:block.id}));if(result===false)throw Error('Definition edit not applied');status.textContent='Shared definition updated; root occurrence transforms retained.';}catch(error){status.textContent=error.message;}finally{button.disabled=false;}};
 append(detail,picker,panel,button,status);append(root,detail);
}

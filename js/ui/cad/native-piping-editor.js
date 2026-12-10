import {createDefaultRecognitionPolicy} from '../../../formats/dxf/semantic/recognition-policy.js';
import {resolveEngineeringUnitPolicy} from '../../../formats/dxf/semantic/piping-semantic-projector.js';
import {nativePipingGeometry,validateNativeVertexEdit} from '../../../formats/dxf/semantic/native-piping-geometry.js';
import {EditGeometryCommand,GripEditCommand} from '../../../core/commands/cad/index.js';
const el=(t,s)=>{const n=document.createElement(t);if(s!==undefined)n.textContent=s;return n;};
export function appendNativePipingEditor(root,entity,session,apply){
 const native=nativePipingGeometry(entity),doc=session?.document;if(!native||!doc)return;
 const type=String(entity.type).toUpperCase(),recognition=createDefaultRecognitionPolicy().classifyEntity(entity),unit=resolveEngineeringUnitPolicy(doc),factor=unit.isExplicit?unit.mmPerSourceUnit:1,label=unit.isExplicit?'mm':'source units',revision=doc.revision,detail=el('details');detail.append(el('summary','Native piping geometry'));
 detail.append(el('p',(recognition.recognized?recognition.componentType+' · '+recognition.ruleId:'Unclassified native geometry — no automatic piping type')+' · source '+entity.id+' · revision '+revision));
 if(!unit.isExplicit)detail.append(el('p','Drawing units unspecified; coordinates edited in native units, not assumed millimetres.'));
 for(const note of native.notes||[])detail.append(el('small',note));
 const status=el('p');status.setAttribute('aria-live','polite');
 function field(parent,name,v){const w=el('label',name+' '),i=el('input');i.type='number';i.step='any';i.value=Number.isFinite(v)?String(v):'';i.setAttribute('aria-label',name);w.append(i);parent.append(w);return i;}
 const read=i=>{if(i.value.trim()===''||!Number.isFinite(Number(i.value)))throw Error('Enter finite numeric values');return Number(i.value);};
 function points(parent,name,p){return Object.fromEntries(['x','y','z'].map(k=>[k,field(parent,name+' '+k.toUpperCase()+' ('+label+')',p[k]*factor)]));}
 const coords=fields=>Object.fromEntries(Object.entries(fields).map(([k,i])=>[k,read(i)/factor]));
 function button(name,fn){const b=el('button',name);b.type='button';b.onclick=async()=>{try{if(session.document!==doc||doc.revision!==revision||session.getEntity(entity.id)!==entity)throw Error('Source changed; reopen selection');await apply(fn());}catch(e){status.textContent=e.message;}};detail.append(b);}
 if(native.kind==='centreline'){
  detail.append(el('p','Native centreline length: '+(native.length*factor).toFixed(3)+' '+label));
  const picker=el('select'),panel=el('div');picker.setAttribute('aria-label','Native centreline vertex');native.vertices.forEach((_,i)=>{const o=el('option',type==='LINE'?(i?'End':'Start'):'Vertex '+(i+1));o.value=String(i);picker.append(o);});detail.append(picker,panel);
  let fields;function refresh(){panel.replaceChildren();fields=points(panel,'Native vertex',native.vertices[Number(picker.value)]);if(type!=='LINE'&&!entity.geometry.is3D&&!(entity.attributes?.flags&8))fields.z.readOnly=true;}picker.onchange=refresh;refresh();
  button('Apply source vertex',()=>{const i=Number(picker.value),p=validateNativeVertexEdit(entity,i,coords(fields));return type==='LINE'?new EditGeometryCommand(entity.id,{[i?'end':'start']:p}):new GripEditCommand(entity.id,i,p);});
 }else if(native.kind==='occurrence'){
  detail.append(el('p','Block: '+native.blockName+' (edit this occurrence only)'));const fields=points(detail,'Block occurrence position',native.position),angle=field(detail,'Block rotation (deg)',native.rotation);
  button('Apply native block occurrence',()=>new EditGeometryCommand(entity.id,{insertionPoint:coords(fields),rotation:read(angle)}));
 }
 detail.append(status);root.append(detail);
}

import {appendNativeBlockDefinitionEditor} from './native-block-definition-editor.js';
import {nativeConversionRecord} from '../../../formats/dxf/semantic/native-piping-conversion.js';
import {createDefaultRecognitionPolicy} from '../../../formats/dxf/semantic/recognition-policy.js';
import {resolveEngineeringUnitPolicy} from '../../../formats/dxf/semantic/piping-semantic-projector.js';
import {nativePipingGeometry,validateNativeVertexEdit} from '../../../formats/dxf/semantic/native-piping-geometry.js';
import {EditGeometryCommand,GripEditCommand} from '../../../core/commands/cad/index.js';
const append=(parent,...children)=>{for(const c of children)parent.appendChild(c);};
const el=(t,s)=>{const n=document.createElement(t);if(s!==undefined)n.textContent=s;return n;};
export function appendNativePipingEditor(root,entity,session,apply,onConvert){
 const native=nativePipingGeometry(entity),doc=session?.document;if(!native||!doc)return;
 const type=String(entity.type).toUpperCase(),recognition=createDefaultRecognitionPolicy().classifyEntity(entity),unit=resolveEngineeringUnitPolicy(doc),factor=unit.isExplicit?unit.mmPerSourceUnit:1,label=unit.isExplicit?'mm':'source units',revision=doc.revision,detail=el('details');append(detail,el('summary','Native piping geometry'));
 append(detail,el('p',(recognition.recognized?recognition.componentType+' · '+recognition.ruleId:'Unclassified native geometry — no automatic piping type')+' · source '+entity.id+' · revision '+revision));
 if(!unit.isExplicit)append(detail,el('p','Drawing units unspecified; coordinates edited in native units, not assumed millimetres.'));
 for(const note of native.notes||[])append(detail,el('small',note));
 const status=el('p');status.setAttribute('aria-live','polite');
 function field(parent,name,v){const w=el('label',name+' '),i=el('input');i.type='number';i.step='any';i.value=Number.isFinite(v)?String(v):'';i.setAttribute('aria-label',name);append(w,i);append(parent,w);return i;}
 const read=i=>{if(i.value.trim()===''||!Number.isFinite(Number(i.value)))throw Error('Enter finite numeric values');return Number(i.value);};
 function points(parent,name,p){return Object.fromEntries(['x','y','z'].map(k=>[k,field(parent,name+' '+k.toUpperCase()+' ('+label+')',p[k]*factor)]));}
 const coords=fields=>Object.fromEntries(Object.entries(fields).map(([k,i])=>[k,read(i)/factor]));
 function button(name,fn){const b=el('button',name);b.type='button';b.onclick=async()=>{try{if(session.document!==doc||doc.revision!==revision||session.getEntity(entity.id)!==entity)throw Error('Source changed; reopen selection');await apply(fn());}catch(e){status.textContent=e.message;}};append(detail,b);}
 if(native.kind==='centreline'){
  append(detail,el('p','Native centreline length: '+(native.length*factor).toFixed(3)+' '+label));
  const picker=el('select'),panel=el('div');picker.setAttribute('aria-label','Native centreline vertex');native.vertices.forEach((_,i)=>{const o=el('option',type==='LINE'?(i?'End':'Start'):'Vertex '+(i+1));o.value=String(i);append(picker,o);});append(detail,picker,panel);
  let fields;function refresh(){panel.innerHTML='';fields=points(panel,'Native vertex',native.vertices[Number(picker.value)]);if(type!=='LINE'&&!entity.geometry.is3D&&!(entity.attributes?.flags&8))fields.z.readOnly=true;}picker.onchange=refresh;refresh();
  button('Apply source vertex',()=>{const i=Number(picker.value),p=validateNativeVertexEdit(entity,i,coords(fields));return type==='LINE'?new EditGeometryCommand(entity.id,{[i?'end':'start']:p}):new GripEditCommand(entity.id,i,p);});
 }else if(native.kind==='occurrence'){
  append(detail,el('p','Block: '+native.blockName+' (edit this occurrence only)'));const fields=points(detail,'Block occurrence position',native.position),angle=field(detail,'Block rotation (deg)',native.rotation),nativeScale=entity.geometry?.scale,scales=nativeScale&&['x','y','z'].every(k=>Number.isFinite(nativeScale[k]))?Object.fromEntries(['x','y','z'].map(k=>[k,field(detail,'Block occurrence scale '+k.toUpperCase(),nativeScale[k])])):null;
  button('Apply native block occurrence',()=>new EditGeometryCommand(entity.id,{insertionPoint:coords(fields),rotation:read(angle),...(scales?{scale:Object.fromEntries(Object.entries(scales).map(([k,i])=>[k,read(i)]))}:{})}));
  appendNativeBlockDefinitionEditor(detail,entity,session,apply);
 }
 if(onConvert&&(native.kind==='centreline'&&!native.curved||native.kind==='occurrence')){
  const convert=el('details');append(convert,el('summary','Copy to editable piping'),el('p','Source drawing remains unchanged. Enter actual pipe dimensions; this is an independent engineering copy, not a live link.'));
  const size=field(convert,'Nominal size (DN)',null),od=field(convert,'Actual OD (mm)',null),wall=field(convert,'Actual wall (mm)',null),units=unit.isExplicit?null:field(convert,'Millimetres per source unit',null);
  let typeChoice,a,b;if(native.kind==='occurrence'){
   typeChoice=el('select');typeChoice.setAttribute('aria-label','Mapped fitting type');for(const t of ['','VALVE','FLANGE']){const o=el('option',t||'Choose fitting type');o.value=t;append(typeChoice,o);}append(convert,typeChoice);
   const endpoint=label=>Object.fromEntries(['x','y','z'].map(k=>[k,field(convert,label+' '+k.toUpperCase()+' (mm)',null)]));a=endpoint('Inlet face');b=endpoint('Outlet face');
   append(convert,el('p','Block symbol dimensions and pipe connections are not inferred.'));
  }
  const readPoint=fs=>Object.fromEntries(Object.entries(fs).map(([k,i])=>[k,read(i)])),submit=el('button','Create engineering copy');submit.type='button';
  const refresh=el('button','Refresh unchanged engineering copy');refresh.type='button';
  async function convertSource(update){try{if(session.document!==doc||doc.revision!==revision||session.getEntity(entity.id)!==entity)throw Error('Source changed; reopen selection');submit.disabled=true;refresh.disabled=true;const record=nativeConversionRecord(entity,{documentId:doc.id,revision,sourceName:session.sourceName,mmPerUnit:units?read(units):factor,size:read(size),odMm:read(od),wallThicknessMm:read(wall),...(typeChoice?{fittingType:typeChoice.value,ep1:readPoint(a),ep2:readPoint(b)}:{})});await onConvert({...record,...(update?{refresh:true}:{})},()=>session.document===doc&&doc.revision===revision);status.textContent=update?'Engineering copy geometry refreshed; authored properties retained.':'Engineering copy created. Open Piping 2.5D to edit it.';}catch(err){status.textContent=err.message;}finally{submit.disabled=false;refresh.disabled=false;}}
  submit.onclick=()=>convertSource(false);refresh.onclick=()=>convertSource(true);append(convert,submit);append(convert,el('p',native.kind==='centreline'?'Refresh only an unchanged, unconnected copy with the same source topology; engineering properties are retained.':'For INSERT refresh, enter explicitly mapped new world-space faces with unchanged physical dimensions. The native symbol is not a dimensional authority.'),refresh);append(detail,convert);
 }
 append(detail,status);append(root,detail);
}

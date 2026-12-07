import {appendSpecificationEditor} from './engineering-specification-editor.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
const standard=[['size','Pipe size'],['schedule','Schedule'],['pipingClass','Piping class'],['rating','Pressure rating'],['material','Material'],['insulation','Insulation spec'],['insulationThickness','Insulation thickness (mm)'],['isonote','ISONOTE'],['materialDensityKgM3','Material density (kg/m³)'],['fluidDensityKgM3','Contents density (kg/m³)'],['insulationDensityKgM3','Insulation density (kg/m³)'],['dryMassKg','Explicit dry mass (kg)']];
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
function field(label,control){const row=el('label');row.style.display='grid';row.style.gap='3px';row.style.margin='6px 0';row.append(el('span',label),control);return row;}
function option(value,label){const o=el('option',label);o.value=value;return o;}
// One editor per selection; no per-model DOM creation or keystroke mutations.
export function appendEngineeringPropertyEditor(container,component,engine,{onChange=()=>{},isCurrent=()=>true}={}){
  const attrs=component?.attributes||{},routeId=attrs.ROUTE_ID,id=attrs.ENGINEERING_ATTACHMENT_ID,segmentId=attrs.SEGMENT_ID;
  if(!engine?.executePrepared||!routeId||(!id&&!segmentId))return;
  const route=engine.getRoutes().find(r=>r.id===routeId);if(!route)return;
  const entity=id?route.engineering?.find(e=>e.id===id):route.segments.find(e=>e.id===segmentId);
  if(!entity)return;
  const root=el('div');root.className='panel-section';
  const title=el('div','Engineering properties');title.className='panel-section-title';root.append(title);
  const scope=el('select');scope.append(option('component','Selected component'),option('route','Entire pipeline / route'));
  const key=el('select');const customKey=el('input');customKey.placeholder='Custom field name';
  const value=el('input'),type=el('select');type.append(option('text','Text'),option('number','Number'),option('boolean','Boolean'));
  const status=el('div');status.setAttribute('aria-live','polite');
  const apply=el('button','Apply property'),inherit=el('button','Clear local override');apply.type=inherit.type='button';
  const custom=el('div');custom.append(field('Custom field',customKey));
  function getSource(){
    const current=engine.getRoutes().find(r=>r.id===routeId);
    const e=id?current?.engineering?.find(x=>x.id===id):current?.segments.find(x=>x.id===segmentId);
    return {spec:current?.spec||{},local:scope.value==='route'?(current?.specTemplateId?current.specOverrides||{}:current?.spec||{}):{...e?.payload,...e?.properties,custom:{...e?.payload?.custom,...e?.properties?.custom}}};
  }
  function fieldKey(){return key.value==='__custom_field__'?customKey.value.trim():key.value;}
  function populate(){
    const old=key.value,{spec,local}=getSource();
    key.replaceChildren(...standard.map(([k,l])=>option(k,l)),...Object.keys({...spec.custom,...local.custom}).filter(k=>!standard.some(([s])=>s===k)).map(k=>option(k,k)),option('__custom_field__','+ New custom field'));
    if([...key.options].some(o=>o.value===old))key.value=old;
    refresh();
  }
  function refresh(){
    const k=fieldKey(),{spec,local}=getSource(),own=local[k]??local.custom?.[k],inherited=spec[k]??spec.custom?.[k],v=own??inherited??'';
    custom.hidden=key.value!=='__custom_field__';inherit.hidden=scope.value==='route'&&!engine.getRoutes().find(r=>r.id===routeId)?.specTemplateId;
    type.value=['materialDensityKgM3','fluidDensityKgM3','insulationDensityKgM3','dryMassKg','insulationThickness'].includes(k)||typeof v==='number'?'number':typeof v==='boolean'?'boolean':'text';value.value=String(v);
    status.textContent=scope.value==='route'?'Route default':own===undefined?'Inherited from route':'Local value';
  }
  scope.addEventListener('change',populate);key.addEventListener('change',refresh);
  async function submit(clear){
    try{
      const k=fieldKey();if(!k)throw Error('Enter a field name');
      let v=clear?null:value.value;
      if(!clear&&type.value==='number'){if(!value.value.trim()||!Number.isFinite(Number(v)))throw Error('Enter a valid number');v=Number(v);}
      if(!clear&&type.value==='boolean'){if(!/^(true|false)$/i.test(v))throw Error('Enter true or false');v=v.toLowerCase()==='true';}
      const target=scope.value==='route'?{}:id?{id}:{segmentId};
      const result=await engine.executePrepared([createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId,...target,key:k,value:v},{source:'engineering-inspector'})],{isCurrent});
      if(result&&isCurrent()){status.textContent='Saved';onChange();}
    }catch(e){status.textContent=e.message;}
  }
  apply.addEventListener('click',()=>submit(false));inherit.addEventListener('click',()=>submit(true));
  root.append(field('Scope',scope),field('Property',key),custom,field('Value type',type),field('Value',value),apply,inherit,status);
  container.append(root);populate();appendSpecificationEditor(container,engine,routeId,{onChange,isCurrent});
}

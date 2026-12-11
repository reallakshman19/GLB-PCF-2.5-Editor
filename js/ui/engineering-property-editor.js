import {appendDerivedSolidEditor} from './derived-solid-editor.js';
import {appendSupportAssemblyEditor} from './support-assembly-editor.js';
import {applicableProperties,propertySchemaWarning} from '../../core/engineering/property-schema.js';
import {appendSpecificationEditor} from './engineering-specification-editor.js';
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {fittingAnalysisFields} from '../../core/engineering/fitting-analysis-properties.js';
import {PROCESS_NUMERIC_KEYS,PROCESS_LABELS,PRESSURE_BASIS_KEYS,PRESSURE_BASES} from '../../core/engineering/process-properties.js';
const standard=[...PROCESS_LABELS,['size','Pipe size'],['schedule','Schedule'],['pipingClass','Piping class'],['rating','Pressure rating'],['material','Material'],['insulation','Insulation spec'],['insulationThickness','Insulation thickness (mm)'],['isonote','ISONOTE'],['materialDensityKgM3','Material density (kg/m³)'],['fluid','Contents / fluid identity'],['fluidDensityKgM3','Contents density (kg/m³)'],['fluidFillFraction','Contents fill fraction (0–1; blank = full capacity)'],['insulationDensityKgM3','Insulation density (kg/m³)'],['dryMassKg','Explicit dry mass (kg)']];
const valveFields=[['valveProfile','Valve physical body profile'],['faceToFaceMm','Face-to-face (mm)'],['valveBodyOdMm','Body OD (mm)'],['valveBoreMm','Through bore (mm)'],['valveEndOdMm','End OD (mm)'],['valveBodyLengthMm','Body length (mm)'],['valveEndLengthMm','End length (mm)'],['valveSections','Axial body sections (mm)'],['valveSectionClockDeg','Elliptical section clock (degrees)'],['valveTrimSections','Internal circular sleeve sections (mm)']];
const gasketFields=[['gasketOdMm','Gasket OD (mm)'],['gasketBoreMm','Gasket bore (mm)'],['gasketThicknessMm','Installed gasket thickness (mm)']];
const flangeFields=[['flangeOdMm','Flange outside diameter (mm)'],['flangeThicknessMm','Plate thickness (mm)'],['flangeBoreMm','Through bore (mm; omit for blind)'],['flangeHubBaseOdMm','Hub base OD (mm)'],['flangeHubEndOdMm','Hub end OD (mm)'],['flangeHubLengthMm','Hub length (mm)'],['flangeBoltCircleMm','Bolt circle diameter (mm)'],['flangeBoltHoleMm','Bolt hole diameter (mm)'],['flangeBoltCount','Bolt hole count'],['flangeBoltClockDeg','Bolt pattern clock (degrees)']];
const plateFields=[['supportProfile','Support physical profile'],['supportPlateLengthMm','Plate length (mm)'],['supportPlateWidthMm','Plate width (mm)'],['supportPlateThicknessMm','Plate thickness (mm)'],['supportPlateOffsetMm','Plate center elevation offset (mm)'],['supportPlateAzimuthDeg','Plate azimuth (degrees from +X)'],['supportAssemblySections','Assembly parts: center XYZ, dimensions (mm), optional material and density'],['supportPrismVertices','Polygon vertices: local length,width (mm)'],['supportPrismHoles','Polygon through-hole rings: local length,width (mm)'],['supportSolidParts','Solid assembly parts (JSON)'],['supportUnionMaxWork','Solid union work budget'],['supportUnionToleranceUm','Solid union tolerance (µm)']];
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
function field(label,control){const row=el('label');row.style.display='grid';row.style.gap='3px';row.style.margin='6px 0';row.append(el('span',label),control);return row;}
function option(value,label){const o=el('option',label);o.value=value;return o;}
// One editor per selection; no per-model DOM creation or keystroke mutations.
export function appendEngineeringPropertyEditor(container,component,engine,{onChange=()=>{},isCurrent=()=>true,catalogueResolver}={}){
  if(component?.type==='DERIVED-SOLID'){appendDerivedSolidEditor(container,component,engine,{onChange,isCurrent});return;}
  const attrs=component?.attributes||{},routeId=attrs.ROUTE_ID,id=attrs.ENGINEERING_ATTACHMENT_ID,segmentId=attrs.SEGMENT_ID;
  if(!engine?.executePrepared||!routeId||(!id&&!segmentId))return;
  const route=engine.getRoutes().find(r=>r.id===routeId);if(!route)return;
  const entity=id?route.engineering?.find(e=>e.id===id):route.segments.find(e=>e.id===segmentId);
  if(!entity)return;
  const root=el('div');root.className='panel-section';
  const title=el('div','Engineering properties');title.className='panel-section-title';root.append(title);
  const scope=el('select');scope.append(option('component','Selected component'),option('route','Entire pipeline / route'));
  const key=el('select');const customKey=el('input');customKey.placeholder='Custom field name';
  const value=el('input'),sections=el('textarea'),enumValue=el('select'),type=el('select');enumValue.hidden=true;enumValue.setAttribute('aria-label','Declared choices');type.append(option('text','Text'),option('number','Number'),option('boolean','Boolean'));
  const status=el('div');status.setAttribute('aria-live','polite');
  const apply=el('button','Apply property'),inherit=el('button','Clear local override');apply.type=inherit.type='button';
  const custom=el('div');custom.append(field('Custom field',customKey));
  function getSource(){
    const current=engine.getRoutes().find(r=>r.id===routeId);
    const e=id?current?.engineering?.find(x=>x.id===id):current?.segments.find(x=>x.id===segmentId);
    return {spec:current?.spec||{},local:scope.value==='route'?(current?.specTemplateId?current.specOverrides||{}:current?.spec||{}):{...e?.payload,...e?.properties,custom:{...e?.payload?.custom,...e?.properties?.custom}}};
  }
  function definitions(){return applicableProperties(engine.getState().model.propertySchema,scope.value==='route'?'ROUTE':component.type);}
  function fieldKey(){return key.value==='__custom_field__'?customKey.value.trim():key.value;}
  function populate(){
    const old=key.value,{spec,local}=getSource();
    const available=scope.value==='component'?[...standard,...fittingAnalysisFields(component.type).map(([k,,label])=>[k,label]),...(component.type==='SUPPORT'?plateFields:component.type.includes('VALVE')?valveFields:component.type.includes('FLANGE')?flangeFields:component.type==='GASKET'?gasketFields:[])]:standard,declared=definitions(),known=new Set([...available.map(([k])=>k),...declared.map(d=>d.key)]);
    key.replaceChildren(...available.filter(([k])=>scope.value!=='route'||k!=='dryMassKg').map(([k,l])=>option(k,l)),...declared.filter(d=>!available.some(([s])=>s===d.key)).map(d=>option(d.key,d.label+(d.unit?' ('+d.unit+')':''))),...Object.keys({...spec.custom,...local.custom}).filter(k=>!known.has(k)).map(k=>option(k,k)),option('__custom_field__','+ New custom field'));
    if([...key.options].some(o=>o.value===old))key.value=old;
    refresh();
  }
  function refresh(){
    const k=fieldKey(),{spec,local}=getSource(),own=local[k]??local.custom?.[k],inherited=spec[k]??spec.custom?.[k],v=own??inherited??'';
    custom.hidden=key.value!=='__custom_field__';inherit.hidden=scope.value==='route'&&!engine.getRoutes().find(r=>r.id===routeId)?.specTemplateId;
    const def=definitions().find(d=>d.key===k)||(PRESSURE_BASIS_KEYS.includes(k)?{type:'enum',choices:PRESSURE_BASES}:k==='valveProfile'?{type:'enum',choices:['AXISYMMETRIC','SECTIONED','ELLIPTICAL_SECTIONED']}:k==='supportProfile'?{type:'enum',choices:['RECTANGULAR_PLATE','BOX_ASSEMBLY','POLYGON_PRISM','SOLID_ASSEMBLY']}:null),warning=propertySchemaWarning(def,v);enumValue.hidden=def?.type!=='enum';const sectionField=['valveSections','valveTrimSections','supportAssemblySections','supportPrismVertices','supportPrismHoles','supportSolidParts'].includes(k);value.hidden=!enumValue.hidden||sectionField;sections.hidden=!sectionField;sections.value=sectionField?String(v):'';sections.rows=6;const profile=local.valveProfile??spec.valveProfile;sections.placeholder=k==='supportSolidParts'?'JSON array: id, kind (PRISM or MESH), originMm, normal, direction (XYZ), material, densityKgM3 (null unknown); PRISM: outline, optional holes, depthMm, offsetMm; MESH: positionsMm and triangle indices; assembly-local frames':k==='supportPrismHoles'?'local length,width (mm); separate vertices by semicolon or newline, separate hole rings with |':k==='supportPrismVertices'?'local length,width (mm); one vertex per row; simple outer boundary; holes separately authored; set plate thickness and center offset':k==='supportAssemblySections'?'center length, center width, center normal, length, width, thickness (mm), optional material, density (kg/m³); one part per row':k==='valveSections'&&profile==='ELLIPTICAL_SECTIONED'?'station, OD-U, OD-V, ID-U, ID-V (mm); one row per station':'station, outside diameter, inside diameter (mm); one row per station';sections.setAttribute('aria-label',k==='supportSolidParts'?'Solid assembly parts JSON':k==='supportPrismHoles'?'Support polygon through-hole rings':k==='supportPrismVertices'?'Support polygon vertices':k==='supportAssemblySections'?'Support assembly part rows':'Valve axial section rows');
    enumValue.replaceChildren(...(def?.type==='enum'?['',...def.choices,...(v!==''&&!def.choices.includes(String(v))?[String(v)]:[])].map(x=>option(x,x||'Choose value')):[]));enumValue.value=String(v);type.value=def?(def.type==='enum'?'text':def.type):[...PROCESS_NUMERIC_KEYS,'padThicknessMm','reducerAngleDeg','materialDensityKgM3','fluidDensityKgM3','fluidFillFraction','insulationDensityKgM3','dryMassKg','insulationThickness'].includes(k)||k.startsWith('supportPlate')||k.startsWith('supportUnion')||flangeFields.some(([key])=>key===k)||valveFields.some(([key])=>key===k&&(k.endsWith('Mm')||k.endsWith('Deg')))||typeof v==='number'?'number':typeof v==='boolean'?'boolean':'text';value.value=String(v);
    type.disabled=!!def;status.textContent=(scope.value==='route'?'Route default':own===undefined?'Inherited from route':'Local value')+(warning?' · '+warning:'');
  }
  scope.addEventListener('change',populate);key.addEventListener('change',refresh);
  async function submit(clear){
    try{
      const k=fieldKey();if(!k)throw Error('Enter a field name');
      let v=clear?null:['valveSections','valveTrimSections','supportAssemblySections','supportPrismVertices','supportPrismHoles','supportSolidParts'].includes(k)?sections.value:enumValue.hidden?value.value:enumValue.value;
      if(!clear&&type.value==='number'){if(!value.value.trim()||!Number.isFinite(Number(v)))throw Error('Enter a valid number');v=Number(v);}
      if(!clear&&type.value==='boolean'){if(!/^(true|false)$/i.test(v))throw Error('Enter true or false');v=v.toLowerCase()==='true';}
      const target=scope.value==='route'?{}:id?{id}:{segmentId};
      const result=await engine.executePrepared([createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId,...target,key:k,value:v},{source:'engineering-inspector'})],{isCurrent});
      if(result&&isCurrent()){status.textContent='Saved';onChange();}
    }catch(e){status.textContent=e.message;}
  }
  apply.addEventListener('click',()=>submit(false));inherit.addEventListener('click',()=>submit(true));
  root.append(field('Scope',scope),field('Property',key),custom,field('Value type',type),field('Value',value),sections,enumValue,apply,inherit,status);
  container.append(root);populate();appendSupportAssemblyEditor(container,component,engine,{onChange,isCurrent});appendSpecificationEditor(container,engine,routeId,{onChange,isCurrent,catalogueResolver});
}

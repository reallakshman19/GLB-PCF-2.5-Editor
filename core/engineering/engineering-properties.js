import {PHYSICAL_DIMENSION_FIELDS} from './physical-dimensions.js';
import {FITTING_ANALYSIS_ATTRIBUTES} from './fitting-analysis-properties.js';
import {PROCESS_ATTRIBUTES,PROCESS_FIELDS,PRESSURE_BASIS_KEYS,PRESSURE_BASES} from './process-properties.js';
const physical=new Set([...PHYSICAL_DIMENSION_FIELDS,'odMm','valveProfile','valveSections','valveTrimSections','valveSectionClockDeg','flangeBoltClockDeg','supportProfile','supportAssemblySections','supportPrismVertices','supportPrismHoles','supportSolidParts','supportPlateOffsetMm','supportPlateAzimuthDeg']);
// Shared engineering attributes; class is not the same as pressure rating.
export const MATERIAL_TRACE_FIELDS=Object.freeze(['materialSpecification','materialSpecificationEdition','materialGrade','materialProductForm','materialCondition','materialSource','materialLocator','materialAuthority']);
const fields={...PROCESS_ATTRIBUTES,...FITTING_ANALYSIS_ATTRIBUTES,materialSpecification:'MATERIAL-SPECIFICATION',materialSpecificationEdition:'MATERIAL-SPECIFICATION-EDITION',materialGrade:'MATERIAL-GRADE',materialProductForm:'MATERIAL-PRODUCT-FORM',materialCondition:'MATERIAL-CONDITION',materialSource:'MATERIAL-SOURCE',materialLocator:'MATERIAL-LOCATOR',materialAuthority:'MATERIAL-AUTHORITY',size:'SIZE',schedule:'SCHEDULE',pipingClass:'PIPING-CLASS',material:'MATERIAL',
  insulation:'INSULATION-SPEC',insulationThickness:'INSULATION-THICKNESS',rating:'RATING',isonote:'ISONOTE',materialDensityKgM3:'MATERIAL-DENSITY-KG-M3',fluid:'FLUID',fluidDensityKgM3:'FLUID-DENSITY-KG-M3',fluidFillFraction:'FLUID-FILL-FRACTION',insulationDensityKgM3:'INSULATION-DENSITY-KG-M3',dryMassKg:'DRY-MASS-KG'};
// Catalogue custom fields describe a single definition. They are not line-wide
// metadata that can be inherited by a different pipe or a fitting.
const catalogueKey=k=>k.startsWith('CATALOGUE-')||k==='catalogueWeightKgPerM';
export function occurrenceCustom(spec={},overrides={},inheritCatalogue=true){
 const prior={...spec.custom},local=overrides.custom||{},hasLocal=Object.hasOwn(local,'CATALOGUE-RECORD-ID'),changed=['size','schedule','odMm','wallThicknessMm'].some(k=>Object.hasOwn(overrides,k)&&overrides[k]!==spec[k]);
 if(!inheritCatalogue||hasLocal||changed)for(const k of Object.keys(prior))if(catalogueKey(k))delete prior[k];
 const merged={...prior,...local};
 if(merged['CATALOGUE-IDENTITY']){let valid=false;try{const identity=JSON.parse(merged['CATALOGUE-IDENTITY']),effective={...spec,...overrides};valid=['size','schedule','odMm','wallThicknessMm'].every(k=>Object.hasOwn(identity,k)&&identity[k]===effective[k]);}catch{}if(!valid){const id=merged['CATALOGUE-RECORD-ID'];for(const k of Object.keys(merged))if(catalogueKey(k))delete merged[k];if(id)merged['ENGINEERING-ORIGINAL-CATALOGUE-ID']=id;}}
 return merged;
}
export function engineeringAttributes(spec={},overrides={},options={}){
  const values={...spec,...overrides},out={};
  if(!Object.hasOwn(overrides,'dryMassKg'))delete values.dryMassKg;
  // Densities are material/medium-specific, not generic defaults.
  for(const [identity,density] of [['material','materialDensityKgM3'],['insulation','insulationDensityKgM3'],['fluid','fluidDensityKgM3']])if(Object.hasOwn(overrides,identity)&&overrides[identity]!==spec[identity]&&!Object.hasOwn(overrides,density))delete values[density];
  const materialChanged=['material','materialSpecification','materialSpecificationEdition','materialGrade','materialProductForm','materialCondition'].some(k=>Object.hasOwn(overrides,k)&&overrides[k]!==spec[k]);
  if(materialChanged){if(!Object.hasOwn(overrides,'materialDensityKgM3'))delete values.materialDensityKgM3;for(const k of ['materialSource','materialLocator','materialAuthority'])if(!Object.hasOwn(overrides,k))delete values[k];if(Object.hasOwn(overrides,'material')&&overrides.material!==spec.material)for(const k of MATERIAL_TRACE_FIELDS)if(!Object.hasOwn(overrides,k))delete values[k];}
  for(const [key,attribute] of Object.entries(fields))if(values[key]!==undefined&&values[key]!=='')out[attribute]=values[key];
  for(const [key,value] of Object.entries(occurrenceCustom(spec,overrides,options.inheritCatalogue!==false)))if(!['SOURCE','ROUTE_ID','SEGMENT_ID','ENGINEERING_ATTACHMENT_ID','TYPE','SUPPORT-KIND','SUPPORT-NAME','PIPELINE-REFERENCE','__proto__','constructor','prototype'].includes(key)&&!Object.values(fields).includes(key))Object.defineProperty(out,key,{value,enumerable:true,writable:true,configurable:true});
  return out;
}
// Clearing a pressure override clears its associated local basis as well.
// A route's explicitly inherited pressure/basis pair then becomes effective.
export const pressureBasisFor=key=>({pressure1KPa:'pressure1Basis',hydroPressureKPa:'hydroPressureBasis'}[key]);
export function setEngineeringProperty(target,key,value){
  if(typeof key!=='string'||!key.trim()||['__proto__','constructor','prototype'].includes(key))throw Error('Invalid engineering field');
  if(value!==null&&!['string','number','boolean'].includes(typeof value))throw Error('Engineering field must be text, number or boolean');
  if(typeof value==='number'&&!Number.isFinite(value))throw Error('Invalid numeric field');
  if(PRESSURE_BASIS_KEYS.includes(key)&&value!==null&&!PRESSURE_BASES.includes(value))throw Error('Choose GAUGE or ABSOLUTE pressure basis');
  if(['padThicknessMm','reducerAngleDeg'].includes(key)&&value!==null&&(typeof value!=='number'||value<0||key==='reducerAngleDeg'&&value>=90))throw Error('Invalid fitting analysis dimension');
  if(value===null&&pressureBasisFor(key)){delete target[pressureBasisFor(key)];if(target.custom){target.custom={...target.custom};delete target.custom[pressureBasisFor(key)];}}
  if(Object.hasOwn(fields,key)||physical.has(key)){if(value===null)delete target[key];else target[key]=value;if(physical.has(key)&&target.custom&&Object.hasOwn(target.custom,key)){target.custom={...target.custom};delete target.custom[key];}}
  else{target.custom={...target.custom};if(value===null)delete target.custom[key];else Object.defineProperty(target.custom,key,{value,enumerable:true,writable:true,configurable:true});}
}

// Shared inverse registry for imported engineering values.
const inverseAttributes=new Map(Object.entries(fields).map(([k,v])=>[v,k])),processAliases=new Map(PROCESS_FIELDS.filter(f=>f[4]).map(([key,attr,,,alias])=>[alias,{key,attr}]));
export function engineeringPropertiesFromAttributes(attributes={}){const values={},custom=[];for(const [k,v] of Object.entries(attributes)){const alias=processAliases.get(k),canonicalPresent=alias&&Object.hasOwn(attributes,alias.attr),field=alias&&!canonicalPresent?alias.key:inverseAttributes.get(k);if(field)values[field]=v;else if(!['__proto__','constructor','prototype'].includes(k)&&!canonicalPresent)custom.push([k,v]);}return {values,custom:Object.fromEntries(custom)};}

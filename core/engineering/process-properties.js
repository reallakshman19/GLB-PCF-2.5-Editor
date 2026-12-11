// Explicit engineering process values. Operating pressure is not class rating.
export const PROCESS_FIELDS=Object.freeze([
 ['installationTemperatureC','INSTALLATION-TEMPERATURE','Installation temperature (°C)','temperature'],
 ['temperature1C','TEMPERATURE-1','Operating temperature T1 (°C)','temperature','LFEA-T1-C'],
 ['temperature2C','TEMPERATURE-2','Operating temperature T2 (°C)','temperature','LFEA-T2-C'],
 ['temperature3C','TEMPERATURE-3','Operating temperature T3 (°C)','temperature','LFEA-T3-C'],
 ['pressure1KPa','PRESSURE-1','Operating pressure P1 (kPa)','pressure','LFEA-P1-KPA'],
 ['hydroPressureKPa','HYDRO-PRESSURE','Hydrotest pressure (kPa)','pressure'],
 ['corrosionAllowanceMm','CORROSION-ALLOWANCE','Corrosion allowance (mm)','corrosion','LFEA-CORROSION-MM']
]);
export const PROCESS_NUMERIC_KEYS=Object.freeze(PROCESS_FIELDS.map(f=>f[0]));
export const PRESSURE_BASIS_KEYS=Object.freeze(['pressure1Basis','hydroPressureBasis']);
export const PROCESS_KEYS=Object.freeze([...PROCESS_NUMERIC_KEYS,...PRESSURE_BASIS_KEYS]);
export const PRESSURE_BASES=Object.freeze(['GAUGE','ABSOLUTE']);
export const PROCESS_ATTRIBUTES=Object.freeze({...Object.fromEntries(PROCESS_FIELDS.map(([key,attr])=>[key,attr])),pressure1Basis:'PRESSURE-1-BASIS',hydroPressureBasis:'HYDRO-PRESSURE-BASIS'});
export const PROCESS_LABELS=Object.freeze([...PROCESS_FIELDS.map(([key,,label])=>[key,label]),['pressure1Basis','Operating pressure basis'],['hydroPressureBasis','Hydrotest pressure basis']]);
export const PROCESS_LEGACY_ALIASES=Object.freeze({'TEMPERATURE-1':['T1','TEMPERATURE','DESIGN-TEMPERATURE','OPERATING-TEMPERATURE'],'TEMPERATURE-2':['T2'],'TEMPERATURE-3':['T3'],'PRESSURE-1':['P1','PRESSURE','DESIGN-PRESSURE','OPERATING-PRESSURE']});
const canonicalUnit={temperature:'C',pressure:'KPA',corrosion:'MM'};
const normalized=u=>String(u??'').toUpperCase().replace(/[°\s]/g,'');
export function parseProcessValue(value,kind,declaredUnit){
 if(value===null||value===undefined||String(value).trim()==='')return null;
 const text=String(value).trim(),match=text.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(.*)$/);
 if(!match)return null;
 const n=Number(match[1]),u=normalized(match[2]||declaredUnit||canonicalUnit[kind]);if(!Number.isFinite(n))return null;
 let v,basis;
 if(kind==='temperature'){
  if(['C','DEGC','CELSIUS'].includes(u))v=n;else if(['F','DEGF','FAHRENHEIT'].includes(u))v=(n-32)*5/9;else if(['K','KELVIN'].includes(u))v=n-273.15;
 }else if(kind==='pressure'){
  const f={PA:.001,KPA:1,MPA:1000,BAR:100,BARG:100,BARA:100,PSI:6.894757293168,PSIG:6.894757293168,PSIA:6.894757293168,KPAG:1,KPAA:1};
  if(Object.hasOwn(f,u)){v=n*f[u];if(['BARG','PSIG','KPAG'].includes(u))basis='GAUGE';if(['BARA','PSIA','KPAA'].includes(u))basis='ABSOLUTE';}
 }else if(kind==='corrosion'){const f={MM:1,CM:10,M:1000,IN:25.4,INCH:25.4};if(Object.hasOwn(f,u)&&n>=0)v=n*f[u];}
 return Number.isFinite(v)?{value:v,...(basis?{basis}:{})}:null;
}
// Unit-bearing aliases are explicit in the incoming LFEA contract. Retain
// contradictory or unreadable source data outside active engineering values.
export function normalizeProcessAttributes(attributes={},units={}){
 const out={...attributes},unresolved=[],warnings=[];
 for(const [key,attr,,kind,alias] of PROCESS_FIELDS){
  const names=[attr,...(alias?[alias]:[]),...(PROCESS_LEGACY_ALIASES[attr]||[])],source=names.find(k=>Object.hasOwn(attributes,k));if(!source)continue;
  const raw=attributes[source],declared=source===alias?canonicalUnit[kind]:kind==='corrosion'?'MM':units[kind]??canonicalUnit[kind];
  const parsed=parseProcessValue(raw,kind,declared);
  for(const k of names)delete out[k];
  if(!parsed){
   // Explicit clearing or an invalid canonical value must not select a
   // conflicting historical alias, but every supplied alternate remains traceable.
   if(raw!==null&&raw!==undefined&&String(raw).trim()!==''){unresolved.push({field:attr,source,raw,unit:declared});warnings.push('Unresolved process value '+attr);}
   for(const otherKey of names.filter(k=>k!==source&&Object.hasOwn(attributes,k))){unresolved.push({field:attr,source:otherKey,raw:attributes[otherKey],unit:otherKey===alias?canonicalUnit[kind]:declared});warnings.push('Inactive process alias '+otherKey);}
   if(kind==='pressure'&&Object.hasOwn(out,attr+'-BASIS')){unresolved.push({field:attr,source:attr+'-BASIS',raw:out[attr+'-BASIS'],reason:'No active pressure magnitude'});delete out[attr+'-BASIS'];}
   continue;
  }
  out[attr]=parsed.value;
  if(parsed.basis){const basisKey=attr+'-BASIS';if(out[basisKey]&&out[basisKey]!==parsed.basis){unresolved.push({field:attr,source:basisKey,raw:out[basisKey],reason:'Conflicts with explicit pressure unit'});warnings.push('Conflicting pressure basis '+attr);}out[basisKey]=parsed.basis;}
  for(const otherKey of names.filter(k=>k!==source&&Object.hasOwn(attributes,k))){const unit=otherKey===alias?canonicalUnit[kind]:kind==='corrosion'?'MM':units[kind]??canonicalUnit[kind],other=parseProcessValue(attributes[otherKey],kind,unit);if(!other||Math.abs(other.value-parsed.value)>1e-8||other.basis&&parsed.basis&&other.basis!==parsed.basis){unresolved.push({field:attr,source:otherKey,raw:attributes[otherKey],unit});warnings.push('Conflicting process alias '+otherKey);}}
 }
 return {attributes:out,unresolved,warnings};
}

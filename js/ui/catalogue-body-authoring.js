import {authorCatalogueBody,VALVE_BODY_FIELDS,SUPPORT_BODY_FIELDS} from '../../core/engineering/catalogue-body-authoring.js';
import {authorMissingFlangeDimensions,FLANGE_MISSING_FIELDS} from '../../core/engineering/catalogue-flange-dimensions.js';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const option=(value,text)=>{const n=el('option',text);n.value=value;return n;};
const axis=v=>{if(!v)return undefined;return {x:0,y:0,z:0,[v[0].toLowerCase()]:v[1]==='+'?1:-1};};
const flangeLabels={flangeBoreMm:'Bore',flangeBoltHoleMm:'Bolt hole diameter',flangeHubBaseOdMm:'Hub base outside diameter',flangeHubEndOdMm:'Hub end outside diameter',flangeHubLengthMm:'Hub axial length'};
export function appendCatalogueBodyAuthoring(host,row,onChange=()=>{}){
 if(!['VALVE','SUPPORT','FLANGE'].includes(row.component))return x=>x;
 const section=el('details'),note=el('p'),fields=new Map();section.append(el('summary','Supplement missing physical geometry (designer authored)'));
 const num=(key,label)=>{if(row[key]!==null&&row[key]!==undefined&&row[key]!=='')return;const w=el('label',label+' (mm) '),n=el('input');n.type='number';n.step='any';n.setAttribute('aria-label','Authored '+label+' mm');w.append(n);section.append(w);fields.set(key,n);};
 let profile=null,normal=null,direction=null;
 if(row.component==='FLANGE'){for(const k of FLANGE_MISSING_FIELDS)if(row.subtype!=='BLIND'||k==='flangeBoltHoleMm')num(k,flangeLabels[k]);}
 else{
  const key=row.component==='VALVE'?'valveProfile':'supportProfile',value=row.component==='VALVE'?'AXISYMMETRIC':'RECTANGULAR_PLATE';
  if(!row[key]){profile=el('select');profile.setAttribute('aria-label','Authored physical profile');profile.append(option('','Keep existing schematic'),option(value,row.component==='VALVE'?'Explicit axisymmetric through-bore body':'Explicit rectangular support plate'));section.append(profile);}
  for(const [k,v] of Object.entries(row.component==='VALVE'?VALVE_BODY_FIELDS:SUPPORT_BODY_FIELDS))num(k,v);
  if(row.component==='SUPPORT'&&!row.supportPlateNormal&&!row.supportPlateLengthDirection){const axisSelect=label=>{const n=el('select');n.setAttribute('aria-label',label);n.append(option('',label),...['X+','X-','Y+','Y-','Z+','Z-'].map(v=>option(v,v)));section.append(n);return n;};normal=axisSelect('Support plate normal');direction=axisSelect('Support plate length direction');}
 }
 const basis='Blank fields retain unresolved source data. Authored values are not manufacturer dimensions; valve bonnet, trim and actuator are not inferred.';
 note.setAttribute('role','status');note.textContent=basis;section.append(note);if(fields.size||profile||normal)host.append(section);
 function apply(chosen){
  const values={};for(const [k,n] of fields)if(n.value.trim())values[k]=n.valueAsNumber;
  if(profile?.value)values[row.component==='VALVE'?'valveProfile':'supportProfile']=profile.value;
  if(normal?.value)values.supportPlateNormal=axis(normal.value);if(direction?.value)values.supportPlateLengthDirection=axis(direction.value);
  const result=row.component==='FLANGE'?authorMissingFlangeDimensions(chosen,values):authorCatalogueBody(chosen,values);note.textContent=[basis,...result.warnings].join(' ');return result.row;
 }
 section.addEventListener('input',()=>{apply(row);onChange();});section.addEventListener('change',()=>{apply(row);onChange();});return apply;
}

import {engineeringPropertiesFromAttributes,engineeringAttributes,setEngineeringProperty,MATERIAL_TRACE_FIELDS} from './engineering-properties.js';
import {transformLegacyFitting,fittingRefs} from './legacy-fitting-ports.js';
import {rotationTransform} from './network-rigid-transform.js';
import {FITTING_ANALYSIS_KEYS} from './fitting-analysis-properties.js';
import {PROCESS_KEYS} from './process-properties.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const allowed=new Set([...PROCESS_KEYS,...FITTING_ANALYSIS_KEYS,'pipingClass','material','insulation','isonote','fluid','fluidDensityKgM3','fluidFillFraction','insulationThickness','insulationDensityKgM3','dryMassKg']);
export function editInlineComponent(component,edit){
 if(!component)throw Error('Component no longer exists');
 if(edit.operation==='properties'){
  const {values,custom}=engineeringPropertiesFromAttributes(component.attributes),next={...values,custom};
  for(const [k,v] of Object.entries(edit.values||{})){
   if(!allowed.has(k))throw Error('Unsupported inline property '+k);
   if(k==='material'&&v!==values.material){delete next.materialDensityKgM3;for(const f of MATERIAL_TRACE_FIELDS)delete next[f];}
   if(k==='insulation'&&v!==values.insulation)delete next.insulationDensityKgM3;
   if(k==='fluid'&&v!==values.fluid)delete next.fluidDensityKgM3;
   setEngineeringProperty(next,k,v);
  }
  const attributes={...component.attributes};
  for(const k of Object.keys(engineeringAttributes({},values)))delete attributes[k];
  for(const k of Object.keys(custom))delete attributes[k];
  // Structural metadata, such as host identity, remains untouched.
  return {...component,attributes:{...attributes,...custom,...engineeringAttributes({},next)}};
 }
 if(component.fixed||component.locked)throw Error('Protected component; original geometry retained');
 if(fittingRefs(component).length)throw Error('Use existing connected network edit for a bound component');
 if(edit.operation==='translate'){
  const d=edit.delta;if(!finite(d))throw Error('Enter finite XYZ displacement');
  return transformLegacyFitting(component,p=>finite(p)?{...p,x:p.x+d.x,y:p.y+d.y,z:p.z+d.z}:p);
 }
 if(edit.operation==='rotate'){
  const {point,vector}=rotationTransform(edit.pivot,edit.axis,edit.angle);
  return transformLegacyFitting(component,point,vector);
 }
 throw Error('Unknown inline edit operation');
}

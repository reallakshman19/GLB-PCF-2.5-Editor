import {setEngineeringProperty,MATERIAL_TRACE_FIELDS} from './engineering-properties.js';
import {PROCESS_KEYS} from './process-properties.js';
import {normalizeCatalogueRules} from './catalogue-class-rules.js';
import {applyConnectedClassCatalogue} from './connected-class-catalogue.js';
const own=(o,k)=>Object.hasOwn(o||{},k);
const fields=[...PROCESS_KEYS,...MATERIAL_TRACE_FIELDS,'size','schedule','odMm','wallThicknessMm','pipingClass','rating','material','insulation','insulationThickness','isonote','materialDensityKgM3','fluid','fluidDensityKgM3','fluidFillFraction','insulationDensityKgM3'];
export function specificationValues(source={}){
 const out={};
 if(own(source,'catalogueRules'))out.catalogueRules=normalizeCatalogueRules(source.catalogueRules);
 for(const k of fields)if(own(source,k)&&source[k]!==undefined&&source[k]!==null&&source[k]!=='')setEngineeringProperty(out,k,source[k]);
 for(const [k,v] of Object.entries(source.custom||{}))if(v!==null&&v!==undefined)setEngineeringProperty(out,k,v);
 return out;
}
export function effectiveSpecification(base={},local={}){
 const result={...base,...local,custom:{...base.custom,...local.custom}};
 if(['size','schedule'].some(k=>own(local,k)&&local[k]!==base[k]))for(const k of ['odMm','wallThicknessMm'])if(!own(local,k)&&!own(local.custom,k)){result[k]=null;delete result.custom[k];}
 for(const [identity,density] of [['material','materialDensityKgM3'],['insulation','insulationDensityKgM3'],['fluid','fluidDensityKgM3']])if(own(local,identity)&&local[identity]!==base[identity]&&!own(local,density))delete result[density];if(own(local,'material')&&local.material!==base.material)for(const k of MATERIAL_TRACE_FIELDS)if(!own(local,k))delete result[k];return result;
}
export function assignSpecification(route,template,{retain=true}={}){
 const next={...route};
 const local=retain?{...(route.specOverrides||route.spec||{}),custom:{...(route.specOverrides||route.spec||{}).custom}}:{};
 delete local.catalogueRules; // Rules belong to the selected class, not a stale override.
 // Pipeline identity is never a class default; preserve it even when replacing overrides.
 for(const k of ['pipeline','pipelineRef'])if(own(route.spec,k))local[k]=route.spec[k];
 // Replacing a piping class may change materials and dimensions, not the
 // already declared operating or hydrotest load case of this line.
 for(const k of PROCESS_KEYS)if(own(route.spec,k))local[k]=route.spec[k];
 // A multi-size class defines rules, not a single line NPS. Preserve the
 // authored line size when the template does not explicitly define one.
 if(!own(template.values,'size')&&own(route.spec,'size'))local.size=route.spec.size;
 next.specTemplateId=template.id;next.specTemplateRevision=template.revision;
 next.specBase=template.values;next.specOverrides=local;
 next.spec=effectiveSpecification(next.specBase,local);return next;
}
export function setRouteSpecificationProperty(route,key,value){
 if(['size','schedule'].includes(key)&&route.spec?.[key]!==value){
  const target=route.specTemplateId?(route.specOverrides||={}):(route.spec||={});
  for(const k of ['odMm','wallThicknessMm']){setEngineeringProperty(target,k,null);target[k]=null;}
 }
 if(!route.specTemplateId){const spec=route.spec||={};if(key==='material'&&spec.material!==value){delete spec.materialDensityKgM3;for(const k of MATERIAL_TRACE_FIELDS)delete spec[k];}if(key==='insulation'&&spec.insulation!==value)delete spec.insulationDensityKgM3;if(key==='fluid'&&spec.fluid!==value)delete spec.fluidDensityKgM3;setEngineeringProperty(spec,key,value);return;}
 route.specOverrides||={};if(key==='material'&&route.spec.material!==value){delete route.specOverrides.materialDensityKgM3;for(const k of MATERIAL_TRACE_FIELDS)route.specOverrides[k]=null;}if(key==='insulation'&&route.spec.insulation!==value)delete route.specOverrides.insulationDensityKgM3;if(key==='fluid'&&route.spec.fluid!==value)delete route.specOverrides.fluidDensityKgM3;setEngineeringProperty(route.specOverrides,key,value);
 route.spec=effectiveSpecification(route.specBase,route.specOverrides);
}
export function prepareSpecificationTransaction(capture){
 const {command,originals,specifications,connections}=capture,assigned=capture.assignedRouteIds?originals.filter(r=>capture.assignedRouteIds.includes(r.id)):originals;
 const id=String(command.specId||'').trim();
 if(!id)throw Error('Enter a specification name');
 const prior=specifications.find(s=>s.id===id);
 let routes=[],next=specifications,warnings=[],components=[];
 if(command.type==='saveSpecification'){
  const template={id,revision:(prior?.revision||0)+1,values:specificationValues(command.values)};
  next=[...specifications.filter(s=>s.id!==id),template];
  routes=assigned.map(r=>assignSpecification(r,template,{retain:true}));
 }else if(command.type==='assignSpecification'){
  if(!prior)throw Error('Specification no longer exists');
  routes=assigned.map(r=>assignSpecification(r,prior,{retain:command.retain!==false}));
 }else if(command.type==='detachSpecification'){
  routes=assigned.map(r=>{const next={...r};for(const key of ['specTemplateId','specTemplateRevision','specBase','specOverrides'])delete next[key];return next;});
 }else throw Error('Unknown specification operation');
 if(Array.isArray(command.catalogueEdits)&&['saveSpecification','assignSpecification'].includes(command.type)){
  const rows=command.catalogueEdits;warnings.push(...(command.catalogueWarnings||[]));
  const changed=applyConnectedClassCatalogue(capture,routes,rows);routes=changed.routes;components=changed.components;warnings.push(...changed.warnings);
 }
 return {kind:'network',routes,components,connections,specifications:next,warnings};
}

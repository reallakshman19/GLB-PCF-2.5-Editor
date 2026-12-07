import {setEngineeringProperty} from './engineering-properties.js';
const own=(o,k)=>Object.hasOwn(o||{},k);
const fields=['size','schedule','pipingClass','rating','material','insulation','insulationThickness','isonote','materialDensityKgM3','fluidDensityKgM3','insulationDensityKgM3'];
export function specificationValues(source={}){
 const out={};
 for(const k of fields)if(own(source,k)&&source[k]!==undefined&&source[k]!==null&&source[k]!=='')setEngineeringProperty(out,k,source[k]);
 for(const [k,v] of Object.entries(source.custom||{}))if(v!==null&&v!==undefined)setEngineeringProperty(out,k,v);
 return out;
}
export function effectiveSpecification(base={},local={}){
 return {...base,...local,custom:{...base.custom,...local.custom}};
}
export function assignSpecification(route,template,{retain=true}={}){
 const next={...route};
 const local=retain?{...(route.specOverrides||route.spec||{}),custom:{...(route.specOverrides||route.spec||{}).custom}}:{};
 // Pipeline identity is never a class default; preserve it even when replacing overrides.
 for(const k of ['pipeline','pipelineRef'])if(own(route.spec,k))local[k]=route.spec[k];
 next.specTemplateId=template.id;next.specTemplateRevision=template.revision;
 next.specBase=template.values;next.specOverrides=local;
 next.spec=effectiveSpecification(next.specBase,local);return next;
}
export function setRouteSpecificationProperty(route,key,value){
 if(!route.specTemplateId){setEngineeringProperty(route.spec||={},key,value);return;}
 route.specOverrides||={};setEngineeringProperty(route.specOverrides,key,value);
 route.spec=effectiveSpecification(route.specBase,route.specOverrides);
}
export function prepareSpecificationTransaction(capture){
 const {command,originals,specifications,connections}=capture;
 const id=String(command.specId||'').trim();
 if(!id)throw Error('Enter a specification name');
 const prior=specifications.find(s=>s.id===id);
 let routes=[],next=specifications;
 if(command.type==='saveSpecification'){
  const template={id,revision:(prior?.revision||0)+1,values:specificationValues(command.values)};
  next=[...specifications.filter(s=>s.id!==id),template];
  routes=originals.map(r=>assignSpecification(r,template,{retain:true}));
 }else if(command.type==='assignSpecification'){
  if(!prior)throw Error('Specification no longer exists');
  routes=originals.map(r=>assignSpecification(r,prior,{retain:command.retain!==false}));
 }else if(command.type==='detachSpecification'){
  routes=originals.map(r=>{const next={...r};for(const key of ['specTemplateId','specTemplateRevision','specBase','specOverrides'])delete next[key];return next;});
 }else throw Error('Unknown specification operation');
 return {kind:'network',routes,components:[],connections,specifications:next,warnings:[]};
}

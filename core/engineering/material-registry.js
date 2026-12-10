// Project-owned, explicitly authored material records. No catalog guesses
// and no automatic mutation of previously assigned component properties.
import {setRouteSpecificationProperty} from './specification-registry.js';
export function normalizeMaterialRegistry(rows){
 if(!Array.isArray(rows))throw Error('Expected material records');
 const used=new Set();return rows.map(row=>{
  const id=String(row.id??'').trim(),density=row.densityKgM3===null||row.densityKgM3===undefined||row.densityKgM3===''?null:Number(row.densityKgM3);
  if(!id||used.has(id))throw Error('Enter unique material IDs');used.add(id);
  if(density!==null&&(!Number.isFinite(density)||density<=0))throw Error('Density must be positive or unspecified: '+id);
  const specification=String(row.specification??'').trim(),grade=String(row.grade??'').trim();return {id,description:String(row.description??'').trim(),densityKgM3:density,source:String(row.source??'').trim(),...(specification?{specification}:{}),...(grade?{grade}:{})};
 });
}
export function prepareMaterialTransaction(capture){
 const {command,originals,connections,materials}=capture;
 if(command.type==='setMaterialRegistry')return {kind:'network',routes:[],components:[],connections,materials:normalizeMaterialRegistry(command.rows),warnings:[]};
 const material=materials.find(r=>r.id===command.materialId),route=originals.find(r=>r.id===command.routeId);
 if(!material||!route)throw Error('Selected material or route no longer exists');
 const next={...route,spec:{...route.spec,custom:{...route.spec?.custom}},...(route.specTemplateId?{specOverrides:{...route.specOverrides,custom:{...route.specOverrides?.custom}}}:{})};
 setRouteSpecificationProperty(next,'material',material.id);
 // Explicit null suppresses template inheritance for a registry entry with
 // unknown density; it must not silently retain a previous material density.
 if(material.densityKgM3===null){
  if(next.specTemplateId){next.specOverrides.materialDensityKgM3=null;next.spec.materialDensityKgM3=null;}
  else delete next.spec.materialDensityKgM3;
 }else setRouteSpecificationProperty(next,'materialDensityKgM3',material.densityKgM3);
 setRouteSpecificationProperty(next,'materialDensitySource',material.source||null);
 return {kind:'network',routes:[next],components:[],connections,warnings:[...(material.densityKgM3===null?['Material assigned; density unspecified']:[]),...(!material.specification||!material.grade||!material.source?['Material specification, grade or source not documented; verify before engineering use']:[])]};
}

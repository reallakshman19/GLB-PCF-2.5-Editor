import {routeDependencies} from '../core/engineering/route-dependencies.js';
import {applyCatalogueClassRule} from '../core/engineering/catalogue-class-rules.js';
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
export function catalogueCornerQuery(route,anchor,target,draft={}){
 if(draft.cornerMode!=='catalogue'||!route||!anchor?.id)return null;
 const index=routeDependencies(route),incoming=(index.incident.get(anchor.id)||[]).map(id=>route.segments[index.segments.get(id)]).filter(s=>s.to===anchor.id);
 if(incoming.length!==1)return null;
 const prior=incoming[0],start=route.nodes[index.nodes.get(prior.from)];if(!start)return null;
 const u=[anchor.x-start.x,anchor.y-start.y,anchor.z-start.z],v=[target.x-anchor.x,target.y-anchor.y,target.z-anchor.z],l=Math.hypot(...u),r=Math.hypot(...v);
 if(!(l>1e-6&&r>1e-6))return null;
 const measured=Math.acos(Math.max(-1,Math.min(1,u.reduce((sum,x,i)=>sum+x*v[i],0)/(l*r))))*180/Math.PI;
 if(measured<1e-4)return null;
 const angle=Math.abs(measured-Math.round(measured))<1e-4?Math.round(measured):measured,spec={...route.spec,...prior.properties};
 const query={component:'ELBOW',...(draft.elbowRecordId?.trim()?{recordId:draft.elbowRecordId.trim()}:{}),subtype:draft.elbowSubtype||'',endType:draft.elbowEndType||'',size:spec.size||'',schedule:spec.schedule||'',rating:spec.rating||'',angle};
 if(query.recordId)return query;
 return applyCatalogueClassRule(route.spec,query,{...route.specOverrides,...prior.properties,...(draft.elbowSubtype?{subtype:draft.elbowSubtype}:{}),...(draft.elbowEndType?{endType:draft.elbowEndType}:{})}).fields;
}
export function catalogueBendFromResolution(query,result){
 if(!query)return null;
 const r=result?.resolved,missing=!result?.ok||!r?.id||!r.source||result.source!=='pipe-component-data'||!positive(r.centerToEnd)||!positive(r.odMm)||Math.abs(Number(r.angle)-query.angle)>1e-4||query.angle<=0||query.angle>=180;
 if(missing)return {catalogue:true,angle:query.angle,radiusMm:null,sourceWarning:'No exact source elbow with usable tangent and OD'+(result?.warnings?.length?': '+result.warnings.join(', '):'')};
 return {catalogue:true,angle:query.angle,radiusMm:r.centerToEnd/Math.tan(query.angle*Math.PI/360),source:{id:r.id,source:r.source,subtype:r.subtype,size:r.size,schedule:r.schedule,endType:r.endType,rating:r.rating,facing:r.facing,materialGrade:r.materialGrade,odMm:r.odMm,wallThicknessMm:r.wallThicknessMm??null,centerToEnd:r.centerToEnd,weight:r.weight??null,revision:r.revision,datasetVersion:r.datasetVersion,standard:r.standard,fieldSources:r.fieldSources||{},matchKey:result.matchKey}};
}

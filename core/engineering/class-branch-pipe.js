import {resolveCatalogueNominalAliases} from './catalogue-class-rules.js';
import {isPinnedCatalogueRow} from './catalogue-authoring.js';
// Resolve a branch's own nominal class, never copy the host schedule.
export async function resolveClassBranchPipe(route,outlet,resolver){
 const values=route.specBase??route.spec??{},query={component:'PIPE',size:outlet.size},rule=resolveCatalogueNominalAliases(values,query,outlet.nominalNps);
 if(rule.warnings.length)return {row:null,warnings:rule.warnings};
 if(!rule.fields.schedule)return {row:null,warnings:['No explicit branch-size pipe schedule in the active class; select a source pipe']};
 const q={...query,schedule:rule.fields.schedule,...(rule.fields.materialGrade?{materialGrade:rule.fields.materialGrade}:{})};
 await resolver.prepare('PIPE');const hit=resolver.resolveComponent(q,{publish:false}),r=hit?.resolved;
 return hit?.ok&&isPinnedCatalogueRow(r,'PIPE')&&r.size===outlet.size&&String(r.schedule).toUpperCase()===rule.fields.schedule&&r.odMm>0&&r.wallThicknessMm>0&&2*r.wallThicknessMm<r.odMm?{row:r,warnings:[]}:{row:null,warnings:['Exact class branch pipe source unresolved',...(hit?.warnings||[])]};
}

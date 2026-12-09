// Preview and commit share representability rules; no implicit version upgrade.
export function nativeOcrSpec(spec,version){
 const v=Number(String(version||'').replace('AC',''));
 if(!(v>0))return spec;
 if(v<1012&&['MTEXT','ELLIPSE'].includes(spec.type))return null;
 if(v<1015&&spec.type==='LWPOLYLINE')return {...spec,type:'POLYLINE'};
 return spec;
}
export function recountOcrPlan(plan){
 const st=plan.stats;for(const k of ['circles','ellipses','arcs','hexagons','polygons','lines','polylines','textLabels','collinearMergedCount'])st[k]=0;
 for(const s of plan.createdSpecs){const k={CIRCLE:'circles',ELLIPSE:'ellipses',ARC:'arcs',HEXAGON:'hexagons',POLYGON:'polygons',LINE:'lines',POLYLINE:'polylines',TEXT:'textLabels'}[s.category];if(k)st[k]++;if(s.type==='LINE')st.collinearMergedCount+=Math.max(0,s.sourceIds.length-1);}
 plan.sourceEntityIds=plan.createdSpecs.flatMap(s=>s.sourceIds);
 st.outputEntityCount=st.inputEntityCount-plan.sourceEntityIds.length+plan.createdSpecs.length;
 st.reductionPct=st.inputEntityCount?Number((100*(st.inputEntityCount-st.outputEntityCount)/st.inputEntityCount).toFixed(1)):0;
 return plan;
}
export function applyNativeVersion(plan,version){
 let retained=0;const specs=[];
 for(const s of plan.createdSpecs){const next=nativeOcrSpec(s,version);if(next)specs.push(next);else retained+=s.sourceIds.length;}
 plan.createdSpecs=specs;plan.sourceEntityIds=specs.flatMap(s=>s.sourceIds);
 if(retained){
  recountOcrPlan(plan);plan.stats.retainedNativeVersionCount=retained;
  plan.warnings.push(`${retained} source records retained: replacement is not representable in ${version}`);
 }
 return plan;
}

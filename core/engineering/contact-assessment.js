// Engineering interpretation, independent of triangle solver. Topology is
// intent evidence, never permission to suppress a positive material overlap.
export function contactIntent(a,b,connected){
 const joint=(x,y)=>(x.equipmentJointPeers||[]).includes(y.id)&&(y.equipmentJointPeers||[]).includes(x.id);
 return joint(a,b)?'AUTHORED_EQUIPMENT_JOINT':connected(a,b)?'AUTHORED_PORT_CONNECTION':'NO_EXPLICIT_CONNECTION';
}
export function assessContact(row){
 if(row.volumeReason)return 'UNRESOLVED_PHYSICAL_GEOMETRY';
 if(Number.isFinite(row.clearanceM))return 'WITHIN_CLEARANCE_SEARCH';
 if(Number.isFinite(row.intersectionVolumeM3)&&row.intersectionVolumeM3>0||row.intersectionEstimate?.lowerM3>0)return 'MATERIAL_OVERLAP';
 if(row.intersectionVolumeM3===0)return row.intent==='NO_EXPLICIT_CONNECTION'?'UNCONNECTED_TOUCH':'CONNECTED_TOUCH';
 return 'UNQUANTIFIED_CONTACT';
}
export function contactReport(result,{stale=false,policy=null,capturedAt=null}={}){
 const rows=result.rows.map(row=>({...row,assessment:row.assessment||assessContact(row)})),listedAssessments={};
 for(const row of rows)listedAssessments[row.assessment]=(listedAssessments[row.assessment]||0)+1;
 const scope={includePipePairs:result.includePipePairs!==false,clearanceSearchM:result.clearanceSearchM??null};
 const incomplete=Boolean(rows.some(row=>row.clearanceM==null&&row.intersectionVolumeM3==null)||!scope.includePipePairs||result.partial||result.omittedRows||result.excluded.length||(result.unresolvedGeometry||[]).length||result.containmentUnchecked||result.volumeUnchecked);
 return {schema:'engineering-contact-report/1',capturedAt,stale,policy,scope,coverage:{objects:result.objects,candidatePairs:result.pairs,triangleTests:result.triangleTests,partial:!!result.partial,omittedRows:result.omittedRows,containmentUnchecked:result.containmentUnchecked,volumeUnchecked:result.volumeUnchecked,excluded:result.excluded,unresolvedGeometry:result.unresolvedGeometry||[],incomplete},counts:result.counts,listedAssessments,rows,warning:'Advisory tessellated contact screening; no structural qualification or clearance certification. Connected pairs may still overlap. Unchecked/excluded geometry is not cleared.'};
}

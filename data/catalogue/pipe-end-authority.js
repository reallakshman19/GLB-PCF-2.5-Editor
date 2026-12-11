// Pipe-end OD is mating geometry, not a source for manufacturing wall or grade.
export function createPipeEndAuthority(rows,conflict){
 const map=new Map();for(const r of rows){if(!r.nominalNps||!r.schedule||conflict(r.id))continue;const k=JSON.stringify([r.nominalNps,r.schedule]);if(map.has(k))map.set(k,null);else map.set(k,r);}
 return (nps,schedule)=>nps&&schedule?map.get(JSON.stringify([nps,schedule]))||null:null;
}
export function enrichReducerPipeEnds(row,lookup){
 const r={...row,fieldSources:{...row.fieldSources}},ends=[['odMm',lookup(row.nominalNps,row.schedule)],['reducerSmallOdMm',lookup(row.branchNps,row.smallSchedule)]];
 r.matingPipeEnds={inlet:ends[0][1],outlet:ends[1][1]};r.matingPipeWarnings=[];
 for(const [key,end] of ends){if(!end?.odMm||!end.source)continue;if(r[key]==null){r[key]=end.odMm;r.fieldSources[key]={...end.fieldSources?.odMm,recordId:end.id,source:end.source,sourceRow:end.sourceRow,revision:end.revision,basis:'MATCHING_PIPE_END_OD'};}else if(Math.abs(r[key]-end.odMm)>1e-6)r.matingPipeWarnings.push(key+' conflicts with matching pipe-end source');}
 return r;
}
export function useMatchingPipeEndWalls(row){
 const r={...row,fieldSources:{...row.fieldSources}};
 for(const [key,end] of [['wallThicknessMm',row.matingPipeEnds?.inlet],['reducerSmallWallThicknessMm',row.matingPipeEnds?.outlet]])if(r[key]==null&&end?.wallThicknessMm>0&&end.source){r[key]=end.wallThicknessMm;r.fieldSources[key]={...end.fieldSources?.wallThicknessMm,recordId:end.id,source:end.source,sourceRow:end.sourceRow,revision:end.revision,basis:'DESIGNER_SELECTED_MATCHING_PIPE_END_WALL'};}
 return r;
}

// Explicit designer decision: mating geometry, not an amendment of manufacturing dimensions.
export function useMatchingPipeEndOds(row){
 const r={...row,fieldSources:{...row.fieldSources}};
 for(const [key,end] of [['odMm',row.matingPipeEnds?.inlet],['reducerSmallOdMm',row.matingPipeEnds?.outlet]]){
  if(!(end?.odMm>0)||!end.source||!end.fieldSources?.odMm||r[key]===end.odMm)continue;
  r.fieldSources[key]={...end.fieldSources.odMm,recordId:end.id,source:end.source,sourceRow:end.sourceRow,revision:end.revision,basis:'DESIGNER_SELECTED_MATCHING_PIPE_END_OD',previousFittingSource:r.fieldSources[key]??null,previousFittingValue:r[key]??null};r[key]=end.odMm;
 }return r;
}

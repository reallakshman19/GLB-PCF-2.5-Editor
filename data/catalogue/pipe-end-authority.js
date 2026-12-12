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

// An explicit pipe-end selection resolves a missing mating wall, not a certified
// reducer manufacturing wall. Retain the pinned source definition and provenance.
export function reducerEndCandidates(row,side,pipes,hasConflict=()=>false){
 if(!['inlet','outlet'].includes(side))return [];
 const inlet=side==='inlet',nps=inlet?row.nominalNps:row.branchNps,schedule=inlet?row.schedule:row.smallSchedule,od=inlet?row.odMm:row.reducerSmallOdMm;
 const key=inlet?'wallThicknessMm':'reducerSmallWallThicknessMm',wall=row[key],authored=row.fieldSources?.[key]?.basis==='DESIGNER_SELECTED_MATCHING_PIPE_END_WALL';
 if(!nps)return [];
 return pipes.filter(p=>p.component==='PIPE'&&p.revision===row.revision&&p.source&&!hasConflict(p.id)&&p.nominalNps===nps&&(!schedule||p.schedule===schedule)&&p.odMm>0&&p.wallThicknessMm>0&&p.wallThicknessMm<p.odMm/2&&p.fieldSources?.odMm&&p.fieldSources?.wallThicknessMm&&(!(od>0)||Math.abs(od-p.odMm)<=1e-6)&&(!(wall>0)||authored||Math.abs(wall-p.wallThicknessMm)<=1e-6));
}
export function selectReducerEndWall(row,side,pipe,pipes,hasConflict){
 if(!['inlet','outlet'].includes(side)||!reducerEndCandidates(row,side,pipes,hasConflict).some(p=>p.id===pipe?.id))throw Error('Choose an exact compatible pinned pipe-end source');
 const actual=pipes.find(p=>p.id===pipe.id),key=side==='inlet'?'wallThicknessMm':'reducerSmallWallThicknessMm';
 const odKey=side==='inlet'?'odMm':'reducerSmallOdMm',trace=row.fieldSources?.[key],priorSelected=trace?.basis==='DESIGNER_SELECTED_MATCHING_PIPE_END_WALL';
 const next={...row,fieldSources:{...row.fieldSources},matingPipeEnds:{...row.matingPipeEnds,[side]:actual}};
 // An explicitly selected mating pipe also supplies its schedule if absent.
 // It does not assert a manufacturer fitting schedule or overwrite a pinned one.
 const scheduleKey=side==='inlet'?'schedule':'smallSchedule';if(!next[scheduleKey]&&actual.schedule){next[scheduleKey]=actual.schedule;next.fieldSources[scheduleKey]={...actual.fieldSources?.schedule,recordId:actual.id,source:actual.source,sourceRow:actual.sourceRow,revision:actual.revision,basis:'DESIGNER_SELECTED_MATCHING_PIPE_END_SCHEDULE'};}
 if(!(next[key]>0)||priorSelected){next[key]=actual.wallThicknessMm;next.fieldSources[key]={...actual.fieldSources.wallThicknessMm,recordId:actual.id,source:actual.source,revision:actual.revision,basis:'DESIGNER_SELECTED_MATCHING_PIPE_END_WALL'};}
 if(!(next[odKey]>0)){next[odKey]=actual.odMm;next.fieldSources[odKey]={...actual.fieldSources.odMm,recordId:actual.id,source:actual.source,revision:actual.revision,basis:'DESIGNER_SELECTED_MATCHING_PIPE_END_OD'};}
 return next;
}

// Exact source selections only; nominal gasket thickness is not installed compression.
const clean=v=>String(v??'').trim().toUpperCase().replace(/^CL\s*/,'').replace(/#$/,'');
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
export function flangedValveEnd(row){return ['FLANGED','FLANGE','FL'].includes(String(row?.endType??'').trim().toUpperCase());}
export function matingCatalogueRows(valve,rows,component){
 const keys=['size','rating','facing'];
 return rows.filter(r=>r.component===component&&keys.every(k=>clean(valve[k])&&clean(valve[k])===clean(r[k])));
}
export function planFlangedValveAssembly(valve,flange,gasket,installedGasketMm){
 const warnings=[],parts=[];
 const check=(r,type)=>{if(!r||r.component!==type||!r.id||!r.source||!r.revision){warnings.push(type+' source selection unresolved');return false;}return true;};
 const validValve=check(valve,'VALVE'),validFlange=check(flange,'FLANGE'),validGasket=check(gasket,'GASKET');
 if(validValve&&validFlange&&!matingCatalogueRows(valve,[flange],'FLANGE').length)warnings.push('Valve/flange size, class or facing mismatch or unknown');
 if(validValve&&validGasket&&!matingCatalogueRows(valve,[gasket],'GASKET').length)warnings.push('Valve/gasket size, class or facing mismatch or unknown');
 if(validFlange&&clean(flange.subtype)!=='WN')warnings.push('Select a weld-neck mating flange for this butt-weld pipe assembly');
 const lengths=[flange?.length,installedGasketMm,valve?.faceToFaceMm,installedGasketMm,flange?.length];
 if(!lengths.every(positive))warnings.push('Physical flange length, valve face-to-face or explicitly installed gasket thickness missing');
 if(validValve&&validFlange&&validGasket&&lengths.every(positive)){
  for(const [i,row] of [flange,gasket,valve,gasket,flange].entries())parts.push({role:['inlet flange','inlet gasket','valve','outlet gasket','outlet flange'][i],recordId:row.id,source:row.source,revision:row.revision,lengthMm:lengths[i]});
 }
 const totalLengthMm=lengths.every(positive)?lengths.reduce((sum,v)=>sum+v,0):null;
 const proposedBoltPositions=Number.isSafeInteger(flange?.flangeBoltCount)&&flange.flangeBoltCount>0?2*flange.flangeBoltCount:null;
 return {parts,totalLengthMm,proposedBoltPositions,warnings,compatibleSelection:validValve&&validFlange&&validGasket&&!warnings.length,advisory:'Verify valve flange pattern, gasket seating and installed compression, pipe end OD/wall and bolting details before physical assembly placement.'};
}

// Explicit joint type and source-backed axial definitions. Seating and bolt
// compatibility are not inferred from matching nominal class/facing.
export function planCatalogueJoint({kind,flange,gasket,lineBlank,valve,blind,installedGasketMm,lineBlankClockDeg,boltClockDeg}){
 const warnings=[],check=(r,t)=>!!r&&r.component===t&&!!r.id&&!!r.source&&!!r.revision;
 if(!['FLANGE_PAIR','OPEN_LINE_BLANK','CLOSED_LINE_BLANK','WAFER_VALVE','TERMINAL_BLIND'].includes(kind))warnings.push('Unknown joint kind');
 if(!check(flange,'FLANGE')||clean(flange?.subtype)!=='WN')warnings.push('Choose exact weld-neck flange');
 if(!check(gasket,'GASKET')||!flange||!matingCatalogueRows(flange,[gasket],'GASKET').length)warnings.push('Gasket size, class or facing differs or unresolved');
 if(!positive(flange?.length)||!positive(installedGasketMm))warnings.push('Explicit flange length and installed gasket thickness required');
 if(['OPEN_LINE_BLANK','CLOSED_LINE_BLANK'].includes(kind)){
  if(!check(lineBlank,'LINE_BLANK')||clean(lineBlank?.subtype)!=='FIGURE_8_BLANK'||!flange||!matingCatalogueRows(flange,[lineBlank],'LINE_BLANK').length)warnings.push('Exact matching figure-eight blank required');
  if(!positive(lineBlank?.lineBlankThicknessMm)||!Number.isFinite(lineBlankClockDeg))warnings.push('Explicit blank plate thickness and clock angle required');
 }
 if(kind==='WAFER_VALVE'){
  if(!check(valve,'VALVE')||clean(valve?.endType)!=='WAFER'||!flange||!['size','rating'].every(k=>clean(valve?.[k])&&clean(valve[k])===clean(flange[k])))warnings.push('Choose actual wafer valve with matching nominal size and pressure class');
  if(!positive(valve?.faceToFaceMm))warnings.push('Wafer valve source face-to-face missing');
  if(positive(valve?.waferMinFlangeBoreMm)&&positive(flange?.flangeBoreMm)&&flange.flangeBoreMm<valve.waferMinFlangeBoreMm)warnings.push('Mating flange bore is smaller than wafer source minimum');
 }
 if(kind==='TERMINAL_BLIND'){
  if(!check(blind,'FLANGE')||clean(blind?.subtype)!=='BLIND'||!flange||!matingCatalogueRows(flange,[blind],'FLANGE').length)warnings.push('Choose exact compatible blind flange');
  if(!positive(blind?.flangeThicknessMm)||!positive(blind?.flangeOdMm))warnings.push('Blind flange source thickness/OD unresolved');
  if(!Number.isFinite(boltClockDeg))warnings.push('Specify flange bolt clock angle');
  if(positive(flange?.flangeBoltCount)&&positive(blind?.flangeBoltCount)&&flange.flangeBoltCount!==blind.flangeBoltCount||positive(flange?.flangeBoltCircleMm)&&positive(blind?.flangeBoltCircleMm)&&Math.abs(flange.flangeBoltCircleMm-blind.flangeBoltCircleMm)>1e-6)warnings.push('Known mating bolt count or pitch circle mismatch');
 }
 const parts=warnings.length?[]:kind==='TERMINAL_BLIND'?
  [{row:flange,role:'INLET_FLANGE',length:flange.length},{row:gasket,role:'GASKET',length:installedGasketMm},{row:blind,role:'TERMINAL_BLIND',length:blind.flangeThicknessMm}]:kind==='FLANGE_PAIR'?
  [{row:flange,role:'INLET_FLANGE',length:flange.length},{row:gasket,role:'GASKET',length:installedGasketMm},{row:flange,role:'OUTLET_FLANGE',length:flange.length}]:
  [{row:flange,role:'INLET_FLANGE',length:flange.length},{row:gasket,role:'INLET_GASKET',length:installedGasketMm},{row:kind==='WAFER_VALVE'?valve:lineBlank,role:kind==='WAFER_VALVE'?'WAFER_VALVE':kind,length:kind==='WAFER_VALVE'?valve.faceToFaceMm:lineBlank.lineBlankThicknessMm},{row:gasket,role:'OUTLET_GASKET',length:installedGasketMm},{row:flange,role:'OUTLET_FLANGE',length:flange.length}];
 return {parts,warnings,compatibleSelection:!warnings.length,totalLengthMm:parts.length?parts.reduce((s,p)=>s+p.length,0):null,advisory:'Verify actual flange pattern, facing seating and bolting separately. Wafer gasket applicability and disc clearance require designer confirmation; no hardware or pressure adequacy inferred.'};
}

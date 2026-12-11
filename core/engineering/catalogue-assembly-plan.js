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

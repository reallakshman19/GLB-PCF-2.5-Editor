import {planFlangedValveAssembly,flangedValveEnd,planCatalogueJoint} from './catalogue-assembly-plan.js';
import {catalogueOccurrencePayload,isPinnedCatalogueRow} from './catalogue-authoring.js';
import {authorMissingFlangeDimensions} from './catalogue-flange-dimensions.js';
import {radialReference} from './physical-frame-transform.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
// Layout is the physical axial chain. Actual host trimming and publication
// use the existing pipe-attachment transaction, never a second model.
export function flangedAssemblyLayout({kind='FLANGED_VALVE',valve,flange,gasket,lineBlank,lineBlankClockDeg,blind,boltClockDeg,flangeDimensions,blindDimensions,installedGasketMm,assemblyId,stationMm,a,b}){
 const dimensionWarnings=[];
 if(flangeDimensions&&flange){const v=authorMissingFlangeDimensions(flange,flangeDimensions);flange=v.row;dimensionWarnings.push(...v.warnings);}
 if(blindDimensions&&blind){const v=authorMissingFlangeDimensions(blind,blindDimensions);blind=v.row;dimensionWarnings.push(...v.warnings);}
 const isValve=kind==='FLANGED_VALVE',plan=isValve?planFlangedValveAssembly(valve,flange,gasket,installedGasketMm):planCatalogueJoint({kind,flange,gasket,lineBlank,valve,blind,boltClockDeg,lineBlankClockDeg,installedGasketMm}),warnings=[...plan.warnings];
 const definitions=isValve?[flange,gasket,valve,gasket,flange].map((row,i)=>({row,role:['INLET_FLANGE','INLET_GASKET','VALVE','OUTLET_GASKET','OUTLET_FLANGE'][i],length:plan.parts[i]?.lengthMm})):plan.parts;
 if(!definitions.every(({row})=>isPinnedCatalogueRow(row,row?.component)))warnings.push('Pinned catalogue source required for each assembly constituent');
 if(isValve&&!flangedValveEnd(valve))warnings.push('Valve end connection is not explicitly flanged; choose a matching flanged source record');
 if(!assemblyId||!finite(a)||!finite(b)||(kind!=='TERMINAL_BLIND'&&!Number.isFinite(stationMm)))warnings.push('Explicit assembly identity, host endpoints and station required');
 if(!plan.compatibleSelection||warnings.length)return {parts:[],warnings,totalLengthMm:plan.totalLengthMm};
 const L=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z),terminal=kind==='TERMINAL_BLIND',left=terminal?L-plan.totalLengthMm:stationMm-plan.totalLengthMm/2,right=terminal?L:stationMm+plan.totalLengthMm/2;
 if(!(left>1e-6&&(terminal?right===L:right<L-1e-6)))return {parts:[],warnings:['Assembly does not fit inside selected pipe; host geometry retained'],totalLengthMm:plan.totalLengthMm};
 const point=s=>({x:a.x+(b.x-a.x)*s/L,y:a.y+(b.y-a.y)*s/L,z:a.z+(b.z-a.z)*s/L});
 const parts=[];
 let cursor=left;
 for(const [i,{row,role,length}] of definitions.entries()){
  const payload={...catalogueOccurrencePayload(row),id:assemblyId+':'+role,assemblyId,assemblyRole:role,assemblyKind:kind,length};
  if(row.component==='GASKET'){
   payload.gasketThicknessMm=installedGasketMm;payload.catalogueNominalGasketThicknessMm=row.gasketThicknessMm??null;
   payload.catalogueOverrides={gasketThicknessMm:installedGasketMm};delete payload.catalogueFieldSources.gasketThicknessMm;
   payload.materialDensityKgM3=null; // pipe metal density is not gasket density
   if(!(positive(row.gasketOdMm)&&positive(row.gasketBoreMm)&&row.gasketOdMm>row.gasketBoreMm))warnings.push(role+': gasket annulus dimensions unavailable; retain axial geometry');
  }
  if(row.component==='FLANGE'){
   payload.flangeMatingFace=i===0?'EP2':'EP1';
   if(Number.isFinite(boltClockDeg)){payload.flangeBoltClockDeg=(i===0?boltClockDeg:-boltClockDeg)||0;payload.fittingRadialReference=radialReference(a,b,Math.abs((b.x-a.x)/L)<.9?{x:1,y:0,z:0}:{x:0,y:1,z:0});}
  }
  if(row.component==='LINE_BLANK'){
   payload.lineBlankClockDeg=lineBlankClockDeg;payload.lineBlankMode=kind==='CLOSED_LINE_BLANK'?'CLOSED':'OPEN';
   payload.fittingRadialReference=radialReference(a,b,Math.abs((b.x-a.x)/L)<.9?{x:1,y:0,z:0}:{x:0,y:1,z:0});
   if(!(row.lineBlankOdMm>row.lineBlankBoreMm&&row.lineBlankBoreMm>0&&row.lineBlankCentreMm>row.lineBlankOdMm&&row.lineBlankWebWidthMm>0&&row.lineBlankWebWidthMm<row.lineBlankOdMm&&row.lineBlankWebThicknessMm>0&&row.lineBlankWebThicknessMm<=row.lineBlankThicknessMm))warnings.push(role+': unresolved figure-eight profile; retain installed face spacing');
  }
  parts.push({payload,ep1:point(cursor),ep2:point(cursor+length)});cursor+=length;
 }
 warnings.push(...dimensionWarnings);
 warnings.push('Mating bolt patterns, gasket seating, installed compression and bolting hardware remain unresolved unless separately authored');
 return {parts,totalLengthMm:plan.totalLengthMm,warnings,left,right};
}

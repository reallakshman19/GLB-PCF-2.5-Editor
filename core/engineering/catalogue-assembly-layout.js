import {planFlangedValveAssembly,flangedValveEnd} from './catalogue-assembly-plan.js';
import {catalogueOccurrencePayload,isPinnedCatalogueRow} from './catalogue-authoring.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
// Layout is the physical axial chain. Actual host trimming and publication
// use the existing pipe-attachment transaction, never a second model.
export function flangedAssemblyLayout({valve,flange,gasket,installedGasketMm,assemblyId,stationMm,a,b}){
 const plan=planFlangedValveAssembly(valve,flange,gasket,installedGasketMm),warnings=[...plan.warnings];
 if(![valve,flange,gasket].every(r=>isPinnedCatalogueRow(r,r?.component)))warnings.push('Pinned catalogue source required for each assembly constituent');
 if(!flangedValveEnd(valve))warnings.push('Valve end connection is not explicitly flanged; choose a matching flanged source record');
 if(!assemblyId||!finite(a)||!finite(b)||!Number.isFinite(stationMm))warnings.push('Explicit assembly identity, host endpoints and station required');
 if(!plan.compatibleSelection||warnings.length)return {parts:[],warnings,totalLengthMm:plan.totalLengthMm};
 const L=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z),left=stationMm-plan.totalLengthMm/2,right=stationMm+plan.totalLengthMm/2;
 if(!(left>1e-6&&right<L-1e-6))return {parts:[],warnings:['Assembly does not fit inside selected pipe; host geometry retained'],totalLengthMm:plan.totalLengthMm};
 const point=s=>({x:a.x+(b.x-a.x)*s/L,y:a.y+(b.y-a.y)*s/L,z:a.z+(b.z-a.z)*s/L});
 const sources=[flange,gasket,valve,gasket,flange],roles=['INLET_FLANGE','INLET_GASKET','VALVE','OUTLET_GASKET','OUTLET_FLANGE'],parts=[];
 let cursor=left;
 for(const [i,row] of sources.entries()){
  const length=plan.parts[i].lengthMm,payload={...catalogueOccurrencePayload(row),id:assemblyId+':'+roles[i],assemblyId,assemblyRole:roles[i],length};
  if(row.component==='GASKET'){
   payload.gasketThicknessMm=installedGasketMm;payload.catalogueNominalGasketThicknessMm=row.gasketThicknessMm??null;
   payload.catalogueOverrides={gasketThicknessMm:installedGasketMm};delete payload.catalogueFieldSources.gasketThicknessMm;
   payload.materialDensityKgM3=null; // pipe metal density is not gasket density
   if(!(positive(row.gasketOdMm)&&positive(row.gasketBoreMm)&&row.gasketOdMm>row.gasketBoreMm))warnings.push(roles[i]+': gasket annulus dimensions unavailable; retain axial geometry');
  }
  if(row.component==='FLANGE')payload.flangeMatingFace=i===0?'EP2':'EP1';
  parts.push({payload,ep1:point(cursor),ep2:point(cursor+length)});cursor+=length;
 }
 warnings.push('Valve bolt pattern, gasket seating, installed compression and bolting hardware remain unresolved unless separately authored');
 return {parts,totalLengthMm:plan.totalLengthMm,warnings,left,right};
}

import {fittingInsulationVolume,hasFittingInsulationKernel} from '../../geometry/fitting-insulation-kernel.js';
import {fittingQuantities} from './fitting-quantities.js';
import {radialJointQuantities} from './radial-joint-quantities.js';
import {isValve} from '../../geometry/fitting-insulation-kernel.js';
import {supportSolidAssembly} from '../../geometry/support-solid-assembly.js';
import {supportPrism} from '../../geometry/support-polygon-prism.js';
import {supportAssembly} from '../../geometry/support-assembly-kernel.js';
import {supportPlateProfile} from './support-plate.js';
import {reducerProfile} from '../../geometry/annular-wall-kernel.js';
import {eccentricLateralArea} from '../../geometry/physical-junction-surfaces.js';
// Engineering quantities in explicit SI units. Unknown is null, never zero.
// Pipe centerline length is actual XYZ distance; nominal bore is not OD or ID.
const positive=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
const nonnegative=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const distance=(a,b)=>finite(a)&&finite(b)?Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z):null;
export const QUANTITY_FIELDS=['stockMetalVolumeM3','catalogueProcurementMassKg','metalVolumeM3','capacityM3','externalAreaM2','pipingLateralAreaM2','supportExposedAreaM2','supportTotalBoundaryAreaM2','supportExteriorAccessibleAreaM2','supportEnclosedCavityAreaM2','insulationVolumeM3','modeledMetalMassKg','dryMassKg','contentsMassKg','insulationMassKg','operatingMassKg'];
export function componentQuantities(c,{solidAssembly}={}){
 const a=c.attributes||{},g=c.geometry||{},q=Object.fromEntries(QUANTITY_FIELDS.map(k=>[k,null]));
 const density=positive(a['MATERIAL-DENSITY-KG-M3']),fluid=nonnegative(a['FLUID-DENSITY-KG-M3']),insDensity=positive(a['INSULATION-DENSITY-KG-M3']),thickness=nonnegative(a['INSULATION-THICKNESS']);
 const explicitMass=nonnegative(a['DRY-MASS-KG']);let assembly=null;
 const hasFill=Object.hasOwn(a,'FLUID-FILL-FRACTION'),fill=hasFill?nonnegative(a['FLUID-FILL-FRACTION']):1;
 // Absent fill retains the existing full-capacity mass convention. An explicitly
 // invalid or unknown fraction never silently reverts to full or empty.
 if(['PIPE','OLET','EQUIPMENT-SHELL','NOZZLE'].includes(c.type)&&(g.equipmentJoint||g.equipmentJoints)){
  const measured=radialJointQuantities(c);if(measured)Object.assign(q,measured);
  if(thickness===0&&measured)q.insulationVolumeM3=0;
 }else if(c.type==='PIPE'||c.type==='EQUIPMENT-SHELL'||c.type==='NOZZLE'&&!c.metadata?.shellJoint){
  const mm=distance(g.ep1,g.ep2),od=positive(g.odMm),wall=positive(g.wallThicknessMm);
  if(mm!==null&&mm>0&&od!==null){
   const l=mm/1000,d=od/1000;
   q.externalAreaM2=Math.PI*d*l;
   if(thickness!==null){const t=thickness/1000;q.insulationVolumeM3=Math.PI/4*((d+2*t)**2-d*d)*l;}
   if(wall!==null&&wall<od/2){const id=(od-2*wall)/1000;q.metalVolumeM3=Math.PI/4*(d*d-id*id)*l;q.capacityM3=Math.PI/4*id*id*l;}
  }

 }else if(String(c.type).includes('REDUCER')){
  const r=reducerProfile(c);
  if(r){
   const cone=(a,b)=>Math.PI*r.axialLength*(a*a+a*b+b*b)/3;
   q.metalVolumeM3=cone(r.outerA,r.outerB)-cone(r.innerA,r.innerB);q.capacityM3=cone(r.innerA,r.innerB);
   const offset=Math.sqrt(Math.max(0,(r.b.x-r.a.x)**2+(r.b.y-r.a.y)**2+(r.b.z-r.a.z)**2-r.axialLength**2));
   q.externalAreaM2=eccentricLateralArea(r.outerA,r.outerB,r.axialLength,r.eccentric?offset:0);
   if(thickness===0)q.insulationVolumeM3=0;
  }
 }else if(['ELBOW','BEND'].includes(c.type)){
  const od=positive(g.odMm),wall=positive(g.wallThicknessMm),l1=distance(g.ep1,g.cp),l2=distance(g.cp,g.ep2);
  // CP is the intersection of equal tangent axes, matching the circular
  // production bend. Schematic corners have no authored physical diameter.
  if(od!==null&&l1>0&&l2>0&&Math.abs(l1-l2)<=1e-6*Math.max(l1,l2)){
   const u=['x','y','z'].map(k=>(g.cp[k]-g.ep1[k])/l1),v=['x','y','z'].map(k=>(g.ep2[k]-g.cp[k])/l2),angle=Math.acos(Math.max(-1,Math.min(1,u.reduce((n,x,i)=>n+x*v[i],0)))),radius=l1/Math.tan(angle/2);
   if(angle>1e-6&&angle<Math.PI-1e-6&&radius>od/2){
    const d=od/1000,l=radius*angle/1000;q.externalAreaM2=Math.PI*d*l;
    if(wall!==null&&wall<od/2){const id=(od-2*wall)/1000;q.metalVolumeM3=Math.PI/4*(d*d-id*id)*l;q.capacityM3=Math.PI/4*id*id*l;}
    if(thickness!==null&&radius>od/2+thickness){const t=thickness/1000;q.insulationVolumeM3=Math.PI/4*((d+2*t)**2-d*d)*l;}
   }
  }
 }else if(c.type==='SUPPORT'){
  assembly=supportAssembly(c)||supportPrism(c)||(solidAssembly===undefined?supportSolidAssembly(c):solidAssembly);if(assembly){q.metalVolumeM3=assembly.metalVolumeM3;q.externalAreaM2=assembly.externalAreaM2;q.supportTotalBoundaryAreaM2=assembly.totalBoundaryAreaM2??assembly.externalAreaM2;q.supportExteriorAccessibleAreaM2=assembly.exteriorAccessibleAreaM2??null;q.supportEnclosedCavityAreaM2=assembly.enclosedCavityAreaM2??null;}
  const plate=supportPlateProfile(c);if(plate){const {length:l,width:w,thickness:t}=plate;q.metalVolumeM3=l*w*t/1e9;q.externalAreaM2=2*(l*w+l*t+w*t)/1e6;q.supportTotalBoundaryAreaM2=q.supportExteriorAccessibleAreaM2=q.externalAreaM2;q.supportEnclosedCavityAreaM2=0;}
 }
 // Uncut cylindrical stock and pinned catalogue procurement mass are separate
 // from installed metal/dry mass; never infer a purchase allowance or density.
 if(['PIPE','EQUIPMENT-SHELL','NOZZLE'].includes(c.type)){
  const mm=distance(g.ep1,g.ep2),od=positive(g.odMm),wall=positive(g.wallThicknessMm);
  // A shell-bound neck has a saddle: root-to-face is not a stock blank length.
  if(mm>0&&od>0&&wall>0&&wall<od/2&&!(c.type==='NOZZLE'&&(c.metadata?.shellJoint||g.equipmentJoint||a['ENGINEERING-QUANTITY-STATUS'])))q.stockMetalVolumeM3=Math.PI*(od*wall-wall*wall)*mm*1e-9;
  const perM=positive(a.catalogueWeightKgPerM);
  if(c.type==='PIPE'&&mm>0&&perM!==null&&a['CATALOGUE-RECORD-ID']&&a['CATALOGUE-REVISION'])q.catalogueProcurementMassKg=perM*mm/1000;
 }
 const fitting=fittingQuantities(c);if(fitting)Object.assign(q,fitting);
 // Retained display geometry is not a complete installed physical quantity.
 if(c.metadata?.equipmentQuantityStatus==='UNRESOLVED_OPENINGS'||a['ENGINEERING-QUANTITY-STATUS']==='UNRESOLVED_OPENINGS')for(const k of ['metalVolumeM3','capacityM3','externalAreaM2','insulationVolumeM3'])q[k]=null;
 if(c.type==='SUPPORT')q.supportExposedAreaM2=q.externalAreaM2;else q.pipingLateralAreaM2=q.externalAreaM2;
 if(hasFittingInsulationKernel(c)){if(thickness===0)q.insulationVolumeM3=0;else if(thickness>0)q.insulationVolumeM3=fittingInsulationVolume(c);}
 if(assembly){q.modeledMetalMassKg=assembly.modeledMetalMassKg;q.dryMassKg=assembly.modeledMetalMassKg;}
 else if(density!==null&&q.metalVolumeM3!==null){q.modeledMetalMassKg=q.metalVolumeM3*density;
  // Section-defined valve bodies omit actuator, bonnet and other trim.
  // Model metal mass is not a declaration of complete equipment dry mass.
  if(!isValve(c)&&c.type!=='OLET')q.dryMassKg=q.modeledMetalMassKg;
 }
 if(c.type==='SUPPORT'&&q.metalVolumeM3!==null){q.capacityM3=0;q.contentsMassKg=0;if(thickness===0)q.insulationVolumeM3=0;}
 else if(fill===0)q.contentsMassKg=0;
 else if(fill!==null&&fill<=1&&fluid!==null&&q.capacityM3!==null)q.contentsMassKg=q.capacityM3*fluid*fill;
 if(q.insulationVolumeM3===0)q.insulationMassKg=0;
 else if(insDensity!==null&&q.insulationVolumeM3!==null)q.insulationMassKg=q.insulationVolumeM3*insDensity;
 // Explicit engineering mass is independent of visual envelope and catalog
 // legacy WEIGHT fields whose unit/basis may not be known.
 if(explicitMass!==null)q.dryMassKg=explicitMass;
 if(q.dryMassKg!==null&&q.contentsMassKg!==null&&q.insulationMassKg!==null)q.operatingMassKg=q.dryMassKg+q.contentsMassKg+q.insulationMassKg;
 return q;
}

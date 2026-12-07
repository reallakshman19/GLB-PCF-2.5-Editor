// Engineering quantities in explicit SI units. Unknown is null, never zero.
// Pipe centerline length is actual XYZ distance; nominal bore is not OD or ID.
const positive=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
const nonnegative=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const distance=(a,b)=>finite(a)&&finite(b)?Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z):null;
export const QUANTITY_FIELDS=['metalVolumeM3','capacityM3','externalAreaM2','insulationVolumeM3','dryMassKg','contentsMassKg','insulationMassKg','operatingMassKg'];
export function componentQuantities(c){
 const a=c.attributes||{},g=c.geometry||{},q=Object.fromEntries(QUANTITY_FIELDS.map(k=>[k,null]));
 const density=positive(a['MATERIAL-DENSITY-KG-M3']),fluid=nonnegative(a['FLUID-DENSITY-KG-M3']),insDensity=positive(a['INSULATION-DENSITY-KG-M3']),thickness=nonnegative(a['INSULATION-THICKNESS']);
 const explicitMass=nonnegative(a['DRY-MASS-KG']);
 if(c.type==='PIPE'){
  const mm=distance(g.ep1,g.ep2),od=positive(g.odMm),wall=positive(g.wallThicknessMm);
  if(mm!==null&&mm>0&&od!==null){
   const l=mm/1000,d=od/1000;
   q.externalAreaM2=Math.PI*d*l;
   if(thickness!==null){const t=thickness/1000;q.insulationVolumeM3=Math.PI/4*((d+2*t)**2-d*d)*l;}
   if(wall!==null&&wall<od/2){const id=(od-2*wall)/1000;q.metalVolumeM3=Math.PI/4*(d*d-id*id)*l;q.capacityM3=Math.PI/4*id*id*l;}
  }
  if(density!==null&&q.metalVolumeM3!==null)q.dryMassKg=q.metalVolumeM3*density;
  if(fluid!==null&&q.capacityM3!==null)q.contentsMassKg=q.capacityM3*fluid;
  if(q.insulationVolumeM3===0)q.insulationMassKg=0;
  else if(insDensity!==null&&q.insulationVolumeM3!==null)q.insulationMassKg=q.insulationVolumeM3*insDensity;
 }
 // Explicit engineering mass is independent of visual envelope and catalog
 // legacy WEIGHT fields whose unit/basis may not be known.
 if(explicitMass!==null)q.dryMassKg=explicitMass;
 if(q.dryMassKg!==null&&q.contentsMassKg!==null&&q.insulationMassKg!==null)q.operatingMassKg=q.dryMassKg+q.contentsMassKg+q.insulationMassKg;
 return q;
}

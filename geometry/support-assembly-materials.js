// Material information is optional on each authored box. Six-column legacy
// rows use the component's authored material/density. Eight-column rows
// explicitly own their material and density; blank density stays unknown.
const positive=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
export function parseAssemblyParts(text,attributes={}){
 if(typeof text!=='string')return null;
 const rows=text.trim().split(/[;\n]+/).filter(s=>s.trim()).map(s=>s.includes(',')?s.trim().split(',').map(v=>v.trim()):s.trim().split(/\s+/));
 if(!rows.length)return null;
 const boxes=[];
 for(const row of rows){
  if(![6,8].includes(row.length))return null;
  const r=row.slice(0,6).map(v=>v===''?NaN:Number(v));
  if(!r.every(Number.isFinite)||r.slice(3).some(v=>v<=0))return null;
  const material=row.length===8?row[6]:String(attributes.MATERIAL??''),density=row.length===8?positive(row[7]):positive(attributes['MATERIAL-DENSITY-KG-M3']);
  boxes.push({lo:r.slice(0,3).map((v,k)=>v-r[k+3]/2),hi:r.slice(0,3).map((v,k)=>v+r[k+3]/2),material,density,explicit:row.length===8});
 }
 return boxes;
}
// A geometric overlap counts once. If competing materials/densities differ,
// the overlap's mass is unresolved, not assigned to either part by row order.
export function createAssemblyMaterialAccounting(){
 const groups=new Map();let conflictVolume=0,unknownVolume=0,totalMass=0;
 return {
  add(owners,volume){
   const first=owners[0],conflict=owners.some(v=>v.material!==first.material||v.density!==first.density);
   if(conflict){conflictVolume+=volume;return;}
   const key=JSON.stringify([first.material,first.density]);
   let row=groups.get(key);if(!row){row={material:first.material,densityKgM3:first.density,volumeM3:0,massKg:first.density===null?null:0};groups.set(key,row);}
   row.volumeM3+=volume;
   if(first.density===null)unknownVolume+=volume;else{const mass=volume*first.density;row.massKg+=mass;totalMass+=mass;}
  },
  result(){
   const warnings=[];
   if(conflictVolume>0)warnings.push('Overlapping support parts have conflicting material or density; overlap mass unresolved');
   if(unknownVolume>0)warnings.push('Support part density missing; assembly mass unresolved');
   return {materialBreakdown:[...groups.values()],conflictVolumeM3:conflictVolume,unknownDensityVolumeM3:unknownVolume,knownMetalMassKg:totalMass,modeledMetalMassKg:conflictVolume||unknownVolume?null:totalMass,materialWarnings:warnings};
  }
 };
}

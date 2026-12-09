// Project defaults are optional, authored values. They affect only new
// entities; an explicit null suppresses inheritance and existing records are untouched.
export const PROJECT_DEFAULT_FIELDS=Object.freeze({
 size:{label:'Nominal pipe size',kind:'text'},schedule:{label:'Schedule',kind:'text'},
 pipingClass:{label:'Piping class',kind:'text'},rating:{label:'Pressure rating',kind:'text'},
 material:{label:'Material',kind:'text'},insulation:{label:'Insulation specification',kind:'text'},
 insulationThickness:{label:'Insulation thickness (mm)',kind:'nonnegative'},
 materialDensityKgM3:{label:'Material density (kg/m³)',kind:'positive'},fluid:{label:'Contents / fluid identity',kind:'text'},fluidDensityKgM3:{label:'Contents density (kg/m³; zero for empty)',kind:'nonnegative'},fluidFillFraction:{label:'Contents fill fraction (0–1; blank = legacy full-capacity basis)',kind:'nonnegative'},insulationDensityKgM3:{label:'Insulation density (kg/m³)',kind:'positive'},
 odMm:{label:'Outside diameter (mm)',kind:'positive'},wallThicknessMm:{label:'Wall thickness (mm)',kind:'positive'},
 startElevationMm:{label:'Start elevation (mm)',kind:'number'},lineLengthMm:{label:'Line preview length (mm)',kind:'positive'},
 valveSubtype:{label:'Valve subtype',kind:'text'},flangeSubtype:{label:'Flange subtype',kind:'text'},
 elbowSubtype:{label:'Elbow subtype',kind:'text'},teeSubtype:{label:'Tee subtype',kind:'text'},
 reducerSubtype:{label:'Reducer subtype',kind:'text'},supportSubtype:{label:'Support subtype',kind:'text'},
 elbowAngle:{label:'Elbow angle (degrees)',kind:'positive'},flangeFacing:{label:'Flange facing',kind:'text'},
 valveEndType:{label:'Valve end type',kind:'text'},flangeEndType:{label:'Flange end type',kind:'text'},
 teeFacing:{label:'Tee direction',kind:'choice',choices:['AUTO','X+','X-','Y+','Y-','Z+','Z-']},
 eccentricFacing:{label:'Eccentric reducer flat side (shift downstream)',kind:'choice',choices:['X+','X-','Y+','Y-','Z+','Z-']},
 connectionToleranceMm:{label:'Connection search tolerance (mm)',kind:'nonnegative'}
});
const own=(o,k)=>Object.hasOwn(o||{},k);
export function normalizeProjectDefaults(values={}){
 const out={};
 for(const [key,d] of Object.entries(PROJECT_DEFAULT_FIELDS)){
  if(!own(values,key)||values[key]===null||values[key]==='')continue;
  if(d.kind==='text'||d.kind==='choice'){const s=String(values[key]).trim();if(s&&(d.kind!=='choice'||d.choices.includes(s)))out[key]=s;continue;}
  const n=Number(values[key]);if(Number.isFinite(n)&&(d.kind!=='positive'||n>0)&&(d.kind!=='nonnegative'||n>=0)&&(key!=='fluidFillFraction'||n<=1))out[key]=n;
 }
 return out;
}
const specFields=['size','schedule','pipingClass','rating','material','insulation','insulationThickness','materialDensityKgM3','fluid','fluidDensityKgM3','fluidFillFraction','insulationDensityKgM3','odMm','wallThicknessMm'];
export function newRouteSpec(defaults,spec={}){
 const base=normalizeProjectDefaults(defaults),out={};
 for(const k of specFields)if(own(base,k))out[k]=base[k];
 for(const [k,v] of Object.entries(spec||{}))if(v!==undefined&&v!=='')out[k]=v;
 // A changed nominal size or schedule is not evidence of matching OD/wall.
 if(['size','schedule'].some(k=>own(spec,k)&&spec[k]!==''&&spec[k]!==undefined&&spec[k]!==base[k])){
  for(const k of ['odMm','wallThicknessMm'])if(!own(spec,k)||spec[k]===undefined||spec[k]==='')delete out[k];
 }
 for(const [identity,density] of [['material','materialDensityKgM3'],['insulation','insulationDensityKgM3'],['fluid','fluidDensityKgM3']])if(own(spec,identity)&&spec[identity]!==base[identity]&&!own(spec,density))delete out[density];
 return out;
}
export function applyRouteDefaults(command,defaults){
 if(!['ROUTE_START','ROUTE_POLYLINE_CREATE'].includes(command.type))return command;
 return {...command,payload:{...command.payload,spec:newRouteSpec(defaults,command.payload.spec)}};
}

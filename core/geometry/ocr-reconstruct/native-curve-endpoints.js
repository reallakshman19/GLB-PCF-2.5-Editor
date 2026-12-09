// Native open curve endpoint authority, in WCS. The numerical envelope is
// only for retaining an existing authored LINE vertex; never a snap radius,
// a physical connection inference, or permission to move an endpoint.
import {conicBasis,conicPoint} from '../../../geometry/cad/affine3d.js';
import {evaluateSpline} from '../../../geometry/cad/native-curves.js';

const axes=['x','y','z'],TAU=2*Math.PI,EPS=Number.EPSILON;
const finitePoint=p=>p&&axes.every(k=>Number.isFinite(p[k]??(k==='z'?0:NaN)));
const xyz=p=>({x:p.x,y:p.y,z:p.z??0});
const zero={x:0,y:0,z:0};
export const isNativeOpenCurveType=e=>['ARC','ELLIPSE','SPLINE'].includes(e?.type);

function conicEndpoints(e){
 const g=e.geometry,arc=e.type==='ARC';
 const from=arc?g.startAngle:g.startParam,to=arc?g.endAngle:g.endParam,period=arc?360:TAU;
 // Full/closed conics have no authored open ends. Use original parameters,
 // not a wrapped start+sweep sum, to avoid introducing extra roundoff.
 if(!Number.isFinite(from)||!Number.isFinite(to)||from===to||Math.abs(to-from)>=period)return [];
 const b=conicBasis(e);
 if(!finitePoint(b.center)||!finitePoint(b.u)||!finitePoint(b.v))return [];
 const result=[];
 for(const parameter of [from,to]){
  const t=arc?parameter*Math.PI/180:parameter,point=conicPoint(b,t);
  if(!finitePoint(point))continue;
  const error={};
  for(const k of axes){
   const u=b.u[k]??0,v=b.v[k]??0;
   // A constant coordinate of an axis-aligned plane (notably Z) stays
   // exact. Distinct elevations never match by an XY tolerance.
   error[k]=u===0&&v===0?0:32*EPS*(Math.abs(b.center[k]??0)+Math.abs(u)+Math.abs(v))*(1+Math.abs(t));
  }
  if(axes.every(k=>Number.isFinite(error[k])))result.push({point:xyz(point),error});
 }
 return result;
}
function splineEndpoints(e){
 const g=e.geometry,flags=e.attributes?.flags??0;
 if(flags&3)return []; // closed or periodic: not an open endpoint
 const cp=g.controlPoints,k=g.knots,p=g.degree;
 if(!Array.isArray(cp)||!Array.isArray(k)||!Number.isInteger(p)||p<1||cp.length<=p)return [];
 const lo=k[p],hi=k[cp.length];
 if(!Number.isFinite(lo)||!Number.isFinite(hi)||!(hi>lo))return [];
 const result=[];
 for(const start of [true,false]){
  const t=start?lo:hi;
  // Validate the actual rational basis before using a clamped endpoint.
  const evaluated=evaluateSpline(g,t);
  const clamped=(start?k.slice(0,p+1):k.slice(-p-1)).every(v=>v===t);
  if(clamped){result.push({point:xyz(start?cp[0]:cp.at(-1)),error:zero});continue;}
  if(!finitePoint(evaluated))continue;
  const support=start?cp.slice(0,p+1):cp.slice(-p-1),error={};
  for(const axis of axes){
   const values=support.map(q=>q[axis]??0);
   // Constant coordinates are exact in the native basis; avoid a
   // homogeneous division's tiny drift on planar nonclamped splines.
   if(values.every(v=>v===values[0])){evaluated[axis]=values[0];error[axis]=0;}
   else error[axis]=32*EPS*(p+1)*values.reduce((m,v)=>Math.max(m,Math.abs(v)),0);
  }
  if(axes.every(a=>Number.isFinite(error[a])))result.push({point:xyz(evaluated),error});
 }
 return result;
}
export function nativeOpenCurveEndpoints(e){
 if(!isNativeOpenCurveType(e)||e.state?.deleted||!e.geometry)return [];
 try{return e.type==='SPLINE'?splineEndpoints(e):conicEndpoints(e);}
 catch{return [];} // unsupported/invalid curve stays native; do not infer controls or fit points
}

// Scoped sorted endpoint index. No scan of curves for each LINE, no
// allocation for LINE-only documents, no projected or interior intersections.
export function nativeCurveEndpointIndex(context,scope){
 const groups=new Map();
 for(const e of context){
  if(!isNativeOpenCurveType(e))continue;
  const endpoints=nativeOpenCurveEndpoints(e);if(!endpoints.length)continue;
  const key=scope(e);let group=groups.get(key);
  if(!group){group={rows:[],maxX:0};groups.set(key,group);}
  for(const row of endpoints){group.rows.push(row);group.maxX=Math.max(group.maxX,row.error.x);}
 }
 if(!groups.size)return ()=>false;
 for(const group of groups.values())group.rows.sort((a,b)=>a.point.x-b.point.x);
 return (e,p)=>{
  const group=groups.get(scope(e));if(!group)return false;
  const {rows,maxX}=group;
  let a=0,b=rows.length;const min=p.x-maxX;
  while(a<b){const mid=(a+b)>>1;if(rows[mid].point.x<min)a=mid+1;else b=mid;}
  for(let i=a;i<rows.length&&rows[i].point.x<=p.x+maxX;i++){
   const {point,error}=rows[i];if(axes.every(k=>Math.abs((p[k]??0)-point[k])<=error[k]))return true;
  }
  return false;
 };
}

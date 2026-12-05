import {isMeshEntity,meshTopology,meshMetrics} from '../../geometry/cad/native-mesh.js';
import {measureHatch} from '../../geometry/cad/native-hatch.js';
import {faceMetrics} from '../../geometry/cad/native-face.js';
import {affinePoint,affineVector,ocsAffine,multiplyAffine,cross3,dot3,transformConic,conicBasis,conicPoint} from '../../geometry/cad/affine3d.js';
import {adaptiveNativeSpline} from '../../geometry/cad/native-curves.js';
import {sourcePaths} from '../../formats/dxf/spatial/native-selection-geometry.js';
import {computeEntityAreaAndPerimeter,spatialPolylineMetrics,integrate} from './cad-area-math.js';
const norm=p=>Math.hypot(p.x,p.y,p.z??0);
const dist=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y,(b.z??0)-(a.z??0));
const xyz=p=>p?{x:p.x,y:p.y,z:p.z??0}:null;
const polyLength=(p,closed=false)=>p.reduce((n,q,j)=>n+(j?dist(p[j-1],q):0),0)+(closed&&p.length>1?dist(p.at(-1),p[0]):0);
function planeFactor(m){return norm(cross3(affineVector({x:1,y:0,z:0},m),affineVector({x:0,y:1,z:0},m)));}
function pathLength(path){
 if(path.kind==='line')return dist(path.a,path.b);
 if(path.kind==='conic'){
  const speed=t=>Math.hypot(-path.u.x*Math.sin(t)+path.v.x*Math.cos(t),-path.u.y*Math.sin(t)+path.v.y*Math.cos(t),-path.u.z*Math.sin(t)+path.v.z*Math.cos(t));
  const parts=Math.max(1,Math.ceil(Math.abs(path.sweep)/(Math.PI/2)));
  let len=0;
  for(let j=0;j<parts;j++){const a=path.start+path.sweep*j/parts,b=path.start+path.sweep*(j+1)/parts;len+=integrate(speed,Math.min(a,b),Math.max(a,b),Math.max(1e-12,(norm(path.u)+norm(path.v))*1e-10/parts));}
  return len;
 }
 return polyLength(path.points||[],path.kind==='polygon');
}
const supported=new Set(['LINE','CIRCLE','ARC','ELLIPSE','LWPOLYLINE','POLYLINE','SPLINE','LEADER','HATCH']);
/** Read-only occurrence projection. No source entity or native coordinate is modified. */
export function occurrenceMetrics(entity,m,document){
 const g=entity.geometry||{},type=entity.type,world=q=>affinePoint(q,m),plane=multiplyAffine(m,ocsAffine(g.extrusion));
 const result={length:null,area:null,method:'not-applicable',geometry:{},worldType:type};
 if(isMeshEntity(entity)){const t=meshTopology(entity),m=meshMetrics(t,world);result.geometry={vertices:t.vertices.map(world),faces:t.faces};result.mesh=m;result.method=m.issues.length?'mesh-incomplete':m.method;if(m.faceCount&&!m.issues.length){result.length=m.boundaryLength;result.area=m.area;}return result;}
 if(['SOLID','TRACE','3DFACE'].includes(type)){
  const points=(g.points||[]).map(q=>affinePoint(q,type==='3DFACE'?m:plane));result.geometry.points=points;
  if(points.length>=3){const f=faceMetrics(type,points);result.length=f.perimeter;result.area=f.area;result.method='native-triangulated-face';}return result;
 }
 const put=(key,q,transform=world)=>{if(q)result.geometry[key]=transform(xyz(q));};
 if(['RAY','XLINE'].includes(type)){
  result.geometry={point:world(g.point),direction:affineVector(g.direction,m)};result.method='unbounded-construction-line';return result;
 }
 if(['CIRCLE','ARC','ELLIPSE'].includes(type)){
  try{
   const transformed=transformConic(entity,m),b=conicBasis(transformed);
   result.worldType=transformed.type;result.geometry.center=b.center;
   if(transformed.type==='ELLIPSE'){result.geometry.majorAxis=transformed.geometry.majorAxis;result.geometry.ratio=transformed.geometry.ratio;}
   else result.geometry.radius=transformed.geometry.radius;
   if(type!=='CIRCLE'){result.geometry.start=conicPoint(b,b.start);result.geometry.end=conicPoint(b,b.start+b.sweep);}
  }catch{result.method='unavailable';return result;}
 }else{
  put('start',g.start);put('end',g.end);put('point',g.point);
  put('insertionPoint',g.insertionPoint,['INSERT','TEXT','ATTRIB','ATTDEF'].includes(type)?q=>affinePoint(q,plane):world);
  if(g.vertices?.length){
   const is3D=type==='LEADER'||g.is3D||Boolean(entity.attributes?.flags&8);
   const convert=q=>is3D?world(q):affinePoint({...q,z:g.elevation??q.z??0},plane);
   result.geometry.vertices=g.vertices.map(convert);
  }
 }
 if(!supported.has(type))return result;
 try{
  if(type==='POLYLINE'&&(entity.attributes?.flags&(16|64))){result.method='mesh-unmeasured';return result;}
  if(type==='SPLINE'){
   let pts,fallback=false;
   try{const transformed={...g,controlPoints:g.controlPoints.map(world)};pts=adaptiveNativeSpline(transformed);}
   catch{pts=(g.fitPoints?.length>=2?g.fitPoints:g.controlPoints||[]).map(world);fallback=true;}
   if(pts.length<2){result.method='unavailable';return result;}
   const closed=Boolean(entity.attributes?.flags&1),m=spatialPolylineMetrics(pts,closed);
   result.length=m.perimeterMm;result.area=closed?m.areaMm2:0;result.method=fallback?'fallback-polygon':'native-rational-spline';return result;
  }
  const paths=sourcePaths(entity,document,m).filter(p=>!p.presentationOnly);
  if(!paths.length){result.method='unavailable';return result;}
  if(type==='HATCH'){const h=measureHatch(g,entity.attributes,plane);if(h){result.length=h.perimeter;result.area=h.area;result.method=h.method;}else result.method='unavailable';return result;}
  result.length=paths.reduce((n,p)=>n+pathLength(p),0);
  if(type==='CIRCLE'||type==='ELLIPSE'){
   const q=paths[0];result.area=Math.abs(q.sweep)>=2*Math.PI-1e-9?Math.PI*norm(cross3(q.u,q.v)):0;
  }else if(['LWPOLYLINE','POLYLINE'].includes(type)&&g.closed){
   if(g.is3D||(entity.attributes?.flags&8))result.area=spatialPolylineMetrics(result.geometry.vertices,true).areaMm2;
   else{const local=computeEntityAreaAndPerimeter(entity);result.area=local?local.areaMm2*planeFactor(plane):null;}
  }else result.area=0;
  result.method=paths.some(p=>p.kind==='conic')?'native-conic-numerical':'native-linear';
 }catch{result.method='unavailable';result.length=null;result.area=null;}
 return result;
}

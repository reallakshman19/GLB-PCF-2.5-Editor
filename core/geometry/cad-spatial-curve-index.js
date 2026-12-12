import {affinePoint,affineVector,ocsAffine,conicBasis,conicPoint,identityAffine,dot3,cross3} from '../../geometry/cad/affine3d.js';
import {bulgeArc,projectNativeConic,projectNativeSpline,conicContainsParameter} from '../../geometry/cad/native-curves.js';
import {collectOccurrences} from '../../formats/dxf/render/dxf-occurrence.js';
import {intersectSpatialCurves} from './cad-spatial-intersections.js';
import {spatialSnapFeatures} from './cad-spatial-snap-features.js';

const axes=['x','y','z'],v=(x,y,z=0)=>({x,y,z}),sub=(a,b)=>v(a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0)),plus=(a,b)=>v(a.x+b.x,a.y+b.y,(a.z??0)+(b.z??0)),mul=(a,s)=>v(a.x*s,a.y*s,(a.z??0)*s);
const length=a=>Math.hypot(a.x,a.y,a.z??0),dist=(a,b)=>length(sub(a,b));
const EPS=1e-7;
const box=pts=>({min:Object.fromEntries(axes.map(k=>[k,pts.reduce((a,p)=>Math.min(a,p[k]??0),Infinity)])),max:Object.fromEntries(axes.map(k=>[k,pts.reduce((a,p)=>Math.max(a,p[k]??0),-Infinity)]))});
const overlap=(b,p,r)=>axes.every(k=>p[k]+r>=b.min[k]&&p[k]-r<=b.max[k]);
function mergeBoxes(rows){return {min:Object.fromEntries(axes.map(k=>[k,rows.reduce((s,r)=>Math.min(s,r.box.min[k]),Infinity)])),max:Object.fromEntries(axes.map(k=>[k,rows.reduce((s,r)=>Math.max(s,r.box.max[k]),-Infinity)]))};}
function tree(rows){
 if(!rows.length)return null;
 const bounds=mergeBoxes(rows);if(rows.length<=8)return {box:bounds,rows};
 const k=axes.slice().sort((a,b)=>(bounds.max[b]-bounds.min[b])-(bounds.max[a]-bounds.min[a]))[0];
 rows.sort((a,b)=>(a.box.min[k]+a.box.max[k])-(b.box.min[k]+b.box.max[k])||a.id.localeCompare(b.id));
 const n=rows.length>>1;return {box:bounds,left:tree(rows.slice(0,n)),right:tree(rows.slice(n))};
}
function search(node,p,r,out){if(!node||!overlap(node.box,p,r))return;if(node.rows){for(const row of node.rows)if(overlap(row.box,p,r))out.push(row);}else{search(node.left,p,r,out);search(node.right,p,r,out);}}
function mapBasis(b,m){return {...b,center:affinePoint(b.center,m),u:affineVector(b.u,m),v:affineVector(b.v,m)};}
function conicBox(b){const e=Object.fromEntries(axes.map(k=>[k,Math.hypot(b.u[k],b.v[k])]));return {min:sub(b.center,e),max:plus(b.center,e)};}
function curves(e,m,prefix,root){
 const g=e.geometry||{},out=[],add=(type,data,bounds,i)=>out.push({id:prefix+'|curve|'+i,entityId:root,type,...data,box:bounds});
 const line=(a,b,i)=>{if(!a||!b)return;const p=affinePoint(a,m),q=affinePoint(b,m);if(dist(p,q)>EPS)add('line',{a:p,b:q},box([p,q]),i);};
 const conic=(b,i)=>{const c=mapBasis(b,m);add('conic',{basis:c},conicBox(c),i);};
 if(e.type==='LINE')line(g.start,g.end,0);
 else if(['CIRCLE','ARC','ELLIPSE'].includes(e.type))conic(conicBasis(e),0);
 else if(e.type==='SPLINE'&&g.controlPoints?.length&&(!g.weights?.length||g.weights.every(x=>x>0))){
  const geometry={...g,controlPoints:g.controlPoints.map(p=>affinePoint(p,m))};
  add('spline',{geometry},box(geometry.controlPoints),0);
 }else if(['LWPOLYLINE','POLYLINE'].includes(e.type)&&!(e.attributes?.flags&80)){
  const spatial=Boolean(e.attributes?.flags&8)||g.is3D,plane=spatial?identityAffine():ocsAffine(g.extrusion),vs=g.vertices||[];
  const local=p=>v(p.x,p.y,spatial?p.z??0:g.elevation??p.z??0);
  for(let i=0;i<(g.closed?vs.length:vs.length-1);i++){
   const a=local(vs[i]),b=local(vs[(i+1)%vs.length]),arc=!spatial&&vs[i].bulge?bulgeArc(a,b,vs[i].bulge):null;
   if(!arc){line(affinePoint(a,plane),affinePoint(b,plane),i);continue;}
   // Negative bulge reverses traversal, not the set of curve points.
   const basis={center:arc.center,u:v(arc.radius,0),v:v(0,arc.radius),start:arc.sweep>0?arc.startAngle:arc.startAngle+arc.sweep,sweep:Math.abs(arc.sweep)};
   conic(mapBasis(basis,plane),i);
  }
 }
 return out;
}
function closest(row,p){
 if(row.type==='line'){const d=sub(row.b,row.a),t=Math.max(0,Math.min(1,dot3(sub(p,row.a),d)/dot3(d,d)));return plus(row.a,mul(d,t));}
 if(row.type==='conic')return projectNativeConic(row.basis,p).point;
 const result=projectNativeSpline(row.geometry,p);return result.converged?result.point:null;
}
function lineLine(a,b){
 const u=sub(a.b,a.a),v2=sub(b.b,b.a),w=sub(a.a,b.a),aa=dot3(u,u),bb=dot3(u,v2),cc=dot3(v2,v2),dd=dot3(u,w),ee=dot3(v2,w),den=aa*cc-bb*bb;
 if(den<=Number.EPSILON*aa*cc)return [];
 const s=(bb*ee-cc*dd)/den,t=(aa*ee-bb*dd)/den;
 if(s<0||s>1||t<0||t>1)return [];
 const p=plus(a.a,mul(u,s)),q=plus(b.a,mul(v2,t));return dist(p,q)<=EPS?[mul(plus(p,q),.5)]:[];
}
function lineConic(line,curve){
 const b=curve.basis,normal=cross3(b.u,b.v),norm=length(normal);
 if(!(norm>0))return [];
 const n=mul(normal,1/norm),d=sub(line.b,line.a),o=sub(line.a,b.center),plane=dot3(o,n),rate=dot3(d,n);
 const uu=dot3(b.u,b.u),uv=dot3(b.u,b.v),vv=dot3(b.v,b.v),det=uu*vv-uv*uv;
 if(!(det>0))return [];
 const local=q=>({x:(dot3(q,b.u)*vv-dot3(q,b.v)*uv)/det,y:(dot3(q,b.v)*uu-dot3(q,b.u)*uv)/det});
 const a=local(o),c=local(d);let ts=[];
 if(Math.abs(rate)>EPS)ts=[-plane/rate];
 else if(Math.abs(plane)<=EPS){
  const A=c.x*c.x+c.y*c.y,B=2*(a.x*c.x+a.y*c.y),C=a.x*a.x+a.y*a.y-1,D=B*B-4*A*C;
  if(A>0&&D>=-1e-12){const s=Math.sqrt(Math.max(0,D));ts=[(-B-s)/(2*A),(-B+s)/(2*A)];}
 }
 const out=[];for(const t of ts){
  if(t<0||t>1)continue;const p=plus(line.a,mul(d,t)),q=local(sub(p,b.center)),angle=Math.atan2(q.y,q.x);
  if(Math.abs(Math.hypot(q.x,q.y)-1)>1e-8||!conicContainsParameter(b,angle))continue;
  if(dist(p,conicPoint(b,angle))<=EPS&&!out.some(x=>dist(x,p)<=EPS))out.push(p);
 }return out;
}
/** Exact source occurrence geometry; no mesh sampling. Spatial intersections are residual-checked against source geometry. */
export function createSpatialCurveIndex(entities,document,{includeFeatures=true,includeCurves=true}={}){
 const rows=[],features=[],warnings=[];
 for(const root of entities){
  const occurrence=collectOccurrences([root],document);
  for(const x of occurrence.rows){
   if(x.style?.visible===false||x.role==='unresolved-insert')continue;
   const prefix=JSON.stringify([root.id,x.context?.instancePath||[],x.entity.id]);
   try{
    if(includeCurves)for(const row of curves(x.entity,x.matrix,prefix,root.id))rows.push(row);
    if(includeFeatures&&x.role==='occurrence')for(const f of spatialSnapFeatures(x.entity))features.push({...f,id:prefix+'|'+f.id,entityId:root.id,point:affinePoint(f.point,x.matrix)});
   }catch(e){warnings.push({entityId:root.id,message:e.message});}
  }
  warnings.push(...occurrence.issues);
 }
 const index=tree(rows);
 function resolve({point,release,kinds,exclude}){
  const enabled=new Set(kinds),excluded=new Set(exclude),hits=[];search(index,point,release,hits);
  const eligible=hits.filter(r=>!excluded.has(r.entityId)).sort((a,b)=>a.id.localeCompare(b.id)),out=[];
  for(const r of eligible)if(enabled.has('NEAR')||(enabled.has('CENTERLINE')&&r.type==='line')){
   let p;try{p=closest(r,point);}catch{continue;}if(!p)continue;
   if(enabled.has('NEAR'))out.push({id:r.id+'|NEAR',entityId:r.entityId,kind:'NEAR',point:p});
   if(enabled.has('CENTERLINE')&&r.type==='line')out.push({id:r.id+'|CENTERLINE',entityId:r.entityId,kind:'CENTERLINE',point:p});
  }
  if(enabled.has('INT'))for(let i=0;i<eligible.length;i++)for(let j=i+1;j<eligible.length;j++){
   const a=eligible[i],b=eligible[j];if(!axes.every(k=>a.box.min[k]<=b.box.max[k]+EPS&&b.box.min[k]<=a.box.max[k]+EPS))continue;
   const points=a.type==='line'&&b.type==='line'?lineLine(a,b):a.type==='conic'&&b.type==='line'?lineConic(b,a):a.type==='line'&&b.type==='conic'?lineConic(a,b):intersectSpatialCurves(a,b,lineConic);
   points.forEach((p,k)=>out.push({id:a.id+'|'+b.id+'|INT|'+k,entityId:a.entityId,entityIds:[a.entityId,b.entityId],kind:'INT',point:p}));
  }
  return {rows:out,visited:eligible.length};
 }
 return {resolve,features,warnings,curveCount:rows.length};
}

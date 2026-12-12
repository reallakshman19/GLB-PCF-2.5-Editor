import {dot3,cross3,conicPoint} from '../../geometry/cad/affine3d.js';
import {intersectNativeConics,intersectNativeSplineLine,intersectNativeSplineConic,intersectNativeSplines,evaluateSpline,projectNativeConic} from '../../geometry/cad/native-curves.js';
const EPS=1e-7,add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:(a.z??0)+(b.z??0)}),scale=(a,s)=>({x:a.x*s,y:a.y*s,z:(a.z??0)*s}),sub=(a,b)=>add(a,scale(b,-1)),len=a=>Math.hypot(a.x,a.y,a.z??0),dist=(a,b)=>len(sub(a,b)),unit=a=>len(a)>1e-14?scale(a,1/len(a)):null;
function frame(origin,u,v){const x=unit(u),n=x&&unit(cross3(x,v));if(!n)return null;const y=cross3(n,x),vec=p=>({x:dot3(p,x),y:dot3(p,y),z:0}),point=p=>vec(sub(p,origin));return {origin,x,y,n,vec,point,conic:b=>({...b,center:point(b.center),u:vec(b.u),v:vec(b.v)}),spline:g=>({...g,controlPoints:g.controlPoints.map(point)})};}
const validConic=(b,p)=>dist(projectNativeConic(b,p).point,p)<=EPS;
function conics(a,b,lineConic){
 const A=a.basis,B=b.basis,fa=frame(A.center,A.u,A.v),fb=frame(B.center,B.u,B.v);if(!fa||!fb)return [];
 const d=cross3(fa.n,fb.n),dd=dot3(d,d);
 if(dd<1e-20){if(Math.abs(dot3(sub(B.center,A.center),fa.n))>EPS)return [];return intersectNativeConics(fa.conic(A),fa.conic(B)).map(h=>conicPoint(A,h.parameter)).filter(p=>validConic(B,p));}
 const k=dot3(fb.n,sub(B.center,A.center)),q=add(A.center,scale(cross3(d,fa.n),k/dd)),dir=unit(d),span=len(A.u)+len(A.v)+dist(A.center,q)+1;
 return lineConic({a:add(q,scale(dir,-span)),b:add(q,scale(dir,span))},a).filter(p=>validConic(B,p));
}
function fromSpline(g,other){const origin=g.controlPoints[0],ps=[...g.controlPoints,...other],d=ps.map(p=>sub(p,origin)).sort((a,b)=>len(b)-len(a))[0];if(!d||!unit(d))return null;const v=ps.map(p=>sub(p,origin)).sort((a,b)=>len(cross3(d,b))-len(cross3(d,a)))[0];return frame(origin,d,v)||frame(origin,d,Math.abs(d.x)<.9*len(d)?{x:1,y:0,z:0}:{x:0,y:1,z:0});}
const uniq=points=>points.filter((p,i)=>points.findIndex(q=>dist(p,q)<=EPS)===i);
export function intersectSpatialCurves(a,b,lineConic){
 try{
  if(a.type==='conic'&&b.type==='conic')return uniq(conics(a,b,lineConic));
  if(b.type==='spline'&&a.type!=='spline')[a,b]=[b,a];
  if(a.type!=='spline')return [];
  const g=a.geometry;
  if(b.type==='line'){const f=fromSpline(g,[b.a,b.b]);if(!f)return [];const d=sub(b.b,b.a),dd=dot3(d,d);return uniq(intersectNativeSplineLine(f.spline(g),f.point(b.a),f.point(b.b)).map(h=>evaluateSpline(g,h.parameter)).filter(p=>{const t=dot3(sub(p,b.a),d)/dd;return t>=-1e-9&&t<=1+1e-9&&dist(p,add(b.a,scale(d,t)))<=EPS;}));}
  if(b.type==='conic'){const f=frame(b.basis.center,b.basis.u,b.basis.v);if(!f)return [];return uniq(intersectNativeSplineConic(f.spline(g),f.conic(b.basis)).map(h=>evaluateSpline(g,h.parameter)).filter(p=>validConic(b.basis,p)));}
  if(b.type==='spline'){const f=fromSpline(g,b.geometry.controlPoints);if(!f)return [];const result=intersectNativeSplines(f.spline(g),f.spline(b.geometry));return uniq(result.hits.map(h=>[evaluateSpline(g,h.parameterA),evaluateSpline(b.geometry,h.parameterB)]).filter(([p,q])=>dist(p,q)<=EPS).map(([p,q])=>scale(add(p,q),.5)));}
 }catch{return [];}return [];
}

import {reconstructContours,assembleContours,pointInContour,nativeContourCurve,contourSegmentEntity} from './cad-contours.js';
import {bulgeArc,conicPickOffset,projectNativeConic,projectNativeSpline,nativeSplineSubcurve,intersectNativeSplines,intersectNativeLineConic,intersectNativeConics,intersectNativeSplineLine,intersectNativeSplineConic} from '../../geometry/cad/native-curves.js';
import {conicBasis,conicPoint,nativeConicInterval} from '../../geometry/cad/affine3d.js';
import {intersectLineLine} from './cad-intersections.js';
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),clamp=t=>Math.max(0,Math.min(1,t));
const combine=(op,a,b)=>op==='union'?a||b:op==='intersection'?a&&b:op==='difference'?a&&!b:a!==b;
function evaluator(s){
 const e=contourSegmentEntity(s),g=e.geometry;
 if(e.type==='LINE'){
  const a=s.p1,b=s.p2,dx=b.x-a.x,dy=b.y-a.y,dd=dx*dx+dy*dy;
  return {e,at:t=>({x:a.x+t*dx,y:a.y+t*dy,z:a.z??0,dx,dy}),
   project:q=>{const t=clamp(((q.x-a.x)*dx+(q.y-a.y)*dy)/dd);return {t,distance:distance(q,{x:a.x+t*dx,y:a.y+t*dy})};},
   piece:(a,b)=>({type:'LINE',geometry:{start:{x:s.p1.x+a*dx,y:s.p1.y+a*dy,z:s.p1.z??0},end:{x:s.p1.x+b*dx,y:s.p1.y+b*dy,z:s.p1.z??0}}})};
 }
 if(e.type==='SPLINE'){
  const f=nativeContourCurve(s),lo=g.knots[g.degree],hi=g.knots[g.controlPoints.length],start=s.reversed?hi:lo,du=(hi-lo)*(s.reversed?-1:1);
  return {e,at:f.at,project:q=>{const h=projectNativeSpline(g,q,{projectXY:true,tolerance:1e-10,maxNodes:4096});return {t:clamp((h.parameter-start)/du),distance:h.distance};},
   piece:(a,b)=>({type:'SPLINE',geometry:nativeSplineSubcurve(g,Math.min(start+a*du,start+b*du),Math.max(start+a*du,start+b*du)),attributes:{flags:8|(g.weights?.length?4:0)}})};
 }
 const basis=conicBasis(e),reversed=s.native?Boolean(s.reversed):s.bulge<0;
 const start=basis.start+(reversed?basis.sweep:0),sweep=basis.sweep*(reversed?-1:1),oriented={...basis,start,sweep};
 return {e,basis,at:t=>{const a=start+t*sweep,q=conicPoint(basis,a);return {...q,dx:sweep*(-basis.u.x*Math.sin(a)+basis.v.x*Math.cos(a)),dy:sweep*(-basis.u.y*Math.sin(a)+basis.v.y*Math.cos(a))};},
  project:q=>{const h=projectNativeConic(oriented,q,{projectXY:true});return {t:clamp(conicPickOffset(oriented,q)/Math.abs(sweep)),distance:h.distance};},
  piece:(a,b)=>nativeConicInterval(e,basis,(reversed?1-b:a)*basis.sweep,(reversed?1-a:b)*basis.sweep)};
}
function discreteHits(a,b,tol){
 const A=a.e,B=b.e,as=A.type==='SPLINE',bs=B.type==='SPLINE',al=A.type==='LINE',bl=B.type==='LINE';
 if(as&&bs){
  const r=intersectNativeSplines(A.geometry,B.geometry,{tolerance:tol*.1});
  if(!r.complete)throw Error('Spline intersection numerical resolution incomplete');
  return r.hits.map(h=>h.point);
 }
 if(al&&bl){const h=intersectLineLine(A.geometry.start,A.geometry.end,B.geometry.start,B.geometry.end,{asSegments:true});return h?[h.point]:[];}
 if(as||bs){const s=as?A:B,o=as?b:a;return (o.e.type==='LINE'?intersectNativeSplineLine(s.geometry,o.e.geometry.start,o.e.geometry.end):intersectNativeSplineConic(s.geometry,o.basis)).map(h=>h.point);}
 if(al||bl){const l=al?A:B,c=al?b:a;return intersectNativeLineConic(l.geometry.start,l.geometry.end,c.basis).map(h=>h.point);}
 return intersectNativeConics(a.basis,b.basis).map(h=>h.point);
}
/** Native edge arrangement for two valid horizontal regions, including holes.
 * Curves are split at native intersections; no display tessellation is used.
 * Result consists of finite native boundary entities, source operands are untouched.
 */
export function booleanRegions(left,right,operation='union',{tolerance=1e-7}={}){
 if(!['union','intersection','difference','xor'].includes(operation))throw Error('Unknown Boolean operation');
 if(!(tolerance>0&&Number.isFinite(tolerance)))throw Error('Positive Boolean tolerance required');
 const regions=[reconstructContours(left,tolerance),reconstructContours(right,tolerance)];
 if(regions.some(r=>!r.complete||!r.loops.length))throw Error('Boolean requires closed, non-self-intersecting input regions');
 const z=regions[0].loops[0].elevation;
 if(regions.some(r=>r.loops.some(l=>Math.abs(l.elevation-z)>tolerance)))throw Error('Boolean regions must share a horizontal plane');
 const contains=(q,r)=>Boolean(r.loops.reduce((n,l)=>n+(pointInContour(q,l)?1:0),0)%2);
 const groups=regions.map(r=>r.loops.flatMap(l=>l.segments).map(s=>({s,...evaluator(s),cuts:[0,1]})));
 const add=(e,q)=>{const h=e.project(q);if(h.distance<=tolerance*2&&h.t>1e-10&&h.t<1-1e-10&&!e.cuts.some(t=>Math.abs(t-h.t)<1e-10))e.cuts.push(h.t);};
 for(const a of groups[0])for(const b of groups[1]){
  // Endpoints also split collinear/coincident intervals, not just isolated crossings.
  for(const q of [a.s.p1,a.s.p2])add(b,q);
  for(const q of [b.s.p1,b.s.p2])add(a,q);
  for(const q of discreteHits(a,b,tolerance)){add(a,q);add(b,q);}
 }
 const edges=[];
 for(const e of groups.flat()){
  e.cuts.sort((a,b)=>a-b);
  for(let i=1;i<e.cuts.length;i++){
   const a=e.cuts[i-1],b=e.cuts[i],p=e.at(a),q=e.at(b),m=e.at((a+b)/2),speed=Math.hypot(m.dx,m.dy);
   if(distance(p,q)<=tolerance||!(speed>0))continue;
   const step=Math.min(distance(p,q)*.01,tolerance*.25);
   const l={x:m.x-m.dy/speed*step,y:m.y+m.dx/speed*step},r={x:m.x+m.dy/speed*step,y:m.y-m.dx/speed*step};
   if(l.x===r.x&&l.y===r.y)throw Error('Boolean tolerance below coordinate resolution');
   const inL=combine(operation,contains(l,regions[0]),contains(l,regions[1])),inR=combine(operation,contains(r,regions[0]),contains(r,regions[1]));
   if(inL===inR)continue;
   if(edges.some(x=>distance(x.mid,m)<=tolerance&&((distance(x.p1,p)<=tolerance&&distance(x.p2,q)<=tolerance)||(distance(x.p1,q)<=tolerance&&distance(x.p2,p)<=tolerance))))continue;
   const piece=e.piece(a,b);edges.push({entity:piece,p1:p,p2:q,mid:m});
  }
 }
 const entities=edges.map((e,i)=>({...e.entity,id:'boolean:'+i}));
 if(!entities.length)return {entities:[],area:0,perimeter:0,loops:[],method:'native-edge-arrangement'};
 const result=reconstructContours(entities,tolerance*4);
 // Do not silently turn a branched/tangent result into a different region.
 if(!result.complete)throw Error('Boolean output contains unresolved topology: '+result.issues.map(x=>x.code).join(', '));
 return {entities,area:result.areaMm2,perimeter:result.perimeterMm,loops:result.loops,method:'native-edge-arrangement'};
}

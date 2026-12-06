import {integrate} from './cad-area-math.js';
import {reconstructContours,assembleContours,contourSegments,pointInContour,nativeContourCurve,contourSegmentEntity} from './cad-contours.js';
import {bulgeArc,conicPickOffset,projectNativeConic,projectNativeSpline,nativeSplineSubcurve,intersectNativeSplines,evaluateSpline,intersectNativeLineConic,intersectNativeConics,intersectNativeSplineLine,intersectNativeSplineConic} from '../../geometry/cad/native-curves.js';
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
  return [...r.hits.map(h=>h.point),...r.overlaps.flatMap(o=>o.a.map(u=>evaluateSpline(A.geometry,u)))];
 }
 if(al&&bl){const h=intersectLineLine(A.geometry.start,A.geometry.end,B.geometry.start,B.geometry.end,{asSegments:true});return h?[h.point]:[];}
 if(as||bs){const s=as?A:B,o=as?b:a;return (o.e.type==='LINE'?intersectNativeSplineLine(s.geometry,o.e.geometry.start,o.e.geometry.end):intersectNativeSplineConic(s.geometry,o.basis)).map(h=>h.point);}
 if(al||bl){const l=al?A:B,c=al?b:a;return intersectNativeLineConic(l.geometry.start,l.geometry.end,c.basis).map(h=>h.point);}
 return intersectNativeConics(a.basis,b.basis).map(h=>h.point);
}

/** Directed native edge arrangement. Interior is always to the left of an output edge.
 * Shared vertices may belong to multiple loops (XOR, tangencies and self crossings).
 */
function arrange(regions,operation,tolerance,{selfIntersections=false}={}){
 const contains=(q,r)=>Boolean(r.loops.reduce((n,l)=>n+(pointInContour(q,l)?1:0),0)%2);
 const groups=regions.map(r=>r.loops.flatMap(l=>l.segments).map(s=>({s,...evaluator(s),cuts:[0,1]})));
 const add=(e,q)=>{const h=e.project(q);if(h.distance<=tolerance*2&&h.t>1e-10&&h.t<1-1e-10&&!e.cuts.some(t=>Math.abs(t-h.t)<1e-10))e.cuts.push(h.t);};
 const pair=(a,b)=>{
  for(const q of [a.s.p1,a.s.p2])add(b,q);
  for(const q of [b.s.p1,b.s.p2])add(a,q);
  for(const q of discreteHits(a,b,tolerance)){add(a,q);add(b,q);}
 };
 for(const a of groups[0])for(const b of groups[1]||[])pair(a,b);
 if(selfIntersections)for(const group of groups)for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++)pair(group[i],group[j]);
 const edges=[],origin=groups[0][0]?.s.p1||{x:0,y:0};
 for(const e of groups.flat()){
  e.cuts.sort((a,b)=>a-b);
  for(let i=1;i<e.cuts.length;i++){
   const a=e.cuts[i-1],b=e.cuts[i],p=e.at(a),q=e.at(b),m=e.at((a+b)/2),speed=Math.hypot(m.dx,m.dy);
   if(distance(p,q)<=tolerance||!(speed>0))continue;
   const step=Math.min(distance(p,q)*.01,tolerance*.25);
   const l={x:m.x-m.dy/speed*step,y:m.y+m.dx/speed*step},r={x:m.x+m.dy/speed*step,y:m.y-m.dx/speed*step};
   if(l.x===r.x&&l.y===r.y)throw Error('Boolean tolerance below coordinate resolution');
   const inside=(q)=>combine(operation,contains(q,regions[0]),regions[1]?contains(q,regions[1]):false);
   const inL=inside(l),inR=inside(r);
   if(inL===inR)continue;
   if(edges.some(x=>{
    const endpoints=(distance(x.p1,p)<=tolerance&&distance(x.p2,q)<=tolerance)||(distance(x.p1,q)<=tolerance&&distance(x.p2,p)<=tolerance);
    if(!endpoints)return false;
    if(distance(x.mid,m)<=tolerance)return true;
    if(e.e.type!=='SPLINE'||x.entity.type!=='SPLINE')return false;
    // Different parameterizations need not have the same midpoint. Prove an
    // actual common native subcurve interval instead of comparing samples.
    const overlap=intersectNativeSplines(e.piece(a,b).geometry,x.entity.geometry,{tolerance:tolerance*.1});
    const g=e.piece(a,b).geometry,domain=g.knots.at(-1)-g.knots[0];
    return overlap.complete&&overlap.overlaps.reduce((n,o)=>n+o.a[1]-o.a[0],0)>=domain*(1-1e-8);
   }))continue;
   const sign=inL?1:-1,scale=Math.max(1,distance(p,origin),distance(q,origin));
   const area=integrate(t=>{const v=e.at(t);return .5*((v.x-origin.x)*v.dy-(v.y-origin.y)*v.dx);},a,b,scale*scale*1e-11)*sign;
   const length=integrate(t=>{const v=e.at(t);return Math.hypot(v.dx,v.dy);},a,b,scale*1e-11);
   const start=inL?p:q,end=inL?q:p;
   edges.push({entity:e.piece(a,b),p1:start,p2:end,mid:m,area,length,
    startAngle:Math.atan2(sign*start.dy,sign*start.dx),endAngle:Math.atan2(sign*end.dy,sign*end.dx)});
  }
 }
 const nodes=[],bins=new Map(),key=(x,y)=>x+','+y;
 const node=p=>{
  const x=Math.floor(p.x/tolerance),y=Math.floor(p.y/tolerance);
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(const n of bins.get(key(x+i,y+j))||[])if(distance(nodes[n].p,p)<=tolerance*2)return n;
  const n=nodes.length;nodes.push({p,out:[],incoming:0});const k=key(x,y);if(!bins.has(k))bins.set(k,[]);bins.get(k).push(n);return n;
 };
 for(let i=0;i<edges.length;i++){const e=edges[i];e.from=node(e.p1);e.to=node(e.p2);nodes[e.from].out.push(i);nodes[e.to].incoming++;}
 if(nodes.some(n=>n.incoming!==n.out.length))throw Error('Boolean boundary has unmatched endpoints');
 const turn=t=>((t%(2*Math.PI))+2*Math.PI)%(2*Math.PI),used=new Set(),loops=[];
 for(let seed=0;seed<edges.length;seed++){
  if(used.has(seed))continue;const chain=[];let cur=seed;
  while(!used.has(cur)){
   used.add(cur);const e=edges[cur];chain.push(e);
   const candidates=nodes[e.to].out.filter(i=>!used.has(i)||i===seed);
   if(!candidates.length)throw Error('Open Boolean boundary');
   // First clockwise outgoing edge from the reversed incoming ray keeps material on the left.
   candidates.sort((a,b)=>turn(e.endAngle+Math.PI-edges[a].startAngle)-turn(e.endAngle+Math.PI-edges[b].startAngle)||a-b);
   cur=candidates[0];
  }
  if(cur!==seed)throw Error('Ambiguous Boolean boundary traversal');
  const signedArea=chain.reduce((s,e)=>s+e.area,0),perimeter=chain.reduce((s,e)=>s+e.length,0);
  if(Math.abs(signedArea)<=tolerance*tolerance)continue;
  loops.push({entities:chain.map(e=>e.entity),edges:chain,closed:true,signedArea,area:Math.abs(signedArea),perimeter,role:signedArea>0?'outer':'hole'});
 }
 const entities=loops.flatMap(l=>l.entities).map((e,i)=>({...e,id:'boolean:'+i}));
 return {entities,area:loops.reduce((s,l)=>s+l.signedArea,0),perimeter:loops.reduce((s,l)=>s+l.perimeter,0),loops,method:'native-directed-edge-arrangement'};
}
/** Native closed region union/intersection/difference/XOR. */
export function booleanRegions(left,right,operation='union',{tolerance=1e-7}={}){
 if(!['union','intersection','difference','xor'].includes(operation))throw Error('Unknown Boolean operation');
 if(!(tolerance>0&&Number.isFinite(tolerance)))throw Error('Positive Boolean tolerance required');
 const regions=[reconstructContours(left,tolerance),reconstructContours(right,tolerance)];
 if(regions.some(r=>!r.complete||!r.loops.length))throw Error('Boolean requires closed, non-self-intersecting input regions');
 const z=regions[0].loops[0].elevation;
 if(regions.some(r=>r.loops.some(l=>Math.abs(l.elevation-z)>tolerance)))throw Error('Boolean regions must share a horizontal plane');
 return arrange(regions,operation,tolerance);
}
/** Normalize a closed offset path by even-odd fill, preserving native line/arc pieces.
 * This resolves self crossings; it does not redefine the chosen offset join policy.
 */
export function normalizeOffsetRegion(vertices,{tolerance=1e-7}={}){
 const segments=contourSegments({type:'LWPOLYLINE',geometry:{vertices,closed:true}});
 if(!segments.length)return {entities:[],loops:[],area:0,perimeter:0,method:'native-directed-edge-arrangement'};
 return arrange([{loops:[{segments}]}],'union',tolerance,{selfIntersections:true});
}

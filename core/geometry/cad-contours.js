import {hatchBoundaryEntities} from '../../geometry/cad/native-hatch.js';
import {bulgeArc,evaluateSpline,evaluateSplineDerivative,nativeSplineSubcurve,splineDirectionalExtrema,splinePairMayIntersect,projectNativeSpline,projectNativeConic,conicTrigRoots,conicContainsParameter} from '../../geometry/cad/native-curves.js';
import {conicBasis,conicPoint,nativeConicInterval} from '../../geometry/cad/affine3d.js';
import {pointDistance,findEntityIntersections,normalizeAngle} from './cad-intersections.js';
import {computePolygonAreaAndPerimeter,integrate} from './cad-area-math.js';
const TAU=2*Math.PI;
const p=(x,y,z=0)=>({x,y,z});
const valid=q=>q&&Number.isFinite(q.x)&&Number.isFinite(q.y)&&Number.isFinite(q.z??0);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0));
const mod=t=>((t%TAU)+TAU)%TAU;
function arcPoint(c,r,t){return p(c.x+r*Math.cos(t),c.y+r*Math.sin(t),c.z??0);}
export function contourSegments(entity){
 const g=entity.geometry||{},out=[];
 if(entity.state?.deleted)return out;
 if(entity.type==='HATCH')return hatchBoundaryEntities(entity).flatMap(e=>contourSegments(e).map(s=>({...s,entity})));
 const n=g.extrusion;
 if(n&&(Math.abs(n.x??0)>1e-10||Math.abs(n.y??0)>1e-10||Math.abs((n.z??1)-1)>1e-10))return out;
 const add=(a,b,bulge=0)=>{if(valid(a)&&valid(b)&&Number.isFinite(bulge)&&dist(a,b)>1e-12)out.push({entity,p1:{...a},p2:{...b},bulge});};
 if(entity.type==='LINE')add(g.start,g.end);
 else if(['ARC','CIRCLE'].includes(entity.type)&&valid(g.center)&&g.radius>0){
  const start=entity.type==='CIRCLE'?0:(g.startAngle??0)*Math.PI/180;
  const sweep=entity.type==='CIRCLE'?TAU:mod(((g.endAngle??360)-(g.startAngle??0))*Math.PI/180)||TAU;
  // Split full turns into two finite bulges, retain ordinary arcs intact.
  const count=sweep>=TAU-1e-10?2:1;
  for(let j=0;j<count;j++)add(arcPoint(g.center,g.radius,start+sweep*j/count),arcPoint(g.center,g.radius,start+sweep*(j+1)/count),Math.tan(sweep/count/4));
 }else if(entity.type==='ELLIPSE'){
  try{
   const b=conicBasis(entity),count=Math.max(2,Math.ceil(Math.abs(b.sweep)/(Math.PI/2)));
   if(b.sweep<0||Math.abs(b.u.z??0)>1e-10||Math.abs(b.v.z??0)>1e-10)return [];
   for(let j=0;j<count;j++){
    const piece=nativeConicInterval(entity,b,b.sweep*j/count,b.sweep*(j+1)/count),basis=conicBasis(piece);
    out.push({entity,p1:conicPoint(basis,basis.start),p2:conicPoint(basis,basis.start+basis.sweep),bulge:0,native:piece});
   }
  }catch{return [];}
 }else if(entity.type==='SPLINE'){
  try{
   if(!g.controlPoints?.length||g.controlPoints.some(q=>Math.abs((q.z??0)-(g.controlPoints[0].z??0))>1e-10))return [];
   const cuts=[...new Set([...splineDirectionalExtrema(g,{x:1,y:0}),...splineDirectionalExtrema(g,{x:0,y:1})])].sort((a,b)=>a-b);
   for(let j=1;j<cuts.length;j++){
    if(cuts[j]-cuts[j-1]<=Number.EPSILON*Math.max(Math.abs(cuts[j]),1))continue;
    const geometry=nativeSplineSubcurve(g,cuts[j-1],cuts[j]),a=evaluateSpline(geometry,cuts[j-1]),b=evaluateSpline(geometry,cuts[j]);
    if(dist(a,b)>1e-12)out.push({entity,p1:a,p2:b,bulge:0,native:{type:'SPLINE',geometry}});
   }
  }catch{return [];}
 }else if(['LWPOLYLINE','POLYLINE'].includes(entity.type)&&!(entity.attributes?.flags&(8|16|64))&&!g.is3D){
  const v=(g.vertices||[]).map(q=>({...q,z:g.elevation??q.z??0}));
  if(g.closed&&v.length===2&&!(Number(v[0].bulge)||0)&&!(Number(v[1].bulge)||0))add(v[0],v[1],0);
  else for(let j=0;j<(g.closed?v.length:v.length-1);j++)add(v[j],v[(j+1)%v.length],Number(v[j].bulge)||0);
 }
 return out;
}
function reverse(s){return {...s,p1:s.p2,p2:s.p1,bulge:-s.bulge,reversed:!s.reversed};}
/** Deterministic, tolerance-bounded spatial hashing; does not chain-snap distant endpoints. */
export function assembleContours(segments,tolerance=1e-3){
 if(!(tolerance>0&&Number.isFinite(tolerance)))throw Error('Positive finite contour tolerance required');
 const nodes=[],bins=new Map(),edges=[],issues=[],chains=[];
 const key=(x,y,z)=>x+','+y+','+z;
 function node(q){
  const a=Math.floor(q.x/tolerance),b=Math.floor(q.y/tolerance),c=Math.floor((q.z??0)/tolerance);
  let best=-1,d=tolerance;
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++)for(const id of bins.get(key(a+x,b+y,c+z))||[]){
   const candidate=nodes[id];if(candidate.points.every(v=>dist(v,q)<=tolerance)){const v=dist(candidate.point,q);if(v<=d&&(best<0||v<d||id<best)){best=id;d=v;}}
  }
  if(best>=0){nodes[best].points.push(q);return best;}
  const id=nodes.length,k=key(a,b,c);nodes.push({point:q,points:[q],edges:[]});if(!bins.has(k))bins.set(k,[]);bins.get(k).push(id);return id;
 }
 const collapsed=[];
 for(const s of segments){
  const a=node(s.p1),b=node(s.p2),id=edges.length;
  if(a===b){collapsed.push({s,nodeId:a});continue;}
  edges.push({a,b,s});nodes[a].edges.push(id);nodes[b].edges.push(id);
 }
 for(const {s,nodeId} of collapsed){
  if(!s.bulge&&!s.native&&nodes[nodeId].edges.length>=2)continue;
  issues.push({code:'collapsed-edge',entityId:s.entity.id});
 }
 const visited=new Set(),used=new Set();
 for(let seed=0;seed<nodes.length;seed++){
  if(visited.has(seed)||!nodes[seed].edges.length)continue;
  const stack=[seed],component=[];visited.add(seed);
  while(stack.length){const n=stack.pop();component.push(n);for(const id of nodes[n].edges){const e=edges[id],other=e.a===n?e.b:e.a;if(!visited.has(other)){visited.add(other);stack.push(other);}}}
  const branch=component.some(n=>nodes[n].edges.length>2);
  if(branch){issues.push({code:'branching-contour',entityIds:[...new Set(component.flatMap(n=>nodes[n].edges.map(id=>edges[id].s.entity.id)))]});continue;}
  const ends=component.filter(n=>nodes[n].edges.length===1);
  let current=ends.length?Math.min(...ends):Math.min(...component),first=current;
  const chain=[];
  while(true){
   const id=nodes[current].edges.find(i=>!used.has(i));if(id==null)break;
   used.add(id);const e=edges[id],forward=e.a===current,s=forward?e.s:reverse(e.s),next=forward?e.b:e.a;
   chain.push(s.native?{...s}:{...s,p1:{...nodes[current].point},p2:{...nodes[next].point}});current=next;
  }
  if(!chain.length)continue;
  const closed=current===first,vertices=chain.map(s=>({...s.p1,bulge:s.bulge}));
  if(!closed)vertices.push({...chain.at(-1).p2,bulge:0});
  chains.push({segments:chain,vertices,closed,entities:[...new Set(chain.map(s=>s.entity))]});
 }
 return {chains,issues};
}
export function contourSegmentEntity(s){
 if(s.native)return s.native;
 if(!s.bulge)return {type:'LINE',geometry:{start:s.p1,end:s.p2}};
 const a=bulgeArc(s.p1,s.p2,s.bulge),u=a.startAngle,v=u+a.sweep;
 return {type:'ARC',geometry:{center:a.center,radius:a.radius,startAngle:(a.sweep>0?u:v)*180/Math.PI,endAngle:(a.sweep>0?v:u)*180/Math.PI}};
}
function onArc(q,a,tol){
 return Math.abs(pointDistance(q,a.center)-a.radius)<=tol && mod((Math.atan2(q.y-a.center.y,q.x-a.center.x)-a.startAngle)*Math.sign(a.sweep))<=Math.abs(a.sweep)+tol/a.radius;
}
function overlap(a,b,tol){
 if(a.native||b.native)return false; // native coincident/contact checks handled below
 if(!a.bulge&&!b.bulge){
  const dx=a.p2.x-a.p1.x,dy=a.p2.y-a.p1.y,L=Math.hypot(dx,dy);
  const perpendicular=q=>Math.abs(dx*(q.y-a.p1.y)-dy*(q.x-a.p1.x))/L;
  if(perpendicular(b.p1)>tol||perpendicular(b.p2)>tol)return false;
  const t=q=>((q.x-a.p1.x)*dx+(q.y-a.p1.y)*dy)/L;
  const x=t(b.p1),y=t(b.p2);return Math.min(L,Math.max(x,y))-Math.max(0,Math.min(x,y))>tol;
 }
 if(a.bulge&&b.bulge){
  const A=bulgeArc(a.p1,a.p2,a.bulge),B=bulgeArc(b.p1,b.p2,b.bulge);
  if(pointDistance(A.center,B.center)>tol||Math.abs(A.radius-B.radius)>tol)return false;
  const interior=(q,c)=>onArc(q,c,tol)&&pointDistance(q,arcPoint(c.center,c.radius,c.startAngle))>tol&&pointDistance(q,arcPoint(c.center,c.radius,c.startAngle+c.sweep))>tol;
  return [a.p1,a.p2,arcPoint(A.center,A.radius,A.startAngle+A.sweep/2)].some(q=>interior(q,B))||[b.p1,b.p2,arcPoint(B.center,B.radius,B.startAngle+B.sweep/2)].some(q=>interior(q,A));
 }
 return false;
}
/** Shared normalized parameter evaluator for native contour segments. */
export function nativeContourCurve(s){
 if(!s.native)return null;
 const e=s.native,g=e.geometry;
 if(e.type==='ELLIPSE'){
  const b=conicBasis(e),start=b.start+(s.reversed?b.sweep:0),sweep=b.sweep*(s.reversed?-1:1);
  return {at:t=>{const v=start+sweep*t,q=conicPoint(b,v);return {...q,dx:sweep*(-b.u.x*Math.sin(v)+b.v.x*Math.cos(v)),dy:sweep*(-b.u.y*Math.sin(v)+b.v.y*Math.cos(v))};},
   extrema:n=>{const a=n.x*b.u.x+n.y*b.u.y,c=n.x*b.v.x+n.y*b.v.y,t=Math.atan2(c,a);return [t,t+Math.PI].map(x=>mod((x-start)*Math.sign(sweep))/Math.abs(sweep)).filter(x=>x>1e-12&&x<1-1e-12);},
   cuts:(n,k)=>{const a=n.x*b.u.x+n.y*b.u.y,c=n.x*b.v.x+n.y*b.v.y,z=n.x*b.center.x+n.y*b.center.y-k;return conicTrigRoots(z,a,c,0,0).map(x=>mod((x-start)*Math.sign(sweep))/Math.abs(sweep)).filter(x=>x>1e-12&&x<1-1e-12);}};
 }
 const lo=g.knots[g.degree],hi=g.knots[g.controlPoints.length],start=s.reversed?hi:lo,du=(hi-lo)*(s.reversed?-1:1);
 return {at:t=>{const q=evaluateSplineDerivative(g,start+t*du);return {...q.point,dx:q.derivative.x*du,dy:q.derivative.y*du};},
  extrema:n=>splineDirectionalExtrema(g,n).map(x=>(x-start)/du).filter(x=>x>1e-12&&x<1-1e-12),
  cuts:(n,k)=>{const ts=[0,...splineDirectionalExtrema(g,n).map(x=>(x-start)/du).filter(x=>x>0&&x<1),1].sort((a,b)=>a-b),out=[];
   const f=t=>{const p=evaluateSpline(g,start+t*du);return n.x*p.x+n.y*p.y-k;};
   for(let i=1;i<ts.length;i++){let a=ts[i-1],b=ts[i],fa=f(a),fb=f(b);if(Math.abs(fa)<1e-12&&a>0)out.push(a);if(fa*fb>=0)continue;for(let j=0;j<50;j++){const m=(a+b)/2,fm=f(m);if(Math.sign(fm)===Math.sign(fa)){a=m;fa=fm;}else b=m;}out.push((a+b)/2);}return out;}};
}
function curveContact(A,B,tol,adj){
 const shared=adj?[A.p1,A.p2].filter(p=>[B.p1,B.p2].some(q=>dist(p,q)<=tol)):[];
 if(A.native?.type==='SPLINE'&&B.native?.type==='SPLINE')return splinePairMayIntersect(A.native.geometry,B.native.geometry,tol,shared);
 // Native coincidence returns no discrete intersections; probe interior points as an additional overlap diagnostic.
 const check=(a,b)=>{
  if(!a.native&&!b.native)return false;
  const c=nativeContourCurve(a),q=c?c.at(.5):a.bulge?(()=>{const x=bulgeArc(a.p1,a.p2,a.bulge);return arcPoint(x.center,x.radius,x.startAngle+x.sweep/2);})():p((a.p1.x+a.p2.x)/2,(a.p1.y+a.p2.y)/2,a.p1.z??0);
  const e=contourSegmentEntity(b);
  let d;
  if(e.type==='SPLINE')d=projectNativeSpline(e.geometry,q,{projectXY:true,tolerance:tol*.01,maxNodes:2048}).distance;
  else if(e.type==='ARC'||e.type==='ELLIPSE')d=projectNativeConic(conicBasis(e),q,{projectXY:true}).distance;
  else{const dx=b.p2.x-b.p1.x,dy=b.p2.y-b.p1.y,t=Math.max(0,Math.min(1,((q.x-b.p1.x)*dx+(q.y-b.p1.y)*dy)/(dx*dx+dy*dy)));d=Math.hypot(q.x-b.p1.x-t*dx,q.y-b.p1.y-t*dy);}
  return d<=tol&&!shared.some(p=>dist(p,q)<=tol);
 };
 return check(A,B)||check(B,A);
}
// Ray parity for native monotone pieces and circular edges using unified half-open rule (y > q.y).
function segmentRayCrossings(s,qy,hits){
 if(s.native){
  const c=nativeContourCurve(s),ts=[0,...c.extrema({x:0,y:1}),1].sort((a,b)=>a-b);
  for(let i=1;i<ts.length;i++){
   let a=ts[i-1],b=ts[i];const ya=c.at(a).y-qy,yb=c.at(b).y-qy;
   if((ya>0)===(yb>0))continue;
   const sign=ya>0;
   for(let j=0;j<52;j++){const m=(a+b)/2;if((c.at(m).y-qy>0)===sign)a=m;else b=m;}
   hits.push(c.at((a+b)/2).x);
  }return;
 }
 if(!s.bulge){
  const a=s.p1,b=s.p2;
  if((a.y>qy)!==(b.y>qy))hits.push(a.x+(b.x-a.x)*(qy-a.y)/(b.y-a.y));
  return;
 }
 const a=bulgeArc(s.p1,s.p2,s.bulge);if(!a)return;
 const lo=a.startAngle,hi=lo+a.sweep,ts=[0,1];
 for(let k=Math.floor((Math.min(lo,hi)-Math.PI/2)/Math.PI);k<=Math.ceil((Math.max(lo,hi)-Math.PI/2)/Math.PI);k++){const t=(Math.PI/2+k*Math.PI-lo)/a.sweep;if(t>1e-12&&t<1-1e-12)ts.push(t);}
 ts.sort((a,b)=>a-b);
 for(let i=1;i<ts.length;i++){
  let l=ts[i-1],h=ts[i];
  const pos=t=>t===0?s.p1:t===1?s.p2:arcPoint(a.center,a.radius,lo+a.sweep*t);
  const yl=pos(l).y-qy,yh=pos(h).y-qy;
  if((yl>0)===(yh>0))continue;
  const sign=yl>0;
  for(let j=0;j<52;j++){const m=(l+h)/2;if((pos(m).y-qy>0)===sign)l=m;else h=m;}
  hits.push(pos((l+h)/2).x);
 }
}
export function pointInContour(q,chain){
 const hits=[];
 for(const s of chain.segments)segmentRayCrossings(s,q.y,hits);
 let crossings=0;for(const x of hits)if(x>q.x)crossings++;
 return Boolean(crossings%2);
}
function loopBounds(c){
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 const addP=q=>{minX=Math.min(minX,q.x);maxX=Math.max(maxX,q.x);minY=Math.min(minY,q.y);maxY=Math.max(maxY,q.y);};
 for(const s of c.segments){
  addP(s.p1);addP(s.p2);
  if(s.native){const f=nativeContourCurve(s);for(const n of [{x:1,y:0},{x:0,y:1}])for(const t of f.extrema(n))addP(f.at(t));}
  else if(s.bulge){
   const a=bulgeArc(s.p1,s.p2,s.bulge);
   if(a)for(let k=Math.floor((Math.min(a.startAngle,a.startAngle+a.sweep))/(Math.PI/2));k<=Math.ceil((Math.max(a.startAngle,a.startAngle+a.sweep))/(Math.PI/2));k++){const ang=k*Math.PI/2,t=(ang-a.startAngle)/a.sweep;if(t>0&&t<1)addP(arcPoint(a.center,a.radius,ang));}
  }
 }
 return {minX,minY,maxX,maxY};
}
function loopProbePoint(c,tol){
 const b=c.bounds,h=b.maxY-b.minY;
 for(const f of [.5,.37,.63,.23,.77]){
  const y=b.minY+h*f;
  if(c.vertices.some(v=>Math.abs(v.y-y)<=tol*.01))continue;
  const xs=[];for(const s of c.segments)segmentRayCrossings(s,y,xs);
  xs.sort((u,v)=>u-v);
  for(let k=0;k+1<xs.length;k+=2)if(xs[k+1]-xs[k]>tol)return {x:(xs[k]+xs[k+1])/2,y,z:c.elevation};
 }
 return c.vertices[0];
}
export function reconstructContours(entities,tolerance=1e-3){
 const segments=[],unsupported=[];
 for(const e of entities||[]){if(!e||e.state?.deleted)continue;const s=contourSegments(e);if(!s.length)unsupported.push(e.id||e.handle||e.type);else segments.push(...s);}
 const result=assembleContours(segments,tolerance),issues=[...result.issues,...unsupported.map(entityId=>({code:'unsupported-boundary',entityId}))];
 const loops=result.chains.filter(c=>c.closed),open=result.chains.filter(c=>!c.closed);
 for(const c of open)issues.push({code:'open-contour',entityIds:c.entities.map(e=>e.id)});
 for(const c of loops){const z=c.vertices[0].z??0;if(c.vertices.some(v=>Math.abs((v.z??0)-z)>tolerance))issues.push({code:'nonplanar-contour'});c.elevation=z;}
 // Distinct elevations are independent planes, not nested holes.
 const bad=new Set();
 for(let i=0;i<loops.length;i++)for(let j=i;j<loops.length;j++){
  const a=loops[i],b=loops[j];if(Math.abs(a.elevation-b.elevation)>tolerance)continue;
  let conflict=false;
  for(let m=0;m<a.segments.length&&!conflict;m++)for(let n=i===j?m+1:0;n<b.segments.length&&!conflict;n++){
   const A=a.segments[m],B=b.segments[n],adj=i===j&&(n===m+1||(m===0&&n===a.segments.length-1));
   if(overlap(A,B,tolerance)||curveContact(A,B,tolerance,adj)){conflict=true;break;}
   const hits=findEntityIntersections(contourSegmentEntity(A),contourSegmentEntity(B),{asSegments:true});
   if(hits.some(h=>!adj||!([A.p1,A.p2].some(p=>pointDistance(p,h)<=tolerance)&&[B.p1,B.p2].some(p=>pointDistance(p,h)<=tolerance))))conflict=true;
  }
  if(conflict){bad.add(i);bad.add(j);issues.push({code:'intersecting-or-overlapping-contours',loops:[i,j]});}
 }
 let area=0,perimeter=0;
 for(let i=0;i<loops.length;i++){
  const c=loops[i],origin=c.vertices[0],local=c.vertices.map(v=>({...v,x:v.x-origin.x,y:v.y-origin.y})),m=computePolygonAreaAndPerimeter(local,true);
  if(c.segments.some(s=>s.native)){
   let signed=0,length=0;
   for(const s of c.segments){
    const f=nativeContourCurve(s);
    if(f){
     const scale=Math.max(1,dist(s.p1,origin),dist(s.p2,origin),dist(s.p1,s.p2));
     signed+=integrate(t=>{const q=f.at(t);return .5*((q.x-origin.x)*q.dy-(q.y-origin.y)*q.dx);},0,1,scale*scale*1e-10);
     length+=integrate(t=>{const q=f.at(t);return Math.hypot(q.dx,q.dy);},0,1,scale*1e-10);
    }else{
     const a={...s.p1,x:s.p1.x-origin.x,y:s.p1.y-origin.y},b={...s.p2,x:s.p2.x-origin.x,y:s.p2.y-origin.y},arc=s.bulge?bulgeArc(a,b,s.bulge):null;
     signed+=.5*(a.x*b.y-a.y*b.x)+(arc?.radius**2*(arc?.sweep-Math.sin(arc?.sweep))/2||0);
     length+=arc?arc.radius*Math.abs(arc.sweep):dist(a,b);
    }
   }
   // Tolerance-matched endpoints are joined by explicit short straight connectors.
   for(let j=0;j<c.segments.length;j++){const a=c.segments[j].p2,b=c.segments[(j+1)%c.segments.length].p1;signed+=.5*((a.x-origin.x)*(b.y-origin.y)-(a.y-origin.y)*(b.x-origin.x));length+=dist(a,b);}
   c.area=Math.abs(signed);c.perimeter=length;
  }else{c.area=m.areaMm2;c.perimeter=m.perimeterMm;}
  perimeter+=c.perimeter;
  c.bounds=loopBounds(c);
  if(bad.has(i)){c.role='ambiguous';continue;}
 }
 const probes=loops.map(c=>bad.has(loops.indexOf(c))?c.vertices[0]:loopProbePoint(c,tolerance));
 for(let i=0;i<loops.length;i++){
  const c=loops[i];if(bad.has(i))continue;
  const q=probes[i],cb=c.bounds;
  c.depth=loops.reduce((n,b,j)=>{
   if(j===i||bad.has(j)||Math.abs(c.elevation-b.elevation)>tolerance||c.area>=b.area)return n;
   const bb=b.bounds;if(cb.minX<bb.minX-tolerance||cb.maxX>bb.maxX+tolerance||cb.minY<bb.minY-tolerance||cb.maxY>bb.maxY+tolerance)return n;
   return n+(pointInContour(q,b)?1:0);
  },0);
  c.role=c.depth%2?'hole':'outer';area+=(c.depth%2?-1:1)*c.area;
 }
 const complete=issues.length===0;
 return {...result,loops,open,issues,areaMm2:complete?area:null,perimeterMm:perimeter,partialArea:area,complete};
}
export function contourMeasurement(entities,tolerance=1e-3){
 const c=reconstructContours(entities,tolerance);
 return {...c,entityType:'CONTOURS',areaM2:c.areaMm2==null?null:c.areaMm2/1e6,method:c.loops.some(l=>l.segments.some(s=>s.native))?'native-parametric-contours':'native-line-arc-contours'};
}

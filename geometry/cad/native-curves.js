export function bulgeArc(a,b,bulge) {
  const dx=b.x-a.x,dy=b.y-a.y,chord=Math.hypot(dx,dy);
  if(!Number.isFinite(bulge))throw new Error('Invalid finite bulge');
  if(chord===0 || bulge===0)return null;
  const offset=chord*(1-bulge*bulge)/(4*bulge);
  const center={x:(a.x+b.x)/2-dy/chord*offset,y:(a.y+b.y)/2+dx/chord*offset,z:a.z??0};
  return {center,radius:chord*(1+bulge*bulge)/(4*Math.abs(bulge)),startAngle:Math.atan2(a.y-center.y,a.x-center.x),sweep:4*Math.atan(bulge)};
}
export function sampleBulge(a,b,bulge,segments=32) {
  const arc=bulgeArc(a,b,bulge);if(!arc)return [{...a},{...b}];
  const count=Math.max(4,2*Math.ceil(Math.abs(arc.sweep)/Math.PI*segments/4)),out=[];
  for(let i=0;i<=count;i++) {
    const t=i/count,angle=arc.startAngle+t*arc.sweep;
    out.push({x:arc.center.x+arc.radius*Math.cos(angle),y:arc.center.y+arc.radius*Math.sin(angle),z:(a.z??0)+t*((b.z??0)-(a.z??0))});
  }
  out[0]={...a};out[out.length-1]={...b};return out;
}
/** Rational de Boor evaluation uses native degree, knot domain and homogeneous weights. */
function homogeneousSpline(g){
 const p=g.degree,n=g.controlPoints.length-1,k=g.knots,w=g.weights||[];
 if(!Number.isInteger(p)||p<1||n<p||k.length!==n+p+2||k.some((v,i)=>!Number.isFinite(v)||(i>0&&v<k[i-1]))||
   (w.length&&(w.length!==n+1||w.some(v=>!Number.isFinite(v)||!(v>0))))||
   g.controlPoints.some(q=>![q.x,q.y,q.z??0].every(Number.isFinite)))throw Error('Unsupported or invalid native spline basis');
 const lo=k[p],hi=k[n+1];if(!(hi>lo))throw Error('Degenerate spline domain');
 return {p,k:[...k],h:g.controlPoints.map((q,i)=>{const s=w[i]??1;return [q.x*s,q.y*s,(q.z??0)*s,s];}),lo,hi};
}
const hblend=(a,b,t)=>a.map((v,i)=>(1-t)*v+t*b[i]);
function splineSpan(p,k,n,u){
 if(u>=k[n+1])return n;
 let lo=p,hi=n+1;
 while(hi-lo>1){const m=(lo+hi)>>1;if(k[m]<=u)lo=m;else hi=m;}
 return lo;
}
function deBoorHomogeneous(p,k,h,u){
 const span=splineSpan(p,k,h.length-1,u),d=h.slice(span-p,span+1).map(q=>[...q]);
 for(let r=1;r<=p;r++)for(let j=p;j>=r;j--){
  const i=span-p+j,den=k[i+p-r+1]-k[i];
  d[j]=hblend(d[j-1],d[j],den===0?0:(u-k[i])/den);
 }
 return d[p];
}
function euclideanH(h){
 if(!(h[3]>0))throw Error('Invalid spline homogeneous weight');
 return {x:h[0]/h[3],y:h[1]/h[3],z:h[2]/h[3]};
}
export function evaluateSpline(g,u){
 const s=homogeneousSpline(g);
 return euclideanH(deBoorHomogeneous(s.p,s.k,s.h,Math.max(s.lo,Math.min(s.hi,u))));
}
/** Rational first derivative via the homogeneous derivative control polygon. */
export function evaluateSplineDerivative(g,u){
 const s=homogeneousSpline(g),{p,k,h}=s,t=Math.max(s.lo,Math.min(s.hi,u));
 const H=deBoorHomogeneous(p,k,h,t),point=euclideanH(H);
 const d=h.slice(1).map((q,i)=>{const den=k[i+p+1]-k[i+1];return q.map((v,j)=>den===0?0:p*(v-h[i][j])/den);});
 const D=deBoorHomogeneous(p-1,k.slice(1,-1),d,t);
 const derivative={x:(D[0]-point.x*D[3])/H[3],y:(D[1]-point.y*D[3])/H[3],z:(D[2]-point.z*D[3])/H[3]};
 return {point,derivative};
}
function insertedKnot(s,u){
 const {p,k,h}=s,n=h.length-1,span=splineSpan(p,k,n,u),mult=k.filter(x=>x===u).length;
 if(!(u>s.lo&&u<s.hi)||mult>=p)throw Error('Knot insertion requires interior multiplicity below degree');
 const q=Array(n+2);
 for(let i=0;i<=span-p;i++)q[i]=[...h[i]];
 for(let i=span-mult;i<=n;i++)q[i+1]=[...h[i]];
 for(let i=span-p+1;i<=span-mult;i++)q[i]=hblend(h[i-1],h[i],(u-k[i])/(k[i+p]-k[i]));
 return {...s,k:[...k.slice(0,span+1),u,...k.slice(span+1)],h:q};
}
function splineGeometry(g,s){
 const {fitPoints,startTangent,endTangent,...rest}=g;
 return {...rest,degree:s.p,knots:s.k,controlPoints:s.h.map(euclideanH),weights:g.weights?.length?s.h.map(q=>q[3]):[],fitPoints:[]};
}
export function insertSplineKnot(g,u){
 return splineGeometry(g,insertedKnot(homogeneousSpline(g),u));
}
function clampedSpline(s){
 return s.k.slice(0,s.p+1).every(t=>t===s.lo)&&s.k.slice(-s.p-1).every(t=>t===s.hi);
}
/** Exact open clamped NURBS split in the original parameter domain, not a fitted approximation. */
export function splitNativeSpline(g,u){
 let s=homogeneousSpline(g);
 if(!clampedSpline(s)||!(u>s.lo&&u<s.hi))throw Error('Split requires an interior parameter of a clamped spline');
 let mult=s.k.filter(x=>x===u).length;
 if(mult>s.p)throw Error('Discontinuous knot split is not supported');
 while(mult++<s.p)s=insertedKnot(s,u);
 const i=s.k.indexOf(u),p=s.p;
 return [splineGeometry(g,{p,k:[...s.k.slice(0,i+p),u],h:s.h.slice(0,i)}),
         splineGeometry(g,{p,k:[u,...s.k.slice(i)],h:s.h.slice(i-1)})];
}
/** Bezier spans share exact knot insertion; positive homogeneous weights preserve convex hulls. */
export function nativeSplineBezierSpans(g){
 let s=homogeneousSpline(g);
 if(!clampedSpline(s))throw Error('Bezier spans require a clamped spline');
 const breaks=[...new Set(s.k.filter(t=>t>=s.lo&&t<=s.hi))];
 for(const u of breaks.slice(1,-1)){
  let mult=s.k.filter(t=>t===u).length;
  if(mult>s.p)throw Error('Discontinuous spline span');
  while(mult++<s.p)s=insertedKnot(s,u);
 }
 return breaks.slice(0,-1).map((lo,i)=>({lo,hi:breaks[i+1],h:s.h.slice(i*s.p,i*s.p+s.p+1)}));
}
function bisectBezier(h){
 const left=[h[0]],right=[h.at(-1)];let row=h;
 while(row.length>1){row=row.slice(1).map((q,i)=>hblend(row[i],q,.5));left.push(row[0]);right.push(row.at(-1));}
 return [left,right.reverse()];
}
/** Global distance branch-and-bound on exact rational Bezier control hulls.
 * Returns a native parameter and an explicit distance error bound when depth/budget is exhausted.
 */
export function projectNativeSpline(g,q,{projectXY=false,tolerance=1e-8,maxNodes=20000,maxDepth=40}={}){
 const axes=projectXY?['x','y']:['x','y','z'];
 if(!(tolerance>0)||!Number.isFinite(tolerance))throw Error('Positive spline projection tolerance required');
 const distance=p=>Math.hypot(...axes.map(k=>(p[k]??0)-(q[k]??0)));
 let best=null,unresolved=Infinity,visited=0;
 function candidate(h,t){const point=euclideanH(h),d=distance(point);if(!best||d<best.distance)best={point,parameter:t,distance:d};}
 function bound(h){
  const pts=h.map(euclideanH);
  return Math.hypot(...axes.map(k=>{const a=Math.min(...pts.map(p=>p[k])),b=Math.max(...pts.map(p=>p[k])),v=q[k]??0;return Math.max(a-v,0,v-b);}));
 }
 const queue=nativeSplineBezierSpans(g).map(s=>({...s,depth:0,lower:bound(s.h)}));
 for(const s of queue){candidate(s.h[0],s.lo);candidate(s.h.at(-1),s.hi);}
 while(queue.length){
  // Pop the least promising first? Sort descending so pop selects smallest lower bound.
  queue.sort((a,b)=>b.lower-a.lower);
  const s=queue.pop();
  if(s.lower>=best.distance-tolerance){unresolved=Math.min(unresolved,s.lower);continue;}
  if(++visited>maxNodes){unresolved=Math.min(unresolved,s.lower,...queue.map(r=>r.lower));break;}
  const [l,r]=bisectBezier(s.h),mid=(s.lo+s.hi)/2;candidate(l.at(-1),mid);
  if(s.depth>=maxDepth||mid===s.lo||mid===s.hi){unresolved=Math.min(unresolved,s.lower);continue;}
  for(const [h,lo,hi] of [[l,s.lo,mid],[r,mid,s.hi]])queue.push({h,lo,hi,depth:s.depth+1,lower:bound(h)});
 }
 const errorBound=Math.max(0,best.distance-Math.min(best.distance,unresolved));
 return {...best,errorBound,converged:errorBound<=tolerance};
}
export function sampleNativeSpline(g,segments=64) {
  const p=g.degree,n=g.controlPoints.length,lo=g.knots[p],hi=g.knots[n],out=[];
  const count=Math.max(4,segments);
  for(let i=0;i<=count;i++)out.push(evaluateSpline(g,lo+(hi-lo)*i/count));return out;
}

/** Refine native rational spline samples against chord-length error, per knot span. */
export function adaptiveNativeSpline(g, relativeTolerance=1e-7, maxDepth=14) {
  const lo=g.knots[g.degree], hi=g.knots[g.controlPoints.length];
  const first=evaluateSpline(g,lo), last=evaluateSpline(g,hi);
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0));
  const hull=g.controlPoints.reduce((s,q,j)=>j?s+dist(q,g.controlPoints[j-1]):s,0);
  const eps=Math.max(1e-12,hull*relativeTolerance),out=[first];
  function subdiv(a,pa,b,pb,depth) {
    const mid=(a+b)/2;
    const p1=evaluateSpline(g,a+(b-a)*0.25),pm=evaluateSpline(g,mid),p3=evaluateSpline(g,a+(b-a)*0.75);
    const fine=dist(pa,p1)+dist(p1,pm)+dist(pm,p3)+dist(p3,pb);
    const coarse=dist(pa,pm)+dist(pm,pb);
    const budget=eps*(b-a)/(hi-lo);
    if(depth>=maxDepth || (fine-coarse<=budget && fine-dist(pa,pb)<=budget*8)) {
      out.push(p1,pm,p3,pb);return;
    }
    subdiv(a,pa,mid,pm,depth+1);subdiv(mid,pm,b,pb,depth+1);
  }
  const breaks=[lo,...new Set(g.knots.filter(t=>t>lo&&t<hi)),hi];
  for(let j=1;j<breaks.length;j++)subdiv(breaks[j-1],j===1?first:evaluateSpline(g,breaks[j-1]),breaks[j],j===breaks.length-1?last:evaluateSpline(g,breaks[j]),0);
  return out;
}


/* Native parametric conics. No display tessellation enters these calculations.
 * Two bounded tangent-half-angle charts avoid roots at infinity.
 */
const curveTau=2*Math.PI;
const curveWrap=t=>((t%curveTau)+curveTau)%curveTau;
export function conicContainsParameter(b,t,tolerance=1e-10){
 return Math.abs(b.sweep)>=curveTau-tolerance || curveWrap((t-b.start)*Math.sign(b.sweep||1))<=Math.abs(b.sweep)+tolerance ||
 curveWrap((b.start-t)*Math.sign(b.sweep||1))<=tolerance;
}
const polyEval=(p,x)=>p.reduceRight((s,v)=>s*x+v,0);
function boundedPolynomialRoots(coeff){
 const scale=Math.max(...coeff.map(Math.abs));if(!scale)return [];
 const p=coeff.map(v=>v/scale);
 while(p.length>1&&Math.abs(p.at(-1))<1e-15)p.pop();
 if(p.length===1)return [];
 if(p.length===2){const x=-p[0]/p[1];return x>=-1-1e-12&&x<=1+1e-12?[Math.max(-1,Math.min(1,x))]:[];}
 const knots=[-1,...boundedPolynomialRoots(p.slice(1).map((v,i)=>v*(i+1))).filter(x=>x>-1&&x<1),1].sort((a,b)=>a-b);
 const roots=[];
 const add=x=>{if(!roots.some(y=>Math.abs(x-y)<1e-10))roots.push(x);};
 for(const x of knots)if(Math.abs(polyEval(p,x))<=2e-13)add(x);
 for(let i=1;i<knots.length;i++){
  let a=knots[i-1],b=knots[i],fa=polyEval(p,a),fb=polyEval(p,b);
  if(fa*fb>=0)continue;
  for(let j=0;j<64;j++){const m=(a+b)/2,f=polyEval(p,m);if(f===0){a=b=m;break;}if(Math.sign(f)===Math.sign(fa)){a=m;fa=f;}else b=m;}
  add((a+b)/2);
 }
 return roots;
}
/** Solve a + b cos(t) + c sin(t) + d cos(2t) + e sin(2t) = 0. */
export function conicTrigRoots(a,b,c,d,e){
 if(![a,b,c,d,e].every(Number.isFinite))return [];
 const roots=[];
 for(const shift of [0,Math.PI]){
  const k=shift===0?1:-1,B=b*k,C=c*k;
  for(const x of boundedPolynomialRoots([a+B+d,2*C+4*e,2*a-6*d,2*C-4*e,a-B+d])){
   const t=curveWrap(shift+2*Math.atan(x));
   if(!roots.some(y=>Math.abs(Math.atan2(Math.sin(t-y),Math.cos(t-y)))<1e-9))roots.push(t);
  }
 }
 return roots.sort((a,b)=>a-b);
}
const curveDot=(a,b,axes)=>axes.reduce((s,k)=>s+(a[k]??0)*(b[k]??0),0);
const curveSub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:(a.z??0)-(b.z??0)});
const curveAt=(b,t)=>({x:b.center.x+b.u.x*Math.cos(t)+b.v.x*Math.sin(t),y:b.center.y+b.u.y*Math.cos(t)+b.v.y*Math.sin(t),z:(b.center.z??0)+(b.u.z??0)*Math.cos(t)+(b.v.z??0)*Math.sin(t)});
/** All stationary points and nearest endpoint on a finite native conic, in XY or XYZ. */
export function projectNativeConic(b,q,{projectXY=false}={}){
 const axes=projectXY?['x','y']:['x','y','z'],w=curveSub(b.center,q),dot=(a,b)=>curveDot(a,b,axes);
 const stationary=conicTrigRoots(0,dot(w,b.v),-dot(w,b.u),dot(b.u,b.v),(dot(b.v,b.v)-dot(b.u,b.u))/2)
  .filter(t=>conicContainsParameter(b,t));
 const candidates=[b.start,b.start+b.sweep,...stationary];
 const hits=candidates.map(parameter=>{const point=curveAt(b,parameter),delta=curveSub(point,q);return {point,parameter,distance:Math.sqrt(dot(delta,delta))};});
 hits.sort((a,b)=>a.distance-b.distance);
 return {...hits[0],stationary:stationary.map(parameter=>({parameter,point:curveAt(b,parameter)}))};
}
/** Map the XY conic to unit-circle coordinates without assuming orthogonal axes. */
function unitConicCoordinates(b,q){
 const det=b.u.x*b.v.y-b.u.y*b.v.x;
 if(!Number.isFinite(det)||det===0)return null;
 return {x:(q.x*b.v.y-q.y*b.v.x)/det,y:(b.u.x*q.y-b.u.y*q.x)/det};
}
export function intersectNativeLineConic(p,q,b,{asSegment=true}={}){
 const origin=unitConicCoordinates(b,curveSub(p,b.center)),dir=unitConicCoordinates(b,curveSub(q,p));
 if(!origin||!dir)return [];
 const length=Math.hypot(dir.x,dir.y);if(!(length>0)||!Number.isFinite(length))return [];
 const ux=dir.x/length,uy=dir.y/length;
 const along=origin.x*ux+origin.y*uy,perp=origin.x*uy-origin.y*ux;
 if(Math.abs(perp)>1+1e-12)return [];
 const span=Math.sqrt(Math.max(0,(1-perp)*(1+perp)));
 const roots=span<=1e-12?[-along/length]:[(-along-span)/length,(-along+span)/length];
 return roots.filter(t=>!asSegment||(t>=-1e-10&&t<=1+1e-10)).map(t=>{
  const parameter=curveWrap(Math.atan2(origin.y+t*dir.y,origin.x+t*dir.x));
  return {t,parameter,point:curveAt(b,parameter)};
 }).filter(h=>conicContainsParameter(b,h.parameter));
}
/** XY conic/conic intersections including isolated tangencies; coincident curves have no discrete hits. */
export function intersectNativeConics(a,b){
 const w=unitConicCoordinates(b,curveSub(a.center,b.center)),u=unitConicCoordinates(b,a.u),v=unitConicCoordinates(b,a.v);
 if(!w||!u||!v)return [];
 const dot=(p,q)=>p.x*q.x+p.y*q.y,uu=dot(u,u),vv=dot(v,v);
 const coeff=[dot(w,w)+(uu+vv)/2-1,2*dot(w,u),2*dot(w,v),(uu-vv)/2,dot(u,v)];
 if(Math.max(...coeff.map(Math.abs))<=1e-13)return [];
 return conicTrigRoots(...coeff).filter(t=>conicContainsParameter(a,t)).map(parameter=>{
  const point=curveAt(a,parameter),z=unitConicCoordinates(b,curveSub(point,b.center)),otherParameter=curveWrap(Math.atan2(z.y,z.x));
  return {point,parameter,otherParameter,residual:Math.abs(Math.hypot(z.x,z.y)-1)};
 }).filter(h=>h.residual<=1e-8&&conicContainsParameter(b,h.otherParameter));
}

/** Offset along the finite native sweep, recovered by closest-point projection. */
export function conicPickOffset(b,q){
 const h=projectNativeConic(b,q,{projectXY:true});
 const raw=(h.parameter-b.start)*Math.sign(b.sweep||1);
 const span=Math.abs(b.sweep),offset=curveWrap(raw);
 if(Math.abs(raw-span)<=1e-10)return span;
 if(Math.abs(raw)<=1e-10||offset>=curveTau-1e-10)return 0;
 return Math.max(0,Math.min(span,offset));
}
/** Remove the picked interval; preserve the remaining native parameter intervals. */
export function conicTrimIntervals(b,cutOffsets,pick){
 const span=Math.abs(b.sweep),closed=span>=curveTau-1e-10,eps=1e-9;
 const cuts=[];
 for(const raw of cutOffsets){
  let t=closed?curveWrap(raw):raw;
  if(closed&&t>curveTau-eps)t=0;
  if(!Number.isFinite(t)||(!closed&&(t<=eps||t>=span-eps)))continue;
  if(!cuts.some(c=>Math.abs(c-t)<eps))cuts.push(t);
 }
 cuts.sort((a,b)=>a-b);
 if(closed){
  if(cuts.length<2)return [];
  const x=curveWrap(pick);
  let i=cuts.findIndex((c,j)=>j<cuts.length-1&&x>=c&&x<cuts[j+1]);
  if(i<0)i=cuts.length-1;
  const left=cuts[i],right=i===cuts.length-1?cuts[0]+curveTau:cuts[i+1];
  return [[right,left+curveTau]];
 }
 if(!cuts.length)return [];
 const bounds=[0,...cuts,span],x=Math.max(0,Math.min(span,pick));
 let i=bounds.findIndex((c,j)=>j<bounds.length-1&&x>=c&&(x<bounds[j+1]||j===bounds.length-2));
 if(i<0)return [];
 return [[0,bounds[i]],[bounds[i+1],span]].filter(([a,z])=>z-a>eps);
}
export function conicBreakIntervals(b,first,second=null){
 const span=Math.abs(b.sweep),eps=1e-9,closed=span>=curveTau-eps;
 if(closed){
  if(second==null)throw Error('Closed conic break requires two distinct points');
  const a=curveWrap(first),z=curveWrap(second),gap=curveWrap(z-a);
  if(gap<=eps||gap>=curveTau-eps)throw Error('Closed conic break points coincide');
  return [[z,z+curveTau-gap]];
 }
 const a=Math.min(first,second??first),z=Math.max(first,second??first);
 if(a<=eps&&z>=span-eps)throw Error('Break gap would erase entire conic');
 if(second==null&&(a<=eps||a>=span-eps))throw Error('Split point must lie inside conic');
 return [[0,a],[z,span]].filter(([l,r])=>r-l>eps);
}

/** Restrict a clamped rational spline to an exact native parameter interval. */
export function nativeSplineSubcurve(g,from,to){
 const s=homogeneousSpline(g);
 if(!clampedSpline(s)||!(from>=s.lo&&to<=s.hi&&to>from))throw Error('Invalid clamped spline interval');
 let piece=g;
 if(to<s.hi)piece=splitNativeSpline(piece,to)[0];
 if(from>s.lo)piece=splitNativeSpline(piece,from)[1];
 return piece;
}
function bernsteinValue(coeff,t){
 let q=coeff.slice();
 while(q.length>1)q=q.slice(1).map((v,i)=>(1-t)*q[i]+t*v);
 return q[0];
}
/** Isolate polynomial roots between derivative roots; catches isolated even-multiplicity tangencies. */
function bernsteinRoots(coeff){
 const scale=Math.max(...coeff.map(Math.abs));
 if(!(scale>0)||!Number.isFinite(scale)||coeff.length<2)return [];
 const p=coeff.map(v=>v/scale),n=p.length-1;
 if(n===1){
  const d=p[1]-p[0];if(d===0)return [];
  const t=-p[0]/d;return t>=-1e-12&&t<=1+1e-12?[Math.max(0,Math.min(1,t))]:[];
 }
 const knots=[0,...bernsteinRoots(p.slice(1).map((v,i)=>n*(v-p[i]))).filter(t=>t>0&&t<1),1].sort((a,b)=>a-b);
 const roots=[];
 const add=t=>{if(!roots.some(x=>Math.abs(x-t)<1e-10))roots.push(t);};
 for(const t of knots)if(Math.abs(bernsteinValue(p,t))<=1e-12)add(t);
 for(let i=1;i<knots.length;i++){
  let a=knots[i-1],b=knots[i],fa=bernsteinValue(p,a),fb=bernsteinValue(p,b);
  if(fa*fb>=0)continue;
  for(let j=0;j<60;j++){
   const m=(a+b)/2,f=bernsteinValue(p,m);
   if(f===0||m===a||m===b){a=b=m;break;}
   if(Math.sign(f)===Math.sign(fa)){a=m;fa=f;}else b=m;
  }
  add((a+b)/2);
 }
 return roots.sort((a,b)=>a-b);
}
function binomial(n,k){
 let c=1;for(let i=1;i<=Math.min(k,n-k);i++)c=c*(n-i+1)/i;return c;
}
function bernsteinProduct(a,b){
 const m=a.length-1,n=b.length-1;
 return Array.from({length:m+n+1},(_,k)=>{
  let sum=0;for(let i=Math.max(0,k-n);i<=Math.min(m,k);i++)
   sum+=a[i]*b[k-i]*binomial(m,i)*binomial(n,k-i)/binomial(m+n,k);
  return sum;
 });
}
function splineImplicitHits(g,coefficients,verify){
 const spans=nativeSplineBezierSpans(g),hits=[],domain=spans.at(-1).hi-spans[0].lo;
 for(const span of spans){
  const coeff=coefficients(span.h);
  if(!coeff)continue; // coincident span has no discrete intersections
  for(const t of bernsteinRoots(coeff)){
   const parameter=span.lo+(span.hi-span.lo)*t,point=evaluateSpline(g,parameter);
   const hit=verify(point,parameter);
   if(hit&&!hits.some(h=>Math.abs(h.parameter-parameter)<=domain*1e-10))hits.push({point,parameter,...hit});
  }
 }
 return hits.sort((a,b)=>a.parameter-b.parameter);
}
/** Native rational spline / XY line intersections, including tangencies and finite line clipping. */
export function intersectNativeSplineLine(g,a,b,{asSegment=true}={}){
 const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
 if(!(length>0))return [];
 const ux=dx/length,uy=dy/length;
 return splineImplicitHits(g,h=>{
  const c=h.map(q=>(q[0]-a.x*q[3])*uy-(q[1]-a.y*q[3])*ux);
  const scale=Math.max(...h.map(q=>Math.hypot(q[0]-a.x*q[3],q[1]-a.y*q[3])));
  return Math.max(...c.map(Math.abs))<=scale*32*Number.EPSILON?null:c;
 },point=>{
  const x=point.x-a.x,y=point.y-a.y,t=(x*ux+y*uy)/length;
  if(asSegment&&(t< -1e-10||t>1+1e-10))return null;
  if(Math.abs(x*uy-y*ux)>1e-9*Math.max(length,Math.hypot(x,y),1e-12))return null;
  return {t};
 });
}
/** Native rational spline / XY conic intersections using a homogeneous quadratic implicit equation. */
export function intersectNativeSplineConic(g,b){
 const det=b.u.x*b.v.y-b.u.y*b.v.x;
 if(!Number.isFinite(det)||det===0)return [];
 return splineImplicitHits(g,h=>{
  const w=h.map(q=>q[3]);
  const xy=h.map(q=>unitConicCoordinates(b,{x:q[0]-b.center.x*q[3],y:q[1]-b.center.y*q[3]}));
  if(xy.some(q=>!q))return null;
  const x=bernsteinProduct(xy.map(q=>q.x),xy.map(q=>q.x)),y=bernsteinProduct(xy.map(q=>q.y),xy.map(q=>q.y)),ww=bernsteinProduct(w,w);
  const c=x.map((v,i)=>v+y[i]-ww[i]),scale=Math.max(...x.map(Math.abs),...y.map(Math.abs),...ww.map(Math.abs));
  return Math.max(...c.map(Math.abs))<=scale*64*Number.EPSILON?null:c;
 },point=>{
  const q=unitConicCoordinates(b,curveSub(point,b.center));
  if(!q||Math.abs(Math.hypot(q.x,q.y)-1)>1e-8)return null;
  const otherParameter=curveWrap(Math.atan2(q.y,q.x));
  return conicContainsParameter(b,otherParameter)?{otherParameter}:null;
 });
}

/** Native extrema of a rational spline along a projected direction; no display tessellation. */
export function splineDirectionalExtrema(g,n){
 const spans=nativeSplineBezierSpans(g),out=[];
 for(const s of spans){
  const w=s.h.map(q=>q[3]),v=s.h.map(q=>q[0]*n.x+q[1]*n.y+q[2]*(n.z??0)),p=w.length-1;
  const derivative=a=>a.slice(1).map((x,i)=>p*(x-a[i]));
  const a=bernsteinProduct(derivative(v),w),b=bernsteinProduct(v,derivative(w));
  const c=a.map((x,i)=>x-b[i]),scale=Math.max(...a.map(Math.abs),...b.map(Math.abs));
  if(Math.max(...c.map(Math.abs))>scale*64*Number.EPSILON)
   for(const t of bernsteinRoots(c))if(t>1e-10&&t<1-1e-10)out.push(s.lo+(s.hi-s.lo)*t);
  out.push(s.lo,s.hi);
 }
 return [...new Set(out)].sort((a,b)=>a-b);
}
/** Conservative hull-pair test for topology, not a general spline/spline intersection solver.
 * Returns true for unresolved close/contacting intervals except at explicitly shared endpoints.
 */
export function splinePairMayIntersect(a,b,tolerance,shared=[]){
 const box=h=>{const p=h.map(euclideanH);return {minX:Math.min(...p.map(q=>q.x)),maxX:Math.max(...p.map(q=>q.x)),minY:Math.min(...p.map(q=>q.y)),maxY:Math.max(...p.map(q=>q.y))};};
 const size=b=>Math.max(b.maxX-b.minX,b.maxY-b.minY);
 const near=(b,p)=>Math.max(Math.abs(b.minX-p.x),Math.abs(b.maxX-p.x),Math.abs(b.minY-p.y),Math.abs(b.maxY-p.y))<=tolerance;
 const stack=nativeSplineBezierSpans(a).flatMap(x=>nativeSplineBezierSpans(b).map(y=>[x.h,y.h,0]));
 let budget=40000;
 while(stack.length){
  if(--budget<0)return true;
  const [h,k,depth]=stack.pop(),A=box(h),B=box(k);
  if(A.maxX<B.minX||B.maxX<A.minX||A.maxY<B.minY||B.maxY<A.minY)continue;
  if(shared.some(p=>near(A,p)&&near(B,p)))continue;
  if(depth>=64||Math.max(size(A),size(B))<=tolerance*.25)return true;
  if(size(A)>=size(B)){const [l,r]=bisectBezier(h);stack.push([l,k,depth+1],[r,k,depth+1]);}
  else{const [l,r]=bisectBezier(k);stack.push([h,l,depth+1],[h,r,depth+1]);}
 }
 return false;
}

/** Native XY intersections of positive-weight clamped splines. Degree-one spans use
 * the analytic line kernel; higher degrees use rational hull subdivision and native Newton refinement.
 * Coincident equal/reversed spans and unresolved numerical contacts are returned separately. */

/** Compare rational Bezier curves under an endpoint-preserving fractional-linear
 * parameter map. Bernstein cross products prove equality in XY without depending
 * on equal degree, identical weights or matching control polygons.
 */
function equivalentBezierXY(a,b,tolerance){
 const p=euclideanH(a[0]),q=euclideanH(a.at(-1)),dist=(u,v)=>Math.hypot(u.x-v.x,u.y-v.y);
 if(dist(p,euclideanH(b[0]))>tolerance||dist(q,euclideanH(b.at(-1)))>tolerance)return false;
 const norm=h=>h.map(v=>[v[0]/h[0][3],v[1]/h[0][3],v[2]/h[0][3],v[3]/h[0][3]]);
 const A=norm(a),B=norm(b),ratioA=A.at(-1)[3],ratioB=B.at(-1)[3];
 // Endpoint tangents determine the projective parameter factor even after degree elevation.
 const derivative=(h)=>{const n=h.length-1,w=h[1][3]/h[0][3],a=euclideanH(h[0]),b=euclideanH(h[1]);return {x:n*w*(b.x-a.x),y:n*w*(b.y-a.y)};};
 const U=derivative(A),V=derivative(B),uu=U.x*U.x+U.y*U.y,vv=V.x*V.x+V.y*V.y;
 const candidates=[1];
 if(uu>0&&vv>0){const k=(U.x*V.x+U.y*V.y)/vv;if(k>0&&Number.isFinite(k))candidates.push(k);}
 if(a.length===b.length)candidates.push((ratioA/ratioB)**(1/(b.length-1)));
 for(const k of candidates){
  if(!(k>0&&Number.isFinite(k)))continue;
  // Divide out a common positive weight factor to avoid overflow.
  const logs=B.map((h,i)=>Math.log(h[3])+i*Math.log(k)),max=Math.max(...logs);
  const C=B.map((h,i)=>{const w=Math.exp(logs[i]-max),v=euclideanH(h);return [(v.x-p.x)*w,(v.y-p.y)*w,0,w];});
  const maxA=Math.max(...A.map(h=>h[3])),D=A.map(h=>{const w=h[3]/maxA,v=euclideanH(h);return [(v.x-p.x)*w,(v.y-p.y)*w,0,w];});
  if(C.some(h=>!h[3])||D.some(h=>!h[3]))continue;
  const aw=D.map(h=>h[3]),bw=C.map(h=>h[3]),den=bernsteinProduct(aw,bw);
  if([0,1].every(axis=>{
   const x=bernsteinProduct(D.map(h=>h[axis]),bw),y=bernsteinProduct(C.map(h=>h[axis]),aw);
   return x.every((v,i)=>Math.abs(v-y[i])<=tolerance*den[i]+32*Number.EPSILON*(Math.abs(v)+Math.abs(y[i])));
  }))return true;
 }
 return false;
}
function bezierInterval(h,lo,hi){
 const cut=(h,t)=>{let row=h,left=[h[0]],right=[h.at(-1)];while(row.length>1){row=row.slice(1).map((q,i)=>hblend(row[i],q,t));left.push(row[0]);right.push(row.at(-1));}return [left,right.reverse()];};
 if(hi<1)h=cut(h,hi)[0];
 if(lo>0)h=cut(h,lo/hi)[1];
 return h;
}
function bezierPointParams(h,p,tolerance){
 const x=h.map(v=>v[0]-p.x*v[3]),y=h.map(v=>v[1]-p.y*v[3]),abs=a=>Math.max(...a.map(Math.abs));
 const roots=[0,1,...bernsteinRoots(abs(x)>=abs(y)?x:y)],result=[];
 for(const t of roots){
  const w=h[0].map((_,i)=>bernsteinValue(h.map(v=>v[i]),t)),q=euclideanH(w);
  if(Math.hypot(q.x-p.x,q.y-p.y)<=tolerance&&!result.some(s=>Math.abs(s-t)<1e-10))result.push(t);
 }
 return result;
}
/** Recover shared span intervals, including partial overlap after knot refinement. */
function coincidentBezierIntervals(s,t,tolerance){
 const pairs=[];
 const push=(a,b)=>{if(!pairs.some(p=>Math.abs(p[0]-a)<1e-10&&Math.abs(p[1]-b)<1e-10))pairs.push([a,b]);};
 for(const a of [0,1])for(const b of bezierPointParams(t.h,euclideanH(s.h[a?s.h.length-1:0]),tolerance))push(a,b);
 for(const b of [0,1])for(const a of bezierPointParams(s.h,euclideanH(t.h[b?t.h.length-1:0]),tolerance))push(a,b);
 let best=null;
 for(const x of pairs)for(const y of pairs){
  if(y[0]-x[0]<=1e-10||Math.abs(y[1]-x[1])<=1e-10)continue;
  const a=bezierInterval(s.h,x[0],y[0]),rev=y[1]<x[1],b=bezierInterval(t.h,Math.min(x[1],y[1]),Math.max(x[1],y[1]));
  if(equivalentBezierXY(a,rev?[...b].reverse():b,tolerance)){
   const score=(y[0]-x[0])+Math.abs(y[1]-x[1]);if(!best||score>best.score)best={a:[x[0],y[0]],b:[Math.min(x[1],y[1]),Math.max(x[1],y[1])],reversed:rev,score};
  }
 }
 return best;
}

export function intersectNativeSplines(a,b,{tolerance=1e-8,maxNodes=100000,maxDepth=80}={}){
 if(!(tolerance>0&&Number.isFinite(tolerance)))throw Error('Positive intersection tolerance required');
 const A=nativeSplineBezierSpans(a),B=nativeSplineBezierSpans(b),hits=[],overlaps=[],unresolved=[];
 const box=s=>{const q=s.h.map(euclideanH);return {x0:Math.min(...q.map(p=>p.x)),x1:Math.max(...q.map(p=>p.x)),y0:Math.min(...q.map(p=>p.y)),y1:Math.max(...q.map(p=>p.y))};};
 const size=b=>Math.max(b.x1-b.x0,b.y1-b.y0),distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
 const split=s=>{const [l,r]=bisectBezier(s.h),m=(s.lo+s.hi)/2;return [{lo:s.lo,hi:m,h:l},{lo:m,hi:s.hi,h:r}];};
 const stack=[],da=A.at(-1).hi-A[0].lo,db=B.at(-1).hi-B[0].lo;
 function add(u,v){
  const p=evaluateSpline(a,u),q=evaluateSpline(b,v),residual=distance(p,q);
  if(residual>tolerance)return false;
  const item={point:{x:(p.x+q.x)/2,y:(p.y+q.y)/2,z:(p.z+q.z)/2},parameterA:u,parameterB:v,residual};
  const prev=hits.findIndex(h=>distance(h.point,item.point)<=tolerance*4&&Math.abs(h.parameterA-u)<=da*1e-7&&Math.abs(h.parameterB-v)<=db*1e-7);
  if(prev<0)hits.push(item);else if(residual<hits[prev].residual)hits[prev]=item;
  return true;
 }
 for(const s of A)for(const t of B){
  const overlap=coincidentBezierIntervals(s,t,tolerance*.05);
  if(overlap){
   const abs=(span,x)=>span.lo+(span.hi-span.lo)*x;
   overlaps.push({a:overlap.a.map(x=>abs(s,x)),b:overlap.b.map(x=>abs(t,x)),reversed:overlap.reversed});
   const pieces=(span,interval)=>{
    const cuts=[0,...interval.filter(x=>x>1e-10&&x<1-1e-10),1];
    return cuts.slice(1).map((hi,i)=>({lo:abs(span,cuts[i]),hi:abs(span,hi),h:bezierInterval(span.h,cuts[i],hi),shared:Math.abs(cuts[i]-interval[0])<1e-10&&Math.abs(hi-interval[1])<1e-10}));
   };
   // Compare residual pieces as well: a common interval need not consume either whole span.
   for(const x of pieces(s,overlap.a))for(const y of pieces(t,overlap.b))if(!(x.shared&&y.shared))stack.push([x,y,0]);
   continue;
  }
  if(s.h.length===2||t.h.length===2){
   const forward=t.h.length===2,L=forward?t:s,C=forward?s:t,G=forward?a:b;
   const p=euclideanH(L.h[0]),q=euclideanH(L.h[1]);
   if(distance(p,q)<=tolerance){unresolved.push({a:[s.lo,s.hi],b:[t.lo,t.hi],reason:'collapsed-span'});continue;}
   const sub=nativeSplineSubcurve(G,C.lo,C.hi),cross=r=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
   if(C.h.every(h=>Math.abs(cross(euclideanH(h)))<=tolerance*.01*distance(p,q))){
    const d={x:q.x-p.x,y:q.y-p.y},dd=d.x*d.x+d.y*d.y,ts=C.h.map(h=>{const r=euclideanH(h);return ((r.x-p.x)*d.x+(r.y-p.y)*d.y)/dd;});
    if(Math.max(...ts)>=0&&Math.min(...ts)<=1)unresolved.push({a:[s.lo,s.hi],b:[t.lo,t.hi],reason:'collinear-overlap'});
    continue;
   }
   for(const h of intersectNativeSplineLine(sub,p,q)){
    const f=Math.max(0,Math.min(1,h.t)),w0=L.h[0][3],w1=L.h[1][3],u=f*w0/((1-f)*w1+f*w0),v=L.lo+(L.hi-L.lo)*u;
    if(forward)add(h.parameter,v);else add(v,h.parameter);
   }
   continue;
  }
  stack.push([s,t,0]);
 }
 let visited=0;
 while(stack.length){
  const [s,t,depth]=stack.pop(),S=box(s),T=box(t),eps=4*Number.EPSILON*Math.max(1,...Object.values(S).map(Math.abs),...Object.values(T).map(Math.abs));
  if(S.x1+eps<T.x0||T.x1+eps<S.x0||S.y1+eps<T.y0||T.y1+eps<S.y0)continue;
  if(++visited>maxNodes){unresolved.push({a:[s.lo,s.hi],b:[t.lo,t.hi],reason:'budget'});break;}
  if(Math.max(size(S),size(T))<=tolerance*.25||depth>=maxDepth){
   let u=(s.lo+s.hi)/2,v=(t.lo+t.hi)/2;
   for(let i=0;i<24;i++){
    const P=evaluateSplineDerivative(a,u),Q=evaluateSplineDerivative(b,v),x=P.point.x-Q.point.x,y=P.point.y-Q.point.y,U=P.derivative,V=Q.derivative,det=U.y*V.x-U.x*V.y;
    if(Math.abs(det)<=1e-15*Math.hypot(U.x,U.y)*Math.hypot(V.x,V.y))break;
    const nu=Math.max(A[0].lo,Math.min(A.at(-1).hi,u+(x*V.y-y*V.x)/det)),nv=Math.max(B[0].lo,Math.min(B.at(-1).hi,v+(U.y*x-U.x*y)/det));
    if(nu===u&&nv===v)break;u=nu;v=nv;
   }
   if(!add(u,v))unresolved.push({a:[s.lo,s.hi],b:[t.lo,t.hi],reason:'residual'});
   continue;
  }
  if(size(S)>=size(T))for(const q of split(s))stack.push([q,t,depth+1]);
  else for(const q of split(t))stack.push([s,q,depth+1]);
 }
 const isolated=hits.filter(h=>!overlaps.some(o=>h.parameterA>=o.a[0]-da*1e-7&&h.parameterA<=o.a[1]+da*1e-7&&h.parameterB>=o.b[0]-db*1e-7&&h.parameterB<=o.b[1]+db*1e-7));
 isolated.sort((a,b)=>a.parameterA-b.parameterA||a.parameterB-b.parameterB);
 return {hits:isolated,overlaps,unresolved,complete:unresolved.length===0};
}

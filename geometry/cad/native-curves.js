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
export function evaluateSpline(g,u) {
  const p=g.degree,n=g.controlPoints.length-1,k=g.knots,w=g.weights || [];
  if(!Number.isInteger(p) || p<1 || n<p || k.length!==n+p+2 || k.some((v,i)=>!Number.isFinite(v)||(i>0 && v<k[i-1])) ||
     (w.length && (w.length!==n+1 || w.some(v=>!Number.isFinite(v) || !(v>0)))))throw new Error('Unsupported or invalid native spline basis');
  const lo=k[p],hi=k[n+1];if(!(hi>lo))throw new Error('Degenerate spline domain');
  u=Math.max(lo,Math.min(hi,u));let span=n;
  if(u<hi)for(let i=p;i<=n;i++)if(u>=k[i] && u<k[i+1]){span=i;break;}
  const d=[];for(let j=0;j<=p;j++) {const q=g.controlPoints[span-p+j],weight=w[span-p+j]??1;d.push([q.x*weight,q.y*weight,(q.z??0)*weight,weight]);}
  for(let r=1;r<=p;r++)for(let j=p;j>=r;j--) {
    const index=span-p+j,denom=k[index+p-r+1]-k[index],a=denom===0?0:(u-k[index])/denom;
    for(let axis=0;axis<4;axis++)d[j][axis]=(1-a)*d[j-1][axis]+a*d[j][axis];
  }
  if(!(d[p][3]>0))throw new Error('Invalid spline homogeneous weight');
  return {x:d[p][0]/d[p][3],y:d[p][1]/d[p][3],z:d[p][2]/d[p][3]};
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

import {wrap} from './ordered-conic.js';
const TAU=2*Math.PI;
const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y,(p.z??0)-(q.z??0));
function segmentDistance(p,a,b){
 const x=b.x-a.x,y=b.y-a.y,z=(b.z??0)-(a.z??0),l=x*x+y*y+z*z;
 const t=l?Math.max(0,Math.min(1,((p.x-a.x)*x+(p.y-a.y)*y+((p.z??0)-(a.z??0))*z)/l)):0;
 return distance(p,{x:a.x+t*x,y:a.y+t*y,z:(a.z??0)+t*z});
}
export function projectConicSample(g,p,ellipse,arc){
 const c=g.center,u=ellipse?g.majorAxis:{x:g.radius,y:0},r=ellipse?g.ratio:1,a=Math.hypot(u.x,u.y),b=a*r;
 if(!(a>0&&b>0))return null;
 const cos=u.x/a,sin=u.y/a,x=p.x-c.x,y=p.y-c.y;
 const localX=x*cos+y*sin,localY=-x*sin+y*cos;
 const start=ellipse?g.startParam:arc?g.startAngle*Math.PI/180:0;
 const raw=ellipse?g.endParam-start:arc?(g.endAngle-g.startAngle)*Math.PI/180:TAU;
 const span=Math.abs(raw)>=TAU-1e-12?TAU:wrap(raw);
 const at=t=>({x:c.x+u.x*Math.cos(t)-u.y*r*Math.sin(t),y:c.y+u.y*Math.cos(t)+u.x*r*Math.sin(t),z:c.z});
 // Actual projected conic sample distance is an upper bound, not certified
 // nearest-curve distance. Finite arcs include their endpoints.
 const angle=Math.atan2(localY/b,localX/a),offset=wrap(angle-start);
 const candidates=[at(start),at(start+span)];
 if(offset<=span)candidates.push(at(start+offset));
 return candidates.reduce((best,q)=>distance(p,q)<distance(p,best)?q:best);
}
function bounds(a,b){return [Math.min(a.x,b.x),Math.min(a.y,b.y),Math.min(a.z??0,b.z??0),Math.max(a.x,b.x),Math.max(a.y,b.y),Math.max(a.z??0,b.z??0)];}
function tree(rows){
 const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
 for(const r of rows)for(let k=0;k<3;k++){box[k]=Math.min(box[k],r.box[k]);box[k+3]=Math.max(box[k+3],r.box[k+3]);}
 if(rows.length<=8)return {box,rows};
 const k=[0,1,2].reduce((a,b)=>box[b+3]-box[b]>box[a+3]-box[a]?b:a,0);
 rows.sort((a,b)=>a.box[k]+a.box[k+3]-b.box[k]-b.box[k+3]);
 const m=rows.length>>1;return {box,left:tree(rows.slice(0,m)),right:tree(rows.slice(m))};
}
function boxDistance(p,b){return Math.hypot(...[p.x,p.y,p.z??0].map((v,i)=>Math.max(0,b[i]-v,v-b[i+3])));}
function nearest(p,node,best=Infinity){
 if(boxDistance(p,node.box)>=best)return best;
 if(node.rows){for(const r of node.rows)best=Math.min(best,segmentDistance(p,r.a,r.b));return best;}
 const a=node.left,b=node.right;
 return boxDistance(p,a.box)<boxDistance(p,b.box)?nearest(p,b,nearest(p,a,best)):nearest(p,a,nearest(p,b,best));
}
function metric(spec){
 const g=spec.geometry;
 if(spec.type==='LINE')return p=>segmentDistance(p,g.start,g.end);
 if(spec.type==='CIRCLE'||spec.type==='ARC'||spec.type==='ELLIPSE')return p=>{const q=projectConicSample(g,p,spec.type==='ELLIPSE',spec.type==='ARC');return q?distance(p,q):NaN;};
 if(['LWPOLYLINE','POLYLINE'].includes(spec.type)){
  const vs=g.vertices,n=g.closed?vs.length:vs.length-1;if(n<1)return null;
  const rows=Array.from({length:n},(_,i)=>{const a=vs[i],b=vs[(i+1)%vs.length];return {a,b,box:bounds(a,b)};}),index=tree(rows);
  return p=>nearest(p,index);
 }
 return null;
}
export function measureSourceDeviation(specs,byId,opts){
 let max=0,sum=0,count=0,overTolerance=0,unmeasured=0;
 for(const spec of specs){
  const dist=metric(spec);if(!dist){unmeasured++;continue;}
  let n=0,ss=0,m=0;
  for(const id of spec.sourceIds||[]){
   const e=byId.get(id),g=e?.geometry;
   const samples=e?.type==='POINT'?[g.point]:e?.type==='LINE'?[g.start,g.end]:[];
   for(const p of samples){if(!p)continue;const d=dist(p);if(!Number.isFinite(d))continue;n++;ss+=d*d;m=Math.max(m,d);}
  }
  if(!n){unmeasured++;continue;}
  const tolerance=spec.fitTolerance??(spec.type==='LINE'?opts.collinearOffsetTol:spec.type==='CIRCLE'?opts.circleFitTol:spec.type==='ARC'?opts.arcFitTol:spec.type==='ELLIPSE'?opts.ellipseFitTol:opts.polygonFitTol);
  const exceeded=m>tolerance;
  spec.sourceDeviation={sampleCount:n,max:m,rms:Math.sqrt(ss/n),tolerance,exceeded,basis:'original endpoints/points to finite output; conic projection upper bound; drawing units'};
  count+=n;sum+=ss;max=Math.max(max,m);if(exceeded)overTolerance++;
 }
 return {sampleCount:count,max:count?max:null,rms:count?Math.sqrt(sum/count):null,overTolerance,unmeasured};
}

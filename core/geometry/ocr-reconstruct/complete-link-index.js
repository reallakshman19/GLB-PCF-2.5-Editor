// Exact complete-link certificate. Bounding rectangles certify every
// distance only when their farthest corner fits the smallest member gap.
// Direction bins narrow the exceptional near-parallel pair tests; the
// existing numeric pair predicate remains authoritative at every boundary.
const TAU=2*Math.PI, ANGULAR_SLACK=128*Number.EPSILON;
const norm=a=>a<0?a+TAU:a>=TAU?a-TAU:a;
export class CompleteLinkIndex {
 constructor(points,raw,gap,angleTol){
  this.points=points;this.raw=raw;this.gap=gap;
  const sin=Math.sin(angleTol);
  this.radius=sin>=0?Math.asin(Math.min(1,sin))+ANGULAR_SLACK:NaN;
  // Internal acceleration granularity, not an engineering tolerance.
  this.count=Math.max(8,Math.min(256,Math.ceil(TAU/Math.max(this.radius,.001))));
  this.width=TAU/this.count;
  this.safe=Number.isFinite(this.radius)&&this.radius<Math.PI/2&&points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<1e140&&Math.abs(p.y)<1e140);
  this.certificates=0;this.angularRejects=0;
  if(this.safe)for(const p of points){const r=raw[p.segIdx],q=p.end==='s'?r.e:r.s;p.heading=norm(Math.atan2(q.y-p.y,q.x-p.x));}
 }
 bin(h){return Math.min(this.count-1,Math.floor(h/this.width));}
 add(c,p,i){
  if(!this.safe)return;
  // Do not allocate bounding/angle state for the overwhelmingly common
  // singleton clusters. Build lazily at the first useful member count.
  if(!c.directions){
   if(c.members.length<7)return;
   c.directions=new Map();
   c.minX=c.maxX=p.x;c.minY=c.maxY=p.y;c.minLocalGap=this.raw[p.segIdx].localGap;
   for(const j of c.members){this.extendBounds(c,this.points[j]);this.addDirection(c,j);}
  }else this.extendBounds(c,p);
  this.addDirection(c,i);
 }
 extendBounds(c,p){
  c.minX=Math.min(c.minX,p.x);c.maxX=Math.max(c.maxX,p.x);c.minY=Math.min(c.minY,p.y);c.maxY=Math.max(c.maxY,p.y);c.minLocalGap=Math.min(c.minLocalGap,this.raw[p.segIdx].localGap);
 }
 addDirection(c,i){const b=this.bin(this.points[i].heading);let bucket=c.directions.get(b);if(!bucket)c.directions.set(b,bucket=[]);bucket.push(i);}
 accepts(c,p,i,compatible){
  if(!this.safe||!c.directions)return c.members.every(j=>compatible(p,this.points[j]));
  // The opposite end of the same original segment is never interchangeable
  // merely because it is inside the distance envelope.
  const other=this.points[i^1];if(other.cluster===c.id&&!compatible(p,other))return false;
  const lo=Math.floor((p.heading-this.radius)/this.width),hi=Math.floor((p.heading+this.radius)/this.width);
  for(let k=lo;k<=hi;k++)for(const j of c.directions.get((k+this.count)%this.count)||[]){if(!compatible(p,this.points[j])){this.angularRejects++;return false;}}
  const dx=Math.max(Math.abs(p.x-c.minX),Math.abs(p.x-c.maxX)),dy=Math.max(Math.abs(p.y-c.minY),Math.abs(p.y-c.maxY));
  const limit=Math.min(this.gap,this.raw[p.segIdx].localGap,c.minLocalGap);
  // Leave near-boundary rounding to the exact pair predicate. Math.hypot
  // is monotone in the absolute differences; a strict interior certificate
  // cannot accept a distance that the original pair test would reject.
  if(Math.hypot(dx,dy)<limit*(1-16*Number.EPSILON)){this.certificates++;return true;}
  return c.members.every(j=>compatible(p,this.points[j]));
 }
}

// Necessary-condition filter for original collinearity. The existing exact
// offset checks remain authoritative. Angles are undirected modulo pi.
const PI=Math.PI;
export class OriginalAxisIndex {
 constructor(rows){
  let scale=1,minLen=Infinity;
  this.angles=rows.map(({seg})=>{
   const {start:a,end:b}=seg.entity.geometry,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
   scale=Math.max(scale,len,Math.abs(a.x),Math.abs(a.y),Math.abs(b.x),Math.abs(b.y));minLen=Math.min(minLen,len);
   return (Math.atan2(dy,dx)+PI)%PI;
  });
  // Both other endpoints must be within original roundoff of the first
  // infinite axis. Their difference bounds the sine of the axis angle.
  // Use twice the theoretical endpoint-offset bound for floating-point
  // cross-product roundoff; angular slack covers atan2/modulo rounding.
  this.radius=Math.asin(Math.min(1,256*Number.EPSILON*scale/minLen))+32*Number.EPSILON;
  this.sorted=this.angles.map((angle,id)=>({angle,id})).sort((a,b)=>a.angle-b.angle||a.id-b.id);
 }
 lower(v){let lo=0,hi=this.sorted.length;while(lo<hi){const m=(lo+hi)>>1;if(this.sorted[m].angle<v)lo=m+1;else hi=m;}return lo;}
 ranges(i){
  const a=this.angles[i],r=this.radius;if(!Number.isFinite(r)||r>=PI/2)return null;
  const lo=a-r,hi=a+r;
  const range=(x,y)=>[this.lower(x),this.lower(y+Number.EPSILON*PI*4)];
  if(lo<0)return [range(0,hi),range(lo+PI,PI)];
  if(hi>=PI)return [range(lo,PI),range(0,hi-PI)];
  return [range(lo,hi)];
 }
 candidates(i){
  const ranges=this.ranges(i);if(!ranges)return null;
  const n=ranges.reduce((s,[a,b])=>s+b-a,0);
  // Use the smaller axis range for the dense crossing case; the spatial
  // tree remains preferable for long sparse same-axis workloads.
  if(n>Math.sqrt(this.sorted.length))return null;
  const ids=[];for(const [a,b] of ranges)for(let j=a;j<b;j++)ids.push(this.sorted[j].id);
  return ids;
 }
}

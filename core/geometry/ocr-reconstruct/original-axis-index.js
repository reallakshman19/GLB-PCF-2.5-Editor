// Necessary-condition filter for original collinearity. The existing exact
// offset checks remain authoritative. Angles are undirected modulo pi.
const PI=Math.PI,ANGLE_CELL=Math.sqrt(Number.EPSILON);
function lowerOffset(rows,v){let a=0,b=rows.length;while(a<b){const m=(a+b)>>1;if(rows[m].offset<v)a=m+1;else b=m;}return a;}
export class OriginalAxisIndex {
 constructor(rows){
  let scale=1,minLen=Infinity;
  this.cardinal=[];this.offsets={H:[],V:[]};
  this.angles=rows.map(({seg},id)=>{
   const {start:a,end:b}=seg.entity.geometry,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
   scale=Math.max(scale,len,Math.abs(a.x),Math.abs(a.y),Math.abs(b.x),Math.abs(b.y));minLen=Math.min(minLen,len);
   const kind=dy===0&&dx!==0?'H':dx===0&&dy!==0?'V':null;
   this.cardinal[id]=kind;if(kind)this.offsets[kind].push({id,offset:kind==='H'?a.y:a.x});
   return (Math.atan2(dy,dx)+PI)%PI;
  });
  // Both other endpoints must be within original roundoff of the first
  // infinite axis. Their difference bounds the sine of the axis angle.
  // Use twice the theoretical endpoint-offset bound for floating-point
  // cross-product roundoff; angular slack covers atan2/modulo rounding.
  this.scale=scale;this.offsetRadius=256*Number.EPSILON*scale;
  this.starts=rows.map(({seg})=>seg.entity.geometry.start);this.projections=new Map();
  for(const a of Object.values(this.offsets))a.sort((p,q)=>p.offset-q.offset||p.id-q.id);
  this.offsetById=rows.map(({seg},i)=>this.cardinal[i]==='H'?seg.entity.geometry.start.y:seg.entity.geometry.start.x);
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
  const kind=this.cardinal[i],offsets=kind?this.offsets[kind]:null;
  // All members of this exact cardinal class lie within the angular
  // range. If no other directions qualify, bound original-axis offset
  // directly. No omitted near-angle member, even at the modulo-pi seam.
  if(offsets&&n===offsets.length&&Number.isFinite(this.offsetRadius)){
   const x=this.offsetById[i],r=this.offsetRadius;
   const a=lowerOffset(offsets,x-r),b=lowerOffset(offsets,x+r+this.offsetRadius/4);
   if(b-a<=Math.sqrt(this.sorted.length))return offsets.slice(a,b).map(o=>o.id);
  }
  // Use the smaller axis range for the dense crossing case; the spatial
  // tree remains preferable for long sparse same-axis workloads.
  if(n>Math.sqrt(this.sorted.length)){
   // Dense rotated parallel families: cache a projection of each narrow
   // original angular bin. Include every eligible angle range, and widen
   // the necessary offset bound for projection direction differences.
   if(this.radius>2*ANGLE_CELL||!Number.isFinite(this.scale)||this.scale>=1e150)return null;
   const ids=new Set(),limit=Math.sqrt(this.sorted.length),p=this.starts[i];
   for(const [a,b] of ranges)for(let cursor=a;cursor<b;){
    const bin=Math.floor(this.sorted[cursor].angle/ANGLE_CELL),angle=(bin+.5)*ANGLE_CELL;
    const lo=Math.min(cursor,this.lower(bin*ANGLE_CELL)),hi=Math.max(cursor+1,this.lower((bin+1)*ANGLE_CELL));
    const k=lo+':'+hi;let group=this.projections.get(k);
    if(!group){
     const sin=Math.sin(angle),cos=Math.cos(angle),project=q=>-sin*q.x+cos*q.y;
     const rows=this.sorted.slice(lo,hi).map(({id})=>({id,offset:project(this.starts[id])})).sort((u,v)=>u.offset-v.offset||u.id-v.id);
     group={rows,project,angle};this.projections.set(k,group);
    }
    const delta=Math.min(Math.abs(this.angles[i]-group.angle),PI-Math.abs(this.angles[i]-group.angle));
    const bound=this.offsetRadius+4*this.scale*(Math.abs(delta)+32*Number.EPSILON),x=group.project(p);
    const first=lowerOffset(group.rows,x-bound),last=lowerOffset(group.rows,x+bound+this.offsetRadius/4);
    if(last-first>limit)return null;
    for(let j=first;j<last;j++)ids.add(group.rows[j].id);
    if(ids.size>limit)return null;
    cursor=hi;
   }
   return [...ids];
  }
  const ids=[];for(const [a,b] of ranges)for(let j=a;j<b;j++)ids.push(this.sorted[j].id);
  return ids;
 }
}

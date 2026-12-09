import {MixedDirectionIndex} from './mixed-direction-index.js';
// Necessary-condition index for complete-link snapping. A cluster's first
// endpoint is always a member. Near-identical directed headings cannot
// belong to displaced overlapping tracks. The final pair predicate remains
// authoritative; other headings retain the exhaustive spatial search.
const key=(x,y)=>`${x}_${y}`;
const ANGLE_CELL=Math.sqrt(Number.EPSILON),TAU=2*Math.PI;
const angleDistance=(a,b)=>{const d=Math.abs(a-b)%TAU;return Math.min(d,TAU-d);};
export function cardinalDirection(p,raw){
 const r=raw[p.segIdx],q=p.end==='s'?r.e:r.s,dx=q.x-p.x,dy=q.y-p.y;
 return dy===0&&dx!==0?(dx>0?'E':'W'):dx===0&&dy!==0?(dy>0?'N':'S'):null;
}
export function endpointHeading(p,raw){const r=raw[p.segIdx],q=p.end==='s'?r.e:r.s;return Math.atan2(q.y-p.y,q.x-p.x);}
const offset=(p,d)=>d==='E'||d==='W'?p.y:p.x;
const along=(p,d)=>d==='E'||d==='W'?p.x:p.y;
const cardinalAngle={E:0,N:Math.PI/2,W:Math.PI,S:-Math.PI/2};
const projected=(p,g)=>g.cardinal?offset(p,g.cardinal):-g.sin*p.x+g.cos*p.y;
export class EndpointClusterIndex{
 constructor(raw,cell,angleTol,points){
  this.cell=cell;this.cells=new Map();this.visits=0;this.points=points;this.radius=Math.asin(Math.max(0,Math.sin(angleTol)));this.mixedPruned=0;
  let scale=1;for(const r of raw)scale=Math.max(scale,Math.abs(r.s.x),Math.abs(r.s.y),Math.abs(r.e.x),Math.abs(r.e.y),Math.hypot(r.e.x-r.s.x,r.e.y-r.s.y));
  // Pair check uses <=64 eps * coordinate/length scale. Extra slack
  // covers arithmetic and bin projection, not geometric acceptance.
  this.roundoff=256*Number.EPSILON*scale;
  this.safe=Number.isFinite(scale)&&scale<1e150&&Math.sin(angleTol)>=8*ANGLE_CELL;
  this.width=this.roundoff+4*cell*ANGLE_CELL;
 }
 add(c,p,d,heading){
  const k=key(Math.floor(p.x/this.cell),Math.floor(p.y/this.cell));
  let cell=this.cells.get(k);
  // Store a singleton cluster directly. Its original anchor is enough
  // to promote the cell later; do not allocate arrays or maps per point.
  c.anchorPoint=p;c.anchorDirection=d;c.anchorHeading=heading;
  if(!cell){this.cells.set(k,c);return;}
  if(!cell.all){const first=cell;cell={all:[first],byDir:this.safe?new Map():null};this.cells.set(k,cell);
   if(this.safe)this.addGroup(cell,first,first.anchorPoint,first.anchorDirection,first.anchorHeading);}
  cell.all.push(c);if(!this.safe)return;
  if(cell.mixed){c.mixedIndex=cell.mixed;cell.mixed.register(c);}
  this.addGroup(cell,c,p,d,heading);
  if(!cell.mixed&&this.points&&Number.isFinite(p.heading)&&cell.byDir.size>=32&&this.radius>=.005&&this.radius<Math.PI/2){
   const m=new MixedDirectionIndex(this.points,this.radius,this.roundoff);
   if(m.supported){cell.mixed=m;for(const item of cell.all){item.mixedIndex=m;m.register(item);}}
  }
 }
 addGroup(cell,c,p,d,heading){
  const bin=d||Math.floor((heading+Math.PI)/ANGLE_CELL),angle=d?cardinalAngle[d]:(bin+.5)*ANGLE_CELL-Math.PI;
  let group=cell.byDir.get(bin);
  if(!group){group={all:[],offsets:new Map(),angle,cardinal:d,sin:Math.sin(angle),cos:Math.cos(angle)};cell.byDir.set(bin,group);}
  group.all.push(c);
  const b=Math.floor(projected(p,group)/this.width);
  if(!group.offsets.has(b))group.offsets.set(b,[]);group.offsets.get(b).push(c);
 }
 update(c,p){c.mixedIndex?.add(c,p);}
 *candidates(p,d,heading,anchored=false){
  const gx=Math.floor(p.x/this.cell),gy=Math.floor(p.y/this.cell);
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
   const cell=this.cells.get(key(gx+dx,gy+dy));if(!cell)continue;
   if(!cell.all){
    if(!this.safe){this.visits++;yield cell;continue;}
    const ad=cell.anchorDirection,ah=cell.anchorHeading,bin=ad||Math.floor((ah+Math.PI)/ANGLE_CELL),angle=ad?cardinalAngle[ad]:(bin+.5)*ANGLE_CELL-Math.PI;
    const delta=d&&ad===d?0:angleDistance(heading,angle);
    if(delta>2*ANGLE_CELL){this.visits++;yield cell;continue;}
    const g={cardinal:ad,sin:Math.sin(angle),cos:Math.cos(angle)},value=projected(p,g),bound=this.roundoff+this.cell*(delta+16*Number.EPSILON),b=Math.floor(projected(cell.anchorPoint,g)/this.width);
    if(b>=Math.floor((value-bound)/this.width)&&b<=Math.floor((value+bound)/this.width)){this.visits++;yield cell;}
    continue;
   }
   if(!this.safe){for(const c of cell.all){this.visits++;yield c;}continue;}
   if(cell.mixed&&!anchored){let count=0;for(const c of cell.mixed.candidates(p)){count++;this.visits++;yield c;}this.mixedPruned+=cell.all.length-count;continue;}
   for(const g of cell.byDir.values()){
    const delta=d&&g.cardinal===d?0:angleDistance(heading,g.angle);
    if(delta>2*ANGLE_CELL){for(const c of g.all){this.visits++;yield c;}continue;}
    // For compatible anchor q, |p-q| <= gap <= cell, and its
    // perpendicular distance to p's original heading <= roundoff.
    // Projecting on the bin axis adds at most cell * delta.
    const value=projected(p,g),bound=this.roundoff+this.cell*(delta+16*Number.EPSILON);
    const lo=Math.floor((value-bound)/this.width),hi=Math.floor((value+bound)/this.width);
    for(let j=lo;j<=hi;j++)for(const c of g.offsets.get(j)||[]){this.visits++;yield c;}
   }
  }
 }
}
// For exactly collinear cardinal endpoints all pair tests reduce to two
// extrema and the smallest member gap. The same segment's opposite end
// has the opposite heading, so cannot hide inside this certificate.
export function cardinalCompleteLink(c,p,d,gap){
 if(!d||c.cardinal!==d||offset(p,d)!==c.axisOffset)return false;
 const x=along(p,d);return Math.max(Math.abs(x-c.minAlong),Math.abs(x-c.maxAlong))<=Math.min(gap,c.minGap);
}
export function updateCardinalCertificate(c,p,d,gap){
 if(c.weight===0){c.cardinal=d;c.axisOffset=d?offset(p,d):null;c.minAlong=c.maxAlong=d?along(p,d):0;c.minGap=gap;return;}
 if(!d||c.cardinal!==d||offset(p,d)!==c.axisOffset){c.cardinal=null;return;}
 const x=along(p,d);c.minAlong=Math.min(c.minAlong,x);c.maxAlong=Math.max(c.maxAlong,x);c.minGap=Math.min(c.minGap,gap);
}

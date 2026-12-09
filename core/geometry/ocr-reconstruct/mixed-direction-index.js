// Mixed-direction candidate pruning with a *necessary* compatibility rule.
// If a member heading is strictly within the original near-parallel cone,
// compatibility requires either nearly coincident coordinates or almost
// identical directions. A bitset marks bins wholly inside a member's cone.
// Query restores both exceptional families before the original pair check.
const TAU=2*Math.PI, EPS=Number.EPSILON, ANGLE_EPS=512*EPS;
const mod=(i,n)=>((i%n)+n)%n;
const heading=p=>p.heading===TAU?0:p.heading;
const gridKey=(x,y)=>`${x}:${y}`;
function append(map,key,c){const prev=map.get(key);if(!prev)map.set(key,c);else if(Array.isArray(prev)){if(prev[prev.length-1]!==c)prev.push(c);}else if(prev!==c)map.set(key,[prev,c]);}
function addMatches(set,value){if(Array.isArray(value)){for(const c of value)set.add(c);}else if(value)set.add(value);}
export class MixedDirectionIndex {
 constructor(points,radius,coordinateSlack){
  this.points=points;this.radius=radius-ANGLE_EPS;this.slack=coordinateSlack;
  this.count=Math.min(2048,Math.ceil(TAU*8/this.radius));this.width=TAU/this.count;
  this.angleCount=Math.floor(TAU/ANGLE_EPS);this.angleWidth=TAU/this.angleCount;
  this.clusters=[];this.blocks=[];this.angles=new Map();this.positions=new Map();this.anchored=new Set();
  this.supported=this.radius>this.width&&Number.isFinite(this.slack)&&this.slack>0;
 }
 register(c){const i=this.clusters.length;c.mixedOrdinal=i;this.clusters.push(c);if((i&31)===0)this.blocks.push(new Uint32Array(this.count));if(c.anchored)this.anchored.add(c);for(const j of c.members)this.add(c,this.points[j]);}
 add(c,p){
  const h=heading(p),i=c.mixedOrdinal,mask=1<<(i&31),block=this.blocks[i>>>5];
  // Only full bins strictly within the cone can be excluded. Arithmetic
  // slack is far larger than atan2/cross roundoff at supported scales.
  const lo=Math.ceil((h-this.radius)/this.width),hi=Math.floor((h+this.radius)/this.width)-1;
  for(let k=lo;k<=hi;k++)block[mod(k,this.count)]|=mask;
  append(this.angles,Math.min(this.angleCount-1,Math.floor(h/this.angleWidth)),c);
  append(this.positions,gridKey(Math.floor(p.x/this.slack),Math.floor(p.y/this.slack)),c);
 }
 *candidates(p){
  const h=heading(p),b=Math.min(this.count-1,Math.floor(h/this.width)),extra=new Set(this.anchored);
  const a=Math.min(this.angleCount-1,Math.floor(h/this.angleWidth));for(let d=-2;d<=2;d++)addMatches(extra,this.angles.get(mod(a+d,this.angleCount)));
  const x=Math.floor(p.x/this.slack),y=Math.floor(p.y/this.slack);
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)addMatches(extra,this.positions.get(gridKey(x+dx,y+dy)));
  for(let k=0;k<this.blocks.length;k++){
   let bits=(~this.blocks[k][b])>>>0;
   while(bits){const bit=bits&-bits,i=32*k+31-Math.clz32(bit),c=this.clusters[i];bits=(bits&(bits-1))>>>0;if(c){extra.delete(c);yield c;}}
  }
  yield*extra;
 }
}

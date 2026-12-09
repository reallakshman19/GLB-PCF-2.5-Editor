// Continuous finite-geometry verification for LINE-derived replacements.
// Conic chordal approximation is bounded by the second derivative.
// Directed segment coverage uses convexity and a Lipschitz bound.
const TAU=2*Math.PI;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0));
const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:((a.z??0)+(b.z??0))/2});
const finite=p=>p&&[p.x,p.y,p.z??0].every(Number.isFinite);
function pointSegment(p,[a,b]){
 const x=b.x-a.x,y=b.y-a.y,z=(b.z??0)-(a.z??0),d=x*x+y*y+z*z;
 const t=d?Math.max(0,Math.min(1,((p.x-a.x)*x+(p.y-a.y)*y+((p.z??0)-(a.z??0))*z)/d)):0;
 return dist(p,{x:a.x+t*x,y:a.y+t*y,z:(a.z??0)+t*z});
}
function unique(rows){
 if(rows.length<=1)return rows;
 const map=new Map(),key=p=>JSON.stringify([p.x,p.y,p.z??0]);
 for(const [a,b] of rows){
  const x=key(a),y=key(b),k=x<y?x+'|'+y:y+'|'+x;
  if(!map.has(k))map.set(k,[a,b]);
 }
 return [...map.values()];
}
function box([a,b]){return [Math.min(a.x,b.x),Math.min(a.y,b.y),Math.min(a.z??0,b.z??0),Math.max(a.x,b.x),Math.max(a.y,b.y),Math.max(a.z??0,b.z??0)];}
function build(rows){
 const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
 for(const r of rows)for(let i=0;i<3;i++){bounds[i]=Math.min(bounds[i],r.box[i]);bounds[i+3]=Math.max(bounds[i+3],r.box[i+3]);}
 if(rows.length<=8)return {bounds,rows};
 const k=[0,1,2].reduce((a,b)=>bounds[b+3]-bounds[b]>bounds[a+3]-bounds[a]?b:a,0);
 rows.sort((a,b)=>a.box[k]+a.box[k+3]-b.box[k]-b.box[k+3]);
 const m=rows.length>>1;
 return {bounds,left:build(rows.slice(0,m)),right:build(rows.slice(m))};
}
function lower(p,b){return Math.hypot(...[p.x,p.y,p.z??0].map((v,i)=>Math.max(0,b[i]-v,v-b[i+3])));}
function nearest(p,n,best={d:Infinity,row:null}){
 if(lower(p,n.bounds)>best.d)return best;
 if(n.rows){for(const r of n.rows){const d=pointSegment(p,r.seg);if(d<best.d)best={d,row:r.seg};}return best;}
 const a=n.left,b=n.right;
 return lower(p,a.bounds)<=lower(p,b.bounds)?nearest(p,b,nearest(p,a,best)):nearest(p,a,nearest(p,b,best));
}
function flatten(spec,tol){
 const g=spec.geometry;
 if(spec.type==='LINE')return {rows:[[g.start,g.end]],error:0};
 if(spec.type==='LWPOLYLINE'){
  const vs=g.vertices;if(!vs||vs.length<2||vs.some(p=>p.bulge))return null;
  return {rows:Array.from({length:vs.length-(g.closed?0:1)},(_,i)=>[vs[i],vs[(i+1)%vs.length]]),error:0};
 }
 const ellipse=spec.type==='ELLIPSE',arc=spec.type==='ARC';
 if(!ellipse&&!arc&&spec.type!=='CIRCLE')return null;
 const u=ellipse?g.majorAxis:{x:g.radius,y:0,z:0},r=ellipse?g.ratio:1;
 const a=Math.hypot(u.x,u.y),maxR=a*Math.max(1,r);
 const start=ellipse?g.startParam:arc?g.startAngle*Math.PI/180:0;
 const raw=ellipse?g.endParam-start:arc?(g.endAngle-g.startAngle)*Math.PI/180:TAU;
 const span=Math.abs(raw)>=TAU-1e-12?TAU:((raw%TAU)+TAU)%TAU;
 if(!finite(g.center)||!Number.isFinite(maxR)||!(maxR>0&&r>0&&span>0))return null;
 // Linear interpolation error for a C2 parametric function <= M*h²/8.
 const target=tol/8,n=Math.max(1,Math.ceil(span/Math.sqrt(8*target/maxR)));
 // Resource safeguard: inconclusive proposals retain source or fallback.
 if(!Number.isFinite(n)||n>65536)return null;
 const at=t=>({x:g.center.x+u.x*Math.cos(t)-u.y*r*Math.sin(t),y:g.center.y+u.y*Math.cos(t)+u.x*r*Math.sin(t),z:g.center.z??0});
 const points=Array.from({length:n+1},(_,i)=>at(start+span*i/n));
 return {rows:points.slice(1).map((p,i)=>[points[i],p]),error:maxR*(span/n)**2/8};
}
function directed(source,target,limit){
 const index=target.length===1?null:build(target.map(seg=>({seg,box:box(seg)})));
 const find=p=>{if(index)return nearest(p,index);const d=pointSegment(p,target[0]);return d<Infinity?{d,row:target[0]}:{d:Infinity,row:null};};
 let sampled=0,upper=0,visits=0;
 for(const [a,b] of source){
  const stack=[[a,b,find(a),find(b),0]];
  while(stack.length){
   const [x,y,p,q,depth]=stack.pop();
   sampled=Math.max(sampled,p.d,q.d);
   if(!p.row||!q.row||sampled>limit)return {ok:false,sampled,upper:null,reason:'distance'};
   const one=Math.min(Math.max(p.d,pointSegment(y,p.row)),Math.max(q.d,pointSegment(x,q.row)));
   const lip=(p.d+q.d+dist(x,y))/2;
   const bound=Math.min(one,lip);
   if(bound<=limit){upper=Math.max(upper,bound);continue;}
   if(depth>=40||++visits>200000)return {ok:false,sampled,upper:null,reason:'inconclusive'};
   const m=mid(x,y),v=find(m);
   stack.push([m,y,v,q,depth+1],[x,m,p,v,depth+1]);
  }
 }
 return {ok:true,sampled,upper};
}
export function verifyFiniteReplacement(spec,byId,tolerance){
 if(!(Number.isFinite(tolerance)&&tolerance>0))return {ok:false,reason:'invalid tolerance'};
 const source=[];
 for(const id of spec.sourceIds||[]){
  const e=byId.get(id),g=e?.geometry;
  if(e?.type!=='LINE'||!finite(g?.start)||!finite(g?.end))return {ok:false,reason:'missing finite source'};
  source.push([g.start,g.end]);
 }
 const target=flatten(spec,tolerance);
 if(!source.length||!target?.rows.length||target.rows.some(r=>r.some(p=>!finite(p))))return {ok:false,reason:'unsupported geometry'};
 const a=unique(source),b=unique(target.rows),limit=tolerance-target.error;
 const forward=directed(a,b,limit);
 if(!forward.ok)return {ok:false,forward,reason:forward.reason,approximationError:target.error};
 const reverse=directed(b,a,limit);
 if(!reverse.ok)return {ok:false,forward,reverse,reason:reverse.reason,approximationError:target.error};
 return {ok:true,upperBound:Math.max(forward.upper,reverse.upper)+target.error,forward,reverse,approximationError:target.error,tolerance};
}

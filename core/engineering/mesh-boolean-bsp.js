// Boundary solid Boolean by oriented plane partition. Polygon vertices stay
// in a common local coordinate system until the final indexed publication.
const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const mag=v=>Math.hypot(...v),lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t),neg=v=>v.map(x=>-x);
export const signedTrianglesVolume=triangles=>triangles.reduce((s,{points:[a,b,c]})=>s+dot(a,cross(b,c))/6,0);
function plane(v,eps){
 for(let i=1;i+1<v.length;i++){
  const n=cross(sub(v[i],v[0]),sub(v[i+1],v[0])),l=mag(n);
  if(l>eps*eps){const normal=n.map(x=>x/l);return {normal,w:dot(normal,v[0])};}
 }
 return null;
}
function clean(v,eps){
 const a=[];for(const p of v)if(!a.length||mag(sub(p,a.at(-1)))>eps)a.push(p);
 if(a.length>1&&mag(sub(a[0],a.at(-1)))<=eps)a.pop();
 return a;
}
function polygon(v,eps){const points=clean(v,eps),p=plane(points,eps);return p?{points,plane:p}:null;}
function flip(p){return {points:p.points.slice().reverse(),plane:{normal:neg(p.plane.normal),w:-p.plane.w}};}
function split(p,cut,cf,cb,front,back,ctx){
 ctx.consume(p.points.length);
 const d=p.points.map(v=>dot(cut.normal,v)-cut.w),types=d.map(v=>v>ctx.eps?1:v< -ctx.eps?2:0),kind=types.reduce((a,b)=>a|b,0);
 // Separate arithmetic roundoff from distances classified as coplanar by
 // the user's Boolean tolerance. Advisory, not a gate.
 if(!ctx.toleranceSensitive&&d.some((v,i)=>types[i]===0&&Math.abs(v)>64*Number.EPSILON*Math.max(1,Math.abs(cut.w),...p.points[i].map(Math.abs))))ctx.toleranceSensitive=true;
 if(!kind){(dot(cut.normal,p.plane.normal)>0?cf:cb).push(p);return;}
 if(kind===1){front.push(p);return;}if(kind===2){back.push(p);return;}
 const f=[],b=[];
 for(let i=0;i<p.points.length;i++){
  const k=(i+1)%p.points.length,a=p.points[i],q=p.points[k],ti=types[i],tj=types[k];
  if(ti!==2)f.push(a);if(ti!==1)b.push(a);
  if((ti|tj)===3){const v=lerp(a,q,d[i]/(d[i]-d[k]));f.push(v);b.push(v);}
 }
 const ff=polygon(f,ctx.eps),bb=polygon(b,ctx.eps);if(ff)front.push(ff);if(bb)back.push(bb);
}
const node=()=>({plane:null,polygons:[],front:null,back:null});
function partition(root,rows,ctx){
 const pending=[[root,rows]];
 while(pending.length){
  const [n,p]=pending.pop();if(!p.length)continue;
  n.plane||=p[0].plane;const f=[],b=[];
  for(const x of p)split(x,n.plane,n.polygons,n.polygons,f,b,ctx);
  if(f.length)pending.push([n.front||=(node()),f]);if(b.length)pending.push([n.back||=(node()),b]);
 }
}
function all(root){
 const out=[],pending=[root];while(pending.length){const n=pending.pop();for(const p of n.polygons)out.push(p);if(n.front)pending.push(n.front);if(n.back)pending.push(n.back);}return out;
}
function invert(root){
 const pending=[root];while(pending.length){const n=pending.pop();n.polygons=n.polygons.map(flip);if(n.plane)n.plane={normal:neg(n.plane.normal),w:-n.plane.w};[n.front,n.back]=[n.back,n.front];if(n.front)pending.push(n.front);if(n.back)pending.push(n.back);}
}
function clip(rows,root,ctx){
 const out=[],pending=[[root,rows]];
 while(pending.length){
  const [n,p]=pending.pop();if(!p.length)continue;
  if(!n.plane){for(const x of p)out.push(x);continue;}
  const f=[],b=[];for(const x of p)split(x,n.plane,f,b,f,b,ctx);
  if(n.front)pending.push([n.front,f]);else for(const x of f)out.push(x);
  if(n.back)pending.push([n.back,b]);
 }
 return out;
}
function clipTo(a,b,ctx){const pending=[a];while(pending.length){const n=pending.pop();n.polygons=clip(n.polygons,b,ctx);if(n.front)pending.push(n.front);if(n.back)pending.push(n.back);}}
export function booleanBoundaryPolygons(left,right,operation,ctx){
 const a=node(),b=node(),make=rows=>rows.map(r=>polygon(r.points,ctx.eps)).filter(Boolean);
 partition(a,make(left),ctx);partition(b,make(right),ctx);
 if(operation==='union'){
  clipTo(a,b,ctx);clipTo(b,a,ctx);invert(b);clipTo(b,a,ctx);invert(b);partition(a,all(b),ctx);
 }else if(operation==='difference'){
  invert(a);clipTo(a,b,ctx);clipTo(b,a,ctx);invert(b);clipTo(b,a,ctx);invert(b);partition(a,all(b),ctx);invert(a);
 }else if(operation==='intersection'){
  invert(a);clipTo(b,a,ctx);invert(b);clipTo(a,b,ctx);clipTo(b,a,ctx);partition(a,all(b),ctx);invert(a);
 }else throw Error('Unknown solid Boolean operation');
 return all(a);
}

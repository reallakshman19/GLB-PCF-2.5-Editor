// Shared triangle SAT and bounded shell-boundary hierarchy (scene metres).
export function overlapBounds(a,b,t=0){return [0,1,2].every(i=>a[i]<=b[i+3]+t&&b[i]<=a[i+3]+t);}
export function boundsOf(points){const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];for(const p of points)for(let k=0;k<3;k++){b[k]=Math.min(b[k],p[k]);b[k+3]=Math.max(b[k+3],p[k]);}return b;}
export function triangleContact(a,b,tolerance=1e-7){
 const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>Math.hypot(...a);
 const ea=[sub(a[1],a[0]),sub(a[2],a[1]),sub(a[0],a[2])],eb=[sub(b[1],b[0]),sub(b[2],b[1]),sub(b[0],b[2])],na=cross(ea[0],ea[1]),nb=cross(eb[0],eb[1]);
 if(norm(na)<1e-18||norm(nb)<1e-18)return false;
 const tests=[na,nb,...ea.flatMap(x=>eb.map(y=>cross(x,y))),...ea.map(e=>cross(na,e)),...eb.map(e=>cross(nb,e))],origin=a[0],aa=a.map(v=>sub(v,origin)),bb=b.map(v=>sub(v,origin));
 for(const axis of tests){const n=norm(axis);if(n<1e-18)continue;const p=aa.map(v=>dot(v,axis)),q=bb.map(v=>dot(v,axis)),eps=tolerance*n;if(Math.min(...p)>Math.max(...q)+eps||Math.min(...q)>Math.max(...p)+eps)return false;}
 return true;
}
export function shellBoundaryTree(rows,ctx){
 const items=rows.map((row,index)=>({points:row.points,bounds:boundsOf(row.points),index}));
 function build(items){
  ctx.consume(items.length);const bounds=boundsOf(items.flatMap(x=>[x.bounds.slice(0,3),x.bounds.slice(3)]));
  if(items.length<=8)return {bounds,items};
  const k=[0,1,2].reduce((j,i)=>bounds[i+3]-bounds[i]>bounds[j+3]-bounds[j]?i:j,0);
  items.sort((a,b)=>(a.bounds[k]+a.bounds[k+3])-(b.bounds[k]+b.bounds[k+3]));const mid=items.length>>1;
  return {bounds,left:build(items.slice(0,mid)),right:build(items.slice(mid))};
 }
 return build(items);
}
export function shellBoundariesContact(a,b,ctx){
 const stack=[[a,b]];
 while(stack.length){ctx.consume(1);const [x,y]=stack.pop();if(!overlapBounds(x.bounds,y.bounds,ctx.eps))continue;
  if(x.items&&y.items){for(const p of x.items)for(const q of y.items){ctx.consume(1);if(overlapBounds(p.bounds,q.bounds,ctx.eps)&&triangleContact(p.points,q.points,ctx.eps))return true;}}
  else if(x.items)stack.push([x,y.left],[x,y.right]);else if(y.items)stack.push([x.left,y],[x.right,y]);else stack.push([x.left,y.left],[x.left,y.right],[x.right,y.left],[x.right,y.right]);
 }
 return false;
}

// Nonincident triangle crossings in one edge-connected shell. Shared vertex/edge
// faces are left to the manifold checks; folded incident faces need a further predicate.
export function shellSelfContact(tree,ctx){
 const stack=[[tree,tree]],eps=ctx.eps,shared=(a,b)=>a.some(p=>b.some(q=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])<=eps));
 while(stack.length){
  ctx.consume(1);const [x,y]=stack.pop();if(!overlapBounds(x.bounds,y.bounds,eps))continue;
  if(x.items&&y.items){for(const p of x.items)for(const q of y.items){if(x===y&&p.index>=q.index)continue;ctx.consume(1);if(!overlapBounds(p.bounds,q.bounds,eps)||shared(p.points,q.points))continue;if(triangleContact(p.points,q.points,eps))return [p.index,q.index];}}
  else if(x===y)stack.push([x.left,x.left],[x.left,x.right],[x.right,x.right]);
  else if(x.items)stack.push([x,y.left],[x,y.right]);else if(y.items)stack.push([x.left,y],[x.right,y]);else stack.push([x.left,y.left],[x.left,y.right],[x.right,y.left],[x.right,y.right]);
 }
 return null;
}

// A separating-plane certificate is valid for arbitrary closed material
// boundaries (convex or not). Numerical uncertainty is independent of the
// user's Boolean welding tolerance; failure to prove separation is not contact.
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function interval(rows,axis){
 let lo=Infinity,hi=-Infinity;
 for(const {points} of rows)for(const p of points){
  const terms=p.map((v,i)=>v*axis[i]),value=terms[0]+terms[1]+terms[2];
  // Outward padding for multiplication/addition and localized coordinates.
  const error=64*Number.EPSILON*terms.reduce((s,v)=>s+Math.abs(v),0)+Number.MIN_VALUE;
  lo=Math.min(lo,value-error);hi=Math.max(hi,value+error);
 }
 return [lo,hi];
}
export function separatedByMaterialPlane(a,b,boundsA,boundsB,tryConsume){
 const seen=new Set(),cost=3*(a.length+b.length);
 function test(direction){
  const length=Math.hypot(...direction);
  if(!(length>0&&Number.isFinite(length)))return false;
  let axis=direction.map(v=>v/length);
  const first=axis.find(v=>v!==0);if(first<0)axis=axis.map(v=>-v);
  const key=axis.join(',');if(seen.has(key))return false;
  if(!tryConsume(cost))return null;
  seen.add(key);
  const x=interval(a,axis),y=interval(b,axis);
  return x[1]<y[0]||y[1]<x[0];
 }
 const centerAxis=[0,1,2].map(i=>((boundsB[i]-boundsA[i])+(boundsB[i+3]-boundsA[i+3]))/2);
 let result=test(centerAxis);if(result!==false)return result===true;
 for(const rows of [a,b])for(const {points:[p,q,r]} of rows){
  if(!tryConsume(1))return false;
  result=test(cross(sub(q,p),sub(r,p)));
  if(result!==false)return result===true;
 }
 return false;
}

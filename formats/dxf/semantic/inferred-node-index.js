// Derived inference index. Authored connectivity is never inferred here.
// Earliest L-infinity tolerance match mirrors the legacy scan.
export function createInferredNodeIndex(tolerance){
 const nodes=[],cells=new Map(),overflow=[],tol=Number(tolerance),valid=Number.isFinite(tol)&&tol>0;
 const coord=p=>[p.x,p.y,p.z??0];
 const cell=p=>{const q=coord(p).map(v=>Math.floor(v/tol));return valid&&q.every(v=>Number.isSafeInteger(v)&&Math.abs(v)<Number.MAX_SAFE_INTEGER-2)?q:null;};
 const key=q=>q.join(',');
 let comparisons=0;
 function findOrCreate(pt){
  if(!pt)return null;
  const q=cell(pt),v=coord(pt);let best=null;
  const consider=n=>{comparisons++;if((!best||n.ordinal<best.ordinal)&&Math.abs(n.x-v[0])<=tol&&Math.abs(n.y-v[1])<=tol&&Math.abs(n.z-v[2])<=tol)best=n;};
  if(q){
   for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
    const bucket=cells.get(key([q[0]+x,q[1]+y,q[2]+z]));if(bucket)for(const n of bucket)consider(n);
   }
   for(const n of overflow)consider(n);
  }else for(const n of nodes)consider(n);
  if(best)return best.id;
  const n={id:'NODE-'+String(nodes.length+1).padStart(3,'0'),x:v[0],y:v[1],z:v[2]};
  Object.defineProperty(n,'ordinal',{value:nodes.length,enumerable:false});nodes.push(n);
  if(q){const k=key(q);let b=cells.get(k);if(!b)cells.set(k,b=[]);b.push(n);}else overflow.push(n);
  return n.id;
 }
 return {nodes,findOrCreate,get comparisons(){return comparisons;}};
}

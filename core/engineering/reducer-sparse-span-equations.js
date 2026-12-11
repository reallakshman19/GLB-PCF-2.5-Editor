// Sparse equality elimination after existing coordinate-class compression.
export function solveSparseSpanEquations(rows,fixed,eps){
 const pivots=new Map(),order=[],small=1e-12;
 for(const source of rows){
  const coeff=new Map(Array.isArray(source)?source:source.terms),rhs0=Array.isArray(source)?0:source.rhs;let rhs=rhs0;
  if(!Number.isFinite(rhs))return null;
  function accumulate(k,value){const n=(coeff.get(k)||0)+value;if(Math.abs(n)<=small)coeff.delete(k);else coeff.set(k,n);}
  for(const [k,v] of coeff)if(fixed.has(k)){rhs-=v*fixed.get(k);coeff.delete(k);}
  // Eliminate already-established pivots in their insertion order; only
  // visit pivots present in this sparse row.
  for(;;){let chosen=null,rank=Infinity;for(const k of coeff.keys()){const p=pivots.get(k);if(p&&p.rank<rank){chosen=k;rank=p.rank;}}if(chosen===null)break;
   const f=coeff.get(chosen),p=pivots.get(chosen);coeff.delete(chosen);rhs-=f*p.rhs;for(const [k,v] of p.coeff)accumulate(k,-f*v);
  }
  let pivot=null,max=small;for(const [k,v] of coeff)if(Math.abs(v)>max){pivot=k;max=Math.abs(v);}
  if(pivot===null){if(Math.abs(rhs)>eps)return null;continue;}
  const divisor=coeff.get(pivot);coeff.delete(pivot);for(const [k,v] of coeff)coeff.set(k,v/divisor);
  pivots.set(pivot,{coeff,rhs:rhs/divisor,rank:order.length});order.push(pivot);
 }
 const solution=new Map(fixed);
 // Unconstrained coordinate classes stay stationary; this is a feasible
 // equality fit, not a minimum-movement or inequality optimization.
 for(let i=order.length-1;i>=0;i--){const key=order[i],p=pivots.get(key);let value=p.rhs;for(const [k,v] of p.coeff)value-=v*(solution.get(k)??0);if(!Number.isFinite(value))return null;solution.set(key,value);}
 return solution;
}

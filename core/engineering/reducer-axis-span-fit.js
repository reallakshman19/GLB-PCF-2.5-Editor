import {solveSparseSpanEquations} from './reducer-sparse-span-equations.js';
// Orthogonal coordinate classes plus exact oblique transverse constraints.
export function solveAxisSpanDisplacements({keys,graph,records,links,components,rootId,oldId,protectedPorts,protectedItem,fittingRefs,prescribed,relative=[],excludeFittings}){
 const axes=['x','y','z'],eps=1e-7,key=(r,n)=>JSON.stringify([r,n]),ids=[...keys],index=new Map(ids.map((k,i)=>[k,i]));
 const points=ids.map(k=>graph.resolve(k)),parents=axes.map(()=>ids.map((_,i)=>i)),ranks=axes.map(()=>ids.map(()=>0)),fixed=new Set();
 const fail=reason=>({warning:reason});
 if(points.some(p=>!p||!axes.every(a=>Number.isFinite(p[a]))))return fail('Unresolved constrained network node');
 function find(d,i){const p=parents[d];while(p[i]!==i){p[i]=p[p[i]];i=p[i];}return i;}
 function union(d,a,b){if(!index.has(a)||!index.has(b))return;let i=find(d,index.get(a)),j=find(d,index.get(b));if(i===j)return;const rank=ranks[d];if(rank[i]<rank[j])[i,j]=[j,i];parents[d][j]=i;if(rank[i]===rank[j])rank[i]++;}
 const rigid=(a,b)=>{for(let d=0;d<3;d++)union(d,a,b);};
 const pin=k=>{if(index.has(k))fixed.add(k);};
 for(const k of ids){const [rid,nid]=JSON.parse(k);if(protectedItem(graph.resolve(k))||(rid===rootId&&protectedPorts.includes(nid)))pin(k);for(const other of graph.adj.get(k)||[])rigid(k,other);}
 // Explicit endpoint connections must already be coincident. Fitting port offsets are rigid, not zero.
 for(const l of links||[]){const a=key(l.a.routeId,l.a.nodeId),b=key(l.b.routeId,l.b.nodeId);if(!index.has(a)&&!index.has(b))continue;if(!index.has(a)||!index.has(b))return fail('Unresolved explicit connection '+l.id);const p=graph.resolve(a),q=graph.resolve(b);if(Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)>eps)return fail('Existing loop or endpoint connection gap: '+l.id);}
 const spans=[],oblique=[],routeIds=new Set(ids.map(k=>JSON.parse(k)[0]));
 for(const rid of routeIds){const r=records.get(rid);if(!r)return fail('Missing connected route '+rid);const segmentIndex=new Map(r.segments.map(s=>[s.id,s]));
  for(const s of r.segments){const a=key(rid,s.from),b=key(rid,s.to);if(!index.has(a)&&!index.has(b))continue;if(!index.has(a)||!index.has(b))return fail('Unresolved pipe span '+s.id);const p=graph.resolve(a),q=graph.resolve(b),v=axes.map(k=>q[k]-p[k]),length=Math.hypot(...v);if(!(length>eps))return fail('Degenerate connected span '+s.id);
   const axis=v.findIndex(x=>Math.abs(x)>eps),adjustable=(!s.kind||s.kind==='PIPE')&&!protectedItem(s),orthogonal=v.every((x,i)=>i===axis||Math.abs(x)<=eps);
   if(adjustable&&!orthogonal)oblique.push({a,b,v,length});else for(let d=0;d<3;d++)if(!adjustable||d!==axis)union(d,a,b);
   if(protectedItem(s)){pin(a);pin(b);}
   spans.push({a,b,v,length});
  }
  for(const e of r.engineering||[]){if(rid===rootId&&e.id===oldId||excludeFittings?.has(key(rid,e.id)))continue;const s=segmentIndex.get(e.anchor?.segmentId),refs=Object.values(e.ports||{}),ports=(refs.length?refs:s?[s.from,s.to]:[]).map(n=>key(rid,n));
   for(let i=1;i<ports.length;i++)rigid(ports[0],ports[i]);if(protectedItem(e))for(const k of ports)pin(k);
  }
 }
 for(const c of components||[])if(protectedItem(c))for(const r of fittingRefs(c))pin(key(r.routeId,r.nodeId));
 const assigned=axes.map(()=>new Map());
 function assign(k,v){const i=index.get(k);if(i===undefined)return false;for(let d=0;d<3;d++){const group=find(d,i),x=v[axes[d]],prior=assigned[d].get(group);if(prior!==undefined&&Math.abs(prior-x)>eps)return false;assigned[d].set(group,x);}return true;}
 for(const k of fixed)if(!assign(k,{x:0,y:0,z:0}))return fail('Protected network constraint conflict');
 for(const [k,v] of prescribed)if(!assign(k,v))return fail('Protected or loop constraints cannot absorb reducer displacement along authored pipe axes');
 const group=(k,d)=>d+':'+find(d,index.get(k));let solution=null;
 if(oblique.length||relative.length){const fixedValues=new Map();for(let d=0;d<3;d++)for(const [g,v] of assigned[d])fixedValues.set(d+':'+g,v);const rows=[];
  for(const {a,b,v,length} of oblique){const u=v.map(x=>x/length),j=u.reduce((best,x,i)=>Math.abs(x)>Math.abs(u[best])?i:best,0);for(let d=0;d<3;d++)if(d!==j){const row=new Map();for(const [k,axis,c] of [[b,d,u[j]],[a,d,-u[j]],[b,j,-u[d]],[a,j,u[d]]]){const g=group(k,axis);row.set(g,(row.get(g)||0)+c);}rows.push([...row].filter(([,v])=>Math.abs(v)>1e-12));}}
  for(const {a,b,delta} of relative){if(!index.has(a)||!index.has(b))return fail('Unresolved relative fitting constraint');for(let d=0;d<3;d++){const row=new Map();for(const [k,c] of [[a,-1],[b,1]]){const g=group(k,d);row.set(g,(row.get(g)||0)+c);}rows.push({terms:[...row].filter(([,v])=>Math.abs(v)>1e-12),rhs:delta[axes[d]]});}}
  solution=solveSparseSpanEquations(rows,fixedValues,eps);if(!solution)return fail('Protected or loop constraints cannot absorb oblique pipe displacement');}
 const shifts=new Map(),all=new Map();for(const k of ids){const i=index.get(k),v=Object.fromEntries(axes.map((axis,d)=>[axis,solution?(solution.get(group(k,d))??0):(assigned[d].get(find(d,i))??0)]));all.set(k,v);if(Math.hypot(v.x,v.y,v.z)>eps)shifts.set(k,v);}
 for(const {a,b,delta} of relative){const p=all.get(a),q=all.get(b);if(Math.hypot(q.x-p.x-delta.x,q.y-p.y-delta.y,q.z-p.z-delta.z)>eps)return fail('Relative fitting constraint residual');}
 // Independently check positive original-direction projection and transverse residual.
 for(const s of spans){const a=all.get(s.a),b=all.get(s.b),next=s.v.map((v,i)=>v+b[axes[i]]-a[axes[i]]),along=next.reduce((sum,x,i)=>sum+x*s.v[i],0)/s.length;
  if(along<=eps||Math.hypot(...next.map((x,i)=>x-along*s.v[i]/s.length))>eps)return fail('Constrained adjustment reverses, collapses or rotates an authored span');
 }
 return {shifts};
}

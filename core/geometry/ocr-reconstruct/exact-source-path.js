// Recover a single exact native path when an analytic/simplified proposal
// would erase a shared endpoint. No inferred gaps or branch pairings.
import {authoredPointKey} from './document-topology-context.js';
import {verifyFiniteReplacement} from './finite-deviation.js';
export function exactSourcePath(spec,byId){
 if(spec.type==='MTEXT')return null;
 const nodes=new Map(),edges=[],unique=new Set();let z;
 for(const id of spec.sourceIds||[]){
  const e=byId.get(id),a=e?.geometry?.start,b=e?.geometry?.end;
  if(e?.type!=='LINE'||!a||!b)return null;
  if(z===undefined)z=a.z??0;
  if((a.z??0)!==z||(b.z??0)!==z)return null;
  const x=authoredPointKey(a),y=authoredPointKey(b);if(x===y)return null;
  const key=JSON.stringify(x<y?[x,y]:[y,x]);if(unique.has(key))continue;unique.add(key);
  const index=edges.length;edges.push([x,y]);
  for(const [k,p] of [[x,a],[y,b]]){if(!nodes.has(k))nodes.set(k,{p,edges:[]});const row=nodes.get(k);row.edges.push(index);if(row.edges.length>2)return null;}
 }
 if(!edges.length)return null;
 const ends=[...nodes].filter(([,v])=>v.edges.length===1).map(([k])=>k);if(ends.length!==0&&ends.length!==2)return null;
 const start=ends[0]??nodes.keys().next().value,closed=ends.length===0,pts=[nodes.get(start).p],used=new Set();let at=start;
 while(true){const i=nodes.get(at).edges.find(i=>!used.has(i));if(i===undefined)break;used.add(i);const [a,b]=edges[i];at=a===at?b:a;if(at!==start||!closed)pts.push(nodes.get(at).p);}
 if(used.size!==edges.length||(closed&&at!==start)||pts.length<2)return null;
 const tolerance=spec.fitTolerance??spec.continuousDeviation?.tolerance;if(!Number.isFinite(tolerance))return null;
 const next=pts.length===2&&!closed?{...spec,type:'LINE',category:'LINE',geometry:{start:pts[0],end:pts[1]},attributes:{}}:{...spec,type:'LWPOLYLINE',category:'POLYLINE',geometry:{vertices:pts.map(p=>({...p,z,bulge:0})),closed,elevation:z},attributes:{flags:closed?1:0}};
 const proof=verifyFiniteReplacement(next,byId,tolerance);if(!proof.ok)return null;
 return {...next,fitTolerance:tolerance,continuousDeviation:proof,rmsErr:0};
}

// Reattach only where the original physical station actually lies on the
// replacement centerline. Coincident adjacent endpoints are equivalent; a
// crossing of independent spans is ambiguous and remains an unresolved point.
export function stationOnReplacement(point,chain,segments,{tolerance=1e-6}={}){
 const matches=[];
 for(let i=0;i<segments.length;i++){
  const a=chain[i],b=chain[i+1],d=[b.x-a.x,b.y-a.y,b.z-a.z],v=[point.x-a.x,point.y-a.y,point.z-a.z],den=d.reduce((s,x)=>s+x*x,0);
  if(!(den>0))continue;
  const q=v.reduce((s,x,k)=>s+x*d[k],0)/den;
  if(q>=-tolerance/Math.sqrt(den)&&q<=1+tolerance/Math.sqrt(den)&&Math.hypot(...v.map((x,k)=>x-d[k]*q))<=tolerance){
   const fraction=Math.max(0,Math.min(1,q));matches.push({i,segmentId:segments[i].id,fraction});
  }
 }
 if(matches.length===1||matches.length===2&&matches[1].i===matches[0].i+1&&matches[0].fraction===1&&matches[1].fraction===0){
  const {segmentId,fraction}=matches[0];return {segmentId,fraction};
 }
 return null;
}
export function preserveStation(record,point,chain,segments,reason){
 const anchor=stationOnReplacement(point,chain,segments);
 const next={...record,lastPoint:point,anchor};
 if(!anchor)next.warning=reason;
 return next;
}

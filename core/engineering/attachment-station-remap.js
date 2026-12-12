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
 let anchor=stationOnReplacement(point,chain,segments);
 const offset=record.type==='SUPPORT'&&record.anchor?.offsetMm,validOffset=offset&&[offset.x,offset.y,offset.z].every(Number.isFinite);
 const lastPoint=validOffset?{x:point.x+offset.x,y:point.y+offset.y,z:point.z+offset.z}:point;
 if(anchor&&offset){
  const i=segments.findIndex(s=>s.id===anchor.segmentId),a=chain[i],b=chain[i+1],d=[b.x-a.x,b.y-a.y,b.z-a.z],L=Math.hypot(...d);
  if(!validOffset||!(L>0)||Math.abs((d[0]*offset.x+d[1]*offset.y+d[2]*offset.z)/L)>1e-6)anchor=null;
  else anchor={...record.anchor,...anchor};
 }
 if(anchor)anchor={...record.anchor,...anchor};
 const next={...record,lastPoint,anchor};
 if(!anchor)next.warning=reason;
 return next;
}

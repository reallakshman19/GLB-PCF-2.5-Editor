// Audit raw, ordered physical source records. Gasket face-to-face is a
// component length, never an allowable connection-gap threshold.
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite),distance=(a,b)=>finite(a)&&finite(b)?Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z):null;
const attr=r=>r?.source?.attributes||{};
export function auditStagedGasketConnectivity(rows,branches,graph){
 const rowMap=new Map(rows.map(r=>[r.id,r])),names=new Map(branches.map(b=>[b.name,b])),gaskets=[],gaps=[],terminal=[],adjacent={pairs:0,coincident:0,missing:0};
 const linked=new Set((graph.topologyLinks||[]).flatMap(l=>l.anchorIds||[]));
 const anchor=(id,role)=>graph.components[id]?.anchorIds.map(k=>graph.anchors[k]).find(a=>a?.role===role);
 for(const b of branches){
  const list=b.ordered.map(id=>rowMap.get(id)).filter(r=>r&&r.type!=='SUPPORT');
  for(let i=0;i<list.length;i++){
   const current=list[i],a=attr(current),prev=list[i-1],next=list[i+1];
   if(prev){adjacent.pairs++;const gap=distance(attr(prev).LPOS,a.APOS);if(gap===null)adjacent.missing++;else if(gap<=1e-6)adjacent.coincident++;else gaps.push({branchId:b.id,from:prev.id,to:current.id,fromType:prev.type,toType:current.type,gapMm:gap,fromPoint:attr(prev).LPOS,toPoint:a.APOS});}
   if(current.type!=='GASK')continue;
   const thicknessMm=distance(a.APOS,a.LPOS),headGapMm=prev?distance(attr(prev).LPOS,a.APOS):null,tailGapMm=next?distance(a.LPOS,attr(next).APOS):null;
   const row={id:current.id,branchId:b.id,thicknessMm,headGapMm,tailGapMm,previousId:prev?.id??null,nextId:next?.id??null,headLinked:linked.has(anchor(current.id,'EP1')?.id),tailLinked:linked.has(anchor(current.id,'EP2')?.id)};
   if(prev&&next)row.separationWithoutGasketMm=distance(attr(prev).LPOS,attr(next).APOS);
   gaskets.push(row);
   for(const end of [...(!prev?['head']:[]),...(!next?['tail']:[])]){
    const ref=attr(b)[end==='head'?'HREF':'TREF']||null,role=end==='head'?'EP1':'EP2',aid=anchor(current.id,role)?.id,peer=names.get(ref);
    const explicit=aid&&(graph.topologyLinks||[]).find(l=>l.metadata?.source==='STAGED-SJSON_EXPLICIT_BRANCH_REFERENCE'&&l.anchorIds?.includes(aid));
    terminal.push({id:current.id,branchId:b.id,end,ref,status:explicit?'explicit-source-link':!ref?'unspecified-terminal':peer||rowMap.has(ref)?'unresolved-in-scope-reference':'outside-source-scope',linkId:explicit?.id??null});
   }
  }
 }
 return {gaskets,terminal,gaps,adjacent};
}

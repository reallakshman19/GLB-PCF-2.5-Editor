const finite=p=>p&&['x','y','z'].every(k=>typeof p[k]==='number'&&Number.isFinite(p[k]));
const near=(a,b)=>finite(a)&&finite(b)&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=1e-6;
const point=p=>({x:p.x,y:p.y,z:p.z});
const mm=s=>typeof s==='string'&&/^\d+(?:\.\d+)?mm$/i.test(s)?Number(s.slice(0,-2)):null;
const attr=r=>r?.source?.attributes||{};
const pipeRows=(b,byRow)=>b.ordered.map(id=>byRow.get(id)).filter(r=>r?.type!=='SUPPORT');
export function deriveStagedBranchPorts(rows,branches,components){
 const rowMap=new Map(rows.map(r=>[r.id,r])),byName=new Map(branches.map(b=>[b.name,b])),byId=new Map(components.map(c=>[c.id,c])),derived=[];
 for(const r of rows){if(!['TEE','OLET'].includes(r.type))continue;
  const a=attr(r),b=byName.get(a.CREF),c=byId.get(r.id),head=attr(b).HPOS;
  const first=b&&pipeRows(b,rowMap)[0];
  if(!b||!c||!finite(head)||attr(b).HREF!==r.id||!near(head,attr(first).APOS)||near(head,a.POS))continue;
  if(c.geometry.bp&&!near(c.geometry.bp,head))continue;
  if(!c.geometry.bp){c.geometry.bp=point(head);c.geometry.branchBore=c.geometry.branchBore??mm(attr(b).HBOR);derived.push({componentId:r.id,branchId:b.id,point:point(head),authority:'RECIPROCAL_CREF_HREF_HPOS'});}
 }
 return derived;
}
export function addStagedBranchLinks(graph,rows,branches){
 const rowMap=new Map(rows.map(r=>[r.id,r])),branchMap=new Map(branches.map(b=>[b.name,b])),componentRows=new Map(rows.map(r=>[r.id,r])),pairKeys=new Set(graph.topologyLinks.map(l=>[...l.anchorIds].sort().join('|'))),added=[];
 const anchor=(id,role)=>graph.components[id]?.anchorIds.map(k=>graph.anchors[k]).find(a=>a.role===role);
 function boundary(b,end){const list=pipeRows(b,rowMap),isHead=end==='HREF',a=anchor((isHead?list[0]:list.at(-1))?.id,isHead?'EP1':'EP2'),p=attr(b)[isHead?'HPOS':'TPOS'];return a&&near(a.point,p)?a:null;}
 function link(a,b,from,to,field){if(!a||!b||a.id===b.id||!near(a.point,b.point))return;const key=[a.id,b.id].sort().join('|');if(pairKeys.has(key))return;pairKeys.add(key);const l={id:'sjson-branch:'+added.length,anchorIds:[a.id,b.id],metadata:{source:'STAGED-SJSON_EXPLICIT_BRANCH_REFERENCE',from,to,field}};graph.topologyLinks.push(l);added.push(l);}
 for(const b of branches)for(const field of ['HREF','TREF']){
  const target=attr(b)[field];if(!target)continue;const a=boundary(b,field),peer=branchMap.get(target);
  if(peer){for(const end of ['HREF','TREF'])if(attr(peer)[end]===b.name)link(a,boundary(peer,end),b.id,peer.id,field);}
  else if(field==='HREF'){const r=componentRows.get(target);if(r&&attr(r).CREF===b.name)link(a,anchor(r.id,'BRANCH_OUT'),b.id,r.id,field);}
 }
 return added;
}
// Same-branch exact centreline station is an advisory host candidate only.
// Do not create load-bearing restraints or choose among coincident pipes.
export function stagedSupportStations(rows,branches,groups){
 const byId=new Map(rows.map(r=>[r.id,r])),byBranch=new Map(branches.map(b=>[b.id,b])),sites=new Map(),observations=[];
 for(const group of groups)for(const id of group.sourceIds){
  const r=byId.get(id),p=attr(r).POS||attr(r).APOS;if(!finite(p)){observations.push({id,status:'missing-coordinate',candidates:[]});continue;}
  const key=JSON.stringify([p.x,p.y,p.z]);if(!sites.has(key))sites.set(key,{point:point(p),sourceIds:[]});sites.get(key).sourceIds.push(id);
  const b=byBranch.get(group.branch),candidates=[];
  for(const pipe of b?pipeRows(b,byId).filter(x=>x.type==='PIPE'):[]){
   const a=attr(pipe).APOS,z=attr(pipe).LPOS;if(!finite(a)||!finite(z))continue;
   const dx=z.x-a.x,dy=z.y-a.y,dz=z.z-a.z,n=dx*dx+dy*dy+dz*dz;if(!n)continue;
   const t=((p.x-a.x)*dx+(p.y-a.y)*dy+(p.z-a.z)*dz)/n;if(t<0||t>1)continue;
   const q={x:a.x+t*dx,y:a.y+t*dy,z:a.z+t*dz};if(near(q,p))candidates.push({componentId:pipe.id,fraction:t});
  }
  observations.push({id,status:candidates.length===1?'unique-geometric-candidate':candidates.length?'ambiguous':'no-exact-pipe-host',candidates});
 }
 return {sites:[...sites.values()],observations};
}

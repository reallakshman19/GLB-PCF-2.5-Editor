// Weld shared split vertices and explicitly conform T junctions before
// triangulating convex polygon pieces. Edge incidence is checked on indices,
// rather than on rounded floating-point strings after mesh publication.
const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),mag=v=>Math.hypot(...v);
const axes=[0,1,2];
function vertexStore(eps){
 const points=[],bins=new Map(),key=v=>v.join(',');
 return {points,add(p){
  const base=p.map(v=>Math.floor(v/eps));
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
   for(const id of bins.get(key([base[0]+x,base[1]+y,base[2]+z]))||[])if(mag(sub(p,points[id]))<=eps)return id;
  }
  const id=points.length,k=key(base);points.push(p);if(!bins.has(k))bins.set(k,[]);bins.get(k).push(id);return id;
 }};
}
function lowerBound(rows,points,axis,value){let a=0,b=rows.length;while(a<b){const m=(a+b)>>1;if(points[rows[m]][axis]<value)a=m+1;else b=m;}return a;}
// Nonintersecting input shells need no BSP splits or T-junction repair.
export function indexClosedTriangles(rows,ctx){
 const vertices=vertexStore(ctx.eps),indices=[];
 for(const {points} of rows){ctx.consume(3);const ids=points.map(p=>vertices.add(p));if(new Set(ids).size===3)indices.push(...ids);}
 return {points:vertices.points,indices};
}
// Independent validated shells must never be welded to one another.
export function indexMaterialBoundaries(boundaries,ctx){
 const points=[],indices=[];
 for(const boundary of boundaries){const part=indexClosedTriangles(boundary.rows,ctx),offset=points.length;for(const p of part.points)points.push(p);for(const id of part.indices)indices.push(id+offset);}
 return {points,indices};
}
export function conformBooleanBoundary(polygons,ctx){
 const vertices=vertexStore(ctx.eps),points=vertices.points,faces=polygons.map(p=>p.points.map(v=>vertices.add(v))),orders=axes.map(k=>points.map((_,i)=>i).sort((a,b)=>points[a][k]-points[b][k])),indices=[];
 for(const face of faces){
  const boundary=[];
  for(let i=0;i<face.length;i++){
   const a=face[i],b=face[(i+1)%face.length];if(a===b)continue;
   const p=points[a],q=points[b],d=sub(q,p),len=mag(d),k=axes.reduce((a,b)=>Math.abs(d[a])>=Math.abs(d[b])?a:b),min=Math.min(p[k],q[k])-ctx.eps,max=Math.max(p[k],q[k])+ctx.eps,interior=[];
   if(len<=ctx.eps)continue;
   const rows=orders[k];for(let n=lowerBound(rows,points,k,min);n<rows.length&&points[rows[n]][k]<=max;n++){
    ctx.consume(1);const id=rows[n];if(id===a||id===b)continue;
    const v=sub(points[id],p),t=dot(v,d)/(len*len);
    if(t>ctx.eps/len&&t<1-ctx.eps/len&&mag(v.map((x,i)=>x-d[i]*t))<=ctx.eps)interior.push({id,t});
   }
   interior.sort((a,b)=>a.t-b.t);boundary.push(a,...interior.map(x=>x.id));
  }
  if(boundary.length<3)continue;
  // A centroid fan preserves every conformed boundary edge, including
  // collinear intermediate vertices. All BSP pieces remain convex.
  const center=axes.map(k=>boundary.reduce((s,id)=>s+points[id][k],0)/boundary.length),c=vertices.add(center);
  for(let i=0;i<boundary.length;i++){const a=boundary[i],b=boundary[(i+1)%boundary.length];if(a!==b&&c!==a&&c!==b)indices.push(a,b,c);}
 }
 // Compact unused vertices, preserve stable index winding.
 const used=[...new Set(indices)],remap=new Map(used.map((id,i)=>[id,i]));
 return {points:used.map(id=>points[id]),indices:indices.map(id=>remap.get(id))};
}
export function orientedClosedIndices(indices){
 if(indices.length%3)return false;
 const edges=new Map();
 for(let k=0;k<indices.length;k+=3){
  const f=indices.slice(k,k+3);if(new Set(f).size!==3)return false;
  for(let i=0;i<3;i++){const a=f[i],b=f[(i+1)%3],key=Math.min(a,b)+':'+Math.max(a,b),e=edges.get(key)||[0,0];e[0]++;e[1]+=a<b?1:-1;edges.set(key,e);}
 }
 return [...edges.values()].every(([n,s])=>n===2&&s===0);
}

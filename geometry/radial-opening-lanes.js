// Shared angular samples on inner/outer surfaces. Ordered axial lanes
// tessellate separate radial openings even when angular trim windows overlap.
// Each lane meets its neighbour at the same indexed separator vertices.
const TAU=2*Math.PI,wrap=a=>(a%TAU+TAU)%TAU;
const signed=a=>Math.atan2(Math.sin(a),Math.cos(a));
export function radialLaneAngles(windows,R,I,n){
 const values=Array.from({length:n},(_,i)=>TAU*i/n);
 for(const {j,phi} of windows)for(const radius of [R,I])for(let i=0;i<=n/2;i++){
  const t=-Math.PI/2+2*Math.PI*i/n;
  values.push(wrap(phi+Math.asin(j.neckInnerRadiusMm*Math.sin(t)/radius)));
 }
 return values.sort((a,b)=>a-b).filter((v,i,a)=>!i||v-a[i-1]>1e-10).filter(v=>v<TAU-1e-10);
}
export function radialLaneSurface(windows,radius,angles,lo,hi,vertex,strip,inside){
 const ordered=[...windows].sort((a,b)=>a.j.stationMm-b.j.stationMm||a.j.nozzleId.localeCompare(b.j.nozzleId));
 const m=ordered.length,seams=Array.from({length:m+1},()=>[]),lower=Array.from({length:m},()=>[]),upper=Array.from({length:m},()=>[]),holes=new Map(ordered.map(({j})=>[j.nozzleId,[]]));
 for(const phi of angles){
  const intervals=ordered.map(({j,phi:center})=>{
   const a=signed(phi-center),b=j.neckInnerRadiusMm,limit=Math.asin(b/radius);
   if(Math.abs(a)>limit+1e-10)return null;
   const u=Math.max(-1,Math.min(1,radius*Math.sin(a)/b)),t=Math.asin(u)+Math.PI/2;
   const w=Math.abs(Math.abs(a)-limit)<1e-10?0:b*Math.sqrt(Math.max(0,1-u*u));
   return {l:j.stationMm-w,h:j.stationMm+w,t};
  });
  let prior=lo;
  for(const v of intervals)if(v){if(!(v.l>prior&&v.h<hi))return null;prior=v.h;}
  // Collapse inactive holes inside the gap between their active neighbours.
  for(let i=0;i<m;){if(intervals[i]){i++;continue;}let k=i;while(k<m&&!intervals[k])k++;
   const a=i?intervals[i-1].h:lo,b=k<m?intervals[k].l:hi;
   for(let j=i;j<k;j++){const s=a+(b-a)*(j-i+1)/(k-i+1);intervals[j]={l:s,h:s,t:null};}i=k;
  }
  for(let i=0;i<=m;i++)seams[i].push(vertex(i===0?lo:i===m?hi:(intervals[i-1].h+intervals[i].l)/2,radius,phi));
  for(let i=0;i<m;i++){const v=intervals[i],a=vertex(v.l,radius,phi),b=v.h===v.l?a:vertex(v.h,radius,phi);lower[i].push(a);upper[i].push(b);
   if(v.t!==null){const h=holes.get(ordered[i].j.nozzleId);h.push({angle:v.t,id:b});if(a!==b)h.push({angle:TAU-v.t,id:a});}
  }
 }
 for(let i=0;i<m;i++){strip(seams[i],lower[i],inside);strip(upper[i],seams[i+1],inside);}
 const start=seams[0],end=seams[m],ring=ids=>ids.map((id,i)=>({angle:angles[i],id}));
 return {start,end,startRing:ring(start),endRing:ring(end),holes};
}

import {Earcut} from '../vendor/earcut-r160/earcut.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite),sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x}),scale=(a,s)=>({x:a.x*s,y:a.y*s,z:a.z*s}),add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const unit=a=>{const d=Math.hypot(a.x,a.y,a.z);return d>0?scale(a,1/d):null;};
// Source-defined two circular plates and connecting web. The joining arc
// vertices are shared across web and plate sides, including unequal depths.
export function figureEightBlankBuffers(c,n){
 const g=c.geometry||{},R=g.lineBlankOdMm/2,r=g.lineBlankBoreMm/2,C=g.lineBlankCentreMm,t=g.lineBlankThicknessMm,w=g.lineBlankWebWidthMm,h=g.lineBlankWebThicknessMm,clock=g.lineBlankClockDeg;
 const mode=c.attributes?.['LINE-BLANK-MODE'];
 if(!['OPEN','CLOSED'].includes(mode)||!finite(g.ep1)||!finite(g.ep2)||!Number.isFinite(clock)||!(R>r&&r>0&&C>2*R&&t>0&&w>0&&w<2*R&&h>0&&h<=t)||!Number.isInteger(n)||n<8)return null;
 const d=sub(g.ep2,g.ep1),axis=unit(d);if(!axis||Math.abs(Math.hypot(d.x,d.y,d.z)-t)>1e-4)return null;
 const ref=g.fittingRadialReference??(Math.abs(axis.x)<.9?{x:1,y:0,z:0}:{x:0,y:1,z:0}),u0=finite(ref)&&unit(sub(ref,scale(axis,dot(ref,axis))));if(!u0)return null;
 const v0=cross(axis,u0),a=clock*Math.PI/180,u=add(scale(u0,Math.cos(a)),scale(v0,Math.sin(a))),v=cross(axis,u),centre=scale(add(g.ep1,g.ep2),.5);
 const beta=Math.asin(w/(2*R)),m=Math.max(2,Math.ceil(n*beta/Math.PI)),k=Math.max(4,Math.ceil(n*(1-beta/Math.PI)));
 const angles=[...Array.from({length:m},(_,i)=>-beta+2*beta*i/m),...Array.from({length:k},(_,i)=>beta+(2*Math.PI-2*beta)*i/k)];
 const z=h===t?[-t/2,t/2]:[-t/2,-h/2,h/2,t/2],lo=h===t?0:1,hi=lo+1,last=z.length-1,positions=[],indices=[],xy=[];
 function vertex(x,y,z){const p=add(centre,add(add(scale(u,x),scale(v,y)),scale(axis,z))),id=positions.length/3;positions.push(p.y*.001,p.z*.001,p.x*.001);xy[id]=[x,y];return id;}
 function ring(cx,rad,shift){return z.map(h=>angles.map(a=>vertex(cx+rad*Math.cos(a+shift),rad*Math.sin(a+shift),h)));}
 const left=ring(0,R,0),right=ring(C,R,Math.PI),hole=mode==='OPEN'?ring(0,r,0):ring(C,r,Math.PI),N=angles.length;
 function quad(a,b,c,d,reverse=false){indices.push(...(reverse?[a,d,b,b,d,c]:[a,b,d,b,c,d]));}
 function wall(rings,join=false,reverse=false){for(let j=0;j<last;j++)for(let i=0;i<N;i++){if(join&&i<m&&j>=lo&&j<hi)continue;const q=(i+1)%N;quad(rings[j][i],rings[j][q],rings[j+1][q],rings[j+1][i],reverse);}}
 function cap(ids,holes,positive){const points=[...ids,...holes.flat()],flat=points.flatMap(i=>xy[i]),cuts=holes.map((_,i)=>ids.length+holes.slice(0,i).reduce((s,h)=>s+h.length,0)),tris=Earcut.triangulate(flat,cuts,2);for(let i=0;i<tris.length;i+=3){const [a,b,c]=tris.slice(i,i+3).map(j=>points[j]),p=xy[a],q=xy[b],r=xy[c],ccw=(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0])>0;indices.push(a,...(ccw===positive?[b,c]:[c,b]));}}
 wall(left,true);wall(right,true);wall(hole,false,true);
 cap(left[0],mode==='OPEN'?[hole[0]]:[],false);cap(left[last],mode==='OPEN'?[hole[last]]:[],true);cap(right[0],mode==='CLOSED'?[hole[0]]:[],false);cap(right[last],mode==='CLOSED'?[hole[last]]:[],true);
 const bridge=j=>[...left[j].slice(0,m+1),...right[j].slice(0,m+1)];
 cap(bridge(lo),[],false);cap(bridge(hi),[],true);
 quad(left[lo][m],right[lo][0],right[hi][0],left[hi][m],true);
 quad(right[lo][m],left[lo][0],left[hi][0],right[hi][m],true);
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices),basis:'source figure-eight blank, '+(mode==='OPEN'?'open ring':'solid disc')+' on run axis, explicit clock, tessellated circular plates and web; no pressure adequacy inferred'};
}

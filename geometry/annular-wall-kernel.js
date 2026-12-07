import {componentOutsideDiameter,pipeInnerRatio} from '../core/engineering/physical-dimensions.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const add=(a,b,s)=>({x:a.x+b.x*s,y:a.y+b.y*s,z:a.z+b.z*s});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const length=a=>Math.sqrt(dot(a,a));
const unit=a=>{const l=length(a);return l>0&&Number.isFinite(l)?{x:a.x/l,y:a.y/l,z:a.z/l}:null;};
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const scene=p=>({x:p.y*.001,y:p.z*.001,z:p.x*.001});
function frame(a,b,axis){
 if(!finite(a)||!finite(b))return null;
 const d=sub(b,a),dir=unit(axis||d);
 if(!dir||dot(d,dir)<=0)return null;
 const ref=Math.abs(dir.x)<.9?{x:1,y:0,z:0}:{x:0,y:1,z:0},u=unit(add(ref,dir,-dot(ref,dir)));
 return {dir,u,v:cross(dir,u),length:length(d)};
}
export function annularSweepBuffers(rings,radialSegments){
 if(rings.length<2||!Number.isInteger(radialSegments)||radialSegments<3||rings.some(r=>!(r.outer>r.inner&&r.inner>0)))return null;
 const positions=[],indices=[],n=radialSegments,m=rings.length;
 for(const r of rings){
  for(const radius of [r.outer,r.inner])for(let i=0;i<n;i++){
   const a=2*Math.PI*i/n,c=radius*Math.cos(a),s=radius*Math.sin(a);positions.push(...['x','y','z'].map(k=>r.center[k]+r.u[k]*c+r.v[k]*s));
  }
 }
 const idx=(j,inner,i)=>j*2*n+(inner?n:0)+i%n;
 for(let j=0;j<m-1;j++)for(let i=0;i<n;i++){
  const a=idx(j,0,i),b=idx(j,0,i+1),c=idx(j+1,0,i),d=idx(j+1,0,i+1);
  indices.push(a,b,c,b,d,c);
  const e=idx(j,1,i),f=idx(j,1,i+1),g=idx(j+1,1,i),h=idx(j+1,1,i+1);
  indices.push(e,g,f,f,g,h);
 }
 for(let i=0;i<n;i++){
  const a=idx(0,0,i),b=idx(0,0,i+1),c=idx(0,1,i),d=idx(0,1,i+1);
  indices.push(a,c,b,b,c,d);
  const e=idx(m-1,0,i),f=idx(m-1,0,i+1),g=idx(m-1,1,i),h=idx(m-1,1,i+1);
  indices.push(e,f,g,f,h,g);
 }
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices)};
}

export function taperedWallBuffers(a,b,outerA,innerA,outerB,innerB,n,axis=null){
 const f=frame(a,b,axis);if(!f)return null;
 return annularSweepBuffers([{center:a,u:f.u,v:f.v,outer:outerA,inner:innerA},{center:b,u:f.u,v:f.v,outer:outerB,inner:innerB}],n);
}
export function axialValveBuffers(a,b,p,n){
 const f=frame(a,b);if(!f)return null;
 const {body,bore,end,bodyLength,endLength,face}=p,transition=(f.length-bodyLength-2*endLength)/2;
 if(![body,bore,end,bodyLength,endLength,face].every(v=>Number.isFinite(v)&&v>0)||!(body>=end&&end>bore&&transition>1e-9)||Math.abs(face-f.length)>1e-6)return null;
 const stations=[0,endLength,endLength+transition,endLength+transition+bodyLength,f.length-endLength,f.length],radii=[end,end,body,body,end,end].map(v=>v/2);
 return annularSweepBuffers(stations.map((z,i)=>({center:add(a,f.dir,z),u:f.u,v:f.v,outer:radii[i],inner:bore/2})),n);
}
export function reducerProfile(comp){
 const g=comp.geometry||{},od=componentOutsideDiameter(comp),ratio=pipeInnerRatio(comp),small=Number(g.reducerSmallOdMm),wall=Number(g.reducerSmallWallThicknessMm),eccentric=comp.type==='ECCENTRIC-REDUCER'||String(comp.attributes?.SUBTYPE||'').toUpperCase().includes('ECC');
 const axis=eccentric&&finite(g.reducerAxis)?scene(g.reducerAxis):null;
 if(!finite(g.ep1)||!finite(g.ep2)||od===null||ratio===null||!(small>0&&small<=od&&wall>0&&wall<small/2)||(eccentric&&!axis))return null;
 const a=scene(g.ep1),b=scene(g.ep2);
 if(eccentric){const direction=unit(axis);if(!direction)return null;const d=sub(b,a),radial=add(d,direction,-dot(d,direction));if(Math.abs(length(radial)-(od-small)/2*.001)>1e-6)return null;}
 const basis=frame(a,b,axis);if(!basis)return null;
 return {a,b,axis,outerA:od/2*.001,innerA:od/2*.001*ratio,outerB:small/2*.001,innerB:(small/2-wall)*.001,axialLength:dot(sub(b,a),basis.dir),eccentric};
}
export function reducerBuffers(comp,n){const r=reducerProfile(comp);return r?taperedWallBuffers(r.a,r.b,r.outerA,r.innerA,r.outerB,r.innerB,n,r.axis):null;
}
export function valveBuffers(comp,n){
 const g=comp.geometry||{};if(g.valveProfile!=='AXISYMMETRIC'||!finite(g.ep1)||!finite(g.ep2))return null;
 return axialValveBuffers(scene(g.ep1),scene(g.ep2),{body:Number(g.valveBodyOdMm)*.001,bore:Number(g.valveBoreMm)*.001,end:Number(g.valveEndOdMm)*.001,bodyLength:Number(g.valveBodyLengthMm)*.001,endLength:Number(g.valveEndLengthMm)*.001,face:Number(g.faceToFaceMm)*.001},n);
}
export const workerGeometryType=c=>['REDUCER','CONCENTRIC-REDUCER','ECCENTRIC-REDUCER','VALVE','CHECK-VALVE','CONTROL-VALVE','SAFETY-VALVE'].includes(c.type);
export function componentWallBuffers(c,policy){return c.type.includes('REDUCER')?reducerBuffers(c,policy.reducerRadialSegments):valveBuffers(c,policy.valveRadialSegments);}

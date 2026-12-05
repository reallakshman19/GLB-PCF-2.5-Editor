// Row-major 3x4 Float64 affine transforms. Composition retains shear and reflections.
export const identityAffine=()=>[1,0,0,0,0,1,0,0,0,0,1,0];
export function multiplyAffine(a,b) {
  const out=Array(12).fill(0);
  for(let r=0;r<3;r++)for(let c=0;c<4;c++) {
    out[r*4+c]=(c===3?a[r*4+3]:0);
    for(let k=0;k<3;k++)out[r*4+c]+=a[r*4+k]*b[k*4+c];
  }
  return out;
}
export function affinePoint(p,m=identityAffine(),base={x:0,y:0,z:0}) {
  const v=[p.x-(base.x??0),p.y-(base.y??0),(p.z??0)-(base.z??0)];
  return {x:m[0]*v[0]+m[1]*v[1]+m[2]*v[2]+m[3],y:m[4]*v[0]+m[5]*v[1]+m[6]*v[2]+m[7],z:m[8]*v[0]+m[9]*v[1]+m[10]*v[2]+m[11]};
}
export function affineVector(p,m) { return affinePoint(p,[m[0],m[1],m[2],0,m[4],m[5],m[6],0,m[8],m[9],m[10],0]); }
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const unit=v=>{const n=Math.hypot(v.x,v.y,v.z);if(!(n>0))throw new Error('Invalid OCS normal');return {x:v.x/n,y:v.y/n,z:v.z/n};};
export function ocsAffine(normal={x:0,y:0,z:1}) {
  const z=unit(normal), x=unit(cross(Math.abs(z.x)<1/64 && Math.abs(z.y)<1/64?{x:0,y:1,z:0}:{x:0,y:0,z:1},z)), y=cross(z,x);
  return [x.x,y.x,z.x,0,x.y,y.y,z.y,0,x.z,y.z,z.z,0];
}
export function affineMetrics(m) {
  const x=Math.hypot(m[0],m[4],m[8]), y=Math.hypot(m[1],m[5],m[9]), z=Math.hypot(m[2],m[6],m[10]);
  const dot=m[0]*m[1]+m[4]*m[5]+m[8]*m[9];
  return {x,y,z,similarity:x>0 && y>0 && Math.abs(x-y)<=1e-12*Math.max(x,y) && Math.abs(dot)<=1e-12*x*y};
}
export function boundsOfPoints(points) {
  if(!points.length)return null;
  const min={x:Infinity,y:Infinity,z:Infinity},max={x:-Infinity,y:-Infinity,z:-Infinity};
  for(const p of points)for(const key of ['x','y','z']){const v=p[key]??0;min[key]=Math.min(min[key],v);max[key]=Math.max(max[key],v);}
  return {min,max,corners:[{...min},{...max}]};
}

export const dot3=(a,b)=>a.x*b.x+a.y*b.y+(a.z??0)*(b.z??0);
export const cross3=(a,b)=>cross({...a,z:a.z??0},{...b,z:b.z??0});
const times=(p,s)=>({x:p.x*s,y:p.y*s,z:(p.z??0)*s});
const plus=(p,q)=>({x:p.x+q.x,y:p.y+q.y,z:(p.z??0)+(q.z??0)});
const norm=p=>Math.hypot(p.x,p.y,p.z??0);
export const translationAffine=(x,y,z=0)=>[1,0,0,x,0,1,0,y,0,0,1,z];
export function aroundPoint(m,p){
  const q=affineVector(p,m);
  return [...m.slice(0,3),p.x-q.x,...m.slice(4,7),p.y-q.y,...m.slice(8,11),(p.z??0)-q.z];
}
export const scaleAffine=(p,x,y,z=1)=>aroundPoint([x,0,0,0,0,y,0,0,0,0,z,0],p);
export function rotationAffine(p,degrees){const c=Math.cos(degrees*Math.PI/180),s=Math.sin(degrees*Math.PI/180);return aroundPoint([c,-s,0,0,s,c,0,0,0,0,1,0],p);}
export function mirrorAffine(p,ux,uy){return aroundPoint([2*ux*ux-1,2*ux*uy,0,0,2*ux*uy,2*uy*uy-1,0,0,0,0,1,0],p);}
export function inverseOcsPoint(p,plane){return {x:dot3(p,{x:plane[0],y:plane[4],z:plane[8]}),y:dot3(p,{x:plane[1],y:plane[5],z:plane[9]}),z:dot3(p,{x:plane[2],y:plane[6],z:plane[10]})};}
const TAU=2*Math.PI, wrap=t=>((t%TAU)+TAU)%TAU;
const positiveSweep=(s,e)=>{const d=e-s;return Math.abs(d)>=TAU-1e-12?TAU:(wrap(d)||TAU);};
/** Circle and arc centers are OCS; ellipse center and axes are WCS. */
export function conicBasis(entity){
  const g=entity.geometry,n=unit(g.extrusion||{x:0,y:0,z:1});
  if(entity.type==='ELLIPSE'){
    const u={...g.majorAxis,z:g.majorAxis.z??0},r=Number(g.ratio);
    if(!(norm(u)>0&&r>0&&r<=1))throw Error('Invalid ellipse axes');
    return {center:{...g.center,z:g.center.z??0},u,v:times(unit(cross3(n,u)),norm(u)*r),n,
      start:g.startParam??0,sweep:positiveSweep(g.startParam??0,g.endParam??TAU)};
  }
  const plane=ocsAffine(n),r=g.radius;
  if(!(r>0))throw Error('Invalid circular radius');
  const s=entity.type==='ARC'?(g.startAngle??0)*Math.PI/180:0;
  const e=entity.type==='ARC'?(g.endAngle??360)*Math.PI/180:TAU;
  return {center:affinePoint(g.center,plane),u:affineVector({x:r,y:0,z:0},plane),
    v:affineVector({x:0,y:r,z:0},plane),n,start:s,sweep:positiveSweep(s,e)};
}
export function conicPoint(b,t){return plus(b.center,plus(times(b.u,Math.cos(t)),times(b.v,Math.sin(t))));}
/** Exact nondegenerate affine conics: principal axes via 2x2 Gram matrix.
 * The cross-product area avoids cancellation for very thin ellipses.
 * Reflections reverse arc traversal relative to the chosen transformed normal.
 */
export function transformConic(entity,m){
  const b=conicBasis(entity),c=affinePoint(b.center,m),U=affineVector(b.u,m),V=affineVector(b.v,m);
  const crossUV=cross3(U,V),crossLength=norm(crossUV);
  if(!(crossLength>0))throw Error('Degenerate conic transformation');
  let normal=unit(crossUV),sense=1;
  if(dot3(normal,affineVector(b.n,m))<0){normal=times(normal,-1);sense=-1;}
  const uu=dot3(U,U),vv=dot3(V,V),uv=dot3(U,V),max=Math.max(uu,vv);
  const circular=Math.abs(uu-vv)<=1e-12*max && Math.abs(uv)<=1e-12*max;
  const at=t=>plus(times(U,Math.cos(t)),times(V,Math.sin(t)));
  const s=sense===1?b.start:b.start+b.sweep;
  if(circular&&entity.type!=='ELLIPSE'){
    const plane=ocsAffine(normal),center=inverseOcsPoint(c,plane),radius=Math.sqrt((uu+vv)/2);
    if(entity.type==='CIRCLE')return {type:'CIRCLE',geometry:{...entity.geometry,center,radius,extrusion:normal}};
    const q=inverseOcsPoint(at(s),plane),angle=wrap(Math.atan2(q.y,q.x));
    return {type:'ARC',geometry:{...entity.geometry,center,radius,extrusion:normal,startAngle:angle*180/Math.PI,endAngle:wrap(angle+b.sweep)*180/Math.PI}};
  }
  const theta=circular?0:Math.atan2(2*uv,uu-vv)/2;
  const major=at(theta),majorLength=norm(major),minorLength=crossLength/majorLength;
  const minor=times(unit(cross3(normal,major)),minorLength);
  const q=at(s);
  const start=wrap(Math.atan2(dot3(q,minor)/(minorLength*minorLength),dot3(q,major)/(majorLength*majorLength)));
  const full=b.sweep>=TAU-1e-12;
  return {type:'ELLIPSE',geometry:{center:c,majorAxis:major,ratio:Math.min(1,minorLength/majorLength),extrusion:normal,startParam:full?0:start,endParam:full?TAU:wrap(start+b.sweep)}};
}

/** General affine inverse, including shear and reflection. */
export function inverseAffine(m){
  if(m.length!==12 || !m.every(Number.isFinite))throw Error('Invalid affine matrix');
  const a=Array.from({length:3},(_,r)=>[...m.slice(4*r,4*r+3),Number(r===0),Number(r===1),Number(r===2)]);
  const scales=a.map(row=>Math.max(...row.slice(0,3).map(Math.abs)));
  if(scales.some(s=>s===0))throw Error('Singular affine matrix');
  for(let k=0;k<3;k++){
    let p=k;
    for(let r=k+1;r<3;r++)if(Math.abs(a[r][k])/scales[r]>Math.abs(a[p][k])/scales[p])p=r;
    if(Math.abs(a[p][k])/scales[p]<=32*Number.EPSILON)throw Error('Singular or ill-conditioned affine matrix');
    [a[k],a[p]]=[a[p],a[k]];[scales[k],scales[p]]=[scales[p],scales[k]];
    const pivot=a[k][k];a[k]=a[k].map(v=>v/pivot);
    for(let r=0;r<3;r++)if(r!==k){const f=a[r][k];a[r]=a[r].map((v,c)=>v-f*a[k][c]);}
  }
  const out=a.flatMap(row=>[...row.slice(3),-(row[3]*m[3]+row[4]*m[7]+row[5]*m[11])]);
  if(!out.every(Number.isFinite))throw Error('Affine inverse exceeds numeric range');
  return out;
}

/** Exact signed-sweep conic extrema in WCS, shared by selection and bounds. */
export function conicExtremaPoints(b){
  const tau=2*Math.PI,mod=t=>((t%tau)+tau)%tau;
  const contains=t=>Math.abs(b.sweep)>=tau-1e-12||mod((t-b.start)*Math.sign(b.sweep))<=Math.abs(b.sweep)+1e-12;
  const angles=[b.start,b.start+b.sweep];
  for(const axis of ['x','y','z']){
    const u=b.u[axis]??0,v=b.v[axis]??0;
    if(u===0&&v===0)continue;
    const t=Math.atan2(v,u);
    for(const candidate of [t,t+Math.PI])if(contains(candidate))angles.push(candidate);
  }
  return angles.map(t=>conicPoint(b,t));
}

/** Encode a positive native CCW subinterval without changing the conic basis. */
export function nativeConicInterval(entity,b,from,to){
 if(!(to>from)||to-from>TAU+1e-9||b.sweep<0)throw Error('Invalid native conic interval');
 const start=wrap(b.start+from),end=wrap(b.start+to);
 if(entity.type==='ELLIPSE')return {type:'ELLIPSE',geometry:{...entity.geometry,startParam:start,endParam:to-from>=TAU-1e-10?start+TAU:end}};
 return {type:'ARC',geometry:{...entity.geometry,startAngle:start*180/Math.PI,endAngle:end*180/Math.PI}};
}

import {Earcut} from '../vendor/earcut-r160/earcut.js';
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),add=(a,b,k)=>({x:a.x+b.x*k,y:a.y+b.y*k,z:a.z+b.z*k}),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const mag=v=>Math.hypot(v.x,v.y,v.z),unit=v=>{const m=mag(v);return m?add({x:0,y:0,z:0},v,1/m):null;},cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
function frame(a,b,reference){
 const delta=sub(b,a),length=mag(delta),axis=unit(delta);if(!axis)return null;
 const ref=reference||(Math.abs(axis.x)<.9?{x:1,y:0,z:0}:{x:0,y:1,z:0}),u=unit(add(ref,axis,-dot(ref,axis)));return u?{axis,length,u,v:cross(axis,u)}:null;
}
// Plate with an integral tapered hub and through bolt holes. All cap
// triangulations reuse the exact same vertex IDs as the adjacent walls.
export function hubFlangeBuffers(a,b,p,n,{flatPlate=false,blind=false,bolted=true}={}){
 if(!Number.isInteger(n)||n<3)return null;
 const profile=hubFlangeProfile(a,b,p,{flatPlate,blind,bolted});if(!profile)return null;
 const {f,R,r,H,h,C,q}=profile,{plate,boltCount,clock}=p;
 const positions=[],indices=[];
 function ring(z,radius,cx=0,cy=0){
  const xy=[],ids=[];for(let i=0;i<n;i++){const angle=2*Math.PI*i/n,x=cx+radius*Math.cos(angle),y=cy+radius*Math.sin(angle);xy.push({x,y});const v=add(add(add(a,f.axis,z),f.u,x),f.v,y);ids.push(positions.length/3);positions.push(v.x,v.y,v.z);}
  return {xy,ids};
 }
 function side(lo,hi,reverse=false){for(let i=0;i<n;i++){const j=(i+1)%n,A=lo.ids[i],B=lo.ids[j],C=hi.ids[i],D=hi.ids[j];indices.push(...(reverse?[A,C,B,B,C,D]:[A,B,C,B,D,C]));}}
 function cap(outer,holes,positive){
  const xy=[...outer.xy,...holes.flatMap(r=>r.xy)],ids=[...outer.ids,...holes.flatMap(r=>r.ids)];
  const cuts=holes.map((_,i)=>outer.xy.length+holes.slice(0,i).reduce((n,r)=>n+r.xy.length,0)),triangles=Earcut.triangulate(xy.flatMap(p=>[p.x,p.y]),cuts,2);
  for(let q=0;q<triangles.length;q+=3){const [i,j,k]=triangles.slice(q,q+3);
   const A=xy[i],B=xy[j],C=xy[k],cross=(B.x-A.x)*(C.y-A.y)-(B.y-A.y)*(C.x-A.x);
   indices.push(...((cross>0)===positive?[ids[i],ids[j],ids[k]]:[ids[i],ids[k],ids[j]]));
  }
 }
 const front=ring(0,R),rear=ring(plate,R),boreStart=blind?null:ring(0,r),boreFinish=blind?null:ring(f.length,r);
 const hubStart=flatPlate?null:ring(plate,H),hubFinish=flatPlate?null:ring(f.length,h);
 const boltsA=[],boltsB=[];
 for(let i=0;bolted&&i<boltCount;i++){const angle=clock*Math.PI/180+i*2*Math.PI/boltCount,x=C*Math.cos(angle),y=C*Math.sin(angle);boltsA.push(ring(0,q,x,y));boltsB.push(ring(plate,q,x,y));side(boltsA[i],boltsB[i],true);}
 side(front,rear);if(!blind)side(boreStart,boreFinish,true);
 cap(front,[boreStart,...boltsA].filter(Boolean),false);
 if(flatPlate){cap(rear,[boreFinish,...boltsB].filter(Boolean),true);}
 else{side(hubStart,hubFinish);cap(rear,[hubStart,...boltsB],true);cap(hubFinish,[boreFinish],true);}
 return {positions:new Float32Array(positions),indices:new Uint32Array(indices),basis:(blind?'explicit solid blind flange plate':flatPlate?'explicit flat annular flange plate':'explicit integral tapered hub flange')+(bolted?' with through bolt holes':'; bolt holes not inferred')};
}

export function hubFlangeProfile(a,b,p,{flatPlate=false,blind=false,bolted=true}={}){
 const f=frame(a,b,p.reference);if(!f)return null;
 const {od,bore,plate,hubBase,hubEnd,hubLength,boltCircle,boltHole,boltCount,clock}=p;
 if(![od,plate].every(v=>Number.isFinite(v)&&v>0)||!Number.isFinite(bore)||!(od>bore)||!(blind?flatPlate&&bore===0:bore>0))return null;
 if(bolted&&(![boltCircle,boltHole].every(v=>Number.isFinite(v)&&v>0)||!Number.isInteger(boltCount)||boltCount<2||boltCount>128||!Number.isFinite(clock)))return null;
 if(flatPlate){if(Math.abs(f.length-plate)>1e-6)return null;}
 else if(![hubBase,hubEnd,hubLength].every(v=>Number.isFinite(v)&&v>0)||!(od>hubBase&&hubBase>=hubEnd&&hubEnd>bore)||Math.abs(f.length-plate-hubLength)>1e-6)return null;
 const R=od/2,r=bore/2,H=flatPlate?r:hubBase/2,h=flatPlate?r:hubEnd/2,C=boltCircle/2,q=boltHole/2;
 if(bolted&&!(C-q>H&&C+q<R&&2*C*Math.sin(Math.PI/boltCount)>2*q))return null;
 return {f,R,r,H,h,C,q,plate,hubLength:flatPlate?0:hubLength,boltCount:bolted?boltCount:0,blind,flatPlate,bolted};
}

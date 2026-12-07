import * as THREE from 'three';
import {annularSweep} from './annular-fitting-geometry.js';
function frame(a,b){
 const axis=b.clone().sub(a),length=axis.length();if(!(length>0))return null;axis.normalize();
 const u=(Math.abs(axis.x)<.9?new THREE.Vector3(1,0,0):new THREE.Vector3(0,1,0));u.addScaledVector(axis,-u.dot(axis)).normalize();return {axis,length,u,v:axis.clone().cross(u)};
}
// Explicit axisymmetric valve body profile. No seat, gate, ball, stem or
// bonnet is inferred from nominal type. All lengths and diameters are data.
export function axialValveBody(a,b,p,n){
 const f=frame(a,b);if(!f)return null;
 const {body,bore,end,bodyLength,endLength,face}=p,transition=(f.length-bodyLength-2*endLength)/2;
 if(![body,bore,end,bodyLength,endLength,face].every(v=>Number.isFinite(v)&&v>0)||!(body>=end&&end>bore&&transition>1e-9)||Math.abs(face-f.length)>1e-6)return null;
 const stations=[0,endLength,endLength+transition,endLength+transition+bodyLength,f.length-endLength,f.length];
 const radii=[end,end,body,body,end,end].map(v=>v/2);
 const g=annularSweep(stations.map((z,i)=>({center:a.clone().addScaledVector(f.axis,z),u:f.u,v:f.v,outer:radii[i],inner:bore/2})),n);
 if(g)g.userData.geometryBasis='explicit axisymmetric through-bore valve body profile; internal trim and actuator not modeled';
 return g;
}
// Plate with an integral tapered hub and through bolt holes. All cap
// triangulations reuse the exact same vertex IDs as the adjacent walls.
export function hubFlange(a,b,p,n){
 const f=frame(a,b);if(!f)return null;
 const {od,bore,plate,hubBase,hubEnd,hubLength,boltCircle,boltHole,boltCount,clock}=p;
 if(![od,bore,plate,hubBase,hubEnd,hubLength,boltCircle,boltHole].every(v=>Number.isFinite(v)&&v>0)||!Number.isInteger(boltCount)||boltCount<2||boltCount>128||!Number.isFinite(clock)||!(od>hubBase&&hubBase>=hubEnd&&hubEnd>bore)||Math.abs(f.length-plate-hubLength)>1e-6)return null;
 const R=od/2,r=bore/2,H=hubBase/2,h=hubEnd/2,C=boltCircle/2,q=boltHole/2;
 if(!(C-q>H&&C+q<R&&2*C*Math.sin(Math.PI/boltCount)>2*q))return null;
 const positions=[],indices=[];
 function ring(z,radius,cx=0,cy=0){
  const xy=[],ids=[];for(let i=0;i<n;i++){const angle=2*Math.PI*i/n,x=cx+radius*Math.cos(angle),y=cy+radius*Math.sin(angle);xy.push(new THREE.Vector2(x,y));const v=a.clone().addScaledVector(f.axis,z).addScaledVector(f.u,x).addScaledVector(f.v,y);ids.push(positions.length/3);positions.push(...v.toArray());}
  return {xy,ids};
 }
 function side(lo,hi,reverse=false){for(let i=0;i<n;i++){const j=(i+1)%n,A=lo.ids[i],B=lo.ids[j],C=hi.ids[i],D=hi.ids[j];indices.push(...(reverse?[A,C,B,B,C,D]:[A,B,C,B,D,C]));}}
 function cap(outer,holes,positive){
  const xy=[...outer.xy,...holes.flatMap(r=>r.xy)],ids=[...outer.ids,...holes.flatMap(r=>r.ids)];
  for(const [i,j,k] of THREE.ShapeUtils.triangulateShape(outer.xy,holes.map(r=>r.xy))){
   const A=xy[i],B=xy[j],C=xy[k],cross=(B.x-A.x)*(C.y-A.y)-(B.y-A.y)*(C.x-A.x);
   indices.push(...((cross>0)===positive?[ids[i],ids[j],ids[k]]:[ids[i],ids[k],ids[j]]));
  }
 }
 const front=ring(0,R),rear=ring(plate,R),hubStart=ring(plate,H),hubFinish=ring(f.length,h),boreStart=ring(0,r),boreFinish=ring(f.length,r);
 const boltsA=[],boltsB=[];
 for(let i=0;i<boltCount;i++){const angle=clock*Math.PI/180+i*2*Math.PI/boltCount,x=C*Math.cos(angle),y=C*Math.sin(angle);boltsA.push(ring(0,q,x,y));boltsB.push(ring(plate,q,x,y));side(boltsA[i],boltsB[i],true);}
 side(front,rear);side(hubStart,hubFinish);side(boreStart,boreFinish,true);
 cap(front,[boreStart,...boltsA],false);cap(rear,[hubStart,...boltsB],true);cap(hubFinish,[boreFinish],true);
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setIndex(indices);g.computeVertexNormals();g.userData.physicalWall=true;g.userData.geometryBasis='explicit integral tapered hub flange with through bolt holes';return g;
}

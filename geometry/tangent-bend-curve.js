import * as THREE from 'three';
// CP is the intersection of the two tangent axes, not the circle center.
// Exact circular arc for equal tangent lengths; otherwise preserve the
// existing quadratic fallback rather than forcing a mismatched radius.
export function tangentBendCurve(a,cp,b){
 const u=cp.clone().sub(a),v=b.clone().sub(cp),l1=u.length(),l2=v.length();
 if(l1<=1e-9||l2<=1e-9||Math.abs(l1-l2)>1e-6*Math.max(l1,l2))return null;
 u.divideScalar(l1);v.divideScalar(l2);
 const angle=Math.acos(THREE.MathUtils.clamp(u.dot(v),-1,1));
 if(angle<1e-6||angle>Math.PI-1e-6)return null;
 const normal=u.clone().cross(v).normalize(),radius=l1/Math.tan(angle/2);
 const center=a.clone().addScaledVector(normal.clone().cross(u),radius),radial=a.clone().sub(center);
 const end=center.clone().add(radial.clone().applyAxisAngle(normal,angle));
 if(end.distanceTo(b)>1e-6*Math.max(1,l1))return null;
 class Arc extends THREE.Curve{
  getPoint(t,target=new THREE.Vector3()){return target.copy(radial).applyAxisAngle(normal,t*angle).add(center);}
  getTangent(t,target=new THREE.Vector3()){return target.copy(u).applyAxisAngle(normal,t*angle);}
 }
 const arc=new Arc();arc.radius=radius;arc.angle=angle;return arc;
}

// Radial cylinders intersect a cylindrical wall in angular/axial intervals.
// AABB trim-window overlap is not a physical hole intersection.
const eps=1e-8;
function sectionRelation(R,r1,r2,angle,dz){
 const a=Math.asin(r1/R),b=Math.asin(r2/R),lo=Math.max(-a,angle-b),hi=Math.min(a,angle+b);
 if(lo>hi+eps||dz>r1+r2+eps)return 'SEPARATE';
 const width=(r,t)=>Math.sqrt(Math.max(0,r*r-R*R*Math.sin(t)**2)),distance=(x,l,h)=>x<l?l-x:x>h?x-h:0;
 const pending=[[lo,hi,0]];let unresolved=false,work=0;
 while(pending.length){if(++work>4096)return 'CONTACT_OR_UNRESOLVED';const [l,h,depth]=pending.pop(),m=(l+h)/2,upper=width(r1,distance(0,l,h))+width(r2,distance(angle,l,h)),actual=width(r1,m)+width(r2,m-angle);
  if(upper<dz-eps)continue;
  if(actual>dz+eps)return 'OVERLAP';
  if(depth>=20||h-l<1e-10){unresolved=true;continue;}
  pending.push([l,m,depth+1],[m,h,depth+1]);
 }
 return unresolved?'CONTACT_OR_UNRESOLVED':'SEPARATE';
}
export function radialOpeningRelation(a,b){
 const dot=a.normal.x*b.normal.x+a.normal.y*b.normal.y+a.normal.z*b.normal.z,angle=Math.acos(Math.max(-1,Math.min(1,dot))),dz=Math.abs(a.stationMm-b.stationMm);
 if([a,b].some(j=>Math.abs(j.axialSlope??0)>eps||Math.abs(j.tangentialSlope??0)>eps)||Math.abs(a.shellRadiusMm-b.shellRadiusMm)>eps||Math.abs(a.shellInnerRadiusMm-b.shellInnerRadiusMm)>eps)return {status:'INCLINED_OR_UNRESOLVED',angleRad:angle,axialGapMm:dz};
 const outer=sectionRelation(a.shellRadiusMm,a.neckOuterRadiusMm,b.neckOuterRadiusMm,angle,dz),inner=sectionRelation(a.shellInnerRadiusMm,a.neckInnerRadiusMm,b.neckInnerRadiusMm,angle,dz);
 return {status:outer==='OVERLAP'||inner==='OVERLAP'?'INTERSECTING_CONTOURS':outer==='SEPARATE'&&inner==='SEPARATE'?'SEPARATE_CONTOURS':'CONTACT_OR_UNRESOLVED',outer,inner,angleRad:angle,axialGapMm:dz};
}

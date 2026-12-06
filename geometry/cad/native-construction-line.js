import {affinePoint,affineVector} from './affine3d.js';
export function constructionDirection(v){const z=v.z??0,L=Math.hypot(v.x,v.y,z);if(!(L>0&&Number.isFinite(L)))throw Error('Invalid construction line direction');return {x:v.x/L,y:v.y/L,z:z/L};}
export function transformConstructionLine(e,m){return {...e.geometry,point:affinePoint(e.geometry.point,m),direction:constructionDirection(affineVector(e.geometry.direction,m))};}
export function constructionDistance(q,origin,direction,ray=false){
 const dx=q.x-origin.x,dy=q.y-origin.y,dd=direction.x**2+direction.y**2;
 let t=dd?(dx*direction.x+dy*direction.y)/dd:0;if(ray)t=Math.max(0,t);
 return Math.hypot(dx-t*direction.x,dy-t*direction.y);
}
export function clipConstructionLine(origin,direction,box,ray=false){
 let lo=ray?0:-Infinity,hi=Infinity;
 for(const [axis,suffix] of [['x','X'],['y','Y'],['z','Z']]){
  const min=box['min'+suffix]??box.min?.[axis],max=box['max'+suffix]??box.max?.[axis];
  if(min==null||max==null)continue;
  const o=origin[axis]??0,d=direction[axis]??0;
  if(d===0){if(o<min||o>max)return null;continue;}
  let a=(min-o)/d,b=(max-o)/d;if(a>b)[a,b]=[b,a];lo=Math.max(lo,a);hi=Math.min(hi,b);if(lo>hi)return null;
 }
 const at=t=>({x:origin.x+t*direction.x,y:origin.y+t*direction.y,z:(origin.z??0)+t*(direction.z??0)});
 return {lo,hi,points:Number.isFinite(lo)&&Number.isFinite(hi)?[at(lo),at(hi)]:[]};
}

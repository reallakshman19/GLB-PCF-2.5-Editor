import {accessibleBoundaryArea} from '../core/engineering/material-boundary-areas.js';
import {Earcut} from '../vendor/earcut-r160/earcut.js';
import {plateDirections,finiteVector} from '../core/engineering/physical-frame-transform.js';
import {orientedClosedIndices} from '../core/engineering/mesh-boolean-output.js';
import {createAssemblyMaterialAccounting} from './support-assembly-materials.js';
// Authored simple polygon, including concave steel profiles, extruded along
// the support frame normal. Explicit through-hole rings are supported;
// heterogeneous polygon unions and curved contours are not inferred.
function orient(a,b,c){return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);}
function signedPolygonArea(points){const a=points[0];let sum=0;for(let i=1;i+1<points.length;i++)sum+=orient(a,points[i],points[i+1]);return sum/2;}
function segmentIntersects(a,b,c,d,eps,areaTol){
 const sign=v=>v>areaTol?1:v< -areaTol?-1:0;
 const on=(p,q,x)=>[0,1].every(k=>x[k]>=Math.min(p[k],q[k])-eps&&x[k]<=Math.max(p[k],q[k])+eps);
 const x=sign(orient(a,b,c)),y=sign(orient(a,b,d)),u=sign(orient(c,d,a)),v=sign(orient(c,d,b));
 return x*y<0&&u*v<0||x===0&&on(a,b,c)||y===0&&on(a,b,d)||u===0&&on(c,d,a)||v===0&&on(c,d,b);
}
export function polygonSection(text){
 if(typeof text!=='string')return null;
 let p=text.trim().split(/[;\n]+/).filter(x=>x.trim()).map(row=>row.trim().split(',').map(x=>x.trim()===''?NaN:Number(x)));
 if(p.length<3||p.some(x=>x.length!==2||!x.every(Number.isFinite)))return null;
 if(p.length>3&&p[0].every((v,k)=>v===p.at(-1)[k]))p.pop();
 const bounds=[Infinity,Infinity,-Infinity,-Infinity];for(const a of p)for(let k=0;k<2;k++){bounds[k]=Math.min(bounds[k],a[k]);bounds[k+2]=Math.max(bounds[k+2],a[k]);}
 const span=Math.max(bounds[2]-bounds[0],bounds[3]-bounds[1]),eps=Math.max(1,span)*1e-10,tol=eps*Math.max(1,span);
 if(!(span>0&&Number.isFinite(span)))return null;
 // Reject duplicate or reversing adjacent edges; remove only collinear points
 // lying on the unchanged straight segment, retaining the original authored text.
 for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];if(Math.hypot(b[0]-a[0],b[1]-a[1])<=eps)return null;}
 for(let i=0;i<p.length&&p.length>3;){const a=p[(i+p.length-1)%p.length],b=p[i],c=p[(i+1)%p.length];if(Math.abs(orient(a,b,c))<=tol){
  if((b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])<=0)return null;
  p.splice(i,1);i=Math.max(0,i-1);
 }else i++;}
 for(let i=0;i<p.length;i++)for(let j=i+1;j<p.length;j++){
  if(j===i+1||i===0&&j===p.length-1)continue;
  if(segmentIntersects(p[i],p[(i+1)%p.length],p[j],p[(j+1)%p.length],eps,tol))return null;
 }
 const signed=signedPolygonArea(p);if(Math.abs(signed)<=tol)return null;if(signed<0)p=p.slice().reverse();
 const remaining=p.map((_,i)=>i),faces=[];
 while(remaining.length>3){let ear=-1;
  for(let j=0;j<remaining.length;j++){const a=remaining[(j+remaining.length-1)%remaining.length],b=remaining[j],c=remaining[(j+1)%remaining.length];
   if(orient(p[a],p[b],p[c])<=tol)continue;
   if(remaining.some(i=>i!==a&&i!==b&&i!==c&&orient(p[a],p[b],p[i])>=-tol&&orient(p[b],p[c],p[i])>=-tol&&orient(p[c],p[a],p[i])>=-tol))continue;
   faces.push([a,b,c]);ear=j;break;
  }if(ear<0)return null;remaining.splice(ear,1);
 }
 faces.push(remaining);const area=Math.abs(signed),triangleArea=faces.reduce((s,x)=>s+orient(...x.map(i=>p[i]))/2,0);
 if(Math.abs(triangleArea-area)>Math.max(tol,area*1e-9))return null;
 const perimeter=p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+Math.hypot(a[0]-b[0],a[1]-b[1]);},0);
 return {points:p,faces,area,perimeter};
}
function insideRing(p,ring){
 let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}
 return inside;
}
function ringsIntersect(a,b,eps,tol){for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++)if(segmentIntersects(a[i],a[(i+1)%a.length],b[j],b[(j+1)%b.length],eps,tol))return true;return false;}
function validHoleRings(outer,holes){
 const all=[outer,...holes],span=outer.reduce((m,p)=>Math.max(m,Math.abs(p[0]-outer[0][0]),Math.abs(p[1]-outer[0][1])),1),eps=span*1e-10,tol=eps*span;
 for(let i=1;i<all.length;i++){const ring=all[i];if(!insideRing(ring[0],outer)||ringsIntersect(ring,outer,eps,tol))return false;
  for(let j=1;j<i;j++)if(ringsIntersect(ring,all[j],eps,tol)||insideRing(ring[0],all[j])||insideRing(all[j][0],ring))return false;
 }
 return true;
}
export function perforatedPolygonSection(outline,holeText){
 const outer=polygonSection(outline);if(!outer)return null;
 if(holeText===undefined||holeText===null||holeText==='')return outer;
 if(typeof holeText!=='string'||!holeText.trim())return null;
 const holes=holeText.split('|').map(polygonSection);if(holes.some(h=>!h)||!validHoleRings(outer.points,holes.map(h=>h.points)))return null;
 const points=outer.points.slice(),rings=[outer.points.map((_,i)=>i)],starts=[];
 for(const h of holes){const start=points.length;starts.push(start);const ring=h.points.slice().reverse();points.push(...ring);rings.push(ring.map((_,i)=>start+i));}
 const indices=Earcut.triangulate(points.flat(),starts,2),faces=[],area=outer.area-holes.reduce((s,h)=>s+h.area,0),perimeter=outer.perimeter+holes.reduce((s,h)=>s+h.perimeter,0);
 if(!(area>0)||!indices.length||indices.length%3)return null;
 let actual=0;for(let i=0;i<indices.length;i+=3){const tri=indices.slice(i,i+3),v=orient(...tri.map(j=>points[j]))/2;if(!Number.isFinite(v)||v===0)return null;if(v<0)tri.reverse();actual+=Math.abs(v);faces.push(tri);}
 if(Math.abs(actual-area)>Math.max(1e-9,area*1e-9))return null;
 // Cap edges must match each authored ring once and interior diagonals twice.
 // No partial mesh is accepted as a physically quantified hole.
 const edges=new Map(),key=(a,b)=>Math.min(a,b)+':'+Math.max(a,b);
 for(const face of faces)for(let i=0;i<3;i++){const k=key(face[i],face[(i+1)%3]);edges.set(k,(edges.get(k)||0)+1);}
 for(const ring of rings)for(let i=0;i<ring.length;i++){const k=key(ring[i],ring[(i+1)%ring.length]);if(edges.get(k)!==1)return null;edges.delete(k);}
 if([...edges.values()].some(n=>n!==2))return null;
 return {points,rings,faces,area,perimeter};
}
function prismBuffers(section,depth,offset,normal,direction,precision){
 const w={x:normal.y*direction.z-normal.z*direction.y,y:normal.z*direction.x-normal.x*direction.z,z:normal.x*direction.y-normal.y*direction.x},positions=[],indices=[],N=section.points.length;
 for(const z of [offset-depth/2,offset+depth/2])for(const [x,y] of section.points){
  const m=k=>.001*(x*direction[k]+y*w[k]+z*normal[k]);positions.push(m('y'),m('z'),m('x'));
 }
 for(const [a,b,c] of section.faces)indices.push(a,c,b,a+N,b+N,c+N);
 for(const ring of section.rings||[section.points.map((_,i)=>i)])for(let k=0;k<ring.length;k++){const i=ring[k],j=ring[(k+1)%ring.length];indices.push(i,j,j+N,i,j+N,i+N);}
 return {positions:new precision(positions),indices:new Uint32Array(indices)};
}
const known=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
export function supportPrismProfile(c){
 const g=c.geometry||{},frame=plateDirections(g),depth=known(g.supportPlateThicknessMm),offset=known(g.supportPlateOffsetMm);
 if(c.type!=='SUPPORT'||g.supportProfile!=='POLYGON_PRISM'||!frame||!finiteVector(g.origin)||!(depth>0)||offset===null)return null;
 const section=perforatedPolygonSection(g.supportPrismVertices,g.supportPrismHoles);return section?{origin:g.origin,...frame,depth,offset,section}:null;
}
export function supportPrism(c,{mesh=false,precision=Float32Array}={}){
 const p=supportPrismProfile(c);if(!p)return null;
 const metalVolumeM3=p.section.area*p.depth*1e-9,externalAreaM2=(2*p.section.area+p.section.perimeter*p.depth)*1e-6;
 const accounting=createAssemblyMaterialAccounting(),density=known(c.attributes?.['MATERIAL-DENSITY-KG-M3']);
 accounting.add([{material:String(c.attributes?.MATERIAL??''),density:density>0?density:null}],metalVolumeM3);
 const b=mesh?prismBuffers(p.section,p.depth,p.offset,p.normal,p.direction,precision):null;
 return {metalVolumeM3,externalAreaM2,...accessibleBoundaryArea(externalAreaM2),...accounting.result(),...(mesh?{origin:p.origin,...b,closed:orientedClosedIndices(b.indices),basis:'authored polygon prism with explicit through-hole rings; exposed boundary, no inferred restraint capacity'}:{})};
}

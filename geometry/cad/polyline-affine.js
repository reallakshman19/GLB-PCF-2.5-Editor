import {affinePoint,affineVector,ocsAffine,multiplyAffine,cross3,dot3,inverseOcsPoint,transformConic,affineMetrics} from './affine3d.js';
import {bulgeArc} from './native-curves.js';
const unit=p=>{const n=Math.hypot(p.x,p.y,p.z??0);if(!(n>0))throw Error('Degenerate polyline plane');return {x:p.x/n,y:p.y/n,z:p.z/n};};
export function polylineHasWidth(g){return Boolean(g.constantWidth||g.startWidth||g.endWidth||(g.vertices||[]).some(v=>v.startWidth||v.endWidth));}
/** Read-only exact affine image of an OCS centerline, split only where a native bulge cannot represent it. */
export function transformPolylineCenterline(entity,m,{segmentsOnly=false}={}){
 const g=entity.geometry,vertices=g.vertices||[];
 if(g.is3D||(entity.attributes?.flags&(8|16|64)))throw Error('Spatial/mesh polyline requires its own native transform');
 const plane=multiplyAffine(m,ocsAffine(g.extrusion)),s=affineMetrics(plane),curved=vertices.some(v=>v.bulge),width=polylineHasWidth(g);
 const toWorld=v=>affinePoint({x:v.x,y:v.y,z:g.elevation??v.z??0},plane);
 if(!segmentsOnly&&(!curved||s.similarity)&&(!width||s.similarity)){
  const x=affineVector({x:1,y:0,z:0},plane),y=affineVector({x:0,y:1,z:0},plane);
  let n=unit(cross3(x,y)),reflected=false;
  if(dot3(n,affineVector({x:0,y:0,z:1},plane))<0){n={x:-n.x,y:-n.y,z:-n.z};reflected=true;}
  const target=ocsAffine(n);
  const convert=v=>inverseOcsPoint(toWorld(v),target);
  const v=vertices.map(a=>{const q=convert(a);return {...a,x:q.x,y:q.y,...(a.z!=null?{z:q.z}:{}),...(reflected&&a.bulge!=null?{bulge:-a.bulge}:{}),...(a.startWidth!=null?{startWidth:a.startWidth*s.x}:{}),...(a.endWidth!=null?{endWidth:a.endWidth*s.x}:{})};});
  return [{type:entity.type,geometry:{...g,vertices:v,elevation:convert({x:0,y:0}).z,extrusion:n,...(g.constantWidth!=null?{constantWidth:g.constantWidth*s.x}:{}),...(g.startWidth!=null?{startWidth:g.startWidth*s.x}:{}),...(g.endWidth!=null?{endWidth:g.endWidth*s.x}:{})}}];
 }
 if(width&&!segmentsOnly)throw Error('Nonuniform stroke width requires explicit filled-region conversion');
 const out=[];
 for(let i=0;i<(g.closed?vertices.length:vertices.length-1);i++){
  const a={...vertices[i],z:g.elevation??vertices[i].z??0},b={...vertices[(i+1)%vertices.length],z:g.elevation??vertices[(i+1)%vertices.length].z??0};
  if(!a.bulge){out.push({type:'LINE',geometry:{start:toWorld(a),end:toWorld(b)},attributes:{}});continue;}
  const q=bulgeArc(a,b,a.bulge);if(!q)continue;
  const start=q.startAngle,end=start+q.sweep;
  out.push({...transformConic({type:'ARC',geometry:{center:{...q.center,z:a.z},radius:q.radius,startAngle:(q.sweep>0?start:end)*180/Math.PI,endAngle:(q.sweep>0?end:start)*180/Math.PI}},plane),attributes:{}});
 }
 return out;
}

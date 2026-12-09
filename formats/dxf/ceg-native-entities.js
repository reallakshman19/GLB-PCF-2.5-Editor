import {ocsAffine,inverseOcsPoint,cross3,dot3} from '../../geometry/cad/affine3d.js';
import {ArcWriter,CircleWriter} from './writer/entity-writers/circle-arc-writer.js';
import {PolylineWriter} from './writer/entity-writers/polyline-writer.js';
import {LineWriter} from './writer/entity-writers/line-writer.js';
import {PointWriter} from './writer/entity-writers/misc-writers.js';
export const finitePoint=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const norm=p=>Math.hypot(p.x,p.y,p.z),unit=p=>{const l=norm(p);return l>0&&Number.isFinite(l)?{x:p.x/l,y:p.y/l,z:p.z/l}:null;};
const angle=p=>(Math.atan2(p.y,p.x)*180/Math.PI+360)%360;
const neg=p=>({x:-p.x,y:-p.y,z:-p.z});
export function componentArc(comp,anchors){
 const points=(comp.anchorIds||[]).map(id=>anchors[id]),role=k=>points.find(a=>a?.role===k)?.point;
 const a=role('EP1')||points[0]?.point,c=role('CP')||points[1]?.point,b=role('EP2')||points[2]?.point,d=comp.derived||{};
 if(![a,b,c].every(finitePoint))return null;
 const u=sub(a,c),v=sub(b,c),r=norm(u),r2=norm(v);
 if(!(r>0&&Math.abs(r-r2)<=1e-9*Math.max(r,r2)))return null;
 let n=finitePoint(d.extrusion)?unit(d.extrusion):null;
 // Source XY DXF curves carry signed traversal or original angles. Otherwise
 // infer only an unambiguous endpoint plane and minor arc; disclose this.
 const xy=u.z===0&&v.z===0,hasSense=typeof d.clockwise==='boolean'||Number.isFinite(d.startAngle)&&Number.isFinite(d.endAngle);
 let inferred=false;
 if(!n&&xy&&(hasSense||d.closed||comp.sourceRef?.format==='DXF'))n={x:0,y:0,z:1};
 if(!n){n=unit(cross3(u,v));inferred=true;}
 if(!n||Math.abs(dot3(n,u))>1e-9*r||Math.abs(dot3(n,v))>1e-9*r2)return null;
 if(d.clockwise===true)n=neg(n);
 const plane=ocsAffine(n),center=inverseOcsPoint(c,plane),startAngle=angle(inverseOcsPoint(u,plane)),endAngle=angle(inverseOcsPoint(v,plane));
 if(!d.closed&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=Number.EPSILON*r)return null;
 return {writer:d.closed?CircleWriter:ArcWriter,geometry:{center,radius:r,extrusion:n,startAngle,endAngle},inferred};
}
export function appendNativeArc(lines,comp,anchors,layer,warn){
 const arc=componentArc(comp,anchors);
 if(!arc){warn('Circular geometry unresolved; retained available control polygon');return false;}
 if(arc.inferred)warn('Arc plane and minor sweep inferred from authored endpoint radii; verify intended sweep');
 arc.writer.write({layerId:layer,geometry:arc.geometry},lines);return true;
}
export function appendNativeGuide(lines,points,layer,closed=false){
 if(points.length<2)return false;
 PolylineWriter.write({layerId:layer,state:{modified:true},source:{},attributes:{flags:8},geometry:{closed,vertices:points.map(p=>({...p,flags:32}))}},lines);
 return true;
}
export function appendNativeLine(lines,a,b,layer){if(!finitePoint(a)||!finitePoint(b))return false;LineWriter.write({layerId:layer,geometry:{start:a,end:b}},lines);return true;}
export function appendNativePoint(lines,p,layer){if(!finitePoint(p))return false;PointWriter.write({layerId:layer,geometry:{position:p,point:p}},lines);return true;}

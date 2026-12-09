import {fitLineTLS,fitCircleKasa,fitEllipseAlgebraic,angularCoverageRad} from './shape-fitters.js';
import {partitionPlanarLines} from './source-partition.js';
// Selected point set denotes one analytic shape. Do not invent ordering
// or consume arbitrary drawing-wide points.
export function reconstructSelectedPoints(entities,opts){
 const valid=entities.filter(e=>{const p=e.geometry?.point;return p&&[p.x,p.y,p.z??0].every(Number.isFinite);});
 const proxy=valid.map(e=>({...e,geometry:{start:e.geometry.point,end:e.geometry.point}}));
 const {groups}=partitionPlanarLines(proxy),specs=[];
 if(groups.length!==1||valid.length!==entities.length)return {specs,retained:entities.length};
 const rows=groups[0],pts=rows.map(e=>e.geometry.start),first=rows[0],ids=rows.map(e=>e.id);
 if(new Set(pts.map(p=>JSON.stringify([p.x,p.y]))).size!==pts.length||pts.length<3)return {specs,retained:entities.length};
 const meta={layerId:first.layerId??'0',space:first.space??'model',layoutId:first.layoutId??null,ownerHandle:first.ownerHandle??null,style:first.style,sourceIds:ids,sourceCount:ids.length,attributes:{}};
 const l=opts.enableLines&&fitLineTLS(pts);
 if(l&&l.maxErr<=opts.collinearOffsetTol)specs.push({...meta,type:'LINE',category:'LINE',geometry:{start:l.start,end:l.end},rmsErr:l.rmsErr});
 else if(pts.length>=opts.minCircleSegments){
  const c=opts.enableCircles&&fitCircleKasa(pts),e=opts.enableEllipses&&fitEllipseAlgebraic(pts);
  if(c&&c.maxErr<=opts.circleFitTol&&(!e||e.ratio>=.93)&&angularCoverageRad(pts,c.cx,c.cy,0,c.r,c.r)>=Math.PI*1.55)specs.push({...meta,type:'CIRCLE',category:'CIRCLE',geometry:{center:{x:c.cx,y:c.cy,z:c.z},radius:c.r},rmsErr:c.rmsErr});
  else if(e&&e.maxErr<=opts.ellipseFitTol&&angularCoverageRad(pts,e.cx,e.cy,e.rotRad,e.a,e.b)>=Math.PI*1.5)specs.push({...meta,type:'ELLIPSE',category:'ELLIPSE',geometry:{center:{x:e.cx,y:e.cy,z:e.z},majorAxis:e.majorAxis,ratio:e.ratio,startParam:0,endParam:2*Math.PI},rmsErr:e.rmsErr});
 }
 return {specs,retained:specs.length?0:entities.length};
}

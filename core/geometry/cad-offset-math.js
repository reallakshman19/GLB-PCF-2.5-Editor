import {normalizeOffsetRegion} from './cad-region-boolean.js';
import {reconstructContours} from './cad-contours.js';
import {conicBasis,conicPoint} from '../../geometry/cad/affine3d.js';
/**
 * core/geometry/cad-offset-math.js
 *
 * 2D Geometric Offset Algorithms for CAD Editing (Offset command).
 * Computes parallel line offsets, concentric circle/arc offsets, and mitered polyline offsets.
 *
 * Invariant: Does NOT import Three.js, DOM APIs, or CEG.
 */

import { intersectLineLine, intersectLineCircle, intersectCircleCircle, pointDistance } from './cad-intersections.js';
import {bulgeArc} from '../../geometry/cad/native-curves.js';
import {contourSegments} from './cad-contours.js';

const EPSILON = 1e-9;

/**
 * Compute parallel offset for a 2D line segment.
 *
 * @param {{x: number, y: number}} p1
 * @param {{x: number, y: number}} p2
 * @param {number} distance
 * @param {{x: number, y: number}} sidePoint - Indicates which side to offset towards
 * @returns {{ start: {x: number, y: number}, end: {x: number, y: number} }}
 */
export function offsetLineSegment(p1, p2, distance, sidePoint) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < EPSILON) {
    return { start: { ...p1 }, end: { ...p2 } };
  }

  // Normal vector perpendicular to line
  let nx = -dy / len;
  let ny = dx / len;

  // Determine direction to sidePoint
  const midX = (p1.x + p2.x) / 2;
  const midY = (p1.y + p2.y) / 2;
  const toSideX = sidePoint.x - midX;
  const toSideY = sidePoint.y - midY;

  const dot = toSideX * nx + toSideY * ny;
  if (dot < 0) {
    nx = -nx;
    ny = -ny;
  }

  const ox = nx * distance;
  const oy = ny * distance;

  return {
    start: { x: p1.x + ox, y: p1.y + oy, z: p1.z ?? 0 },
    end: { x: p2.x + ox, y: p2.y + oy, z: p2.z ?? 0 },
  };
}

/**
 * Compute concentric offset for a circle.
 *
 * @param {{x: number, y: number}} center
 * @param {number} radius
 * @param {number} distance
 * @param {{x: number, y: number}} sidePoint
 * @returns {{ center: {x: number, y: number}, radius: number }|null}
 */
export function offsetCircleGeometry(center, radius, distance, sidePoint) {
  const dSide = pointDistance(center, sidePoint);
  let newRadius;

  if (dSide >= radius) {
    // Offset outwards
    newRadius = radius + distance;
  } else {
    // Offset inwards
    if (distance >= radius - EPSILON) {
      // Inward offset exceeds radius
      return null;
    }
    newRadius = radius - distance;
  }

  return {
    center: { ...center },
    radius: newRadius,
  };
}

/**
 * Compute concentric offset for an arc.
 *
 * @param {{x: number, y: number}} center
 * @param {number} radius
 * @param {number} startAngle
 * @param {number} endAngle
 * @param {number} distance
 * @param {{x: number, y: number}} sidePoint
 * @returns {{ center: {x: number, y: number}, radius: number, startAngle: number, endAngle: number }|null}
 */
export function offsetArcGeometry(center, radius, startAngle, endAngle, distance, sidePoint) {
  const circleOffset = offsetCircleGeometry(center, radius, distance, sidePoint);
  if (!circleOffset) return null;

  return {
    ...circleOffset,
    startAngle,
    endAngle,
  };
}

/**
 * Compute offset for a 2D polyline vertices array.
 *
 * @param {Array<{x: number, y: number, bulge?: number}>} vertices
 * @param {boolean} closed
 * @param {number} distance
 * @param {{x: number, y: number}} sidePoint
 * @returns {Array<{x: number, y: number, bulge?: number}>}
 */
const TAU=2*Math.PI;
const wrap=x=>((x%TAU)+TAU)%TAU;
const dot=(a,b)=>a.x*b.x+a.y*b.y;
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y});
const clamp=x=>Math.max(0,Math.min(1,x));
const point=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z??0});
const arcPoint=(s,t)=>({x:s.center.x+s.radius*Math.cos(t),y:s.center.y+s.radius*Math.sin(t),z:s.center.z??0});
function closest(s,q){
 if(!s.arc){const v=sub(s.p2,s.p1),t=clamp(dot(sub(q,s.p1),v)/dot(v,v));return {point:point(s.p1,s.p2,t),tangent:v};}
 const a=s.arc,sign=Math.sign(a.sweep),t=wrap((Math.atan2(q.y-a.center.y,q.x-a.center.x)-a.startAngle)*sign);
 const angle=t<=Math.abs(a.sweep)?a.startAngle+sign*t:pointDistance(q,s.p1)<=pointDistance(q,s.p2)?a.startAngle:a.startAngle+a.sweep;
 return {point:arcPoint(a,angle),tangent:{x:-sign*Math.sin(angle),y:sign*Math.cos(angle)}};
}
function supportHits(a,b){
 if(a.kind==='line'&&b.kind==='line'){const h=intersectLineLine(a.start,a.end,b.start,b.end);return h?[h.point]:[];}
 if(a.kind==='line')return intersectLineCircle(a.start,a.end,b.center,b.radius).map(h=>h.point);
 if(b.kind==='line')return intersectLineCircle(b.start,b.end,a.center,a.radius).map(h=>h.point);
 return intersectCircleCircle(a.center,a.radius,b.center,b.radius).map(h=>h.point);
}
function endpointParam(s,q,atEnd){
 if(s.kind==='line')return dot(sub(q,s.origin),s.direction)/dot(s.direction,s.direction);
 const anchor=atEnd?s.endAngle:s.startAngle;
 const raw=Math.atan2(q.y-s.center.y,q.x-s.center.x);
 return raw+TAU*Math.round((anchor-raw)/TAU);
}
function canSet(s,q,atEnd){
 const t=endpointParam(s,q,atEnd),a=atEnd?s.t0:t,b=atEnd?t:s.t1;
 return s.kind==='line'?b-a>1e-10:(b-a)*s.sign>1e-10&&Math.abs(b-a)<TAU-1e-9;
}
function setEnd(s,q,atEnd){
 const t=endpointParam(s,q,atEnd),v={x:q.x,y:q.y,z:s.start.z??0};
 if(atEnd){s.t1=t;s.end=v;}else{s.t0=t;s.start=v;}
}
/** Native circular offsets: exact parallel/concentric primitives, local miter joins,
 * explicit bevel connectors when no acceptable nearby support intersection exists.
 * Returns an offset path, not a Boolean-cleaned region.
 */
export function offsetPolylineVertices(vertices,closed,distance,sidePoint){
 if(!Array.isArray(vertices)||vertices.length<2||!(distance>0)||!Number.isFinite(distance))return [];
 const segments=contourSegments({type:'LWPOLYLINE',geometry:{vertices,closed}});
 if(!segments.length)return [];
 const native=segments.map(s=>({...s,arc:s.bulge?bulgeArc(s.p1,s.p2,s.bulge):null}));
 let nearest=null,best=Infinity;
 for(const s of native){const q=closest(s,sidePoint),d=pointDistance(q.point,sidePoint);if(d<best){best=d;nearest=q;}}
 const delta=sub(sidePoint,nearest.point),v=nearest.tangent,side=v.x*delta.y-v.y*delta.x>=0?1:-1;
 const shifted=[];
 for(const s of native){
  if(s.arc){
   const a=s.arc,sign=Math.sign(a.sweep),radius=a.radius-side*sign*distance;
   if(!(radius>EPSILON))return []; // true inward collapse, same semantics as circle offset
   const startAngle=a.startAngle,endAngle=startAngle+a.sweep,b={kind:'arc',center:a.center,radius,sign,startAngle,endAngle,t0:startAngle,t1:endAngle};
   b.start=arcPoint(b,startAngle);b.end=arcPoint(b,endAngle);shifted.push(b);
  }else{
   const d=sub(s.p2,s.p1),n=Math.hypot(d.x,d.y),dx=-d.y/n*side*distance,dy=d.x/n*side*distance;
   const start={x:s.p1.x+dx,y:s.p1.y+dy,z:s.p1.z??0},end={x:s.p2.x+dx,y:s.p2.y+dy,z:s.p2.z??0};
   shifted.push({kind:'line',start,end,origin:{...start},direction:sub(end,start),t0:0,t1:1});
  }
 }
 const joints=closed?shifted.length:shifted.length-1,bevels=new Set(),eps=Math.max(1e-10,distance*1e-9);
 for(let i=0;i<joints;i++){
  const a=shifted[i],b=shifted[(i+1)%shifted.length],vertex=native[i].p2;
  if(pointDistance(a.end,b.start)<=eps)continue;
  const hits=supportHits(a,b).filter(q=>pointDistance(q,vertex)<=distance*4+eps&&canSet(a,q,true)&&canSet(b,q,false));
  hits.sort((q,w)=>pointDistance(q,a.end)+pointDistance(q,b.start)-pointDistance(w,a.end)-pointDistance(w,b.start));
  if(hits.length){setEnd(a,hits[0],true);setEnd(b,hits[0],false);}
  else bevels.add(i);
 }
 const result=[];
 for(let i=0;i<shifted.length;i++){
  const s=shifted[i],bulge=s.kind==='arc'?Math.tan((s.t1-s.t0)/4):0;
  result.push({...s.start,bulge});
  if(bevels.has(i))result.push({...s.end,bulge:0});
 }
 if(!closed)result.push({...shifted.at(-1).end,bulge:0});
 return result;
}

/** Preserve circular bulges in normalized closed offset loops. */
export function cleanupClosedOffset(vertices,tolerance=1e-7){
 if(!vertices?.length)return [];
 const region=reconstructContours([{type:'LWPOLYLINE',geometry:{vertices,closed:true}}],tolerance);
 if(region.complete)return [vertices];
 return normalizeOffsetRegion(vertices,{tolerance}).loops.map(loop=>loop.edges.map(edge=>{
  const e=edge.entity;let bulge=0;
  if(e.type==='ARC'){const b=conicBasis(e),s=conicPoint(b,b.start);bulge=Math.tan((pointDistance(s,edge.p1)<=pointDistance(s,edge.p2)?1:-1)*b.sweep/4);}
  else if(e.type!=='LINE')throw Error('Unexpected noncircular offset segment');
  return {x:edge.p1.x,y:edge.p1.y,z:edge.p1.z??0,bulge};
 }));
}

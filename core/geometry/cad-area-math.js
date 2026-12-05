import {faceMetrics} from '../../geometry/cad/native-face.js';
import { adaptiveNativeSpline, bulgeArc } from '../../geometry/cad/native-curves.js';
import { nativeMeasurementUnits } from '../../formats/dxf/dxf-units.js';
/**
 * core/geometry/cad-area-math.js
 *
 * Pure 2D geometric area and perimeter computation for DXF entities and picked point contours.
 * Supports Shoelace polygons, LWPOLYLINE / POLYLINE circular bulge arcs, CIRCLE, ARC,
 * ELLIPSE, HATCH, LEADER, and SPLINE.
 * Invariant: Zero DOM, Three.js, or CEG imports.
 */

export function formatAreaSummary(areaMm2, perimeterMm, label = 'AREA') {
  const areaM2 = areaMm2 / 1e6;
  return `${label}: Area=${areaMm2.toFixed(2)} mm² (${areaM2.toFixed(4)} m²) | Perimeter=${perimeterMm.toFixed(2)} mm`;
}

export function computeBulgeSegmentContribution(p1, p2, bulge = 0) {
  const dx = (Number(p2?.x) || 0) - (Number(p1?.x) || 0);
  const dy = (Number(p2?.y) || 0) - (Number(p1?.y) || 0);
  const chord = Math.hypot(dx, dy);
  const b = Number(bulge) || 0;
  if (chord < 1e-9 || Math.abs(b) < 1e-9) {
    return { length: chord, signedSegmentArea: 0 };
  }
  const arc=bulgeArc(p1,p2,b);
  const theta=Math.abs(arc.sweep),radius=arc.radius;
  const length = radius * theta;
  const segArea = 0.5 * radius * radius * (theta - Math.sin(theta));
  return {
    length,
    signedSegmentArea: b >= 0 ? segArea : -segArea,
  };
}

/**
 * Compute area (mm^2) and perimeter (mm) for an ordered array of vertices
 * optionally carrying `.bulge` factors.
 */
export function computePolygonAreaAndPerimeter(points = [], closed = true) {
  const pts = Array.isArray(points) ? points.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)) : [];
  if (pts.length < 2) {
    return { areaMm2: 0, areaM2: 0, perimeterMm: 0, pointCount: pts.length };
  }

  let crossSum = 0;
  let bulgeArea = 0;
  let perimeterMm = 0;
  const segCount = closed ? pts.length : pts.length - 1;

  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    crossSum += a.x * b.y - b.x * a.y;
    const contrib = computeBulgeSegmentContribution(a, b, a.bulge || 0);
    perimeterMm += contrib.length;
    bulgeArea += contrib.signedSegmentArea;
  }

  const areaMm2 = closed && (pts.length >= 3 || Math.abs(bulgeArea) > 1e-9)
    ? Math.abs(0.5 * crossSum + bulgeArea)
    : 0;

  return {
    areaMm2,
    areaM2: areaMm2 / 1e6,
    perimeterMm,
    pointCount: pts.length,
    summary: formatAreaSummary(areaMm2, perimeterMm),
  };
}

export function computeEntityAreaAndPerimeter(entity) {
  if (!entity || entity.state?.deleted) return null;
  const type = String(entity.type || '').toUpperCase();
  const g = entity.geometry || {};

  if(['SOLID','TRACE','3DFACE'].includes(type)){
    if((g.points||[]).length<3)return null;
    const m=faceMetrics(type,g.points);return {areaMm2:m.area,areaM2:m.area/1e6,perimeterMm:m.perimeter,entityType:type,method:'native-triangulated-face',summary:formatAreaSummary(m.area,m.perimeter,type)};
  }

  if (type === 'CIRCLE') {
    const r = Number(g.radius) || 0;
    if (r <= 0) return null;
    const areaMm2 = Math.PI * r * r;
    const perimeterMm = 2 * Math.PI * r;
    return {
      areaMm2,
      areaM2: areaMm2 / 1e6,
      perimeterMm,
      entityType: type,
      summary: formatAreaSummary(areaMm2, perimeterMm, 'CIRCLE'),
    };
  }

  if (type === 'ARC') {
    const r = Number(g.radius) || 0;
    if (r <= 0) return null;
    const s = ((Number(g.startAngle ?? 0) % 360) + 360) % 360;
    const e = ((Number(g.endAngle ?? 360) % 360) + 360) % 360;
    let sweepDeg = e - s;
    if (sweepDeg <= 0) sweepDeg += 360;
    const theta = (sweepDeg * Math.PI) / 180;
    const perimeterMm = r * theta;
    const areaMm2 = 0.5 * r * r * theta;
    return {
      areaMm2,
      areaM2: areaMm2 / 1e6,
      perimeterMm,
      entityType: type,
      summary: formatAreaSummary(areaMm2, perimeterMm, 'ARC SECTOR'),
    };
  }

  if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
    const verts = g.vertices || [];
    if (verts.length < 2) return null;
    const closed = Boolean(g.closed ?? g.isClosed);
    if(type==='POLYLINE' && (entity.attributes?.flags & (16|64)))return null;
    const res=type==='POLYLINE' && (entity.attributes?.flags & 8)
      ? spatialPolylineMetrics(verts,closed) : computePolygonAreaAndPerimeter(verts,closed);
    return {
      ...res,
      entityType: type,
      summary: formatAreaSummary(res.areaMm2, res.perimeterMm, type),
    };
  }

  if (type === 'ELLIPSE') {
    const m = g.majorAxis || { x: 0, y: 0 };
    const a = Math.hypot(Number(m.x)||0,Number(m.y)||0,Number(m.z)||0);
    if (a <= 1e-9) return null;
    const ratio=Number(g.ratio??1);
    if(!(ratio>0&&ratio<=1))return null;
    const b = a * ratio;
    const s = Number(g.startParam ?? 0);
    const e = Number(g.endParam ?? (Math.PI * 2));
    let sweep = e - s;
    if (sweep <= 1e-9) {
      sweep = ((sweep % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      if (sweep <= 1e-9) sweep = Math.PI * 2;
    } else if (Math.abs(sweep - Math.PI * 2) < 1e-6) {
      sweep = Math.PI * 2;
    }
    const speed=t=>Math.hypot(a*Math.sin(t),b*Math.cos(t));
    const parts=Math.max(1,Math.ceil(sweep/(Math.PI/2)));
    let perimeterMm=0;
    for(let j=0;j<parts;j++)perimeterMm+=integrate(speed,s+sweep*j/parts,s+sweep*(j+1)/parts,Math.max(1e-12,a*1e-10/parts));
    const areaMm2=Math.abs(sweep-2*Math.PI)<1e-6?Math.PI*a*b:0;
    return {
      areaMm2,
      areaM2: areaMm2 / 1e6,
      perimeterMm,
      entityType: type,
      summary: formatAreaSummary(areaMm2, perimeterMm, 'ELLIPSE'),
    };
  }

  if (type === 'HATCH') {
    const boundaries = Array.isArray(g.boundaries) ? g.boundaries.filter((b) => Array.isArray(b?.points) && b.points.length >= 2) : [];
    if (!boundaries.length) return null;
    const loops = boundaries
      .map((b) => ({
        pts: b.points,
        metrics: computePolygonAreaAndPerimeter(b.points, true),
      }))
      .sort((a, b) => b.metrics.areaMm2 - a.metrics.areaMm2);
    let perimeterMm = 0;
    let netAreaMm2 = 0;
    for (let i = 0; i < loops.length; i++) {
      perimeterMm += loops[i].metrics.perimeterMm;
      const testPt = loops[i].pts[0];
      let depth = 0;
      for (let j = 0; j < i; j++) {
        if (pointInPolygon2D(testPt, loops[j].pts)) depth++;
      }
      netAreaMm2 += (depth % 2 === 0 ? 1 : -1) * loops[i].metrics.areaMm2;
    }
    const areaMm2 = Math.abs(netAreaMm2);
    return {
      areaMm2,
      areaM2: areaMm2 / 1e6,
      perimeterMm,
      entityType: type,
      summary: formatAreaSummary(areaMm2, perimeterMm, 'HATCH'),
    };
  }

  if (type === 'LEADER') {
    const verts = Array.isArray(g.vertices) ? g.vertices : [];
    if (verts.length < 2) return null;
    const res = spatialPolylineMetrics(verts,false);
    return {
      areaMm2: 0,
      areaM2: 0,
      perimeterMm: res.perimeterMm,
      entityType: type,
      summary: formatAreaSummary(0, res.perimeterMm, 'LEADER'),
    };
  }

  if (type === 'SPLINE') {
    let pts,fallback=false;
    try { pts=adaptiveNativeSpline(g); }
    catch { pts=g.fitPoints?.length>=2?g.fitPoints:g.controlPoints||[];fallback=true; }
    if(pts.length<2)return null;
    const res=spatialPolylineMetrics(pts,Boolean(entity.attributes?.flags&1));
    return {...res,entityType:type,approximate:true,
      method:fallback?'fallback-polygon':'native-rational-spline',
      summary:formatAreaSummary(res.areaMm2,res.perimeterMm,fallback?'SPLINE (polygon estimate)':'SPLINE (numerical)')};
  }

  return null;
}

function pointInPolygon2D(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x || 0, yi = poly[i].y || 0;
    const xj = poly[j].x || 0, yj = poly[j].y || 0;
    if (((yi > pt.y) !== (yj > pt.y)) && (pt.x < ((xj - xi) * (pt.y - yi)) / ((yj - yi) || 1e-12) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}


/** True XYZ length; only planar closed chains report planar area. */
export function spatialPolylineMetrics(points,closed=false) {
  if(points.length<2)return {areaMm2:0,areaM2:0,perimeterMm:0,pointCount:points.length};
  let length=0,x=0,y=0,z=0;
  const origin=points[0],vec=p=>[p.x-origin.x,p.y-origin.y,(p.z??0)-(origin.z??0)];
  for(let j=0;j<(closed?points.length:points.length-1);j++){
    const a=points[j],b=points[(j+1)%points.length],A=vec(a),B=vec(b);
    length+=Math.hypot(b.x-a.x,b.y-a.y,(b.z??0)-(a.z??0));
    x+=A[1]*B[2]-A[2]*B[1];y+=A[2]*B[0]-A[0]*B[2];z+=A[0]*B[1]-A[1]*B[0];
  }
  const norm=Math.hypot(x,y,z);
  const planar=closed&&norm>0&&points.every(p=>{const V=vec(p);return Math.abs(x*V[0]+y*V[1]+z*V[2])/norm<=Math.max(1e-9,length*1e-9);});
  const area=planar?norm/2:0;
  return {areaMm2:area,areaM2:area/1e6,perimeterMm:length,pointCount:points.length};
}
export function integrate(f,a,b,tol,depth=16) {
  const mid=(a+b)/2,fa=f(a),fm=f(mid),fb=f(b);
  const sim=(x,y,u,v,w)=>(y-x)*(u+4*v+w)/6;
  function rec(x,y,u,v,w,whole,eps,d) {
    const c=(x+y)/2,l=f((x+c)/2),r=f((c+y)/2);
    const L=sim(x,c,u,l,v),R=sim(c,y,v,r,w),delta=L+R-whole;
    if(d<=0||Math.abs(delta)<=15*eps)return L+R+delta/15;
    return rec(x,c,u,l,v,L,eps/2,d-1)+rec(c,y,v,r,w,R,eps/2,d-1);
  }
  return rec(a,b,fa,fm,fb,sim(a,b,fa,fm,fb),tol,depth);
}
/** Legacy low-level metric keys carry native values; convert at consumer boundary. */
export function documentMeasurement(metrics,document) {
  if(!metrics)return metrics;
  const {unit,mmPerUnit}=nativeMeasurementUnits(document);
  const area=metrics.areaMm2,length=metrics.perimeterMm;
  const areaMm2=mmPerUnit==null||area==null?null:area*mmPerUnit**2,perimeterMm=mmPerUnit==null?null:length*mmPerUnit;
  const label=(metrics.entityType||'AREA')+(metrics.method==='fallback-polygon'?' (polygon estimate)':metrics.approximate?' (numerical)':'');
  return {...metrics,unit,nativeArea:area,nativePerimeter:length,areaMm2,perimeterMm,areaM2:areaMm2==null?null:areaMm2/1e6,
    summary:area==null?label+': Area unavailable ('+(metrics.issues?.map(x=>x.code).join(', ')||'unresolved')+') | Closed boundary length='+length.toFixed(2)+' '+unit:unit==='mm'?formatAreaSummary(area,length,label):label+': Area='+area.toFixed(2)+' '+unit+'² | Perimeter='+length.toFixed(2)+' '+unit};
}

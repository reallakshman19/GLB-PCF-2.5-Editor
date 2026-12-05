import {polylineStroke} from '../../../geometry/cad/native-polyline-stroke.js';
import {constructionDistance,clipConstructionLine} from '../../../geometry/cad/native-construction-line.js';
import {isMeshEntity,meshTopology} from '../../../geometry/cad/native-mesh.js';
import {sampleHatchBoundary} from '../../../geometry/cad/native-hatch.js';
import {faceTopology} from '../../../geometry/cad/native-face.js';
import {identityAffine, multiplyAffine, affinePoint, affineVector, ocsAffine, conicBasis, conicExtremaPoints} from '../../../geometry/cad/affine3d.js';
import {projectBlockInstance,occurrenceWorldMatrix} from '../render/dxf-block-renderer.js';
import {bulgeArc, adaptiveNativeSpline, projectNativeConic, projectNativeSpline} from '../../../geometry/cad/native-curves.js';
const tau=2*Math.PI, p=(x=0,y=0,z=0)=>({x,y,z}), mod=a=>(a%tau+tau)%tau;
const inside=(a,start,sweep)=>Math.abs(sweep)>=tau-1e-12 || mod((a-start)*Math.sign(sweep))<=Math.abs(sweep)+1e-12;
const curvePoint=(c,t)=>p(c.center.x+c.u.x*Math.cos(t)+c.v.x*Math.sin(t),c.center.y+c.u.y*Math.cos(t)+c.v.y*Math.sin(t),c.center.z+c.u.z*Math.cos(t)+c.v.z*Math.sin(t));
export function nativeTextCorners(e) {
  const g=e.geometry || {},a=e.attributes || {},height=Number(a.height??g.height)||2.5;
  let anchor=g.insertionPoint || g.point || p(),h=a.horizJust??0,v=a.vertJust??0;
  if(e.type==='MTEXT') {h=([0,0,1,2,0,1,2,0,1,2][a.attachmentPoint??1]);v=([0,3,3,3,2,2,2,1,1,1][a.attachmentPoint??1]);}
  else if((h || v) && g.alignmentPoint)anchor=g.alignmentPoint;
  const lines=String(a.text??e.text??'').split(/\r?\n|\\P/),width=Math.max(height,...lines.map(l=>l.length*height*(a.widthFactor??1)*.65)),totalHeight=lines.length*height*1.25;
  const dx=h===1||h===4?-width/2:h===2?-width:0,dy=v===3?-totalHeight:v===2?-totalHeight/2:v===0?-height*.2:0;
  const angle=(a.rotation??0)*(e.type==='MTEXT'?1:Math.PI/180),c=Math.cos(angle),s=Math.sin(angle);
  const plane=ocsAffine(g.extrusion);
  return [[dx,dy],[dx+width,dy],[dx+width,dy+totalHeight],[dx,dy+totalHeight]].map(([x,y])=>{
    if (e.type !== 'MTEXT') {
      return affinePoint(p(anchor.x+x*c-y*s,anchor.y+x*s+y*c,anchor.z??0),plane);
    }
    const offset = affineVector(p(x*c-y*s, x*s+y*c, 0), plane);
    return p(anchor.x+offset.x, anchor.y+offset.y, (anchor.z??0)+offset.z);
  });
}
/** Source-only occurrence geometry; renderer tessellation and caches are never consulted. */
export function sourcePaths(e,doc,m=identityAffine(),ancestors=[],inheritedLayer='0',stack=new Set(),occurrence=null) {
  if(e.state?.deleted)return [];
  const g=e.geometry || {},layer=e.layerId==='0'&&ancestors.length?inheritedLayer:e.layerId || '0';
  const meta={entity:e,ancestors,layer,occurrence},toWorld=q=>affinePoint(q,m),plane=multiplyAffine(m,ocsAffine(g.extrusion));
  const conic=(center,u,v,start=0,sweep=tau,ocs=true)=>({kind:'conic',center:affinePoint(center,ocs?plane:m),u:affineVector(u,ocs?plane:m),v:affineVector(v,ocs?plane:m),start,sweep,meta});
  const line=(a,b,ocs=false)=>({kind:'line',a:affinePoint(a,ocs?plane:m),b:affinePoint(b,ocs?plane:m),meta});
  if(isMeshEntity(e)){const t=meshTopology(e);return t.faces.map((f,i)=>({kind:'polygon',points:f.map(j=>toWorld(t.vertices[j])),meta:{...meta,faceIndex:i}}));}
  switch(e.type) {
    case 'INSERT': {
      const out=[];
      projectBlockInstance(e,doc,{parentTransform:{matrix:m},parentBasePoint:p(),activeStack:[...stack].map(k=>String(k).toUpperCase()),
        depth:stack.size,ancestors,context:{parentLayer:inheritedLayer},instancePath:occurrence?.instancePath||[],
        rootInsertId:occurrence?.rootEntityId},(child,style,transform,ctx,chain)=>{
        const matrix=occurrenceWorldMatrix(transform,ctx.basePoint);
        const path={rootEntityId:ctx.rootInsertId,leafEntityId:child.id,instancePath:ctx.instancePath};
        const active=new Set([...stack,...chain.map(a=>String(a.entity.attributes?.blockName||'').toUpperCase()).filter(Boolean)]);
        out.push(...sourcePaths(child,doc,matrix,chain,style.layerName,active,path));
      });
      return out;
    }
    case 'DIMENSION': {
      const block=doc?.getBlock?.(e.attributes?.blockName);
      if(block && !stack.has(block.name.toUpperCase()) && stack.size<16) {
        const next=new Set(stack);next.add(block.name.toUpperCase());
        return block.entities.flatMap(child=>sourcePaths(child,doc,m,[...ancestors,{entity:e,layer}],layer,next,occurrence));
      }
      const dp=g.defPoints || {},dt=(e.attributes?.dimType??0)&7;
      if(dt===4 && dp.p10 && (dp.p14 || dp.p11))return [line(dp.p10,dp.p14 || dp.p11)];
      if(dp.p13 && dp.p14 && dp.p10) {
        const z=dp.p10.z??0,horiz=dt===0 && Math.abs(dp.p10.x-dp.p14.x)<1e-3 && Math.abs(dp.p10.y-dp.p14.y)>=1e-3;
        const vert=dt===0 && Math.abs(dp.p10.y-dp.p14.y)<1e-3 && Math.abs(dp.p10.x-dp.p14.x)>=1e-3;
        const ext1=horiz?{x:dp.p13.x,y:dp.p10.y,z}:vert?{x:dp.p10.x,y:dp.p13.y,z}:{x:dp.p13.x+(dp.p10.x-dp.p14.x),y:dp.p13.y+(dp.p10.y-dp.p14.y),z};
        return [line(dp.p13,ext1),line(dp.p14,dp.p10),line(ext1,dp.p10)];
      }
      const pts=[dp.p13,dp.p14,dp.p10,dp.p11].filter(Boolean),out=[];
      for(let i=0;i<pts.length-1;i++)out.push(line(pts[i],pts[i+1]));
      return out;
    }
    case 'RAY':case 'XLINE':return [{kind:'unbounded',origin:toWorld(g.point),direction:affineVector(g.direction,m),ray:e.type==='RAY',meta}];
    case 'LINE':return [line(g.start,g.end)];
    case 'POINT':return [line(g.point,g.point)];
    case 'CIRCLE':case 'ARC':case 'ELLIPSE': {
      try {
        const b=conicBasis(e);
        return [conic(b.center,b.u,b.v,b.start,b.sweep,false)];
      } catch {
        // A zero-radius legacy circle/arc is a point, not a valid conic.
        if(e.type!=='ELLIPSE' && g.radius===0 && g.center)return [line(g.center,g.center,true)];
        // Keep malformed records in the document; omit unavailable selection geometry.
        return [];
      }
    }
    case 'LWPOLYLINE':case 'POLYLINE': {
      const is3D=g.is3D || Boolean(e.attributes?.flags&8),v=(g.vertices || []).map(q=>({...q,z:is3D?(q.z??0):(g.elevation??q.z??0)})),out=[];
      for(let i=0;i<(g.closed?v.length:v.length-1);i++) {
        const a=v[i],b=v[(i+1)%v.length],arc=bulgeArc(a,b,Number(a.bulge)||0);
        out.push(arc?conic(arc.center,p(arc.radius),p(0,arc.radius),arc.startAngle,arc.sweep,!is3D):line(a,b,!is3D));
      }
      for(const points of polylineStroke(e).polygons)out.push({kind:'polygon',points:points.map(q=>affinePoint(q,plane)),approximate:true,presentationOnly:true,meta});
      return out;
    }
    case 'ATTRIB':case 'ATTDEF':case 'TEXT':case 'MTEXT':return [{kind:'polygon',points:nativeTextCorners(e).map(toWorld),approximate:true,meta}];
    case 'SPLINE': {
      try {const spline={...g,controlPoints:g.controlPoints.map(toWorld)};return [{kind:'polyline',points:adaptiveNativeSpline(spline),spline,approximate:true,meta}];}catch{return [];}
    }
    case 'SOLID':case 'TRACE':case '3DFACE':return [{kind:'polygon',points:faceTopology(e.type,g.points).boundary.map(q=>affinePoint(q,e.type==='3DFACE'?m:plane)),meta}];
    case 'LEADER':return [{kind:'polyline',points:(g.vertices || []).map(toWorld),meta}];
    case 'HATCH':return (g.boundaries||[]).flatMap(b=>{try{const points=sampleHatchBoundary(b).map(q=>affinePoint({...q,z:g.elevation??q.z??0},plane));return points.length>=2?[{kind:b.closed===false?'polyline':'polygon',points,approximate:true,meta}]:[];}catch{return [];}});
    default:return [];
  }
}
export function pathVisible(path,doc,options={}) {
  const chain=[...path.meta?.ancestors || [],{entity:path.meta?.entity,layer:path.meta?.layer}];
  return chain.every(({entity:e,layer})=>{
    if(!e)return true;if(e.state?.deleted)return false;
    if(!options.includePaperSpace && !e.definitionId && chain[0].entity===e && e.space!==(options.activeSpace || 'model'))return false;
    const l=doc?.getLayer(layer);
    return options.includeHidden || !(l?.off || l?.frozen || Number(e.style?.colorIndex)<0 || e.attributes?.invisible || e.source?.rawTags?.some(t=>t.code===60&&Number(t.value)===1));
  });
}
export function pathBoundsPoints(path) {
  if(path.kind==='unbounded')return [path.origin]; // finite anchor, not a geometric extent
  if(path.kind==='line')return [path.a,path.b];
  if(path.kind!=='conic')return path.points || [];
  return conicExtremaPoints(path);
}
const segmentDistance=(q,a,b)=>{
  const dx=b.x-a.x,dy=b.y-a.y,den=dx*dx+dy*dy,t=den?Math.max(0,Math.min(1,((q.x-a.x)*dx+(q.y-a.y)*dy)/den)):0;
  return Math.hypot(q.x-a.x-t*dx,q.y-a.y-t*dy);
};
function inPolygon(q,points) {
  let result=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++) {
    const a=points[i],b=points[j];if((a.y>q.y)!==(b.y>q.y) && q.x<(b.x-a.x)*(q.y-a.y)/(b.y-a.y)+a.x)result=!result;
  }
  return result;
}
export function pathDistance(q,path) {
  if(path.kind==='unbounded')return constructionDistance(q,path.origin,path.direction,path.ray);
  if(path.spline){try{return projectNativeSpline(path.spline,q,{projectXY:true,tolerance:1e-6,maxNodes:4096}).distance;}catch{/* preserve sampled fallback for nonclamped bases */}}
  if(path.kind==='line')return segmentDistance(q,path.a,path.b);
  if(path.kind==='conic') {
    return projectNativeConic(path,q,{projectXY:true}).distance;
  }
  if(path.kind==='polygon' && inPolygon(q,path.points))return 0;
  let min=Infinity;for(let i=0;i<path.points.length-1;i++)min=Math.min(min,segmentDistance(q,path.points[i],path.points[i+1]));
  if(path.kind==='polygon' && path.points.length)min=Math.min(min,segmentDistance(q,path.points.at(-1),path.points[0]));return min;
}
const inBox=(p,b)=>p.x>=b.minX-1e-10&&p.x<=b.maxX+1e-10&&p.y>=b.minY-1e-10&&p.y<=b.maxY+1e-10;
function segmentCrosses(a,b,box) {
  let lo=0,hi=1;for(const axis of ['x','y']) {
    const delta=b[axis]-a[axis],min=box[axis==='x'?'minX':'minY'],max=box[axis==='x'?'maxX':'maxY'];
    if(delta===0){if(a[axis]<min||a[axis]>max)return false;continue;}
    let t0=(min-a[axis])/delta,t1=(max-a[axis])/delta;if(t0>t1)[t0,t1]=[t1,t0];lo=Math.max(lo,t0);hi=Math.min(hi,t1);if(lo>hi)return false;
  }return true;
}
export function pathCrosses(path,box) {
  if(path.kind==='unbounded')return Boolean(clipConstructionLine(path.origin,path.direction,box,path.ray));
  if(path.kind==='line')return segmentCrosses(path.a,path.b,box);
  if(path.kind==='conic') {
    if(inBox(curvePoint(path,path.start),box)||inBox(curvePoint(path,path.start+path.sweep),box))return true;
    for(const [axis,key] of [['x','minX'],['x','maxX'],['y','minY'],['y','maxY']]) {
      const r=Math.hypot(path.u[axis],path.v[axis]),value=(box[key]-path.center[axis])/r;if(!Number.isFinite(value)||Math.abs(value)>1)continue;
      const phase=Math.atan2(path.v[axis],path.u[axis]),offset=Math.acos(value);
      for(const angle of [phase-offset,phase+offset])if(inside(angle,path.start,path.sweep)&&inBox(curvePoint(path,angle),box))return true;
    }return false;
  }
  for(let i=0;i<path.points.length-1;i++)if(segmentCrosses(path.points[i],path.points[i+1],box))return true;
  return path.kind==='polygon' && (segmentCrosses(path.points.at(-1),path.points[0],box)||inPolygon(p(box.minX,box.minY),path.points));
}

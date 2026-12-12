import {affinePoint,ocsAffine,conicBasis,conicPoint} from '../../geometry/cad/affine3d.js';
import {bulgeArc,conicContainsParameter,evaluateSpline} from '../../geometry/cad/native-curves.js';
import {isMeshEntity,meshTopology} from '../../geometry/cad/native-mesh.js';

const xyz=p=>({x:p.x,y:p.y,z:p.z??0});
const finite=p=>p&&[p.x,p.y,p.z??0].every(Number.isFinite);
const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:((a.z??0)+(b.z??0))/2});
export const SPATIAL_SNAP_KINDS=Object.freeze(['INT','END','VERTEX','MID','CEN','QUAD','INSERT','CENTERLINE','NEAR']);

/** Exact source features in WCS. Never infer feature points from sampled render curves. */
export function spatialSnapFeatures(e){
  const g=e?.geometry;if(!g||e.state?.deleted)return [];
  const rows=[],add=(kind,p,i=rows.length)=>{if(finite(p))rows.push({id:e.id+'|'+kind+'|'+i,entityId:e.id,kind,point:xyz(p)});};
  const edge=(a,b,i)=>{if(finite(a)&&finite(b))add('MID',midpoint(a,b),i);};
  const conic=(b,prefix='')=>{
    add('CEN',b.center,prefix+'c');
    if(b.sweep<2*Math.PI-1e-10){
      add('END',conicPoint(b,b.start),prefix+'s');add('END',conicPoint(b,b.start+b.sweep),prefix+'e');
      add('MID',conicPoint(b,b.start+b.sweep/2),prefix+'m');
    }
    for(const [i,t] of [0,Math.PI/2,Math.PI,3*Math.PI/2].entries())if(conicContainsParameter(b,t))add('QUAD',conicPoint(b,t),prefix+i);
  };
  if(e.type==='LINE'){add('END',g.start,0);add('END',g.end,1);edge(g.start,g.end,0);}
  else if(['CIRCLE','ARC','ELLIPSE'].includes(e.type))conic(conicBasis(e));
  else if(e.type==='POINT')add('VERTEX',g.point,0);
  else if(e.type==='INSERT')add('INSERT',affinePoint(g.insertionPoint,ocsAffine(g.extrusion)),0);
  else if(e.type==='SPLINE'){
    const lo=g.knots?.[g.degree],hi=g.knots?.[g.controlPoints?.length];
    if(Number.isFinite(lo)&&Number.isFinite(hi)){
      if(!(e.attributes?.flags&1)){add('END',evaluateSpline(g,lo),0);add('END',evaluateSpline(g,hi),1);}
      add('MID',evaluateSpline(g,(lo+hi)/2),0);
    }
  }else if(isMeshEntity(e)){
    const t=meshTopology(e);t.vertices.forEach((p,i)=>add('VERTEX',p,i));
    const edges=new Set();for(const face of t.faces)for(let i=0;i<face.length;i++){
      const a=face[i],b=face[(i+1)%face.length],id=[a,b].sort((x,y)=>x-y).join(':');
      if(!edges.has(id)){edges.add(id);edge(t.vertices[a],t.vertices[b],id);}
    }
  }else if(e.type==='3DFACE'){
    const points=g.corners||g.vertices||[];points.forEach((p,i)=>add('VERTEX',p,i));
    points.forEach((p,i)=>edge(p,points[(i+1)%points.length],i));
  }else if(['LWPOLYLINE','POLYLINE'].includes(e.type)){
    const spatial=Boolean(e.attributes?.flags&8)||g.is3D,vs=g.vertices||[],m=spatial?null:ocsAffine(g.extrusion);
    const local=p=>({x:p.x,y:p.y,z:spatial?p.z??0:g.elevation??p.z??0});
    const world=p=>m?affinePoint(local(p),m):local(p);
    vs.forEach((p,i)=>add('VERTEX',world(p),i));
    if(vs.length&&!g.closed){add('END',world(vs[0]),0);add('END',world(vs.at(-1)),1);}
    for(let i=0;i<(g.closed?vs.length:vs.length-1);i++){
      const a=vs[i],b=vs[(i+1)%vs.length];
      if(m&&a.bulge){
        const arc=bulgeArc(local(a),local(b),a.bulge);
        if(arc){const at=t=>affinePoint({x:arc.center.x+arc.radius*Math.cos(t),y:arc.center.y+arc.radius*Math.sin(t),z:local(a).z},m);
          add('CEN',affinePoint({...arc.center,z:local(a).z},m),i);
          add('MID',at(arc.startAngle+arc.sweep/2),i);continue;}
      }
      edge(world(a),world(b),i);
    }
  }
  return rows;
}

export function eligibleSpatialSnapEntity(e,document){
  if(!e?.id||e.state?.deleted)return false;
  if(document?.isEntitySelectable&&!document.isEntitySelectable(e.id,{editableOnly:true}))return false;
  const l=document?.getLayer?.(e.layerId);
  return !(l?.off||l?.frozen||l?.locked||e.attributes?.invisible||Number(e.style?.colorIndex)<0||e.source?.rawTags?.some(t=>t.code===60&&Number(t.value)===1));
}

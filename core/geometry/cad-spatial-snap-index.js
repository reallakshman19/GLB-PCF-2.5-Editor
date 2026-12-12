import {spatialSnapFeatures,eligibleSpatialSnapEntity,SPATIAL_SNAP_KINDS} from './cad-spatial-snap-features.js';
import {createSpatialCurveIndex} from './cad-spatial-curve-index.js';
const rank=new Map(SPATIAL_SNAP_KINDS.map((k,i)=>[k,i]));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const axes=['x','y','z'];
function lowerBound(rows,x){let l=0,r=rows.length;while(l<r){const m=(l+r)>>1;if(rows[m].point.x<x)l=m+1;else r=m;}return l;}

/** Adapt AA3 deterministic snap: source-ID tie break, exact constraints, acquire/release hysteresis.
 * The native source revision owns this index. Three sorted axes bound corridor work.
 */
export function createSpatialSnapIndex(document){
  const rows=[],warnings=[],entities=[];
  for(const e of document.entities||[]){
    if(!eligibleSpatialSnapEntity(e,document))continue;
    entities.push(e);try{for(const row of spatialSnapFeatures(e))rows.push(row);}catch(error){warnings.push({entityId:e.id,message:error.message});}
  }
  const placed=createSpatialCurveIndex(entities.filter(e=>e.type==='INSERT'),document,{includeCurves:false});for(const row of placed.features)rows.push(row);warnings.push(...placed.warnings);
  let curves=null;const curveIndex=()=>{if(!curves){curves=createSpatialCurveIndex(entities,document,{includeFeatures:false});warnings.push(...curves.warnings);}return curves;};
  const ordered=Object.fromEntries(axes.map(k=>[k,[...rows].sort((a,b)=>a.point[k]-b.point[k]||a.id.localeCompare(b.id))]));
  const byId=new Map(rows.map(r=>[r.id,r]));
  function range(k,lo,hi){
    const list=ordered[k];let a=0,b=list.length;
    while(a<b){const m=(a+b)>>1;if(list[m].point[k]<lo)a=m+1;else b=m;}
    const start=a;b=list.length;
    while(a<b){const m=(a+b)>>1;if(list[m].point[k]<=hi)a=m+1;else b=m;}
    return {list,start,end:a};
  }
  function resolve({point,anchor,lock,acquire,release,activeId=null,exclude=[],kinds=SPATIAL_SNAP_KINDS.filter(k=>!['INT','CENTERLINE','NEAR'].includes(k)),project=null,maxPx=null}){
    if(![point?.x,point?.y,point?.z,anchor?.x,anchor?.y,anchor?.z,acquire,release].every(Number.isFinite)||acquire<=0||release<acquire||!['XYZ','X','Y','Z','XY','XZ','YZ'].includes(lock))return {candidate:null,visited:0};
    const excluded=new Set(exclude),enabled=new Set(kinds);
    const ranges=axes.map(k=>range(k,point[k]-release,point[k]+release)).sort((a,b)=>(a.end-a.start)-(b.end-b.start));
    const {list,start,end}=ranges[0],eligible=[];
    const screen=project?.(point);
    const eps=Math.max(1e-7,Number.EPSILON*16*Math.max(1,...axes.map(k=>Math.abs(anchor[k]))));
    const dynamic=kinds.some(k=>['INT','CENTERLINE','NEAR'].includes(k))?curveIndex().resolve({point,release,kinds,exclude}):{rows:[],visited:0};
    for(const c of [...list.slice(start,end),...dynamic.rows]){if(excluded.has(c.entityId)||!enabled.has(c.kind))continue;
      if(axes.some(k=>!lock.includes(k.toUpperCase())&&Math.abs(c.point[k]-anchor[k])>eps))continue;
      const d=distance(c.point,point),limit=c.id===activeId?release:acquire;if(d>limit)continue;
      const target=project?.(c.point);let px=0;
      if(project){if(!target||!screen)continue;px=Math.hypot(target.x-screen.x,target.y-screen.y);if(maxPx!=null&&px>maxPx*(limit/acquire))continue;}
      eligible.push({...c,distance:d,screenDistance:px});
    }
    eligible.sort((a,b)=>(a.id===activeId?-1:0)-(b.id===activeId?-1:0)||(rank.get(a.kind)-rank.get(b.kind))||a.screenDistance-b.screenDistance||a.distance-b.distance||a.id.localeCompare(b.id));
    return {candidate:eligible[0]||null,candidates:eligible,visited:end-start+dynamic.visited,count:eligible.length};
  }
  return {resolve,featureCount:rows.length,get curveCount(){return curveIndex().curveCount;},warnings,document,revision:document.revision,get:id=>byId.get(id)};
}

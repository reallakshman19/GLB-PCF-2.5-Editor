import {SpatialIndex2D} from '../../../core/spatial/spatial-index-2d.js';
import {computePointsBounds,boundsContains} from './entity-bounds.js';
import {sourcePaths,pathBoundsPoints,pathVisible,pathDistance,pathCrosses} from './native-selection-geometry.js';
const box=b=>({minX:b.minX??b.min.x,minY:b.minY??b.min.y,maxX:b.maxX??b.max.x,maxY:b.maxY??b.max.y});
const boxArea=item=>Math.max(0,(item.maxX-item.minX)*(item.maxY-item.minY));
const boxSpan=item=>Math.max(0,(item.maxX-item.minX)+(item.maxY-item.minY));
function primitivePaths(p) {
  if(p.unbounded)return [{kind:'unbounded',...p.unbounded,visible:p.style?.visible!==false}];
  const type=p.type?.toUpperCase();
  if(type==='CIRCLE' || type==='ARC' || (type==='ELLIPSE' && p.axisX))return [{kind:'conic',center:p.center,u:p.axisX || {x:p.radius,y:0,z:0},v:p.axisY || {x:0,y:p.radius,z:0},
    start:type==='CIRCLE'?0:(p.startAngle??0)*Math.PI/180,sweep:type==='CIRCLE'?2*Math.PI:(((p.endAngle-p.startAngle)*Math.PI/180)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)||2*Math.PI,visible:p.style?.visible!==false}];
  if(p.bounds?.corners)return [{kind:'polygon',points:p.bounds.corners,visible:p.style?.visible!==false,approximate:true}];
  if(p.points?.length)return [{kind:'polyline',points:p.points,visible:p.style?.visible!==false,approximate:p.approximate}];
  if(p.position)return [{kind:'line',a:p.position,b:p.position,visible:p.style?.visible!==false}];
  return [];
}
/** Native source broad phase plus source-geometry refinement. Render input is a compatibility path. */
function projectPt2D(pt, projectPoint) {
  const res = projectPoint(pt?.x ?? 0, pt?.y ?? 0, pt?.z ?? 0);
  if (!res || !Number.isFinite(res.x) || !Number.isFinite(res.y)) return null;
  return { x: res.x, y: res.y };
}
function projectPath2D(p, projectPoint) {
  if (p.kind === 'unbounded') {
    const o = projectPt2D(p.origin, projectPoint);
    const tip = projectPt2D({ x: p.origin.x + (p.direction?.x || 0), y: p.origin.y + (p.direction?.y || 0), z: (p.origin.z || 0) + (p.direction?.z || 0) }, projectPoint);
    if (!o) return null;
    if (!tip || Math.hypot(tip.x - o.x, tip.y - o.y) < 1e-9) return { kind: 'line', a: o, b: o, unbounded: true };
    return { kind: 'unbounded', origin: o, direction: { x: tip.x - o.x, y: tip.y - o.y }, ray: p.ray };
  }
  if (p.kind === 'line') {
    const a = projectPt2D(p.a, projectPoint), b = projectPt2D(p.b, projectPoint);
    return a && b ? { kind: 'line', a, b } : null;
  }
  if (p.kind === 'conic') {
    const segs = Math.max(12, Math.min(48, Math.ceil((Math.abs(p.sweep || 0) / (Math.PI * 2)) * 36)));
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const ang = p.start + (p.sweep * i) / segs;
      const c = Math.cos(ang), s = Math.sin(ang);
      const q = projectPt2D({ x: p.center.x + p.u.x * c + p.v.x * s, y: p.center.y + p.u.y * c + p.v.y * s, z: (p.center.z || 0) + (p.u.z || 0) * c + (p.v.z || 0) * s }, projectPoint);
      if (q) pts.push(q);
    }
    const closed = Math.abs(Math.abs(p.sweep || 0) - Math.PI * 2) < 1e-4;
    return pts.length >= 2 ? { kind: closed ? 'polygon' : 'polyline', points: pts } : null;
  }
  const raw = p.points || [];
  const pts = raw.map((q) => projectPt2D(q, projectPoint)).filter(Boolean);
  if (!pts.length) return null;
  return { kind: p.kind === 'polygon' && pts.length >= 3 ? 'polygon' : 'polyline', points: pts };
}
function sortProjectedRows(rows, preferSmallest, tieTol) {
  return rows.sort((a, b) => (
    (preferSmallest && Math.abs(a.distance - b.distance) <= tieTol)
      ? (Math.abs(a.area - b.area) > 1e-7 ? a.area - b.area : (Math.abs(a.span - b.span) > 1e-7 ? a.span - b.span : 0))
      : (a.distance - b.distance)
  ) || a.item.id.localeCompare(b.item.id));
}
export class DxfSpatialIndex {
  constructor(spatialIndex) {
    this.tree=spatialIndex || new SpatialIndex2D();this.entityBoundsMap=new Map();this.entityMetaMap=new Map();this.itemMap=new Map();this.unboundedItems=new Map();this.renderWindowTrees=null;this.diagnostics=[];
  }
  clear() {this.tree.clear();this.entityBoundsMap.clear();this.entityMetaMap.clear();this.itemMap.clear();this.unboundedItems.clear();this.diagnostics=[];this.document=null;this.renderWindowTrees=null;}
  get size() {return this.entityBoundsMap.size;}
  loadFromDocument(doc,options={}) {
    this.clear();this.document=doc;this.options={...options};if(!doc)return;
    const items=[];
    for(const entity of doc.entities) {
      this.entityMetaMap.set(entity.id,{layer:entity.layerId,type:entity.type,handle:entity.handle});
      try {
        const paths=sourcePaths(entity,doc),bounds=computePointsBounds(paths.flatMap(pathBoundsPoints));
        if(!bounds.valid){this.diagnostics.push({entityId:entity.id,code:'UNSUPPORTED_SELECTION_GEOMETRY'});continue;}
        const item={id:entity.id,...box(bounds),bounds,paths,entity,layer:entity.layerId,type:entity.type};
        this.itemMap.set(item.id,item);this.entityBoundsMap.set(item.id,bounds);if(paths.some(p=>p.kind==='unbounded'))this.unboundedItems.set(item.id,item);else items.push(item);
        if(paths.some(p=>p.approximate))this.diagnostics.push({entityId:entity.id,code:'APPROXIMATE_SELECTION_GEOMETRY'});
      }catch(error){this.diagnostics.push({entityId:entity.id,code:'INVALID_SELECTION_GEOMETRY',message:error.message});}
    }
    this.tree.load(items);
  }
  loadFromRenderModel(renderModel,options={}) {
    this.clear();this.options={...options};const groups=new Map();
    for(const p of renderModel?.primitives || []) {
      if(!groups.has(p.sourceEntityId))groups.set(p.sourceEntityId,[]);groups.get(p.sourceEntityId).push(p);
    }
    const items=[];
    for(const [id,primitives] of groups) {
      const paths=primitives.flatMap(primitivePaths),bounds=computePointsBounds(paths.flatMap(pathBoundsPoints));if(!bounds.valid)continue;
      const item={id,...box(bounds),bounds,paths,primitives,layer:primitives[0].layer,type:primitives[0].type};
      this.itemMap.set(id,item);this.entityBoundsMap.set(id,bounds);this.entityMetaMap.set(id,{layer:item.layer,type:item.type,handle:null});if(paths.some(p=>p.kind==='unbounded'))this.unboundedItems.set(id,item);else items.push(item);
    }
    this.tree.load(items);
    // Native document visibility remains live; only the render-snapshot
    // compatibility path uses these immutable eligible extent indexes.
    const visible=[],all=[];
    let shared=true;
    for(const item of this.itemMap.values()){
      const paths=item.paths,active=paths.filter(p=>p.visible!==false);
      // Legacy render paths expose mutable visibility. Invalidate rather than
      // returning stale cached extent results after a caller edits it.
      for(const path of paths){let visible=path.visible;Object.defineProperty(path,'visible',{enumerable:true,configurable:true,get:()=>visible,set:value=>{if(value!==visible){visible=value;this.renderWindowTrees=null;}}});}
      if(paths.length!==active.length){shared=false;item.selectionPathBounds=new WeakMap();for(const p of paths)item.selectionPathBounds.set(p,computePointsBounds(pathBoundsPoints(p)));}
      for(const [set,target] of [[active,visible],[paths,all]]){
        if(!set.length||set.some(p=>p.kind==='unbounded'))continue;
        const bounds=set.length===paths.length?item.bounds:computePointsBounds(set.flatMap(pathBoundsPoints));
        if(bounds.valid)target.push({id:item.id,...box(bounds)});
      }
    }
    // The original broad phase already contains exactly the all-visible
    // finite extents. Build a second tree only for genuinely mixed visibility.
    const normal=shared&&this.tree instanceof SpatialIndex2D?this.tree:new SpatialIndex2D();if(normal!==this.tree)normal.load(visible);
    const hidden=this.tree instanceof SpatialIndex2D?this.tree:shared?normal:new SpatialIndex2D();if(hidden!==this.tree&&hidden!==normal)hidden.load(all);
    this.renderWindowTrees={normal,hidden};
  }
  remove(id) {
    this.renderWindowTrees=null;
    this.tree.remove(item=>item.id===id);this.itemMap.delete(id);this.unboundedItems.delete(id);this.entityBoundsMap.delete(id);this.entityMetaMap.delete(id);
    this.diagnostics=this.diagnostics.filter(d=>d.entityId!==id);
  }
  insertFromEntity(entity,document=this.document) {
    this.remove(entity.id);this.document=document;
    this.entityMetaMap.set(entity.id,{layer:entity.layerId,type:entity.type,handle:entity.handle});
    const paths=sourcePaths(entity,document),bounds=computePointsBounds(paths.flatMap(pathBoundsPoints));
    if(!bounds.valid){this.diagnostics.push({entityId:entity.id,code:'UNSUPPORTED_SELECTION_GEOMETRY'});return;}
    const item={id:entity.id,...box(bounds),bounds,paths,entity,layer:entity.layerId,type:entity.type};
    this.itemMap.set(item.id,item);this.entityBoundsMap.set(item.id,bounds);if(paths.some(p=>p.kind==='unbounded'))this.unboundedItems.set(item.id,item);else this.tree.insert(item);
    if(paths.some(p=>p.approximate))this.diagnostics.push({entityId:entity.id,code:'APPROXIMATE_SELECTION_GEOMETRY'});
  }
  eligiblePaths(item,options={}) {
    const policy={...this.options,...options};return (item.paths || []).filter(p=>(policy.includeHidden || p.visible!==false) && (!p.meta || pathVisible(p,this.document,policy)));
  }
  searchPoint(x,y,tolerance=5,options={}) {
    if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(tolerance)||tolerance<0)throw new Error('Invalid point query');
    const tieTol=Math.max(tolerance*0.02,1e-6),policy={...this.options,...options},point={x,y},rows=[];
    const q={minX:x-tolerance,minY:y-tolerance,maxX:x+tolerance,maxY:y+tolerance};
    const visit=item=>{
      let distance=Infinity;
      for(const p of item.paths||[])if((policy.includeHidden||p.visible!==false)&&(!p.meta||pathVisible(p,this.document,policy)))distance=Math.min(distance,pathDistance(point,p));
      if(distance<=tolerance+1e-10)rows.push({item,distance,area:options.preferSmallest?boxArea(item):0,span:options.preferSmallest?boxSpan(item):0});
    };
    const candidates=this.tree instanceof SpatialIndex2D?this.tree.search(q):this.tree.searchPoint(x,y,tolerance);
    for(const item of candidates)visit(item);for(const item of this.unboundedItems.values())visit(item);
    return rows.sort((a,b)=>((options.preferSmallest&&Math.abs(a.distance-b.distance)<=tieTol)?((Math.abs(a.area-b.area)>1e-6?(a.area-b.area):(Math.abs(a.span-b.span)>1e-6?(a.span-b.span):0))):(a.distance-b.distance))||a.item.id.localeCompare(b.item.id)).map(row=>row.item.id);
  }
  searchProjectedPoint(ndcPt, projectPoint, ndcTol = 0.04, options = {}) {
    if (!ndcPt || !Number.isFinite(ndcPt.x) || !Number.isFinite(ndcPt.y) || !Number.isFinite(ndcTol) || ndcTol < 0) {
      throw new Error('Invalid projected point query');
    }
    const tieTol = Math.max(ndcTol * 0.02, 1e-6);
    const rows = [];
    for (const item of this.itemMap.values()) {
      const paths = this.eligiblePaths(item, options);
      if (!paths.length) continue;
      let minDist = Infinity, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const path of paths) {
        const p2d = projectPath2D(path, projectPoint);
        if (!p2d) continue;
        minDist = Math.min(minDist, pathDistance(ndcPt, p2d));
        for (const pt of pathBoundsPoints(p2d)) {
          minX = Math.min(minX, pt.x); minY = Math.min(minY, pt.y);
          maxX = Math.max(maxX, pt.x); maxY = Math.max(maxY, pt.y);
        }
      }
      if (minDist <= ndcTol + 1e-9 && Number.isFinite(minX)) {
        const area = Math.max(0, (maxX - minX) * (maxY - minY));
        const span = Math.max(0, (maxX - minX) + (maxY - minY));
        rows.push({ item, distance: minDist, area, span });
      }
    }
    return sortProjectedRows(rows, options.preferSmallest, tieTol).map((row) => row.item.id);
  }
  searchProjectedBox(ndcRect,projectPoint,windowMode=true,options={}) {
    const q=box(ndcRect);
    const out=[];
    for(const item of [...this.itemMap.values()]) {
      const paths=this.eligiblePaths(item,options);
      if(!paths.length||(windowMode&&paths.some(p=>p.kind==='unbounded')))continue;
      const p2ds = paths.map((p) => projectPath2D(p, projectPoint)).filter(Boolean);
      if (!p2ds.length) continue;
      if (windowMode) {
        let allIn = true, anyPt = false;
        for (const p2d of p2ds) {
          const pts = p2d.kind === 'line' ? [p2d.a, p2d.b] : (p2d.points || []);
          for (const pt of pts) {
            anyPt = true;
            if (pt.x < q.minX - 1e-10 || pt.x > q.maxX + 1e-10 || pt.y < q.minY - 1e-10 || pt.y > q.maxY + 1e-10) {
              allIn = false;
              break;
            }
          }
          if (!allIn) break;
        }
        if (anyPt && allIn) out.push(item.id);
      } else if (p2ds.some((p2d) => pathCrosses(p2d, q))) {
        out.push(item.id);
      }
    }
    return out;
  }
  searchWindow(window,options={}) {
    const q=box(window),policy={...this.options,...options},out=[];
    if(this.renderWindowTrees){const tree=policy.includeHidden?this.renderWindowTrees.hidden:this.renderWindowTrees.normal;return tree.searchWindow(q).map(item=>item.id);}
    const visible=p=>(policy.includeHidden||p.visible!==false)&&(!p.meta||pathVisible(p,this.document,policy));
    const visit=item=>{
      let eligible=0;
      for(const path of item.paths||[]){if(!visible(path))continue;if(path.kind==='unbounded')return;eligible++;}
      if(!eligible)return;
      if(eligible===item.paths.length){if(boundsContains(q,item.bounds))out.push(item.id);return;}
      const canonical=this.itemMap.get(item.id)||item;
      let byPath=canonical.selectionPathBounds;if(!byPath)canonical.selectionPathBounds=byPath=new WeakMap();
      let any=false;
      for(const path of item.paths){
        if(!visible(path))continue;
        let bounds=byPath.get(path);if(!bounds){bounds=computePointsBounds(pathBoundsPoints(path));byPath.set(path,bounds);}
        if(!bounds.valid)continue;any=true;if(!boundsContains(q,bounds))return;
      }
      if(any)out.push(item.id);
    };
    for(const item of this.tree.search(q))visit(item);for(const item of this.unboundedItems.values())visit(item);
    return out;
  }
  searchCrossing(crossing,options={}) {
    const q=box(crossing);return [...this.tree.search(q),...this.unboundedItems.values()].filter(item=>this.eligiblePaths(item,options).some(p=>pathCrosses(p,q))).map(item=>item.id);
  }
  search(query) {return [...this.tree.search(box(query)),...this.unboundedItems.values()];} // Broad-phase candidate port; callers must refine.
  getEntityBounds(id) {return this.entityBoundsMap.get(String(id)) || null;}
  getEntityMeta(id) {return this.entityMetaMap.get(String(id)) || null;}
}

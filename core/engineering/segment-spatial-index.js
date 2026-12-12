/**
 * Derived index, never an engineering mutation authority. Coordinates in mm.
 * A bounded XY grid indexes projected envelopes; long segments use an overflow
 * set rather than allocating a cell for every metre of a plant.
 */
export function projectPointOnSegment3D(point,a,b){
  if(!point||!a||!b||![point.x,point.y,point.z,a.x,a.y,a.z,b.x,b.y,b.z].every(Number.isFinite))return null;
  const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,len2=dx*dx+dy*dy+dz*dz;
  if(!len2||!Number.isFinite(len2))return null;
  const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy+(point.z-a.z)*dz)/len2));
  return {point:{x:a.x+t*dx,y:a.y+t*dy,z:a.z+t*dz},station:t*Math.sqrt(len2),length:Math.sqrt(len2)};
}
export class SegmentSpatialIndex {
  constructor({cellSize=2000,maxCells=256}={}) {
    this.cellSize=cellSize; this.maxCells=maxCells;
    this.routes=new Map(); this.cells=new Map(); this.records=new Map(); this.overflow=new Set();
  }
  key(routeId,segmentId){return JSON.stringify([routeId,segmentId]);}
  cell(v){return Math.floor(v/this.cellSize);}
  keys(minX,minY,maxX,maxY){
    const x0=this.cell(minX),x1=this.cell(maxX),y0=this.cell(minY),y1=this.cell(maxY);
    if(![x0,x1,y0,y1].every(Number.isSafeInteger)||(x1-x0+1)*(y1-y0+1)>this.maxCells)return null;
    const out=[];
    for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)out.push(x+','+y);
    return out;
  }
  removeSegment(routeId,segmentId){
    const key=this.key(routeId,segmentId),r=this.records.get(key);
    if(!r)return;
    if(r.cells)for(const c of r.cells){const bucket=this.cells.get(c);bucket.delete(key);if(!bucket.size)this.cells.delete(c);}
    else this.overflow.delete(key);
    this.records.delete(key);
    const members=this.routes.get(routeId);members?.delete(key);if(members&&!members.size)this.routes.delete(routeId);
  }
  removeRoute(id){
    for(const key of this.routes.get(id)||[]){
      const r=this.records.get(key);if(r)this.removeSegment(id,r.segmentId);
    }
  }
  upsertSegment({routeId,segmentId,a,b}){
    this.removeSegment(routeId,segmentId);
    if(!a||!b||![a.x,a.y,a.z,b.x,b.y,b.z].every(Number.isFinite))return;
    const length=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);
    if(!length||!Number.isFinite(length))return;
    const key=this.key(routeId,segmentId),cells=this.keys(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.max(a.x,b.x),Math.max(a.y,b.y));
    this.records.set(key,{routeId,segmentId,a,b,length,cells});
    if(!this.routes.has(routeId))this.routes.set(routeId,new Set());
    this.routes.get(routeId).add(key);
    if(cells)for(const c of cells){if(!this.cells.has(c))this.cells.set(c,new Set());this.cells.get(c).add(key);}
    else this.overflow.add(key);
  }
  replaceRoute(route){
    this.removeRoute(route.id);
    const nodes=new Map((route.nodes||[]).map(n=>[n.id,n]));
    for(const s of route.segments||[])this.upsertSegment({routeId:route.id,segmentId:s.id,a:nodes.get(s.from),b:nodes.get(s.to)});
  }
  // Broad-phase rectangle query for complete segment envelopes. No arbitrary
  // nearest-hit cap; long records remain represented by the overflow set.
  envelopeCandidates(a,b,padding){
    if(!a||!b||![a.x,a.y,a.z,b.x,b.y,b.z,padding].every(Number.isFinite)||padding<0)throw Error('Invalid segment envelope');
    const loX=Math.min(a.x,b.x)-padding,hiX=Math.max(a.x,b.x)+padding,loY=Math.min(a.y,b.y)-padding,hiY=Math.max(a.y,b.y)+padding,loZ=Math.min(a.z,b.z)-padding,hiZ=Math.max(a.z,b.z)+padding;
    const cells=this.keys(loX,loY,hiX,hiY),keys=cells?new Set(this.overflow):this.records.keys();
    if(cells)for(const c of cells)for(const k of this.cells.get(c)||[])keys.add(k);
    const rows=[];
    for(const key of keys){const row=this.records.get(key);if(!row)continue;const {a:x,b:y}=row;if(Math.min(x.x,y.x)>hiX||Math.max(x.x,y.x)<loX||Math.min(x.y,y.y)>hiY||Math.max(x.y,y.y)<loY||Math.min(x.z,y.z)>hiZ||Math.max(x.z,y.z)<loZ)continue;rows.push(row);}
    return rows;
  }
  query(point,{tolerance=25,mode='plan',routeId=null,segmentId=null,limit=16}={}){
    if(!point||![point.x,point.y].every(Number.isFinite)||!Number.isFinite(tolerance)||tolerance<0)throw Error('Invalid spatial query');
    const hasZ=Number.isFinite(point.z);
    if(mode==='3d'&&!hasZ)throw Error('3D query requires elevation');
    let candidates;
    if(routeId!=null&&segmentId!=null)candidates=[this.key(routeId,segmentId)];
    else if(routeId!=null)candidates=this.routes.get(routeId)||[];
    else{
      const cells=this.keys(point.x-tolerance,point.y-tolerance,point.x+tolerance,point.y+tolerance);
      candidates=cells?new Set(this.overflow):this.records.keys();
      if(cells)for(const c of cells)for(const k of this.cells.get(c)||[])candidates.add(k);
    }
    const hits=[];
    for(const key of candidates){
      const r=this.records.get(key);if(!r)continue;
      const {a,b,length}=r,dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
      const xy=dx*dx+dy*dy,vertical=xy<1e-12;
      const clamp=t=>Math.max(0,Math.min(1,t));
      const t=mode==='3d'?(projectPointOnSegment3D(point,a,b)?.station/length):
        vertical?(hasZ&&dz?clamp((point.z-a.z)/dz):0.5):clamp(((point.x-a.x)*dx+(point.y-a.y)*dy)/xy);
      if(!Number.isFinite(t))continue;
      const p={x:a.x+t*dx,y:a.y+t*dy,z:a.z+t*dz};
      const distance=mode==='3d'?Math.hypot(point.x-p.x,point.y-p.y,point.z-p.z):Math.hypot(point.x-p.x,point.y-p.y);
      if(distance>tolerance)continue;
      hits.push({routeId:r.routeId,segmentId:r.segmentId,point:p,station:t*length,length,distance,
        elevationMin:Math.min(a.z,b.z),elevationMax:Math.max(a.z,b.z),vertical,
        elevationAmbiguous:mode==='plan'&&vertical&&!hasZ,
        tangent:{x:dx/length,y:dy/length,z:dz/length}});
    }
    hits.sort((a,b)=>a.distance-b.distance||(hasZ?Math.abs(a.point.z-point.z)-Math.abs(b.point.z-point.z):0)||a.routeId.localeCompare(b.routeId)||a.segmentId.localeCompare(b.segmentId));
    return {hits:hits.slice(0,Math.max(1,Math.min(100,limit))),total:hits.length};
  }
}

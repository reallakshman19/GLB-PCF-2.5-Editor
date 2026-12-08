import {routeAppendChange} from '../../core/engineering/route-append-change.js';
import {localRouteChange,routeDependencies,routeNode} from '../../core/engineering/route-dependencies.js';
const point=n=>n&&[n.x,n.y,n.z].every(Number.isFinite)?{x:n.x,y:n.y,z:n.z}:null;
const eq=(a,b)=>a.x===b.x&&a.y===b.y&&a.z===b.z;
export function routeSegmentRecords(route){
  const nodes=new Map((route.nodes||[]).map(n=>[n.id,n])),out=new Map();
  for(const s of route.segments||[]){
    const a=point(nodes.get(s.from)),b=point(nodes.get(s.to));
    if(a&&b&&!eq(a,b))out.set(s.id,{routeId:route.id,segmentId:s.id,a,b});
  }
  return out;
}
export function diffSpatialSegments(previous,next){
  const upserts=[],removedSegments=[];
  for(const [id,r] of next){
    const old=previous.get(id);
    if(!old||!eq(old.a,r.a)||!eq(old.b,r.b))upserts.push(r);
  }
  for(const [id,r] of previous)if(!next.has(id))removedSegments.push({routeId:r.routeId,segmentId:r.segmentId});
  return {upserts,removedSegments};
}

export function updateLocalSpatialSegments(previousRoute,route,published){
 const change=localRouteChange(previousRoute,route)||routeAppendChange(previousRoute,route);if(!change)return null;
 const index=routeDependencies(route),upserts=[],removedSegments=[];
 for(const id of change.segments){
  const s=route.segments[index.segments.get(id)],a=point(routeNode(route,s.from,index)),b=point(routeNode(route,s.to,index)),old=published.get(id);
  if(!a||!b||eq(a,b)){if(old){published.delete(id);removedSegments.push({routeId:route.id,segmentId:id});}continue;}
  if(!old||!eq(old.a,a)||!eq(old.b,b)){const record={routeId:route.id,segmentId:id,a,b};published.set(id,record);upserts.push(record);}
 }
 return {upserts,removedSegments};
}

const sharedPoints=new WeakMap();
function sharedPoint(n){
 if(!n||![n.x,n.y,n.z].every(Number.isFinite))return null;
 let p=sharedPoints.get(n);if(!p){p=Object.freeze({x:n.x,y:n.y,z:n.z});sharedPoints.set(n,p);}return p;
}
function spatialSpan(route,s,index){
 if(!s)return null;const a=sharedPoint(routeNode(route,s.from,index)),b=sharedPoint(routeNode(route,s.to,index));
 return a&&b&&!eq(a,b)?{routeId:route.id,segmentId:s.id,a,b}:null;
}
// Retain only the prior route reference. Full changes use its shared topology
// index; local revisions inspect the exact affected segments.
export function diffSpatialRouteRecords(before,after){
 if(before===after)return {upserts:[],removedSegments:[]};
 const upserts=[],removedSegments=[],index=routeDependencies(after),prior=before&&routeDependencies(before),change=before&&(localRouteChange(before,after)||routeAppendChange(before,after));
 const compare=id=>{
  const a=prior&&spatialSpan(before,before.segments[prior.segments.get(id)],prior),b=spatialSpan(after,after.segments[index.segments.get(id)],index);
  if(b&&(!a||!eq(a.a,b.a)||!eq(a.b,b.b)))upserts.push(b);
  else if(a&&!b)removedSegments.push({routeId:after.id,segmentId:id});
 };
 if(change){for(const id of change.segments)compare(id);}
 else{for(const s of after.segments)compare(s.id);if(prior)for(const s of before.segments)if(!index.segments.has(s.id))compare(s.id);}
 return {upserts,removedSegments};
}

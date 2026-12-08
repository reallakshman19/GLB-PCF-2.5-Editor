import {routeAppendChange,appendPredecessor} from '../core/engineering/route-append-change.js';
import {routeMetrics,classifySegmentOrientation} from './route-metrics.js';
import {normalizePoint} from './coordinate-normalizer.js';
import {routeDependencies,localRouteChange,localRoutePredecessor,routeNode,routeSegment} from '../core/engineering/route-dependencies.js';
const cache=new WeakMap(),axes=['x','y','z'];
function extrema(route,axis){
 let min=Infinity,max=-Infinity,minCount=0,maxCount=0;
 for(const n of route.nodes){const v=normalizePoint(n)[axis];if(v<min){min=v;minCount=1;}else if(v===min)minCount++;if(v>max){max=v;maxCount=1;}else if(v===max)maxCount++;}
 return route.nodes.length?{min,max,minCount,maxCount}:{min:0,max:0,minCount:0,maxCount:0};
}
function contribution(route,id,index){
 const s=routeSegment(route,id,index),a=normalizePoint(routeNode(route,s.from,index)),b=normalizePoint(routeNode(route,s.to,index));
 return {orientation:s.orientation||classifySegmentOrientation(a,b),length:Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)};
}
function adjust(out,c,sign){
 const {orientation,length}=c;out.totalLength+=sign*length;
 const k=orientation==='VERTICAL'?'verticalLength':orientation==='HORIZONTAL'?'horizontalLength':orientation==='SPATIAL'?'spatialLength':null;
 if(k)out[k]+=sign*length;
 out.orientations[orientation]=(out.orientations[orientation]||0)+sign;
 if(!out.orientations[orientation])delete out.orientations[orientation];
}
function local(before,route,prior,change){
 const index=routeDependencies(route),out={...prior.value,orientations:{...prior.value.orientations}};
 for(const id of change.segments){adjust(out,contribution(before,id,index),-1);adjust(out,contribution(route,id,index),1);}
 // Correct tiny numerical cancellation at zero; keep engineering precision.
 for(const k of ['totalLength','horizontalLength','verticalLength','spatialLength'])if(Math.abs(out[k])<1e-9)out[k]=0;
 const bounds={min:{},max:{},size:{}},ext={};
 for(const axis of axes){
  let e={...prior.ext[axis]};
  for(const id of change.nodes){const a=normalizePoint(routeNode(before,id,index))[axis],b=normalizePoint(routeNode(route,id,index))[axis];if(a===b)continue;if(a===e.min)e.minCount--;if(a===e.max)e.maxCount--;}
  for(const id of change.nodes){const a=normalizePoint(routeNode(before,id,index))[axis],b=normalizePoint(routeNode(route,id,index))[axis];if(a===b)continue;if(b<e.min){e.min=b;e.minCount=1;}else if(b===e.min)e.minCount++;if(b>e.max){e.max=b;e.maxCount=1;}else if(b===e.max)e.maxCount++;}
  if(e.minCount<=0||e.maxCount<=0)e=extrema(route,axis);
  ext[axis]=e;bounds.min[axis]=e.min;bounds.max[axis]=e.max;bounds.size[axis]=e.max-e.min;
 }
 out.bounds=bounds;return {value:out,ext};
}
function appended(route,prior,change){
 const index=routeDependencies(route),out={...prior.value,nodeCount:route.nodes.length,segmentCount:route.segments.length,orientations:{...prior.value.orientations}},ext={},bounds={min:{},max:{},size:{}};
 for(const id of change.segments)adjust(out,contribution(route,id,index),1);
 for(const axis of axes){let e={...prior.ext[axis]};for(const id of change.nodes){const b=normalizePoint(routeNode(route,id,index))[axis];if(!e.minCount||b<e.min){e.min=b;e.minCount=1;}else if(b===e.min)e.minCount++;if(!e.maxCount||b>e.max){e.max=b;e.maxCount=1;}else if(b===e.max)e.maxCount++;}ext[axis]=e;bounds.min[axis]=e.min;bounds.max[axis]=e.max;bounds.size[axis]=e.max-e.min;}
 out.bounds=bounds;return {value:out,ext};
}
export function cachedRouteMetrics(route){
 let record=cache.get(route);if(record)return record.value;
 const before=localRoutePredecessor(route)||appendPredecessor(route),prior=before&&cache.get(before),change=before&&localRouteChange(before,route),append=prior&&routeAppendChange(before,route);
 if(prior&&change)record=local(before,route,prior,change);
 else if(append)record=appended(route,prior,append);
 else record={value:routeMetrics(route),ext:Object.fromEntries(axes.map(axis=>[axis,extrema(route,axis)]))};
 cache.set(route,record);return record.value;
}

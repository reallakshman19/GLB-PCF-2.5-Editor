import {projectImmutableRoute} from './immutable-route-projection.js';
import {routeModelToComponents} from './route-engine-utils.js';
import {cachedRouteMetrics} from './incremental-route-metrics.js';
import {boundsFromPoints} from './coordinate-normalizer.js';

// Route handlers copy modified routes; unchanged route objects are immutable for
// this cache. Never cache externally supplied mutable route arrays.
export function createRouteProjectionCache(){
  let lastRoutes,lastInline,lastGuides,derived,legacy;
  const empty=[];
  function get(routes,inline=empty,guides=empty){
    if(routes===lastRoutes&&inline===lastInline&&guides===lastGuides&&derived)return derived;
    if(inline!==lastInline||guides!==lastGuides||!legacy)legacy=routeModelToComponents([],inline,guides);
    const groups=routes.map(projectImmutableRoute);
    // Concatenate in bounded groups, avoiding per-component JS push and
    // avoiding function argument limits for very large route counts.
    // Allocate once: repeated concat of growing prefixes is quadratic for
    // many short routes. Retain immutable per-route component references.
    const total=groups.reduce((n,g)=>n+g.length,legacy.length),out=new Array(total);let i=0;
    for(const group of groups)for(const comp of group)out[i++]=comp;
    for(const comp of legacy)out[i++]=comp;
    lastRoutes=routes;lastInline=inline;lastGuides=guides;derived=out;
    return out;
  }
  return {get};
}

export function createRouteMetricsCache(){
  let lastRoutes,summary;
  return function get(routes){
    if(routes===lastRoutes&&summary)return summary;
    const perRoute=routes.map(cachedRouteMetrics);
    const totals={routeCount:perRoute.length,totalLength:0,verticalLength:0,horizontalLength:0,spatialLength:0,perRoute};
    const boundsPoints=[];
    for(const m of perRoute){
      for(const k of ['totalLength','verticalLength','horizontalLength','spatialLength'])totals[k]+=m[k];
      if(m.nodeCount)boundsPoints.push(m.bounds.min,m.bounds.max);
    }
    lastRoutes=routes;summary={routes:totals,bounds:boundsFromPoints(boundsPoints)};
    return summary;
  };
}

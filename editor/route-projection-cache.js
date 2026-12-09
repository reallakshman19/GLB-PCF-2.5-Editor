import {iterateImmutableRoute,immutableRouteComponentCount} from './immutable-route-projection.js';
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
    // Consume persistent leaf records directly rather than retaining one
    // flattened array per route in addition to the compatibility result.
    const total=routes.reduce((n,route)=>n+immutableRouteComponentCount(route),legacy.length),out=new Array(total);let i=0;
    for(const route of routes)for(const comp of iterateImmutableRoute(route))out[i++]=comp;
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

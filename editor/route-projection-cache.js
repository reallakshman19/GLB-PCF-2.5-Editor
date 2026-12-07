import {routeModelToComponents} from './route-engine-utils.js';
import {routeMetrics} from './route-metrics.js';
import {boundsFromPoints} from './coordinate-normalizer.js';

// Route handlers copy modified routes; unchanged route objects are immutable for
// this cache. Never cache externally supplied mutable route arrays.
export function createRouteProjectionCache(){
  const byRoute=new WeakMap();
  let lastRoutes,lastInline,lastGuides,derived;
  const empty=[];
  function get(routes,inline=empty,guides=empty){
    if(routes===lastRoutes&&inline===lastInline&&guides===lastGuides&&derived)return derived;
    const out=[];
    for(const route of routes){
      let values=byRoute.get(route);
      if(!values){values=routeModelToComponents([route],[],[]);byRoute.set(route,values);}
      for(const v of values)out.push(v);
    }
    for(const v of routeModelToComponents([],inline,guides))out.push(v);
    lastRoutes=routes;lastInline=inline;lastGuides=guides;derived=out;
    return out;
  }
  return {get};
}

export function createRouteMetricsCache(){
  const byRoute=new WeakMap();
  let lastRoutes,summary;
  return function get(routes){
    if(routes===lastRoutes&&summary)return summary;
    const perRoute=routes.map(route=>{
      let metrics=byRoute.get(route);
      if(!metrics){metrics=routeMetrics(route);byRoute.set(route,metrics);}
      return metrics;
    });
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

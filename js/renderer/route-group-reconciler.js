import {projectImmutableRoute,localProjectionDiff} from '../../editor/immutable-route-projection.js';
import {routeModelToComponents} from '../../editor/route-engine-utils.js';
import {stableComponentFingerprint} from './route-render-reconciler.js';
// One group per immutable route, plus legacy inline components/guides. Only
// changed groups are projected/fingerprinted; no whole-scene fingerprint map.
export class RouteGroupReconciler{
  constructor(){this.groups=new Map();this.sources=null;}
  reset(model){this.groups.clear();this.sources=null;this.diff(model);}
  diff(model={}){
    const next=new Map(),added=[],updated=[],removedIds=[];
    const sources=[model.routes,model.components,model.guides];
    if(this.sources&&sources.every((source,i)=>source===this.sources[i]))return {added,updated,removedIds,changed:false};
    const reconcile=(key,source,project)=>{
      const old=this.groups.get(key);
      if(old&&old.source===source){next.set(key,old);return;}
      if(old&&key.startsWith('route:')){
        const delta=localProjectionDiff(old.source,source);
        if(delta){
          for(const id of delta.removedIds){old.records.delete(id);removedIds.push(id);}
          for(const c of delta.added){old.records.set(c.id,{comp:c,fp:stableComponentFingerprint(c)});added.push(c);}
          for(const c of delta.updated){
            const fp=stableComponentFingerprint(c),prior=old.records.get(c.id);old.records.set(c.id,{comp:c,fp});
            if(!prior)added.push(c);else if(prior.fp!==fp)updated.push(c);
          }
          next.set(key,{source,records:old.records});return;
        }
      }
      const components=project(),records=new Map();
      for(const c of components){
        if(!c?.id)continue;
        const prior=old?.records.get(c.id),fp=prior?.comp===c?prior.fp:stableComponentFingerprint(c);
        records.set(c.id,{comp:c,fp});
        if(!prior)added.push(c);else if(prior.fp!==fp)updated.push(c);
      }
      for(const id of old?.records.keys()||[])if(!records.has(id))removedIds.push(id);
      next.set(key,{source,records});
    };
    for(const route of model.routes||[])reconcile('route:'+route.id,route,()=>projectImmutableRoute(route));
    reconcile('legacy:inline',model.components,()=>model.components||[]);
    reconcile('legacy:guides',model.guides,()=>routeModelToComponents([],[],model.guides||[]));
    for(const [key,old] of this.groups)if(!next.has(key))for(const id of old.records.keys())removedIds.push(id);
    this.groups=next;this.sources=sources;
    return {added,updated,removedIds,changed:!!(added.length||updated.length||removedIds.length)};
  }
}

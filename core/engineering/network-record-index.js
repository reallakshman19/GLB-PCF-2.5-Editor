import {routeNode,routeDependencies} from './route-dependencies.js';
import {fittingRefs} from './legacy-fitting-ports.js';
import {recordPositions} from '../../editor/fixed-collection-change.js';
import {createMembershipIndex} from './record-membership-index.js';
const empty=[],routeCache=new WeakMap(),componentCache=new WeakMap(),portCache=new WeakMap();
class RouteRecordView{
 constructor(rows){this.rows=rows;this.positions=recordPositions(rows);}
 get size(){return this.positions.size;}
 has(id){return this.positions.has(id);}
 get(id){return this.rows[this.positions.get(id)];}
 keys(){return this.positions.keys();}
 *values(){for(const id of this.keys())yield this.get(id);}
 *entries(){for(const id of this.keys())yield [id,this.get(id)];}
 [Symbol.iterator](){return this.entries();}
 forEach(fn,thisArg){for(const [k,v] of this)fn.call(thisArg,v,k,this);}
}
export function routeRecords(routes=empty){
 let index=routeCache.get(routes);if(!index){index=new RouteRecordView(routes);routeCache.set(routes,index);}return index;
}
const refs=c=>fittingRefs(c).map(r=>r.routeId);
const owner=c=>c.attributes?.ROUTE_ID||c.metadata?.source?.routeId;
const branch=c=>c.attributes?.BRANCH_ROUTE_ID||c.metadata?.source?.branchRouteId;
const valid=keys=>keys.filter(Boolean);
const linkIndex=createMembershipIndex(l=>valid([l.a?.routeId,l.b?.routeId]));
const boundIndex=createMembershipIndex(refs);
const ownedIndex=createMembershipIndex(c=>valid([...refs(c),owner(c)]));
const scopedIndex=createMembershipIndex(c=>valid([...refs(c),owner(c),branch(c)]));
const protectionIndex=createMembershipIndex(c=>valid([...refs(c),c.attributes?.ROUTE_ID,c.metadata?.source?.routeId]));
const specIndex=createMembershipIndex(r=>[r.specTemplateId]);
export function connectionRecords(connections=empty){return linkIndex(connections);}
export function componentRecords(components=empty){
 let index=componentCache.get(components);
 if(!index){index={get bound(){return boundIndex(components);},get owned(){return ownedIndex(components);},get scoped(){return scopedIndex(components);},get protection(){return protectionIndex(components);}};componentCache.set(components,index);}
 return index;
}
export function specificationRoutes(routes=empty){return specIndex(routes);}
export function routeHasPorts(route){
 const rows=route.engineering||empty;if(!portCache.has(rows))portCache.set(rows,rows.some(e=>e.ports));return portCache.get(rows);
}
// Visit only explicit port/endpoint records. No proximity inference.
export function connectedPortGraph(routes,connections,components,{excludeFitting,excludeFittings}={}){
 const records=routeRecords(routes),adj=new Map(),points=new Map();
 function resolve(k){if(points.has(k))return points.get(k);const [rid,nid]=JSON.parse(k),r=records.get(rid),n=r&&routeNode(r,nid);points.set(k,n);return n;}
 function link(a,b){if(!resolve(a)||!resolve(b))return;if(!adj.has(a))adj.set(a,new Set());if(!adj.has(b))adj.set(b,new Set());adj.get(a).add(b);adj.get(b).add(a);}
 const key=(r,n)=>JSON.stringify([r,n]);
 for(const l of connections||empty)link(key(l.a.routeId,l.a.nodeId),key(l.b.routeId,l.b.nodeId));
 for(const r of routes)for(const e of r.engineering||empty){if(excludeFitting?.routeId===r.id&&excludeFitting.id===e.id||excludeFittings?.has(key(r.id,e.id)))continue;const ports=Object.values(e.ports||{});for(let i=1;i<ports.length;i++)link(key(r.id,ports[0]),key(r.id,ports[i]));if(e.type==='OLET'&&e.anchor?.segmentId&&e.ports?.runOut){const s=r.segments[routeDependencies(r).segments.get(e.anchor.segmentId)];if(s){link(key(r.id,e.ports.runOut),key(r.id,s.from));link(key(r.id,e.ports.runOut),key(r.id,s.to));}}}
 for(const c of components||empty){const refs=fittingRefs(c);for(let i=1;i<refs.length;i++)link(key(refs[0].routeId,refs[0].nodeId),key(refs[i].routeId,refs[i].nodeId));}
 return {adj,resolve};
}

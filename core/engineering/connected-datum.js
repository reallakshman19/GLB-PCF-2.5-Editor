import {elevationUnresolved} from '../../editor/route-elevation.js';
import {routeNode} from './route-dependencies.js';
// Only explicit coincident endpoint links can convey an absolute datum.
// Rigid fittings connect distinct coordinates; they are not datum equality.
export function resolveConnectedDatum({before,after,connections,dirty}){
 const key=(r,n)=>JSON.stringify([r,n]),adj=new Map(),points=new Map(),seeds=[];
 const add=(a,b)=>{if(!adj.has(a))adj.set(a,[]);adj.get(a).push(b);};
 function point(ref){const k=key(ref.routeId,ref.nodeId);if(points.has(k))return points.get(k);const n=routeNode(after.get(ref.routeId)||{nodes:[],segments:[]},ref.nodeId),o=routeNode(before.get(ref.routeId)||{nodes:[],segments:[]},ref.nodeId);if(!n||!o)return null;const p={...n,...dirty.get(ref.routeId)?.get(ref.nodeId)};points.set(k,p);if(elevationUnresolved(o)&&!elevationUnresolved(n))seeds.push(k);return p;}
 for(const l of connections||[]){const a=point(l.a),b=point(l.b);if(!a||!b||Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)>1e-7)continue;const ka=key(l.a.routeId,l.a.nodeId),kb=key(l.b.routeId,l.b.nodeId);add(ka,kb);add(kb,ka);}
 const seen=new Set(seeds),q=seeds.slice();
 for(let i=0;i<q.length;i++)for(const k of adj.get(q[i])||[]){if(seen.has(k))continue;seen.add(k);q.push(k);const p=points.get(k);if(!elevationUnresolved(p))continue;const [rid,nid]=JSON.parse(k);if(!dirty.has(rid))dirty.set(rid,new Map());dirty.get(rid).set(nid,{...dirty.get(rid).get(nid),elevationBasis:null});}
}

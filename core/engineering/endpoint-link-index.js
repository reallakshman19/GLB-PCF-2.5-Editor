// Explicit connection closure, indexed once per network transaction; no geometric proximity inference.
export function createEndpointLinkIndex(links){
 const map=new Map(),key=r=>JSON.stringify([r.routeId,r.nodeId]);
 for(const l of links){const a=key(l.a),b=key(l.b);if(!map.has(a))map.set(a,new Set());if(!map.has(b))map.set(b,new Set());map.get(a).add(b);map.get(b).add(a);}
 return map;
}
export function endpointLinkClosure(index,start){
 const found=new Set([start]),queue=[start];for(let i=0;i<queue.length;i++)for(const other of index.get(queue[i])||[]){if(!found.has(other)){found.add(other);queue.push(other);}}
 return found;
}

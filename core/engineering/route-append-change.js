// Detect an immutable append using identity, not repeated JSON serialization.
// The hint is deliberately distinct from fixed-topology edits. Earlier
// revisions remain immutable, including their dependency indices.
const cache=new WeakMap(),collections=new Set(['nodes','segments','engineering']);
export function routeAppendChange(before,after){
 if(!before||!after||before.id!==after.id||before===after)return null;
 const saved=cache.get(after);if(saved?.before.deref()===before)return saved.change;
 let change=null;
 const fields=new Set([...Object.keys(before),...Object.keys(after)]);
 if([...fields].every(k=>collections.has(k)||before[k]===after[k])&&before.engineering===after.engineering&&
  after.nodes.length>=before.nodes.length&&after.segments.length>before.segments.length&&
  before.nodes.every((v,i)=>v===after.nodes[i])&&before.segments.every((v,i)=>v===after.segments[i])){
  const nodes=after.nodes.slice(before.nodes.length),segments=after.segments.slice(before.segments.length);
  change={nodes:nodes.map(n=>n.id),segments:segments.map(s=>s.id),attachments:[],corners:segments.map((_,i)=>before.segments.length+i).filter(i=>i>0),nodeStart:before.nodes.length,segmentStart:before.segments.length};
 }
 cache.set(after,{before:new WeakRef(before),change});return change;
}
export function appendPredecessor(after){return cache.get(after)?.before.deref()||null;}

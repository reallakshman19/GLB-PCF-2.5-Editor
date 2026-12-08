// Immutable read index with a shared initial directory and binary-merged
// update runs. Each append changes only relevant keys; no predecessor route
// is retained. Binary merge is a storage invariant, not a resource policy.
export class PersistentLookup{
 constructor(base,layers=[],size=base.size){this.base=base;this.layers=layers;this.size=size;}
 static from(index){return index instanceof PersistentLookup?index:new PersistentLookup(index);}
 get(key){for(let i=this.layers.length-1;i>=0;i--){const map=this.layers[i].map;if(map.has(key))return map.get(key);}return this.base.get(key);}
 has(key){for(let i=this.layers.length-1;i>=0;i--)if(this.layers[i].map.has(key))return true;return this.base.has(key);}
 withUpdates(updates){
  if(!updates.size)return this;
  let size=this.size;for(const k of updates.keys())if(!this.has(k))size++;
  const layers=this.layers.slice();let rank=0,map=updates;
  while(layers.length&&layers.at(-1).rank===rank){
   const old=layers.pop(),merged=new Map(old.map);for(const [key,value] of map)merged.set(key,value);map=merged;rank++; 
  }
  layers.push({rank,map});return new PersistentLookup(this.base,layers,size);
 }
 *keys(){const seen=new Set();for(const map of [this.base,...this.layers.map(l=>l.map)])for(const k of map.keys())if(!seen.has(k)){seen.add(k);yield k;}}
 *values(){for(const k of this.keys())yield this.get(k);}
 *entries(){for(const k of this.keys())yield [k,this.get(k)];}
 [Symbol.iterator](){return this.entries();}
 forEach(fn,thisArg){for(const [k,v] of this)fn.call(thisArg,v,k,this);}
}

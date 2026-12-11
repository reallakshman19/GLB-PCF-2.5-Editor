import {fixedCollectionChange,fixedCollectionPredecessor} from '../../editor/fixed-collection-change.js';
// Reverse indexes store immutable occurrence positions, not duplicate records.
const same=(a,b)=>a.size===b.size&&[...a].every(k=>b.has(k));
export function createMembershipIndex(keys){
 const cache=new WeakMap();
 return function index(rows){
  let result=cache.get(rows);if(result&&result.rowCount===rows.length)return result;
  const membershipChanged=!!result;
  const before=membershipChanged?null:fixedCollectionPredecessor(rows),prior=before&&cache.get(before),positions=prior&&prior.rowCount===before.length&&fixedCollectionChange(before,rows);
  let buckets;
  if(positions){
   buckets=prior.buckets;const edits=new Map();
   function edit(key){let set=edits.get(key);if(!set){set=new Set(buckets.get(key)||[]);edits.set(key,set);}return set;}
   for(const i of positions){
    const old=new Set(keys(before[i])),next=new Set(keys(rows[i]));
    if(same(old,next))continue;
    for(const key of old)if(!next.has(key))edit(key).delete(i);
    for(const key of next)if(!old.has(key))edit(key).add(i);
   }
   if(edits.size){buckets=new Map(buckets);for(const [key,values] of edits){if(values.size)buckets.set(key,[...values].sort((a,b)=>a-b));else buckets.delete(key);}}
  }else{
   buckets=new Map();for(let i=0;i<rows.length;i++)for(const key of new Set(keys(rows[i]))){if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(i);}
  }
  result=new MembershipView(rows,buckets);cache.set(rows,result);return result;
 };
}
class MembershipView{
 constructor(rows,buckets){this.rows=rows;this.buckets=buckets;this.rowCount=rows.length;}
 get size(){return this.buckets.size;}
 has(key){return this.buckets.has(key);}
 get(key){return this.buckets.get(key)?.map(i=>this.rows[i]);}
 keys(){return this.buckets.keys();}
 *entries(){for(const k of this.keys())yield [k,this.get(k)];}
 *values(){for(const k of this.keys())yield this.get(k);}
 [Symbol.iterator](){return this.entries();}
 forEach(fn,thisArg){for(const [k,v] of this)fn.call(thisArg,v,k,this);}
 collect(keys){
  const positions=new Set();for(const key of keys)for(const i of this.buckets.get(key)||[])positions.add(i);
  return [...positions].sort((a,b)=>a-b).map(i=>this.rows[i]);
 }
}

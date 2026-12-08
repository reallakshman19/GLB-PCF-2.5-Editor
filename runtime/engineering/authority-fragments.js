import {estimateTransportBytes,transportArrayChunks} from './authority-transport-budget.js';
// Fragment only ordinary record arrays, leaving opaque structured-clone
// values untouched. Header and parts retain undefined and numeric precision.
// This is transport-only; no partial record is installed in the live store.
export function fragmentAuthorityValue(value,limit,maxBytes=Infinity){
 const arrays=[],seen=new WeakMap();
 function visit(v,path){
  if(!v||typeof v!=='object')return v;
  if(seen.has(v))return seen.get(v);
  const array=Array.isArray(v),plain=Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null;
  if(!array&&!plain)return v;
  const out=array?[]:{};seen.set(v,out);
  const split=array&&(v.length>limit||(v.length>1&&typeof v[0]!=='object'&&estimateTransportBytes(v,maxBytes)>maxBytes));
  if(split){
   arrays.push({path,length:v.length,rows:v});
   // Non-index extension properties remain on the header array.
   for(const k of Object.keys(v))if(!/^(0|[1-9][0-9]*)$/.test(k)||Number(k)>=v.length)Object.defineProperty(out,k,{value:visit(v[k],[...path,k]),writable:true,enumerable:true,configurable:true});
   return out;
  }
  if(array)out.length=v.length;
  for(const k of Object.keys(v))Object.defineProperty(out,k,{value:visit(v[k],[...path,k]),writable:true,enumerable:true,configurable:true});
  return out;
 }
 const header=visit(value,[]);
 return {header,arrays:arrays.map(({path,length})=>({path,length})),count:arrays.length,
  *parts(){for(let index=0;index<arrays.length;index++)for(const chunk of transportArrayChunks(arrays[index].rows,limit,maxBytes))yield {index,...chunk};}};
}
function atPath(root,path){let node=root;for(const key of path){if(!node||!Object.hasOwn(node,key))throw Error('Missing authority fragment path');node=node[key];}return node;}
export class AuthorityFragmentReceiver{
 constructor(header,arrays){
  this.header=header;this.rows=arrays.map(d=>{
   const target=atPath(header,d.path);
   if(!Array.isArray(target)||target.length||!Number.isSafeInteger(d.length)||d.length<0)throw Error('Invalid authority fragment header');
   return {target,length:d.length,offset:0};
  });
 }
 accept({index,offset,records}){
  const part=this.rows[index];
  if(!part||!Array.isArray(records)||offset!==part.offset||!records.length||offset+records.length>part.length)throw Error('Invalid authority fragment offset');
  for(let i=0;i<records.length;i++)if(Object.hasOwn(records,i))part.target[offset+i]=records[i];
  part.offset+=records.length;part.target.length=part.offset;
 }
 finish(){if(this.rows.some(r=>r.offset!==r.length))throw Error('Incomplete authority fragment');return this.header;}
}
export function* historyTransportPackets(key,record,limit,maxBytes){
 const plan=fragmentAuthorityValue(record,limit,maxBytes);
 if(!plan.count){yield {kind:'history',key,record};return;}
 yield {kind:'historyStart',key,record:plan.header,arrays:plan.arrays};
 for(const part of plan.parts())yield {kind:'historyPart',...part};
 yield {kind:'historyEnd'};
}
export function* syncTransportBatches(sync,limit,maxBytes){
 const plan=fragmentAuthorityValue(sync,limit,maxBytes);
 yield [{kind:'syncStart',header:plan.header,arrays:plan.arrays}];
 for(const part of plan.parts())yield [{kind:'syncPart',...part}];
 yield [{kind:'syncEnd'}];
}

import {mapMeshRecord} from '../../core/engineering/project-mesh-assets.js';
const fields=['positionsMm','indices'];
const meshArrays=m=>fields.every(k=>Array.isArray(m[k]));
export function meshTransferRequired(changes,limit){
 let size=0;const seen=new WeakSet();
 for(const c of changes){mapMeshRecord(c.kind,c.value,m=>{if(meshArrays(m)&&!seen.has(m)){seen.add(m);size+=m.positionsMm.length+m.indices.length;}return m;});if(size>limit)return true;}
 return false;
}
// Retain only one pair of authored arrays for each transfer token. All
// slices are bounded, ACKed by the existing staged recovery transport.
export class MeshTransferEncoder{
 constructor(limit){this.limit=limit;this.tokens=new WeakMap();this.next=0;}
 *encode(change){
  const pending=[],value=mapMeshRecord(change.kind,change.value,m=>{
   if(!meshArrays(m))return m;let byIndices=this.tokens.get(m.positionsMm);
   if(!byIndices){byIndices=new WeakMap();this.tokens.set(m.positionsMm,byIndices);}
   let token=byIndices.get(m.indices);
   if(token===undefined){token=++this.next;byIndices.set(m.indices,token);pending.push({token,m});}
   const {positionsMm,indices,...rest}=m;return {...rest,meshTransferToken:token};
  });
  for(const {token,m} of pending){
   yield {kind:'meshBegin',token,lengths:Object.fromEntries(fields.map(k=>[k,m[k].length]))};
   for(const field of fields)for(let offset=0;offset<m[field].length;offset+=this.limit)yield {kind:'meshValues',token,field,offset,values:m[field].slice(offset,offset+this.limit)};
   yield {kind:'meshEnd',token};
  }
  return change.value===undefined?change:{...change,value};
 }
}
export class MeshTransferDecoder{
 constructor(){this.complete=new Map();this.active=null;}
 accept(p){
  if(p.kind==='meshBegin'){
   if(this.active||this.complete.has(p.token)||!Number.isSafeInteger(p.token)||p.token<=0||!fields.every(k=>Number.isSafeInteger(p.lengths?.[k])&&p.lengths[k]>=0))throw Error('Invalid recovery mesh header');
   this.active={token:p.token,lengths:p.lengths,positionsMm:[],indices:[]};return true;
  }
  if(!['meshValues','meshEnd'].includes(p.kind))return false;
  const a=this.active;if(!a||a.token!==p.token)throw Error('Missing recovery mesh header');
  if(p.kind==='meshValues'){
   if(!fields.includes(p.field)||!Array.isArray(p.values)||p.offset!==a[p.field].length||a[p.field].length+p.values.length>a.lengths[p.field])throw Error('Invalid recovery mesh packet');
   for(const v of p.values)a[p.field].push(v);return true;
  }
  if(!fields.every(k=>a[k].length===a.lengths[k]))throw Error('Incomplete recovery mesh transfer');
  this.complete.set(p.token,{positionsMm:a.positionsMm,indices:a.indices});this.active=null;return true;
 }
 restore(c){
  const value=mapMeshRecord(c.kind,c.value,m=>{
   if(!Object.hasOwn(m,'meshTransferToken'))return m;
   const data=this.complete.get(m.meshTransferToken);if(!data)throw Error('Missing transferred mesh arrays');
   const {meshTransferToken,...rest}=m;return {...rest,...data};
  });
  return c.value===undefined?c:{...c,value};
 }
}

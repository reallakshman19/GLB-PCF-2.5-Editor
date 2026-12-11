// Transport-only staging. The existing IndexedDB transaction remains the
// sole durable publication point; packets never alter the saved project.
import {UXML_SOURCE_KIND} from '../../core/engineering/uxml-recovery-records.js';
import {MeshTransferEncoder,MeshTransferDecoder} from './recovery-mesh-transfer.js';
const routeKeys=['nodes','segments','engineering'];
const routeSize=r=>routeKeys.reduce((n,k)=>n+(r[k]?.length||0),1);
export const recoveryTransferCount=changes=>changes.reduce((n,c)=>n+(c.kind==='routes'&&c.value?routeSize(c.value):c.kind===UXML_SOURCE_KIND?Math.max(1,c.value?.rows?.length??1):1),0);
export function* recoveryTransferPackets(changes,limit,meshLimit=32768){
 let batch=[],size=0;const meshes=new MeshTransferEncoder(meshLimit);
 for(const original of changes){
  const stream=meshes.encode(original);let next=stream.next();
  if(!next.done&&batch.length){yield {kind:'changes',changes:batch};batch=[];size=0;}
  while(!next.done){yield next.value;next=stream.next();}
  const change=next.value;
  if(change.kind===UXML_SOURCE_KIND){if(batch.length){yield {kind:'changes',changes:batch};batch=[];size=0;}yield {kind:'changes',changes:[change]};continue;}
  const route=change.kind==='routes'&&change.value,n=route?routeSize(route):1;
  if(n>limit){
   if(batch.length){yield {kind:'changes',changes:batch};batch=[];size=0;}
   const fields=Object.fromEntries(Object.entries(route).filter(([k])=>!routeKeys.includes(k)));
   const lengths=Object.fromEntries(routeKeys.filter(k=>Array.isArray(route[k])).map(k=>[k,route[k].length]));
   yield {kind:'route',id:change.id,fields,lengths};
   for(const k of routeKeys){const rows=route[k]||[];for(let i=0;i<rows.length;i+=limit)yield {kind:'records',id:change.id,key:k,offset:i,records:rows.slice(i,i+limit)};}
   yield {kind:'routeEnd',id:change.id};
  }else{
   if(batch.length&&size+n>limit){yield {kind:'changes',changes:batch};batch=[];size=0;}
   batch.push(change);size+=n;
  }
 }
 if(batch.length)yield {kind:'changes',changes:batch};
}
export class RecoveryTransfer{
 constructor(header){this.header=header;this.changes=[];this.route=null;this.finished=false;this.meshes=new MeshTransferDecoder();}
 accept(packet){
  if(this.finished)throw Error('Recovery transfer already committed');
  if(this.meshes.accept(packet))return;
  if(this.meshes.active)throw Error('Incomplete recovery mesh transfer');
  if(packet.kind==='changes'){if(this.route||!Array.isArray(packet.changes))throw Error('Invalid recovery change packet');for(const c of packet.changes)this.changes.push(this.meshes.restore(c));return;}
  if(packet.kind==='route'){
   if(this.route||packet.fields.id!==packet.id)throw Error('Invalid recovery route header');
   const value={...packet.fields};for(const [k,n] of Object.entries(packet.lengths)){if(!routeKeys.includes(k)||!Number.isSafeInteger(n)||n<0)throw Error('Invalid recovery route length');value[k]=[];}
   this.route={id:packet.id,lengths:packet.lengths,value};return;
  }
  const route=this.route;if(!route||packet.id!==route.id)throw Error('Missing recovery route header');
  if(packet.kind==='records'){
   const rows=route.value[packet.key],length=route.lengths[packet.key];
   if(!routeKeys.includes(packet.key)||!Array.isArray(rows)||rows.length!==packet.offset||!Array.isArray(packet.records)||rows.length+packet.records.length>length)throw Error('Invalid recovery record packet');
   for(const record of packet.records)rows.push(record);return;
  }
  if(packet.kind==='routeEnd'){
   if(Object.entries(route.lengths).some(([k,n])=>route.value[k].length!==n))throw Error('Incomplete recovery route transfer');
   this.changes.push({kind:'routes',id:route.id,value:route.value});this.route=null;return;
  }
  throw Error('Unknown recovery transfer packet');
 }
 finish(){if(this.finished||this.route||this.meshes.active||this.changes.length!==this.header.changeCount)throw Error('Incomplete recovery transfer');this.finished=true;const {changeCount,...header}=this.header;return {...header,changes:this.changes};}
}

import {componentQuantities,QUANTITY_FIELDS} from './engineering-quantities.js';
import {routeModelToComponents} from '../../editor/route-engine-utils.js';
const present=v=>v!==undefined&&v!==null&&v!=='';
function addComponent(buckets,c){
 const a=c.attributes||{},g=c.geometry||{},type=String(c.type||'UNKNOWN');
 if(type==='GUIDE'||type==='LINE_GUIDE'||type==='SPLINE_GUIDE')return;
 const row={type,size:a.SIZE??a.BORE??g.bore??'',schedule:a.SCHEDULE??'',pipingClass:a['PIPING-CLASS']??'',material:a.MATERIAL??'',insulation:a['INSULATION-SPEC']??'',preset:a['SUPPORT-KIND']??a.SUBTYPE??''};
 const key=JSON.stringify(Object.values(row));
 let current=buckets.get(key);
 if(!current){current={...row,count:0,lengthMm:0,unresolved:0,...Object.fromEntries(QUANTITY_FIELDS.map(k=>[k,0])),known:Object.fromEntries(QUANTITY_FIELDS.map(k=>[k,0]))};buckets.set(key,current);}
 current.count++;
 const q=componentQuantities(c);for(const k of QUANTITY_FIELDS)if(q[k]!==null){current[k]+=q[k];current.known[k]++;}
 if(type==='PIPE'&&g.ep1&&g.ep2)current.lengthMm+=Math.hypot(g.ep2.x-g.ep1.x,g.ep2.y-g.ep1.y,g.ep2.z-g.ep1.z);
 if(c.metadata?.warnings?.length||a['ENGINEERING-WARNING']||(type==='PIPE'&&(!g.ep1||!g.ep2)))current.unresolved++;
}
function contribution(components){const result=new Map();for(const c of components)addComponent(result,c);return result;}
export class EngineeringInventory{
 constructor(){this.groups=new Map();this.buckets=new Map();}
 apply(id,rows){
  const previous=this.groups.get(id);
  if(previous)for(const [key,r] of previous){const b=this.buckets.get(key);b.count-=r.count;b.lengthMm-=r.lengthMm;b.unresolved-=r.unresolved;for(const k of QUANTITY_FIELDS){b[k]-=r[k];b.known[k]-=r.known[k];}if(!b.count)this.buckets.delete(key);}
  if(!rows){this.groups.delete(id);return;}
  this.groups.set(id,rows);
  for(const [key,r] of rows){
   const old=this.buckets.get(key);
   if(old){old.count+=r.count;old.lengthMm+=r.lengthMm;old.unresolved+=r.unresolved;for(const k of QUANTITY_FIELDS){old[k]+=r[k];old.known[k]+=r.known[k];}}
   else this.buckets.set(key,{...r,known:{...r.known}});
  }
 }
 updateRoute(route){this.apply('route:'+route.id,contribution(routeModelToComponents([route])));}
 removeRoute(id){this.apply('route:'+id,null);}
 updateInline(components){this.apply('inline',contribution(components));}
 result(){
  const rows=[...this.buckets.values()].map(r=>({...r,known:{...r.known},lengthMm:Math.max(0,r.lengthMm),...Object.fromEntries(QUANTITY_FIELDS.map(k=>[k,r.known[k]?Math.max(0,r[k]):null]))})).sort((a,b)=>a.type.localeCompare(b.type)||String(a.size).localeCompare(String(b.size)));
  const quantities=Object.fromEntries(QUANTITY_FIELDS.map(k=>{const known=rows.reduce((n,r)=>n+r.known[k],0);return [k,{known,value:known?rows.reduce((n,r)=>n+(r[k]??0),0):null}];}));
  return {rows,quantities,componentCount:rows.reduce((n,r)=>n+r.count,0),pipeLengthMm:rows.reduce((n,r)=>n+r.lengthMm,0),unresolved:rows.reduce((n,r)=>n+r.unresolved,0)};
 }
}

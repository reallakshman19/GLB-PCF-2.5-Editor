import {routeAppendChange} from '../core/engineering/route-append-change.js';
import {localRouteChange,routeDependencies} from '../core/engineering/route-dependencies.js';
const top=['routes','components','guides','connections','specifications'],children=['nodes','segments','engineering'];
// A single worker-owned record table. Immutable compatibility projections
// share record objects with the table and are retained by history as needed.
// The order vector is independent of the record IDs.
class RecordTable{
 constructor(){this.records=new Map();this.order=[];this.projection=null;}
 replace(rows,changed=null,positions=null,appendStart=null){
  if(this.projection===rows)return;
  if(appendStart!==null&&this.projection&&appendStart===this.order.length){for(let i=appendStart;i<rows.length;i++){const row=rows[i];if(this.records.has(row.id))throw Error('Duplicate appended record');this.records.set(row.id,row);this.order.push(row.id);}}
  else if(changed&&this.projection&&rows.length===this.order.length){
   for(const id of changed){const i=positions.get(id),row=rows[i];if(!row||row.id!==id||this.order[i]!==id)throw Error('Invalid fixed topology record');this.records.set(id,row);}
  }else{
   this.records=new Map(rows.map(row=>[row.id,row]));this.order=rows.map(row=>row.id);
  }
  // The just-committed immutable array is an already materialized view.
  this.projection=rows;
 }
 get(id){return this.records.get(id);}
 view(){return this.projection??=(this.order.map(id=>this.records.get(id)));}
}
class RouteRecord{
 constructor(route){this.tables=new Map();this.route=null;this.replace(route);}
 replace(route){
  if(this.route===route)return;
  const local=localRouteChange(this.route,route),append=routeAppendChange(this.route,route),index=local?routeDependencies(route):null;
  for(const key of children){
   const rows=route[key];if(!Array.isArray(rows)){this.tables.delete(key);continue;}
   let table=this.tables.get(key);if(!table){table=new RecordTable();this.tables.set(key,table);}
   const hint=key==='engineering'?'attachments':key;
   table.replace(rows,local?.[hint],index?.[hint],append&&key!=='engineering'?(key==='nodes'?append.nodeStart:append.segmentStart):null);
  }
  this.header=Object.fromEntries(Object.entries(route).filter(([k])=>!children.includes(k)));
  this.route=route;
 }
 get(kind,id){return this.tables.get(kind)?.get(id);}
 view(){return this.route??={...this.header,...Object.fromEntries([...this.tables].map(([k,t])=>[k,t.view()]))};}
}
// Installed only in the live authority. The local fallback retains the legacy
// store. No second history, independent mutation queue or speculative writer.
export class NormalizedModelStore{
 constructor(model){this.tables=new Map();this.routeRecords=new Map();this.model=null;this.publish(model);}
 publish(model){
  if(this.model===model)return this.model;
  const previous=this.model;
  for(const key of top){
   const rows=model[key];if(!Array.isArray(rows)){this.tables.delete(key);if(key==='routes')this.routeRecords.clear();continue;}
   if(previous?.[key]===rows)continue;
   if(key==='routes'){
    const keep=new Set();
    for(const route of rows){keep.add(route.id);const record=this.routeRecords.get(route.id);if(record)record.replace(route);else this.routeRecords.set(route.id,new RouteRecord(route));}
    for(const id of this.routeRecords.keys())if(!keep.has(id))this.routeRecords.delete(id);
   }
   let table=this.tables.get(key);if(!table){table=new RecordTable();this.tables.set(key,table);}table.replace(rows);
  }
  this.fields=Object.fromEntries(Object.entries(model).filter(([k])=>!top.includes(k)));
  this.model=model;return this.model;
 }
 getRoute(id){return this.routeRecords.get(id)?.view()||null;}
 getRecord(routeId,kind,id){return this.routeRecords.get(routeId)?.get(kind,id);}
 getCollectionRecord(kind,id){return this.tables.get(kind)?.get(id);}
}

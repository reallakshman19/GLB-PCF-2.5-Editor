import {routeDependencies} from '../core/engineering/route-dependencies.js';
import {fixedCollectionChange} from './fixed-collection-change.js';
const top=['routes','components','guides','connections','specifications'],children=['nodes','segments','engineering'];
// The immutable model arrays own records and order. A single positional
// index is sufficient; do not keep a parallel Map of record references,
// a second order vector, or duplicate route wrapper objects.
class RecordTable{
 constructor(){this.positions=new Map();this.rows=null;}
 replace(rows){
  if(this.rows===rows)return;
  if(!fixedCollectionChange(this.rows,rows)){this.positions=new Map();for(let i=0;i<rows.length;i++)this.positions.set(rows[i].id,i);}
  this.rows=rows;
 }
 get(id){return this.rows?.[this.positions.get(id)];}
}
export class NormalizedModelStore{
 constructor(model){this.tables=new Map();this.model=null;this.publish(model);}
 publish(model){
  if(this.model===model)return this.model;
  const previous=this.model;
  for(const key of top){
   const rows=model[key];if(!Array.isArray(rows)){this.tables.delete(key);continue;}
   if(previous?.[key]===rows)continue;
   let table=this.tables.get(key);if(!table){table=new RecordTable();this.tables.set(key,table);}table.replace(rows);
  }
  this.fields=Object.fromEntries(Object.entries(model).filter(([k])=>!top.includes(k)));
  this.model=model;return model;
 }
 getRoute(id){return this.getCollectionRecord('routes',id)||null;}
 getRecord(routeId,kind,id){
  const route=this.getRoute(routeId);if(!route||!children.includes(kind))return undefined;
  const positions=routeDependencies(route)[kind==='engineering'?'attachments':kind];return route[kind]?.[positions.get(id)];
 }
 getCollectionRecord(kind,id){return this.tables.get(kind)?.get(id);}
 getCollectionPosition(kind,id){return this.tables.get(kind)?.positions.get(id)??-1;}
}

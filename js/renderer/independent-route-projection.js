import {RouteGroupReconciler} from './route-group-reconciler.js';
import {branchOf} from '../ui/three-edit-view-tools.js';
// This is a presentation projection of the same immutable route authority.
// Keep reference-stable rows for ordinary edits; rebuild for structural changes.
export class IndependentRouteProjection{
 constructor(){this.groups=new RouteGroupReconciler();this.reset(null,null,[]);}
 reset(model,source,rows){this.model=model;this.source=source;this.rows=rows.slice();this.index=new Map(this.rows.map((c,i)=>[c.id,i]));this.groups.reset(model||{});return this.rows;}
 update(model,source,read){
  if(this.source!==source||!this.model){return {rows:this.reset(model,source,read()),full:true,treeChanged:true};}
  const diff=this.groups.diff(model);this.model=model;
  if(diff.added.length||diff.removedIds.length||diff.updated.some(c=>!this.index.has(c.id))){return {rows:this.reset(model,source,read()),full:true,treeChanged:true};}
  const changes=[];let treeChanged=false;
  for(const c of diff.updated){const i=this.index.get(c.id),old=this.rows[i];if(branchOf(old)!==branchOf(c)||old.type!==c.type||old.attributes?.NAME!==c.attributes?.NAME||old.attributes?.['SOURCE-ID']!==c.attributes?.['SOURCE-ID'])treeChanged=true;this.rows[i]=c;changes.push({old,next:c});}
  return {rows:this.rows,changes,full:false,treeChanged};
 }
}

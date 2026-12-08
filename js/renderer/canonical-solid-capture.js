import {RouteGroupReconciler} from './route-group-reconciler.js';
import {routeDependencies} from '../../core/engineering/route-dependencies.js';
import {createContactTopology} from '../../core/engineering/authored-port-index.js';
import {captureSolidContactSnapshot} from './engineering-solid-snapshot.js';
// Only immutable canonical model records are admitted to the direct delta path.
// Imported mutable source and ambiguous identities use the existing full capture.
export class CanonicalSolidCapture{
 constructor(){this.reset();}
 reset(){this.reconciler=new RouteGroupReconciler();this.owners=new Map();this.exclusions=new Map();this.dependencies=null;this.domain=null;this.policy=null;}
 async capture(model,domain,options={}){
  const policy=JSON.stringify(options.policy||{}),deps=new Map((model.routes||[]).map(r=>[r.id,routeDependencies(r)]));
  // Structural topology changes can alter validity of remote authored port
  // refs without changing the referenced occurrence; rebuild on such changes.
  const continuous=this.domain===domain&&this.policy===policy&&this.dependencies&&deps.size===this.dependencies.size&&[...deps].every(([id,v])=>this.dependencies.get(id)===v);
  if(!continuous)this.reset();
  const diff=this.reconciler.diff(model),changed=[...diff.added,...diff.updated],removed=new Set(diff.removedIds),ids=new Set(),addedIds=new Set(diff.added.map(c=>c.id));
  if(changed.some(c=>{const bad=!c.id||c.id.startsWith('insulation:')||ids.has(c.id)||(addedIds.has(c.id)&&this.owners.has(c.id)&&!removed.has(c.id));ids.add(c.id);return bad;})){this.reset();return null;}
  const topology=createContactTopology(model,{immutable:true}),insulationIds=new Map(changed.map(c=>[c.id,'insulation:'+c.id]));
  let snapshot;
  try{snapshot=await captureSolidContactSnapshot(changed,domain,null,{...options,sharedTopology:topology,insulationIds});if(options.isCurrent&&!options.isCurrent())throw Error('Solid contact analysis cancelled');}
  catch(e){this.reset();throw e;}
  const replacement=new Map(changed.map(c=>[c.id,[]]));for(const e of snapshot.entities)replacement.get(e.ownerId||e.id)?.push(e.id);
  const removedEntityIds=[];for(const id of new Set([...removed,...replacement.keys()])){const next=replacement.get(id)||[];for(const old of this.owners.get(id)||[])if(!next.includes(old))removedEntityIds.push(old);this.owners.delete(id);this.exclusions.delete(id);}
  for(const [id,group] of replacement)this.owners.set(id,group);
  for(const row of snapshot.excluded){let a=this.exclusions.get(row.id);if(!a){a=[];this.exclusions.set(row.id,a);}a.push(row);}
  this.dependencies=deps;this.policy=policy;this.domain=domain;
  return {...snapshot,canonicalDelta:!!continuous,removedEntityIds:continuous?removedEntityIds:[],excluded:[...this.exclusions.values()].flat(),captureStats:{reusedComponents:this.owners.size-changed.length,capturedComponents:changed.length,scannedComponents:changed.length,canonical:true,retainedBytes:0}};
 }
}

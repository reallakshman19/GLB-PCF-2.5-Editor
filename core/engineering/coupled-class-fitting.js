import {assemblyRelativeTarget,publishCoupledAssembly} from './coupled-assembly-target.js';
import {chooseSpanPlacement,preparePrescribedSpanEdit} from './connected-span-edit.js';
import {replacePipeFitting} from './replace-pipe-fitting.js';
import {catalogueOccurrencePayload} from './catalogue-authoring.js';
import {radialFittingDirection} from './fitting-direction.js';
import {effectivePipeSpecification} from './connected-pipe-specification.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
const key=(r,n)=>JSON.stringify([r,n]),eps=1e-6;
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),scale=(a,f)=>({x:a.x*f,y:a.y*f,z:a.z*f}),mag=a=>Math.hypot(a.x,a.y,a.z),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
// One affine displacement system for all selected straight-run and tee
// definitions. Existing coordinate compression, sparse elimination, positive
// spool checks and rigid attachment translation remain authoritative.
export function prepareCoupledClassFittings(capture,edits){
 const {originals,components=[],connections=[],localConnections=connections}=capture,byRoute=new Map(originals.map(r=>[r.id,r])),relative=[],excluded=new Set(),targets=[];
 const fail=reason=>({ok:false,reason,routes:[],components:[]}),advisories=[];
 for(const edit of edits){
  const r=byRoute.get(edit.routeId),e=r?.engineering?.find(x=>x.id===edit.id),row=edit.row;
  if(edit.assembly){if(!e||edit.priorRecordId!==undefined&&e.payload?.catalogueRecordId!==edit.priorRecordId)return fail('Assembly source selection changed');const target=assemblyRelativeTarget(r,edit);if(target.reason)return fail(target.reason);if(target.excluded.some(k=>excluded.has(k)))return fail('Duplicate assembly target');for(const k of target.excluded)excluded.add(k);relative.push(...target.relative);advisories.push(...target.warnings);targets.push({edit,assemblyTarget:target});continue;}
  if(!row||edit.priorRecordId!==undefined&&e?.payload?.catalogueRecordId!==edit.priorRecordId)return fail('Fitting source selection changed');
  if(!e||!['VALVE','FLANGE','TEE','REDUCER'].includes(e.type)||e.type!==row.component||e.closure||e.payload?.assemblyId||/BLIND/i.test(row.subtype||'')||e.fixed||e.locked||e.payload?.fixed||e.payload?.locked)return fail('Unsupported or protected coupled fitting');
  const a=routeNode(r,e.ports?.runIn),b=routeNode(r,e.ports?.runOut);if(!a||!b||!(row.length>eps))return fail('Missing coupled fitting port or takeout');
  const run=sub(b,a),L=mag(run);if(!(L>eps))return fail('Degenerate run');
  let u=scale(run,1/L),desired=scale(u,row.length),reducerFields=null;
  if(e.type==='REDUCER'){
   const d=routeDependencies(r),adj=n=>{const ss=(d.incident.get(n.id)||[]).map(id=>r.segments[d.segments.get(id)]);return ss.length===1&&(!ss[0].kind||ss[0].kind==='PIPE')?{s:ss[0],other:routeNode(r,ss[0].from===n.id?ss[0].to:ss[0].from,d)}:null;},left=adj(a),right=adj(b),D=row.odMm,D2=row.reducerSmallOdMm,t=row.wallThicknessMm,t2=row.reducerSmallWallThicknessMm;
   if(!left?.other||!right?.other||!(D>D2&&D2>0&&t>0&&t<D/2&&t2>0&&t2<D2/2&&row.branchSize)||!(/CONC|ECC/i.test(row.subtype||'')))return fail('Explicit reducer and matching adjacent pipes required');
   const v=sub(a,left.other),w=sub(right.other,b),m=mag(v),n=mag(w);if(!(m>eps&&n>eps))return fail('Degenerate reducer pipe axis');u=scale(v,1/m);if(dot(u,scale(w,1/n))<1-1e-8)return fail('Reducer pipe axes are not parallel');
   const inlet=effectivePipeSpecification(r,left.s),outlet=effectivePipeSpecification(r,right.s);if(Math.abs((inlet.odMm??-1)-D)>eps||Math.abs((inlet.wallThicknessMm??-1)-t)>eps||Math.abs((outlet.odMm??-1)-D2)>eps||Math.abs((outlet.wallThicknessMm??-1)-t2)>eps)return fail('Reducer inlet/outlet source pipe dimensions do not match');
   const eccentric=/ECC/i.test(row.subtype||''),direction=e.payload.eccentricDirection??e.payload.eccentricFacing,radial=eccentric?radialFittingDirection(u,direction):null;if(eccentric&&!radial)return fail('Explicit eccentric flat-side direction required');desired=add(scale(u,row.length),radial?scale(radial,(D-D2)/2):{x:0,y:0,z:0});reducerFields={reducerAxis:u,...(eccentric?{eccentricDirection:radial}:{} )};
  }
  relative.push({a:key(r.id,a.id),b:key(r.id,b.id),delta:sub(desired,run)});
  if(e.type==='TEE'){
   const c=routeNode(r,e.ports?.branch),radial=c&&sub(c,scale(add(a,b),.5)),m=radial&&mag(radial);
   if(!(m>eps)||Math.abs(dot(radial,u))>eps||!(row.branchCenterToEnd>eps))return fail('Unresolved tee branch axis or takeout');
   relative.push({a:key(r.id,a.id),b:key(r.id,c.id),delta:sub(add(scale(desired,.5),scale(radial,row.branchCenterToEnd/m)),sub(c,a))});
  }
  if(excluded.has(key(r.id,e.id)))return fail('Duplicate fitting target');excluded.add(key(r.id,e.id));targets.push({edit,e,reducerFields,desired});
 }
 if(targets.length<2&&!targets[0]?.assemblyTarget)return fail('No coupled fitting batch');
 const solve=prescribed=>preparePrescribedSpanEdit({originals,components,connections,localConnections,rootId:targets[0].edit.routeId,prescribed,relative,excludeFittings:excluded});
 const free=solve(new Map()),groups=targets.filter(t=>t.assemblyTarget),attempts=[{mode:'free',result:free}];
 if(groups.length===1)for(const o of groups[0].assemblyTarget.anchorOptions)attempts.push({mode:o.mode,result:solve(o.prescribed)});
 const chosen=chooseSpanPlacement(attempts,originals),fit=chosen?.result;if(!fit)return fail([...new Set(attempts.flatMap(a=>a.result.warnings))].join('; '));
 const routes=new Map(byRoute);for(const r of fit.routes)routes.set(r.id,r);
 for(const {edit,e,reducerFields,desired,assemblyTarget} of targets){
  const r=routes.get(edit.routeId);if(assemblyTarget){const next=publishCoupledAssembly(r,assemblyTarget);if(!next)return fail('Coupled assembly port residual');routes.set(r.id,next);continue;}
  const i=r.engineering.findIndex(x=>x.id===e.id),fields=catalogueOccurrencePayload(edit.row);
  if(e.type==='TEE')fields.branchLength=edit.row.branchCenterToEnd;
  if(reducerFields){const a=routeNode(r,e.ports.runIn),b=routeNode(r,e.ports.runOut);if(mag(sub(sub(b,a),desired))>eps)return fail('Reducer relative port residual');const replaced=replacePipeFitting(r,{id:e.id,component:e.type,fields:{...fields,...reducerFields},placementMode:'keep'}),record={...replaced.route.engineering[i],geometryStatus:'SPAN_MATCHED',placement:{mode:'coupled',nominalLengthMm:edit.row.length,installedLengthMm:edit.row.length}};delete record.warning;routes.set(r.id,{...replaced.route,engineering:replaceFixedRecords(replaced.route.engineering,[[i,record]])});continue;}
  const next=replacePipeFitting(r,{id:e.id,component:e.type,fields,placementMode:'keep'}),record=next.route.engineering[i];
  if(next.warnings.length||record.geometryStatus!=='SPAN_MATCHED'||record.payload.catalogueRecordId!==edit.row.id)return fail('Coupled definition did not match solved physical ports: '+e.id);
  routes.set(r.id,{...next.route,engineering:replaceFixedRecords(next.route.engineering,[[i,{...record,placement:{...record.placement,mode:'coupled'}}]])});
 }
 return {ok:true,routes:[...routes.values()].filter(r=>r!==byRoute.get(r.id)),components:fit.components,warnings:[],advisories};
}

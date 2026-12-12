// Port of XML229 connection_ports.py (8603aa311f7211abbd9247cc69c6c81fb771dda2).
// Canonical editor node identities replace PSI116 NodeNumber aliases.
// Source policy: inclusive 25 mm, 0.5 mm diameter/bore, opposed unit normals,
// unique counterpart, explicit source order or an exposed cross-branch port.
import {routeModelToComponents} from '../../editor/route-engine-utils.js';
import {createAuthoredPortIndex,engineeringNodeKey} from './authored-port-index.js';
import {inspectGeneratedDuplicates} from './topofix-generated-duplicates.js';
import {explicitOutsideDiameter} from './physical-dimensions.js';
const supported=new Set(['PIPE','FLANGE','GASKET','VALVE','INSTRUMENT','REDUCER','ELBOW','BEND','TEE','EQUAL-TEE','REDUCING-TEE','OLET','COUPLING','UNION','CAP','LINE_BLANK']);
const roles=['EP1','EP2','BRANCH_OUT'],fields={EP1:'ep1',EP2:'ep2',BRANCH_OUT:'bp'},xyz=['x','y','z'],finite=p=>p&&xyz.every(k=>Number.isFinite(p[k])),distance=(a,b)=>Math.hypot(...xyz.map(k=>a[k]-b[k])),positive=v=>Number.isFinite(v)&&v>0?v:null;
const pair=(a,b)=>JSON.stringify([a,b].sort());
export const portKey=(id,role)=>JSON.stringify([id,role]);
const nodeKey=r=>engineeringNodeKey(r.routeId,r.nodeId),routeProjection=new WeakMap();
function projected(model){const result=[];for(const route of model.routes){let rows=routeProjection.get(route);if(!rows){rows=routeModelToComponents([route]);routeProjection.set(route,rows);}result.push(...rows);}return result.concat(routeModelToComponents([],model.components,model.guides));}
export function topofixPortModel(model){
 const index=createAuthoredPortIndex(model),nodes=new Map(model.routes.map(r=>[r.id,new Map(r.nodes.map(n=>[n.id,n]))])),source=model.uxmlSource?.graph?.document?.sjsonInventory,projection=new Map(model.uxmlSource?.projectionIds||[]),liveBySource=new Map([...projection].map(([live,id])=>[id,live]));
 const sourceRows=new Map((source?.rows||[]).map(r=>[r.id,r])),rowBranch=new Map([...sourceRows].map(([id,r])=>[id,r.branch])),removed=new Set((model.uxmlSource?.graph?.document?.topofixRemovals||[]).map(r=>r.sourceId)),byId=new Map(),ports=new Map(),byNode=new Map(),boundaries=new Set(),adjacent=new Map();
 for(const c of projected(model)){
  if(!supported.has(c.type))continue;const g=c.geometry||{},attrs=c.attributes||{},sourceId=projection.get(c.id)||c.id,refs=index.refsFor(c),branch=rowBranch.get(sourceId)||attrs['PIPELINE-REFERENCE']||null,owner={id:c.id,sourceId,type:c.type,branch,ports:[],component:c};
  for(const role of roles){
   const candidates=[...new Map(refs.filter(r=>r.role===role).map(r=>[nodeKey(r),r])).values()],ref=candidates[0],p=ref&&nodes.get(ref.routeId)?.get(ref.nodeId),q=g[fields[role]];
   if(candidates.length!==1||!finite(p)||!finite(q)||distance(p,q)>1e-6)continue;
   const other=['ELBOW','BEND','TEE','EQUAL-TEE','REDUCING-TEE','OLET'].includes(c.type)?g.cp:(role==='EP1'?g.ep2:g.ep1);
   const length=finite(other)?distance(p,other):0,normal=length>1e-9?xyz.map(k=>(p[k]-other[k])/length):null;
   // Port OD is the mating pipe dimension, not flange/gasket body OD.
   const od=role==='BRANCH_OUT'?positive(g.branchOdMm):role==='EP2'&&c.type==='REDUCER'?positive(g.reducerSmallOdMm):explicitOutsideDiameter(g)??explicitOutsideDiameter(attrs),wall=role==='BRANCH_OUT'?positive(g.branchWallThicknessMm):role==='EP2'&&c.type==='REDUCER'?positive(g.reducerSmallWallThicknessMm):positive(g.wallThicknessMm);
   const closure=attrs['ENGINEERING-CLOSURE']||attrs.CONNECTION_TYPE||attrs.CONNECTIONTYPE,protectedPort=c.fixed===true||c.locked===true||p.fixed===true||p.locked===true,closed=closure==='CLOS'||/BLIND/.test(String(closure||''));
   const port={key:portKey(c.id,role),ownerId:c.id,sourceId,type:c.type,role,branch,ref:{routeId:ref.routeId,nodeId:ref.nodeId},node:nodeKey(ref),point:{x:p.x,y:p.y,z:p.z},normal,od,wall,closed,protectedPort};
   ports.set(port.key,port);owner.ports.push(port);if(!byNode.has(port.node))byNode.set(port.node,[]);byNode.get(port.node).push(port);
  }
  byId.set(c.id,owner);
 }
 const occupied=new Set(),existing=[],occupiedPairs=new Set(),unresolved=[];
 function mark(a,b,reason){if(a.ownerId===b.ownerId)return;const k=pair(a.key,b.key);if(occupiedPairs.has(k))return;occupiedPairs.add(k);occupied.add(a.key);occupied.add(b.key);existing.push({a:a.key,b:b.key,gapMm:distance(a.point,b.point),reason});}
 for(const list of byNode.values())for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++)mark(list[i],list[j],'shared editable node');
 for(const l of model.connections||[]){const aa=byNode.get(nodeKey(l.a))||[],bb=byNode.get(nodeKey(l.b))||[];for(const a of aa)for(const b of bb)mark(a,b,'explicit editable connection');}
 const terminalRefs=new Map(),declared=new Map(),branchEnds=new Map(),sourceBranchByName=new Map((source?.branches||[]).map(b=>[b.name,b]));
 for(const branch of source?.branches||[]){
  // Retain absent/unsupported owners as sequence breaks; do not skip them.
  const physical=branch.ordered.filter(id=>sourceRows.get(id)?.type!=='SUPPORT'&&!removed.has(id));
  const first=byId.get(liveBySource.get(physical[0])||physical[0]),last=byId.get(liveBySource.get(physical.at(-1))||physical.at(-1));
  for(const [owner,role,field] of [[first,'EP1','HREF'],[last,'EP2','TREF']]){const p=owner?.ports.find(x=>x.role===role);if(p){boundaries.add(p.key);terminalRefs.set(p.key,branch.source?.attributes?.[field]||null);branchEnds.set(JSON.stringify([branch.id,field]),p);}}
  for(let i=1;i<physical.length;i++){
   const a=byId.get(liveBySource.get(physical[i-1])||physical[i-1])?.ports.find(p=>p.role==='EP2'),b=byId.get(liveBySource.get(physical[i])||physical[i])?.ports.find(p=>p.role==='EP1');
   if(a&&b)adjacent.set(pair(a.key,b.key),[a,b]);else unresolved.push({branchId:branch.id,from:physical[i-1],to:physical[i],reason:'Missing physical editable port'});
  }
 }
 // Reciprocal branch references or reciprocal CREF/HREF establish junction
 // identity independently of proximity. Never infer an OLET from a TEE label.
 for(const branch of source?.branches||[])for(const field of ['HREF','TREF']){const a=branchEnds.get(JSON.stringify([branch.id,field])),target=branch.source?.attributes?.[field],peer=sourceBranchByName.get(target);if(!a||!target)continue;
  if(peer){for(const end of ['HREF','TREF']){const b=branchEnds.get(JSON.stringify([peer.id,end]));if(b&&peer.source?.attributes?.[end]===branch.name)declared.set(pair(a.key,b.key),{a,b,kind:'reciprocal branch reference'});}}
  else if(field==='HREF'){const c=byId.get(liveBySource.get(target)||target),raw=model.uxmlSource?.graph?.components?.[target]?.rawAttributes?.attributes||{};if(c&&['TEE','EQUAL-TEE','REDUCING-TEE','OLET'].includes(c.type)&&raw.CREF===branch.name){const b=c.ports.find(p=>p.role==='BRANCH_OUT');if(b)declared.set(pair(a.key,b.key),{a,b,kind:'reciprocal declared junction'});else unresolved.push({from:branch.id,to:target,reason:'Declared junction physical branch port missing'});}}
 }
 // For other authored models, only exposed terminal ports are candidates;
 // no invented order from component display names or arbitrary proximity.
 if(!source)for(const p of ports.values())if(!occupied.has(p.key))boundaries.add(p.key);
 return {ports,byId,occupied,existing,occupiedPairs,adjacent,boundaries,terminalRefs,unresolved,declared};
}
export function portCompatibility(a,b){
 if(a.ownerId===b.ownerId)return 'same physical owner';
 if(a.closed||b.closed)return 'closed or protected terminal';
 if(!(a.od>0&&b.od>0))return 'unknown mating outside diameter';
 if(Math.abs(a.od-b.od)>.5)return 'outside diameter mismatch';
 if(a.wall>0&&b.wall>0&&Math.abs((a.od-2*a.wall)-(b.od-2*b.wall))>.5)return 'wall-derived bore mismatch';
 if(!a.normal||!b.normal||a.normal.length!==3||b.normal.length!==3||!a.normal.every(Number.isFinite)||!b.normal.every(Number.isFinite)||Math.abs(Math.hypot(...a.normal)-1)>.001||Math.abs(Math.hypot(...b.normal)-1)>.001||a.normal.reduce((s,n,i)=>s+n*b.normal[i],0)>-.9)return 'facing direction mismatch or unknown';
 return null;
}
// Physical body thickness and interface separation are different quantities.
export function measurePortSeparation(a,b){
 const delta=xyz.map(k=>b.point[k]-a.point[k]),gapMm=Math.hypot(...delta),n=a.normal;
 if(!Array.isArray(n)||n.length!==3||!n.every(Number.isFinite)||!Math.hypot(...n))return {gapMm,axialMm:null,lateralMm:null};
 const length=Math.hypot(...n),projection=delta.reduce((sum,d,i)=>sum+d*n[i]/length,0),axialMm=Math.abs(projection),lateralMm=Math.hypot(...delta.map((d,i)=>d-projection*n[i]/length));
 return {gapMm,axialMm,lateralMm};
}
export function inspectGasketBodies(p){
 return [...p.byId.values()].filter(c=>c.type==='GASKET').map(c=>{
  const a=c.ports.find(x=>x.role==='EP1'),b=c.ports.find(x=>x.role==='EP2'),complete=Boolean(a&&b);
  return {ownerId:c.id,sourceId:c.sourceId,thicknessMm:complete?distance(a.point,b.point):null,portCount:c.ports.length,connectedFaces:[a,b].filter(x=>x&&p.occupied.has(x.key)).length,state:complete?'PHYSICAL_GASKET_BODY':'UNRESOLVED_BODY'};
 });
}

export function inspectTopoFix(model,limit,preparedPorts=null){
 if(!Number.isFinite(limit)||limit<0||limit>25)throw Error('Enter a connection repair limit of 0–25 mm (inclusive)');
 const p=preparedPorts||topofixPortModel(model),findings=[],candidates=new Map(),counts=new Map(),seen=new Set();
 function inspect(a,b,authority,declaredJunction=false){
  const k=pair(a.key,b.key);if(seen.has(k)||a.ownerId===b.ownerId||p.occupiedPairs.has(k))return;seen.add(k);
  const gapMm=distance(a.point,b.point),why=p.occupied.has(a.key)||p.occupied.has(b.key)?'port already connected':gapMm>limit+1e-9?'outside repair limit':declaredJunction?(a.closed||b.closed?'closed or protected terminal':null):portCompatibility(a,b);
  const row={id:k,a:a.key,b:b.key,aType:a.type,bType:b.type,aSource:a.sourceId,bSource:b.sourceId,aOwner:a.ownerId,bOwner:b.ownerId,aPoint:a.point,bPoint:b.point,...measurePortSeparation(a,b),authority,status:why?'REVIEW':'CANDIDATE',reason:why||null};
  findings.push(row);if(!why){candidates.set(k,row);for(const key of [a.key,b.key])counts.set(key,(counts.get(key)||0)+1);}
 }
 for(const {a,b,kind} of p.declared.values())inspect(a,b,kind,kind==='reciprocal declared junction');
 for(const [a,b] of p.adjacent.values())inspect(a,b,'ordered source interface');
 // Spatial shortlist only exposed endpoints; unknown/external declarations
 // remain review, never inferred to be another in-scope branch.
 const cells=new Map(),width=25,cell=q=>xyz.map(k=>Math.floor(q[k]/width));
 const exposed=[...p.ports.values()].filter(q=>!p.occupied.has(q.key)&&p.boundaries.has(q.key)&&!q.closed);
 for(const q of exposed){const k=cell(q.point).join(',');if(!cells.has(k))cells.set(k,[]);cells.get(k).push(q);}
 for(const a of exposed){const c=cell(a.point);for(let x=-2;x<=2;x++)for(let y=-2;y<=2;y++)for(let z=-2;z<=2;z++)for(const b of cells.get([c[0]+x,c[1]+y,c[2]+z].join(','))||[]){if(a.key>=b.key||a.branch===b.branch&&a.branch||distance(a.point,b.point)>limit+1e-9)continue;
  if(p.terminalRefs.get(a.key)||p.terminalRefs.get(b.key))continue;inspect(a,b,'exposed cross-branch interface');
 }}
 for(const row of candidates.values())if(counts.get(row.a)>1||counts.get(row.b)>1){row.status='REVIEW';row.reason='competing compatible counterparts';}
 const duplicates=inspectGeneratedDuplicates(model,p),duplicatePorts=new Set(duplicates.flatMap(d=>d.ports));for(const row of findings)if(duplicatePorts.has(row.a)||duplicatePorts.has(row.b)){row.status='REVIEW';row.reason='Exact source-generated duplicate; use dedicated reconciliation';}
 const observed=new Set(findings.flatMap(f=>[f.a,f.b]));return {duplicates,ports:p.ports.size,portOptions:[...p.ports.values()].filter(q=>!p.occupied.has(q.key)&&!q.closed).map(q=>({key:q.key,type:q.type,sourceId:q.sourceId,role:q.role,point:q.point})),gasketBodies:inspectGasketBodies(p),existing:p.existing,existingSeparations:p.existing.filter(j=>j.gapMm>1e-6).map(j=>({...j,...measurePortSeparation(p.ports.get(j.a),p.ports.get(j.b)),aOwner:p.ports.get(j.a)?.ownerId,bOwner:p.ports.get(j.b)?.ownerId,aSource:p.ports.get(j.a)?.sourceId,bSource:p.ports.get(j.b)?.sourceId})),unresolved:p.unresolved,findings,eligible:findings.filter(f=>f.status==='CANDIDATE'),review:findings.filter(f=>f.status==='REVIEW'),unmatched:exposed.filter(q=>!observed.has(q.key)).map(q=>({key:q.key,sourceId:q.sourceId,declaredReference:p.terminalRefs.get(q.key)||null}))};
}

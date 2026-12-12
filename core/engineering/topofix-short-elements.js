// Adapt XML229 short_elements.py. Explicit selection only; ordinary Autofix
// never removes material. Historical inventory is kept with exact tombstones.
import {topofixPortModel,portCompatibility,portKey} from './topofix-port-audit.js';
const types=new Set(['GASKET','FLANGE','VALVE','INSTRUMENT','REDUCER','COUPLING','UNION']),axes=['x','y','z'],dist=(a,b)=>Math.hypot(...axes.map(k=>a[k]-b[k])),key=r=>JSON.stringify([r.routeId,r.nodeId]);
export function inspectShortElements(model,limitMm){
 if(!Number.isFinite(limitMm)||limitMm<0||limitMm>6)throw Error('Enter explicit removal length 0–6 mm');
 const p=topofixPortModel(model),rows=[],routes=new Map(model.routes.map(r=>[r.id,r])),inline=new Map((model.components||[]).map(c=>[c.id,c])),links=new Map();
 for(const l of model.connections||[])for(const [a,b] of [[l.a,l.b],[l.b,l.a]]){const k=key(a);if(!links.has(k))links.set(k,[]);links.get(k).push({ref:b,id:l.id});}
 const peers=new Map();for(const port of p.ports.values()){if(!peers.has(port.node))peers.set(port.node,[]);peers.get(port.node).push(port);}
 const source=model.uxmlSource?.graph?.components||{};
 for(const owner of p.byId.values()){
  const a=owner.ports.find(q=>q.role==='EP1'),b=owner.ports.find(q=>q.role==='EP2');if(!a||!b)continue;const lengthMm=dist(a.point,b.point);if(lengthMm>limitMm+1e-9)continue;
  const c=inline.get(owner.id),g=c?.geometry||{},r=routes.get(a.ref.routeId),raw=source[owner.sourceId],nearA=links.get(a.node)||[],nearB=links.get(b.node)||[];
  const left=nearA.length===1?(peers.get(key(nearA[0].ref))||[]):[],right=nearB.length===1?(peers.get(key(nearB[0].ref))||[]):[];
  let reason=null;
  if(!types.has(owner.type)||owner.ports.length!==2)reason='Nonstraight or unsupported two-port owner; review';
  else if(!c?.metadata?.stagedPortOwnership||!raw||a.ref.routeId!==b.ref.routeId||r?.nodes.length!==2||r.segments.length||r.engineering?.length)reason='Complete independent staged inline owner required; other owners retained';
  else if(c.fixed||c.locked||c.metadata?.restraints?.length||a.closed||b.closed||a.protectedPort||b.protectedPort)reason='Restraint or closure retained';
  else if(!lengthMm||[g.cp,...(g.uxmlExtraAnchors||[]).map(x=>x.point)].filter(Boolean).some(q=>Math.abs(dist(a.point,q)+dist(q,b.point)-lengthMm)>1e-6))reason='Straight source span not established';
  else if((peers.get(a.node)||[]).length!==1||(peers.get(b.node)||[]).length!==1||left.length!==1||right.length!==1||left[0].ownerId===right[0].ownerId)reason='Both unique surrounding physical ports required';
  else if(dist(left[0].point,a.point)>1e-6||dist(right[0].point,b.point)>1e-6||portCompatibility(left[0],right[0]))reason='Surrounding face or diameter/direction mismatch';
  else if((raw.anchorIds||[]).length!==2)reason='Additional source anchor records; retain for review';
  const rawMass=raw?.rawAttributes?.enrichedAttributes?.componentWeightKg;const weight=Number.isFinite(rawMass)&&rawMass>=0?rawMass:c?.attributes?.['DRY-MASS-KG']??c?.attributes?.['WEIGHT']??null;
  rows.push({id:owner.id,sourceId:owner.sourceId,type:owner.type,lengthMm,lengthBasis:!lengthMm||!types.has(owner.type)||owner.ports.length!==2||reason==='Straight source span not established'?'UNQUALIFIED_SOURCE_SPAN':'SOURCE_STRAIGHT_TWO_PORT_SPAN',eligible:!reason,reason,left:left[0]?.key,right:right[0]?.key,routeId:r?.id,linkIds:[...nearA,...nearB].map(x=>x.id),weight});
 }
 return rows;
}
export function prepareShortDrop(capture,close){
 const {command,originals,components,connections,uxmlSource}=capture,model={routes:originals,components,connections,uxmlSource},fail=reason=>({kind:'network',routes:[],components:[],connections,warnings:[reason+'; original element retained']});
 const row=inspectShortElements(model,command.shortLimitMm).find(r=>r.id===command.ownerId);
 if(!row?.eligible||command.sourceId!==row.sourceId)return fail(row?.reason||'Short owner selection changed');
 const original=uxmlSource.graph,raw=original.components[row.sourceId],receipt={sourceId:row.sourceId,ownerId:row.id,type:row.type,lengthMm:row.lengthMm,lengthBasis:row.lengthBasis,weightRemoved:row.weight,component:raw,anchors:raw.anchorIds.map(id=>original.anchors[id]),links:original.topologyLinks.filter(l=>l.anchorIds.some(id=>raw.anchorIds.includes(id))),authority:'EXPLICIT_SHORT_OWNER_SELECTION'};
 const nextSource={...uxmlSource,graph:{...original,document:{...original.document,topofixRemovals:[...(original.document.topofixRemovals||[]),receipt]}}};
 const middle={...capture,originals:originals.filter(r=>r.id!==row.routeId),components:components.filter(c=>c.id!==row.id),connections:connections.filter(l=>!row.linkIds.includes(l.id)),uxmlSource:nextSource,command:{type:'topoFixClose',findingId:JSON.stringify([row.left,row.right].sort()),limitMm:command.limitMm,connectionId:command.connectionId}};
 const result=close(middle);if(result.warnings?.length||result.connections.length!==middle.connections.length+1)return fail(result.warnings?.join('; ')||'Surrounding closure unavailable');
 return {...result,removedRouteIds:[row.routeId],removedComponentIds:[row.id],uxmlSource:nextSource,topofixRemoval:receipt};
}

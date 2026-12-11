import {routeRecords,connectionRecords} from './network-record-index.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
import {physicalGeometryFields} from './physical-dimensions.js';
import {replaceFixedRecords} from '../../editor/fixed-collection-change.js';
const own=(o,k)=>Object.hasOwn(o||{},k);
const fields=['size','schedule','odMm','wallThicknessMm'];
const aliases={odMm:['odMm','OD_MM','OUTSIDE-DIAMETER'],wallThicknessMm:['wallThicknessMm'],size:['size'],schedule:['schedule']};
const explicit=(p,k)=>aliases[k].some(a=>own(p,a)||own(p?.custom,a));
const pipe=s=>s&&(!s.kind||s.kind==='PIPE');
const key=(r,n)=>JSON.stringify([r,n]);
export function effectivePipeSpecification(route,segment){
 const p=segment.properties||{},values={...route.spec,...p,custom:{...route.spec?.custom,...p.custom}};
 const changed=['size','schedule'].some(k=>own(p,k)&&p[k]!==route.spec?.[k]);
 for(const k of ['odMm','wallThicknessMm'])if(changed&&!explicit(p,k))values[k]=null;
 // Explicit aliases in a local property must take precedence over inherited canonical OD.
 if(!own(p,'odMm')&&explicit(p,'odMm')){
  const local=physicalGeometryFields(p);values.odMm=local.odMm??null;
 }
 const physical=physicalGeometryFields(values);
 return {size:values.size??null,schedule:values.schedule??null,odMm:physical.odMm??null,wallThicknessMm:physical.wallThicknessMm??null};
}
function clearAliases(p,k){for(const a of aliases[k]){delete p[a];if(p.custom)delete p.custom[a];}}
export function writePipeSpecification(segment,values){const properties={...segment.properties,custom:{...segment.properties?.custom}};for(const k of fields){clearAliases(properties,k);if(values[k]!==undefined)properties[k]=values[k];}return {...segment,properties};}
// Traverse pipes and explicit endpoint links, not fitting port closures.
// No implicit connection by proximity and no fabricated catalog dimensions.
export function propagatePipeSpecification({command,originals,connections}){
 const records=routeRecords(originals),root=records.get(command.routeId),idx=root&&routeDependencies(root),source=root?.segments[idx.segments.get(command.segmentId)];
 if(!pipe(source))throw Error('Choose an authored pipe span');
 const values=effectivePipeSpecification(root,source),warnings=[],seenSegments=new Set(),seenNodes=new Set(),queue=[],edits=new Map(),links=connectionRecords(connections);
 if(values.odMm===null||values.wallThicknessMm===null)warnings.push('Source OD or wall thickness missing; unresolved dimensions are not invented');
 function enqueue(r,n){const k=key(r,n);if(!seenNodes.has(k)){seenNodes.add(k);queue.push([r,n]);}}
 function visit(r,s){
  const id=key(r.id,s.id);if(seenSegments.has(id)||!pipe(s))return;seenSegments.add(id);
  const old=effectivePipeSpecification(r,s),p=s.properties||{};
  if(s!==source&&command.overwriteLocal!==true&&fields.some(k=>command.replaceFrom?old[k]!==null&&old[k]!==values[k]&&old[k]!==command.replaceFrom[k]:explicit(p,k)&&old[k]!==values[k])){
   warnings.push('Explicit pipe specification retained at '+r.id+'/'+s.id+'; propagation stopped on this span');return;
  }
  if(s!==source){
   const properties={...p,...(p.custom?{custom:{...p.custom}}:{})};
   for(const k of fields){
    if(values[k]===null&&['size','schedule'].includes(k))continue;
    clearAliases(properties,k);properties[k]=values[k];
   }
   if(fields.some(k=>old[k]!==values[k])||fields.some(k=>!explicit(p,k)&&values[k]!==null)){
    if(!edits.has(r.id))edits.set(r.id,[]);
    edits.get(r.id).push([routeDependencies(r).segments.get(s.id),{...s,properties}]);
   }
  }
  enqueue(r.id,s.from);enqueue(r.id,s.to);
 }
 visit(root,source);
 for(let i=0;i<queue.length;i++){
  const [rid,nid]=queue[i],r=records.get(rid),index=routeDependencies(r);
  for(const sid of index.incident.get(nid)||[])visit(r,r.segments[index.segments.get(sid)]);
  for(const link of links.get(rid)||[]){
   const other=link.a.routeId===rid&&link.a.nodeId===nid?link.b:link.b.routeId===rid&&link.b.nodeId===nid?link.a:null;
   if(!other)continue;const target=records.get(other.routeId);
   if(!target||!routeNode(target,other.nodeId)){warnings.push('Unresolved endpoint link '+link.id+' retained');continue;}
   enqueue(other.routeId,other.nodeId);
  }
 }
 return {kind:'network',routes:originals.filter(r=>edits.has(r.id)).map(r=>({...r,segments:replaceFixedRecords(r.segments,edits.get(r.id))})),components:[],connections,warnings};
}

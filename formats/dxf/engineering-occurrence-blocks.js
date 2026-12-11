// Explicitly opt-in generated occurrences, not guessed identities from
// third-party block names. Only unbound standalone pipe/valve/annotation records.
import {networkMapping,translateConnectedNetwork} from './connected-network-occurrence.js';
export const zero=Object.freeze({x:0,y:0,z:0});
const points=['origin','ep1','ep2','cp','bp'];
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
function detachedOccurrence(c){
 const a=c.attributes||{},m=c.metadata||{},g=c.geometry||{};
 return ['PIPE','VALVE','ANNOTATION'].includes(c.type)&&!a.ROUTE_ID&&!a.ENGINEERING_ATTACHMENT_ID&&!m.source?.routeId&&!m.portRefs&&!m.ports&&!m.attachment&&!m.squarePos&&!m.circleCoord&&finite(g.origin)&&(c.type==='ANNOTATION'||(finite(g.ep1)&&finite(g.ep2)));
}
export function eligibleOccurrences(snapshot){
 const out=new Map();if(snapshot.policy?.exportDxfOccurrenceBlocks!==1||snapshot.sourceGraph||snapshot.sourceComponents?.length||snapshot.model?.reference)return out;
 for(const c of snapshot.model?.components||[]){
  if(!detachedOccurrence(c))continue;
  out.set(c.id,'GLBPCF_OCC_'+(out.size+1));
 }
 return out;
}
export function appendOccurrenceBlock(lines,start,blocks,name,layer){
 const body=lines.splice(start);if(!body.length)return false;
 blocks.push('0','BLOCK','8','0','2',name,'70','0','10','0','20','0','30','0','3',name,...body,'0','ENDBLK','8','0');
 lines.push('0','INSERT','8',layer,'2',name,'10','0','20','0','30','0');return true;
}
export function applyOccurrenceTranslations(project,doc,mapping){
 const rotations=new Map(),shifts=new Map(),ids=new Set(),names=new Set(),inserts=new Map();
 for(const e of doc.entities){if(e.type!=='INSERT')continue;const name=e.attributes.blockName;if(!inserts.has(name))inserts.set(name,[]);inserts.get(name).push(e);}
 for(const [id,name] of mapping){
  if(typeof id!=='string'||!id||typeof name!=='string'||!name||ids.has(id)||names.has(name.toUpperCase()))throw Error('Duplicate or invalid engineering occurrence identity');ids.add(id);names.add(name.toUpperCase());
  const rows=inserts.get(name)||[];
  if(rows.length!==1||!finite(rows[0].geometry.insertionPoint))throw Error('Occurrence missing or ambiguous');
  shifts.set(id,rows[0].geometry.insertionPoint);rotations.set(id,rows[0].geometry.rotation??0);
 }
 if(mapping.some(row=>row[2]==='connected-network')){
  if(mapping.length!==1||mapping[0].length!==3||!networkMapping.every((v,i)=>mapping[0][i]===v))throw Error('Invalid connected network occurrence mapping');
  return translateConnectedNetwork(project,shifts.get(networkMapping[0]),rotations.get(networkMapping[0]));
 }
 const found=new Set();
 const components=project.model.components.map(c=>{
  const delta=shifts.get(c.id);if(!delta)return c;if(found.has(c.id))throw Error('Duplicate engineering component identity');found.add(c.id);
  if(rotations.get(c.id)!==0)throw Error('Detached rotation not supported');
  if(!detachedOccurrence(c))throw Error('Occurrence not eligible for detached translation');
  if(!delta.x&&!delta.y&&!delta.z)return c;
  const g={...c.geometry};for(const k of points)if(finite(g[k]))g[k]={...g[k],x:g[k].x+delta.x,y:g[k].y+delta.y,z:g[k].z+delta.z};
  return {...c,geometry:g};
 });
 if(found.size!==shifts.size)throw Error('Mapped engineering occurrence no longer exists');
 return {...project,model:{...project.model,components}};
}

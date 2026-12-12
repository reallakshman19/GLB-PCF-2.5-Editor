import {prepareGeneratedDuplicate} from './topofix-generated-duplicates.js';
import {prepareShortDrop} from './topofix-short-elements.js';
import {inspectTopoFix,topofixPortModel,portCompatibility} from './topofix-port-audit.js';
import {preparePrescribedSpanEdit} from './connected-span-edit.js';
// Adapt source PIPE > FLANGE > VALVE > ELBOW movement preference to the
// existing native rigid/axis-constrained solver. No Python/XML mutation,
// no aliases that erase a component, no new geometry authority.
const priority={PIPE:0,FLANGE:1,VALVE:2,ELBOW:3,BEND:3};
const key=r=>JSON.stringify([r.routeId,r.nodeId]),zero={x:0,y:0,z:0};
export function prepareTopoFix(capture){
 const {command,originals,components,connections}=capture,model={routes:originals,components,connections,uxmlSource:capture.uxmlSource},fail=reason=>({kind:'network',routes:[],components:[],connections,warnings:[reason+'; original geometry retained']});
 if(command.type==='topoFixDrop')return prepareShortDrop(capture,prepareTopoFix);
 const pmodel=topofixPortModel(model);if(command.type==='topoFixDuplicate')return prepareGeneratedDuplicate(capture,pmodel);
 const report=inspectTopoFix(model,command.limitMm,pmodel),ports=pmodel.ports;let finding=report.eligible.find(f=>f.id===command.findingId);
 if(command.manual===true){const keys=command.portKeys||[],a=ports.get(keys[0]),b=ports.get(keys[1]),witness=report.findings.find(f=>f.id===command.findingId)||report.unmatched.find(f=>f.key===command.findingId);if(!witness||!a||!b||keys.length!==2||!keys.some(k=>k===witness.a||k===witness.b||k===witness.key)||!keys.includes(command.retainKey)||pmodel.occupied.has(a.key)||pmodel.occupied.has(b.key)||portCompatibility(a,b)||!String(command.evidence||'').trim())return fail('Select compatible unoccupied physical ports including a current finding witness and retained endpoint; enter design intent');finding={id:JSON.stringify([...keys].sort()),a:a.key,b:b.key,gapMm:Math.hypot(a.point.x-b.point.x,a.point.y-b.point.y,a.point.z-b.point.z),authority:'USER_SELECTED_SECOND_PASS: '+String(command.evidence).trim()};}
 if(!finding)return fail('TopoFix pair is stale, ambiguous, occupied or incompatible');
 const a=ports.get(finding.a),b=ports.get(finding.b);
 if(!a||!b||a.node===b.node)return fail('Distinct physical ports required');
 if(typeof command.connectionId!=='string'||!command.connectionId||connections.some(l=>l.id===command.connectionId))return fail('Unique transaction identity required');
 const order=[a,b].sort((a,b)=>(priority[a.type]??4)-(priority[b.type]??4)||a.key.localeCompare(b.key)),warnings=[];
 const choices=command.manual?[command.retainKey===a.key?[b,a]:[a,b]]:[order,[order[1],order[0]]];
 for(const [moving,target] of choices){
  if(moving.protectedPort&&finding.gapMm>1e-6){warnings.push('Protected moving port; retained coordinate unchanged');continue;}
  const delta={x:target.point.x-moving.point.x,y:target.point.y-moving.point.y,z:target.point.z-moving.point.z};
  const prescribed=new Map([[key(moving.ref),delta],[key(target.ref),zero]]);
  // Exact unlinked joint needs a link only, not an artificial displacement.
  const result=finding.gapMm<=1e-6?{kind:'network',routes:[],components:[],connections,warnings:[]}:preparePrescribedSpanEdit({originals,components,connections,rootId:moving.ref.routeId,prescribed});
  if(result.warnings?.length){warnings.push(...result.warnings);continue;}
  const routeMap=new Map(originals.map(r=>[r.id,r]));for(const r of result.routes)routeMap.set(r.id,r);
  const point=ref=>routeMap.get(ref.routeId)?.nodes.find(n=>n.id===ref.nodeId),p=point(moving.ref),q=point(target.ref);
  if(!p||!q||Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)>1e-6){warnings.push('Physical joint did not close');continue;}
  // All source inline support candidates are advisory. Preserve their source
  // positions; if an associated pipe moves, review rather than detach a shoe.
  const stations=capture.uxmlSource?.graph?.document?.sjsonInventory?.supportStations?.observations||[],changed=new Set(result.routes.filter(r=>r.segments.length).map(r=>r.id));
  if(result.routes.length&&stations.some(s=>s.candidates?.some(c=>changed.has('uxml:'+encodeURIComponent(c.componentId))))){warnings.push('Source support station associated with moved pipe; review support position');continue;}
  const link={id:command.connectionId,a:{...moving.ref},b:{...target.ref},gapAtLink:Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z),topofix:{policy:command.manual?'USER_SELECTED_SECOND_PASS':'XML229_PORT_CONNECTION_LE_25_MM',sourceCommit:'8603aa311f7211abbd9247cc69c6c81fb771dda2',findingId:finding.id,authority:finding.authority,originalGapMm:finding.gapMm,movingSource:moving.sourceId,targetSource:target.sourceId}};
  return {...result,connections:[...connections,link],warnings:[],topofix:link.topofix};
 }
 return fail([...new Set(warnings)].join('; ')||'Neither physical owner can move under existing engineering constraints');
}

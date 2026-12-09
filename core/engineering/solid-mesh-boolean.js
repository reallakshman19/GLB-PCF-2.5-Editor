import {authoredShellGroups} from './closed-shell-containment.js';
import {materialShells,closedMaterialVolume,separatedShellBounds} from './material-shell-topology.js';
import {separatedByMaterialPlane} from './material-plane-separation.js';
import {booleanBoundaryPolygons} from './mesh-boolean-bsp.js';
import {conformBooleanBoundary,orientedClosedIndices,indexMaterialBoundaries} from './mesh-boolean-output.js';
import {materialBoundaryAreas,measuredBoundaryAreas} from './material-boundary-areas.js';
const local=(rows,origin)=>rows.map(({points})=>({points:points.map(p=>p.map((v,i)=>v-origin[i]))}));
const unresolved=warning=>({complete:false,warning,positions:[],indices:[],volumeM3:null});
export function solidMeshBoolean(a,b,operation,{tolerance=1e-7,maxWork=2000000,measureBoundary=true}={}){
 if(!['union','intersection','difference'].includes(operation))return unresolved('Unknown Boolean operation');
 if(!(tolerance>0&&Number.isFinite(tolerance)&&maxWork>0))return unresolved('Invalid numerical tolerance or work limit');
 let groupsA,groupsB;try{groupsA=authoredShellGroups(a,tolerance);groupsB=authoredShellGroups(b,tolerance);}catch{return unresolved('Invalid source boundary; source geometry retained');}
 if(!groupsA||!groupsB)return unresolved('Input boundary is open or inconsistently oriented; source geometry retained');
 const origin=groupsA[0][0].points[0];let work=0;
 const ctx={eps:tolerance,consume(n){work+=n;if(work>maxWork)throw Error('Configured Boolean work limit reached; source geometry retained');}};
 try{
  const A=materialShells(groupsA.map(g=>local(g,origin)),ctx),B=materialShells(groupsB.map(g=>local(g,origin)),ctx),left=A.rows,right=B.rows,av=A.volume,bv=B.volume;
  if(!(av>tolerance**3&&bv>tolerance**3))return unresolved('Input shell has unresolved material volume');
  // AABB or a strict global projection gap certifies physical separation.
  // Limit optional proof work to a quarter of the remaining existing budget;
  // inconclusive cases continue through the original BSP path.
  const proofBudget=Math.floor((maxWork-work)/4);let proofWork=0;
  const disjoint=separatedShellBounds(A.bounds,B.bounds,0)||separatedByMaterialPlane(left,right,A.bounds,B.bounds,n=>{
   if(proofWork+n>proofBudget)return false;proofWork+=n;ctx.consume(n);return true;
  }),boundaries=operation==='intersection'?[]:operation==='difference'?A.boundaries:[...A.boundaries,...B.boundaries];
  const mesh=disjoint?indexMaterialBoundaries(boundaries,ctx):conformBooleanBoundary(booleanBoundaryPolygons(left,right,operation,ctx),ctx);
  if(!orientedClosedIndices(mesh.indices))return unresolved('Boolean boundary did not resolve to a closed oriented mesh; source geometry retained');
  const faces=[];for(let i=0;i<mesh.indices.length;i+=3)faces.push({points:mesh.indices.slice(i,i+3).map(id=>mesh.points[id])});
  const volume=disjoint?(operation==='intersection'?0:operation==='difference'?av:av+bv):closedMaterialVolume(faces),limit=operation==='union'?av+bv:operation==='difference'?av:Math.min(av,bv),roundoff=Math.max(tolerance**3,limit*1e-7);
  if(!Number.isFinite(volume)||volume< -roundoff||volume>limit+roundoff)return unresolved('Boolean material volume inconsistent with source shells');
  const areas=measureBoundary?(disjoint?{...materialBoundaryAreas(boundaries),boundaryWarnings:[]}:measuredBoundaryAreas(faces,ctx)):{boundaryWarnings:[]};
  const boundaryWarnings=[...areas.boundaryWarnings];
  if(ctx.toleranceSensitive)boundaryWarnings.push('Boolean boundary is tolerance-sensitive; nearby authored distances treated as coincident at '+tolerance+' m. Surface quantities describe the computed boundary, not verified physical contact.');
  return {...areas,boundaryWarnings,boundaryToleranceM:tolerance,complete:true,positions:mesh.points.flatMap(p=>p.map((v,i)=>v+origin[i])),indices:mesh.indices,volumeM3:Math.max(0,volume),work,basis:disjoint?'disjoint oriented closed boundaries; metres, scene XYZ':'oriented BSP tessellated boundary; metres, scene XYZ; normalized exterior and authored cavity winding',inputShells:[groupsA.length,groupsB.length]};
 }catch(e){return unresolved(e.message);}
}
export function booleanMeshObj(result,operation){
 if(!result.complete)throw Error(result.warning);
 const rows=['# Engineering tessellated solid Boolean; coordinates in metres, scene XYZ','# Operation: '+operation,'# Material volume m3: '+result.volumeM3,...(result.boundaryWarnings||[]).map(w=>'# Warning: '+w),'o boolean_'+operation];
 for(let i=0;i<result.positions.length;i+=3)rows.push('v '+result.positions.slice(i,i+3).join(' '));
 for(let i=0;i<result.indices.length;i+=3)rows.push('f '+result.indices.slice(i,i+3).map(v=>v+1).join(' '));
 return rows.join('\n')+'\n';
}

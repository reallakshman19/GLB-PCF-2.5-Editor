import {pcfComponentsToCeg} from '../pcf/pcf-to-ceg.js';
import {deriveStagedBranchPorts,addStagedBranchLinks,stagedSupportStations} from './staged-source-topology.js';
import {hydrateEditableUxml} from '../uxml/editable-uxml-import.js';
import {auditStagedGasketConnectivity} from './staged-gasket-audit.js';
const types={ELBO:'ELBOW',FLAN:'FLANGE',GASK:'GASKET',VALV:'VALVE',REDU:'REDUCER',INST:'INSTRUMENT'};
const pt=p=>p&&['x','y','z'].every(k=>typeof p[k]==='number'&&Number.isFinite(p[k]))?{x:p.x,y:p.y,z:p.z}:null;
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0?n:null;
const equal=(a,b)=>a&&b&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=1e-6;
const mm=s=>typeof s==='string'&&/^\d+(?:\.\d+)?mm$/i.test(s)?Number(s.slice(0,-2)):null;
export function readStagedSjson(input,name='Staged SJSON'){
 const roots=typeof input==='string'?JSON.parse(input):input;if(!Array.isArray(roots)||!roots.length)throw Error('Expected staged SJSON branch array');
 const rows=[],branches=[],components=[],warnings=[],ids=new Set(),counts={};let diagnostics=0;
 function walk(node,branch=null){
  if(!node||typeof node!=='object'||!node.type||!node.name)throw Error('Invalid staged SJSON source record');
  const a=node.attributes||{},e=node.enrichedAttributes||{},type=node.type;
  // Raw REF identifies individual support parts; enriched nodeId may identify their assembly.
  const id=String(a.REF||e.nodeId||a.NAME||node.name);
  if(ids.has(id))throw Error('Duplicate staged SJSON source ID: '+id);ids.add(id);
  counts[type]=(counts[type]||0)+1;diagnostics+=(node.diagnostics||[]).length;
  const source={name:node.name,type,attributes:a,enrichedAttributes:e,diagnostics:node.diagnostics||[],...Object.fromEntries(Object.entries(node).filter(([key])=>!['children','name','type','attributes','enrichedAttributes','diagnostics'].includes(key)))};
  const row={id,name:node.name,type,branch:branch?.id??null,source};rows.push(row);
  if(type==='BRANCH'){branch={id,name:node.name,source,ordered:[]};branches.push(branch);}
  else{
   if(branch)branch.ordered.push(id);
   const origin=pt(a.POS)||pt(a.APOS)||pt(a.LPOS),ep1=pt(a.APOS),ep2=pt(a.LPOS),bp=pt(a.BPOS);
   const g={origin,ep1:type==='SUPPORT'?null:ep1,ep2:type==='SUPPORT'?null:ep2,cp:['ELBO','TEE'].includes(type)?pt(a.POS):null,bp,bore:positive(e.nominalBoreMm)??mm(a.ABORE)??mm(a.LBORE),outletBore:mm(a.LBORE),branchBore:mm(a.BBORE),odMm:positive(e.pipeOdMm),wallThicknessMm:positive(e.wallThicknessMm)};
   const attr={'SOURCE':'STAGED-SJSON','SOURCE-ID':id,'SOURCE-TYPE':type,'PIPELINE-REFERENCE':branch?.name??a.OWNER??'',NAME:a.NAME??node.name,REF:a.REF??id,DESCRIPTION:a.DTXR??'',MATERIAL:a.MTXX??e.material??'',CREF:a.CREF??'',HREF:a.HREF??'',TREF:a.TREF??''};
   if(g.bore!=null)attr.SIZE=String(g.bore);if(g.odMm!=null)attr.OD_MM=g.odMm;if(g.wallThicknessMm!=null)attr.WALL_THICKNESS_MM=g.wallThicknessMm;if(e.schedule!=null)attr.SCHEDULE=e.schedule;
   const missing=[...(e.missing||[])];if(!origin&&!ep1&&!ep2)missing.push('coordinates');if(a.CREF&&!bp)missing.push('unresolved branch-port geometry');
   if(missing.length)warnings.push(id+': '+missing.join(', '));
   if(origin||ep1||ep2)components.push({id,type:types[type]||type,label:node.name,geometry:g,attributes:attr,metadata:{source:{...source,id},warnings:missing}});
  }
  for(const child of node.children||[])walk(child,branch);
 }
 roots.forEach(x=>walk(x));
 const derivedPorts=deriveStagedBranchPorts(rows,branches,components);
 const {graph}=pcfComponentsToCeg(components,{name,graphOnly:true});graph.document.sourceFormat='STAGED-SJSON';graph.document.sjsonInventory={counts,rows:rows.map(({id,name,type,branch,source})=>({id,name,type,branch,...(type==='BRANCH'||!components.some(c=>c.id===id)?{source}:{})})),branches,diagnostics};
 const byId=new Map(components.map(c=>[c.id,c])),anchor=(id,role)=>graph.components[id]?.anchorIds.map(k=>graph.anchors[k]).find(a=>a.role===role);
 // Branch sequence is explicit in source. Connect only exact adjacent source ports;
 // support rows are annotations, not physical run breaks. Keep zero-length fittings
 // and cross-scope CREF unresolved rather than inventing port geometry.
 for(const b of branches){
  const ordered=b.ordered.filter(id=>byId.get(id)?.type!=='SUPPORT');
  for(let i=1;i<ordered.length;i++){
   const left=anchor(ordered[i-1],'EP2'),right=anchor(ordered[i],'EP1');
   if(left&&right&&equal(left.point,right.point))graph.topologyLinks.push({id:'sjson-sequence:'+b.id+':'+i,anchorIds:[left.id,right.id],metadata:{source:'STAGED-SJSON_BRANCH_ORDER',branchId:b.id}});
  }
 }
 const branchLinks=addStagedBranchLinks(graph,rows,branches);
 const gasketConnectivity=auditStagedGasketConnectivity(rows,branches,graph);graph.document.sjsonInventory.gasketConnectivity=gasketConnectivity;
 for(const gap of gasketConnectivity.gaps)warnings.push('Source port gap '+gap.gapMm.toFixed(3)+' mm: '+gap.from+' → '+gap.to+'; coordinates retained');
 for(const end of gasketConnectivity.terminal)if(end.status!=='explicit-source-link')warnings.push('Gasket '+end.id+' '+end.end+': '+end.status+'; terminal retained');
 const branchByName=new Map(branches.map(b=>[b.name,b])),relations=[],supportGroups=new Map();
 for(const row of rows){const a=row.source.attributes;for(const field of ['HREF','TREF','CREF']){if(typeof a[field]!=='string'||!a[field])continue;const target=branchByName.get(a[field])?.id??(ids.has(a[field])?a[field]:null);relations.push({from:row.id,field,sourceTarget:a[field],target,status:target?'source-reference-retained':'outside-source-scope'});if(!target)warnings.push(row.id+': '+field+' points outside imported source');}if(row.type==='SUPPORT'){const tag=String(a.SUPPORT_TAG||a.NAME||row.id).replace(/\/SREF$/,'');const key=JSON.stringify([row.branch,tag]),g=supportGroups.get(key)||{branch:row.branch,tag,sourceIds:[]};g.sourceIds.push(row.id);supportGroups.set(key,g);}}
 graph.document.sjsonInventory.relations=relations;graph.document.sjsonInventory.supportGroups=[...supportGroups.values()];graph.document.sjsonInventory.derivedPorts=derivedPorts;graph.document.sjsonInventory.explicitBranchLinks=branchLinks.map(l=>l.id);graph.document.sjsonInventory.supportStations=stagedSupportStations(rows,branches,graph.document.sjsonInventory.supportGroups);
 for(const c of Object.values(graph.components))c.sourceRef={...c.sourceRef,format:'STAGED-SJSON'};
 const hydrated=hydrateEditableUxml({ceg:graph,components},name,{takeOwnership:true});
 return {...hydrated,warnings:[...warnings,...hydrated.warnings],inventory:{count:rows.length,counts,branches:branches.length,diagnostics,sourceLinks:graph.topologyLinks.length}};
}

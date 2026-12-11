import {createEmptyRoute,createRouteNode} from '../../editor/route-contract.js';
import {engineeringPropertiesFromAttributes} from '../../core/engineering/engineering-properties.js';
import {physicalGeometryFields} from '../../core/engineering/physical-dimensions.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const d=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2});
const num=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):undefined;
const fields={SUBTYPE:'subtype',FACING:'facing',ENDTYPE:'endType',LENGTH:'length',BRANCH_LENGTH:'branchLength',BRANCH_SIZE:'branchSize',WEIGHT:'weight',STANDARD:'standard',ANGLE:'angle',CLASS:'rating',MATCHKEY:'matchKey','CATALOGUE-RECORD-ID':'catalogueRecordId','CATALOGUE-SOURCE':'catalogueSource','CATALOGUE-REVISION':'revision','CATALOGUE-VERSION':'datasetVersion'};
const structuredFields={'CATALOGUE-FIELD-SOURCES':'catalogueFieldSources','CATALOGUE-OVERRIDES':'catalogueOverrides'};
const internal=new Set(['SOURCE','ROUTE_ID','SEGMENT_ID','PREV_SEGMENT_ID','NEXT_SEGMENT_ID','ENGINEERING_ATTACHMENT_ID','ENGINEERING-PORTS','ENGINEERING-PORT-REFS','ENGINEERING-ATTACHMENT','ENGINEERING-RESTRAINTS','ENGINEERING-PLACEMENT-STATUS','TYPE','PIPELINE-REFERENCE','COMPONENT','NPS','DN','BORE','BRANCH_BORE','NAME',...Object.keys(fields),...Object.keys(structuredFields),'PROVENANCE','ENGINEERING-WARNING']);
// Fitting route owns only actual port nodes and one attachment, never invented pipe.
export function promoteImportedFittings({ceg,components,routes,inline,occurrences,ports,owners,used}){
 const linked=new Map();
 for(const l of ceg.topologyLinks||[]){
  const ids=[...new Set(l.anchorIds||[])];if(ids.length!==2)continue;
  for(const [a,b] of [[ids[0],ids[1]],[ids[1],ids[0]]]){if(!linked.has(a))linked.set(a,new Set());linked.get(a).add(b);}
 }
 const moved=new Set();
 for(const c of components){
  if(!['VALVE','FLANGE','REDUCER','TEE'].includes(c.type)||!occurrences.has(c.id))continue;
  const a=c.attributes||{},g=c.geometry||{},record=ceg.components[c.id];
  if(/BLIND|ECCENTRIC|ECC\b/i.test(a.SUBTYPE||'')||a['ENGINEERING-CLOSURE'])continue;
  const required=c.type==='TEE'?['EP1','EP2','BRANCH_OUT']:['EP1','EP2'],anchors={};
  for(const role of required){const ids=(record.anchorIds||[]).filter(id=>owners.get(id)?.role===role);if(ids.length===1)anchors[role]=ids[0];}
  if(required.some(role=>!anchors[role]))continue;
  if(required.some(role=>{const id=anchors[role],peers=linked.get(id),p=owners.get(id)?.point;if(peers?.size!==1||!finite(p))return true;const q=owners.get([...peers][0]);return q?.id===c.id||!finite(q?.point)||d(p,q.point)>1e-6;}))continue;
  const p=owners.get(anchors.EP1).point,q=owners.get(anchors.EP2).point,centre=midpoint(p,q);
  if(!(d(p,q)>1e-6))continue;
  if(c.type==='TEE'&&(g.cp&&d(g.cp,centre)>1e-6||d(owners.get(anchors.BRANCH_OUT).point,centre)<=1e-6))continue;
  // A non-tee construction point may have a source-specific meaning; do not
  // promote it into a fitting route that only owns two physical endpoints.
  if((record.anchorIds||[]).some(id=>!required.includes(owners.get(id)?.role)&&(c.type!=='TEE'||owners.get(id)?.role!=='CP')))continue;
  const {values,custom}=engineeringPropertiesFromAttributes(a),payload={...values,...physicalGeometryFields(g)};
  for(const [key,field] of Object.entries(fields))if(a[key]!=null&&a[key]!==''){const v=['length','branchLength','weight','angle'].includes(field)?num(a[key]):a[key];if(v!==undefined)payload[field]=v;}
  for(const [key,field] of Object.entries(structuredFields))if(typeof a[key]==='string')try{const v=JSON.parse(a[key]);if(v&&typeof v==='object'&&!Array.isArray(v))payload[field]=v;}catch{}
  payload.custom=Object.fromEntries(Object.entries(custom).filter(([k])=>!internal.has(k)));
  payload.id=c.id;payload.component=c.type;payload.name=a.NAME??c.label;payload.pipelineRef=a['PIPELINE-REFERENCE']??record.layerId;payload.provenance='UXML';
  if(payload.length===undefined&&payload.faceToFaceMm!==undefined)payload.length=payload.faceToFaceMm;
  let rid='uxml-fitting:'+encodeURIComponent(c.id),n=0;while(used.has(rid))rid='uxml-fitting:'+encodeURIComponent(c.id)+':'+ ++n;
  used.add(rid);const r=createEmptyRoute(rid,{}),ref={EP1:'runIn',EP2:'runOut',BRANCH_OUT:'branch'},portRefs={};
  for(const role of required){const id=anchors[role],p=owners.get(id).point,node=ref[role];r.nodes.push(createRouteNode(node,p.x,p.y,p.z));portRefs[node]=node;ports.set(id,{routeId:rid,nodeId:node});}
  r.engineering=[{id:c.id,type:c.type,ports:portRefs,anchor:null,lastPoint:centre,payload:{...payload,routeId:rid},uxmlImported:true,uxmlSourceBore:g.bore??null,uxmlSourceBranchBore:g.branchBore??null,uxmlSourceOutletBore:g.outletBore??null,uxmlSourceOdMm:g.odMm??null,uxmlSourceBranchOdMm:g.branchOdMm??null,uxmlSourceOutletOdMm:g.reducerSmallOdMm??null}];
  routes.push(r);moved.add(c.id);occurrences.delete(c.id);
 }
 for(let i=inline.length-1;i>=0;i--)if(moved.has(inline[i].id))inline.splice(i,1);
}

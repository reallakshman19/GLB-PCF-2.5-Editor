import test from 'node:test';
import assert from 'node:assert/strict';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {readEngineeringDxfProject} from '../formats/dxf/engineering-project-record.js';
import {createInferredNodeIndex} from '../formats/dxf/semantic/inferred-node-index.js';
import {contextCompatibility} from '../data/catalogue/discovery.js';
const n=(id,x,y,z)=>({id,x,y,z});
function route(id,record,schedule){return {id,spec:{size:'150',schedule,catalogueRecordId:record,odMm:168.3,wallThicknessMm:schedule==='40'?7.11:10.97},nodes:[n('a',0,0,1000),n('b',3000,0,5000)],segments:[{id:'p',from:'a',to:'b',kind:'PIPE'}],engineering:[]};}
const model={routes:[route('A','PCD-A','40'),route('B','PCD-B','80')],components:[],guides:[],connections:[]};
test('intelligent DXF preserves distinct catalogue identities, XYZ and intentionally disconnected routes',()=>{
 const result=serializeEngineeringExport('dxf',{model});
 assert.equal(result.metrics.projectMetadata,1,result.warnings.join('; '));
 assert.match(result.text,/0\nXRECORD\n/);
 assert.match(result.text,/0\nLINE\n|0\nMESH\n/);
 const restored=readEngineeringDxfProject(result.text);
 assert.deepEqual(restored.project?.model,model,restored.warnings.join('; '));
 assert.notEqual(restored.project.model.routes[0].spec.catalogueRecordId,restored.project.model.routes[1].spec.catalogueRecordId);
 assert.equal(restored.project.model.connections.length,0);
});
test('changed drawing, corrupted metadata and ordinary DXF are not exact project',()=>{
 const result=serializeEngineeringExport('dxf',{model});
 const altered=result.text.replace('3000','3001');
 assert.notEqual(altered,result.text);
 assert.equal(readEngineeringDxfProject(altered).project,null);
 assert.equal(readEngineeringDxfProject(result.text.replace('PCD-A','PCD-X')).project,null);
 assert.equal(readEngineeringDxfProject('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n').project,null);
 assert.deepEqual(readEngineeringDxfProject(result.text.replace(/\n/g,'\r\n')).project.model,model);
});
test('catalogue context compares facing, end type and branch size without inventing grade',()=>{
 const c=contextCompatibility({size:'150',facing:'RF',endType:'BW',branchSize:'80'},{SIZE:'150',FACING:'RTJ','END-TYPE':'SW','BRANCH-SIZE':'100','MATERIAL-GRADE':'A105'});
 assert.deepEqual(c.conflicts,['Facing','End type','Branch nominal size']);assert.deepEqual(c.unknown,['Material grade']);assert.deepEqual(c.matches,['Nominal size']);
});
test('indexed inference preserves earliest match and separates elevations',()=>{
 const a=createInferredNodeIndex(1),p=(x,y,z)=>({x,y,z});
 const one=a.findOrCreate(p(-0.9,0,0)),two=a.findOrCreate(p(0.9,0,0));
 assert.notEqual(one,two);assert.equal(a.findOrCreate(p(0,0,0)),one);assert.notEqual(a.findOrCreate(p(0,0,10)),one);
});
test('indexed inference equals linear scan across mixed negative coordinates and tolerance edges',()=>{
 const a=createInferredNodeIndex(0.25),nodes=[];
 for(let i=0;i<1500;i++){
  const p={x:(i%37-18)*0.24,y:(i%13-6)*0.26,z:(i%17-8)*0.23};
  let k=nodes.findIndex(n=>['x','y','z'].every(c=>Math.abs(n[c]-p[c])<=0.25));
  if(k<0){k=nodes.length;nodes.push(p);}
  assert.equal(a.findOrCreate(p),'NODE-'+String(k+1).padStart(3,'0'));
 }
 assert.equal(a.nodes.length,nodes.length);
});
for(const size of [10000,50000,100000])test('bounded indexed inference mixed XYZ '+size,()=>{
 const a=createInferredNodeIndex(0.01),start=performance.now();
 for(let i=0;i<size;i++)a.findOrCreate({x:i%200*50,y:Math.floor(i/200)%20*50,z:Math.floor(i/4000)*50});
 assert.equal(a.nodes.length,size);assert.ok(a.comparisons<size*10);
 console.log('IR16_INFERENCE_SCALE',JSON.stringify({size,ms:performance.now()-start,comparisons:a.comparisons}));
});

import {createDiscoveryIndex,nominalMatches} from '../data/catalogue/discovery.js';
import {applyOccurrenceTranslations} from '../formats/dxf/engineering-occurrence-blocks.js';
import {createLatestPreviewQueue} from '../js/ui/latest-preview-queue.js';
test('IR21 explicit NPS entry and compatible discovery keep unknown separate from conflict',()=>{
 const rows=[{id:'a',size:'150',nominalNps:'6',rating:'150'},{id:'b',size:'150',nominalNps:'6',rating:'300'},{id:'c',size:'150',nominalNps:'6'}];
 assert.equal(nominalMatches('6"',rows[0]),true);
 assert.equal(nominalMatches('6',rows[0]),false);
 const index=createDiscoveryIndex(rows),query={size:'6"',context:{RATING:'150'}};
 assert.equal(index(query).length,3);
 const filtered=index({...query,compatibleOnly:true});
 assert.deepEqual(filtered.map(x=>x.row.id),['a','c']);assert.deepEqual(filtered[1].compatibility.unknown,['Pressure class']);
});
const point=(x,y,z)=>({x,y,z});
const occurrence={id:'valve',type:'VALVE',geometry:{origin:point(10,20,30),ep1:point(0,20,30),ep2:point(20,20,30)},attributes:{'CATALOGUE-RECORD-ID':'source-valve'}};
const occurrenceDoc={entities:[{type:'INSERT',attributes:{blockName:'B'},geometry:{insertionPoint:point(1,2,3)}}]};
test('IR21 native translation preserves authored geometry, catalogue identity and input',()=>{
 const p={model:{components:[occurrence]}},out=applyOccurrenceTranslations(p,occurrenceDoc,[['valve','B']]);
 assert.deepEqual(out.model.components[0].geometry.ep1,point(1,22,33));assert.equal(out.model.components[0].attributes['CATALOGUE-RECORD-ID'],'source-valve');assert.deepEqual(p.model.components[0].geometry.ep1,point(0,20,30));
});
test('IR21 duplicate mapping and duplicate engineering identities cannot be translated',()=>{
 assert.throws(()=>applyOccurrenceTranslations({model:{components:[occurrence]}},occurrenceDoc,[['valve','B'],['other','B']]),/Duplicate/);
 assert.throws(()=>applyOccurrenceTranslations({model:{components:[occurrence,occurrence]}},occurrenceDoc,[['valve','B']]),/Duplicate/);
});
test('IR21 linked occurrence cannot be translated as standalone',()=>{
 const linked={...occurrence,attributes:{...occurrence.attributes,ROUTE_ID:'route'}};
 assert.throws(()=>applyOccurrenceTranslations({model:{components:[linked]}},occurrenceDoc,[['valve','B']]),/not eligible/);
});
test('IR21 real queue executes first and latest, never stale pending work',async()=>{
 const q=createLatestPreviewQueue(),ran=[],published=[];
 let release,done;
 const first=new Promise(r=>{release=r;}),last=new Promise(r=>{done=r;});
 q.submit(async()=>{ran.push(1);await first;return 1;},v=>published.push(v),assert.fail);
 q.submit(()=>{ran.push(2);return 2;},v=>published.push(v),assert.fail);
 q.submit(()=>{ran.push(3);return 3;},v=>{published.push(v);done();},assert.fail);
 release();await last;
 assert.deepEqual(ran,[1,3]);assert.deepEqual(published,[3]);
});
test('IR21 closing preview clears pending and suppresses stale completion',async()=>{
 const q=createLatestPreviewQueue(),seen=[];let release,finished;
 const first=new Promise(r=>{release=r;}),done=new Promise(r=>{finished=r;});
 q.submit(async()=>{await first;return 1;},v=>seen.push(v),assert.fail);
 q.submit(()=>2,v=>seen.push(v),assert.fail);q.clear();
 q.submit(()=>3,v=>{seen.push(v);finished();},assert.fail);
 release();await done;assert.deepEqual(seen,[3]);
});

import {pruneStaleFittingEntries} from '../js/renderer/pending-fitting-entries.js';
test('IR22 stale renderer entries cannot keep an empty live worker drain running',()=>{
 const prior={id:'old'},current={id:'new'},pending=new Map([['old',prior],['new',current]]);
 assert.equal(pruneStaleFittingEntries(pending,e=>e===current),1);assert.deepEqual([...pending.values()],[current]);
 assert.equal(pruneStaleFittingEntries(pending,()=>false),1);assert.equal(pending.size,0);
});

import {takeCurrentFittingEntries} from '../js/renderer/pending-fitting-entries.js';
for(const count of [10000,50000,100000])test('IR23 bounded fitting queue traversal '+count,()=>{
 const pending=new Map(Array.from({length:count},(_,i)=>[i,{id:i,stale:i%7===0}]));let visits=0,prior=-1,selected=0;
 while(pending.size){const batch=takeCurrentFittingEntries(pending,e=>{visits++;return !e.stale;},64);assert.ok(batch.length<=64);for(const e of batch){assert.ok(e.id>prior);prior=e.id;selected++;pending.delete(e.id);}}
 assert.equal(visits,count);assert.equal(selected,count-Math.ceil(count/7));console.log('IR23_QUEUE '+JSON.stringify({count,visits,selected}));
});

import {eligibleConnectedNetwork,translateConnectedNetwork,networkMapping} from '../formats/dxf/connected-network-occurrence.js';
const rigidModel={routes:[{id:'A',nodes:[n('a',0,0,0),n('b',1000,0,0)],segments:[{id:'p',from:'a',to:'b',kind:'PIPE'}],spec:{size:'100',odMm:114.3,wallThicknessMm:6.02}},{id:'B',nodes:[n('a',1000,0,0),n('b',1000,0,1000)],segments:[{id:'p',from:'a',to:'b',kind:'PIPE'}],spec:{size:'100',odMm:114.3,wallThicknessMm:6.02}}],components:[],guides:[],connections:[{id:'AB',a:{routeId:'A',nodeId:'b'},b:{routeId:'B',nodeId:'a'}}]};
test('IR24 opt-in connected network native export retains exact source topology and translation',()=>{
 assert.equal(eligibleConnectedNetwork(rigidModel),true);
 const x=serializeEngineeringExport('dxf',{model:rigidModel,policy:{exportDxfConnectedNetworkBlock:1}});assert.match(x.text,/GLBPCF_CONNECTED_NETWORK/);assert.deepEqual(readEngineeringDxfProject(x.text).project.model,rigidModel);
 const result=applyOccurrenceTranslations({model:rigidModel},{entities:[{type:'INSERT',attributes:{blockName:networkMapping[1]},geometry:{insertionPoint:point(25,-50,100)}}]},[[...networkMapping]]);
 assert.deepEqual(result.model.routes[0].nodes[1],n('b',1025,-50,100));assert.deepEqual(result.model.routes[1].nodes[0],n('a',1025,-50,100));assert.deepEqual(result.model.connections,rigidModel.connections);
 assert.deepEqual(result.model.routes[1].spec,rigidModel.routes[1].spec);assert.deepEqual(rigidModel.routes[0].nodes[1],n('b',1000,0,0));
});
test('IR24 fixed, unresolved, displaced or disconnected network cannot obtain rigid external authority',()=>{
 for(const modify of [m=>m.routes[0].nodes[0].fixed=true,m=>m.routes[0].nodes[0].elevationBasis='UNRESOLVED',m=>m.routes[0].nodes[1].x++,m=>m.connections=[],m=>m.guides.push({id:'g'})]){
  const m=structuredClone(rigidModel);modify(m);assert.equal(eligibleConnectedNetwork(m),false);assert.throws(()=>translateConnectedNetwork({model:m},point(0,0,100)),/not authorized/);
 }
});

test('IR25 route adjacency cannot disguise an internally disconnected pipe island',()=>{
 const m=structuredClone(rigidModel);m.routes[0].nodes.push(n('island1',10,50,0),n('island2',20,50,0));m.routes[0].segments.push({id:'isolated',from:'island1',to:'island2',kind:'PIPE'});assert.equal(eligibleConnectedNetwork(m),false);
});

import {createAuthoredEquipmentShell,createAuthoredNozzle} from '../core/engineering/authored-nozzle.js';
import {radialShellJoint} from '../core/engineering/radial-shell-joint.js';
test('IR30 explicit radial shell joint computes real cylinder footprint and survives DXF project recovery',()=>{const shell=createAuthoredEquipmentShell({id:'S1',equipment:'V1',start:point(0,0,0),end:point(0,0,3000),odMm:2000,wallThicknessMm:12}),nozzle=createAuthoredNozzle({id:'N1',tag:'N1',shell,face:point(1500,0,1500),odMm:200,wallThicknessMm:8});assert.deepEqual(nozzle.geometry.ep1,point(1000,0,1500));assert.equal(nozzle.metadata.shellJoint.shellId,'S1');assert.equal(nozzle.metadata.shellJoint.neckProjectionMm,500);assert.ok(Math.abs(nozzle.metadata.shellJoint.saddleDepthMm-(1000-Math.sqrt(990000)))<1e-8);const model={routes:[],connections:[],guides:[],components:[shell,nozzle]},x=serializeEngineeringExport('dxf',{model});assert.deepEqual(readEngineeringDxfProject(x.text).project.model,model);});
test('IR30 radial shell surface rejects internal face, end-edge intersection and oversized footprint',()=>{const s=createAuthoredEquipmentShell({id:'S',equipment:'V',start:point(0,0,0),end:point(0,0,3000),odMm:2000});for(const [p,od] of [[point(500,0,1000),200],[point(1500,0,20),200],[point(1500,0,1500),2100]])assert.throws(()=>radialShellJoint(s,p,od),/footprint/);assert.equal(radialShellJoint(s,point(1500,0,1500),200).shellWallThicknessMm,null);});

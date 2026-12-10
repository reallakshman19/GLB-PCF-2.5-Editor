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

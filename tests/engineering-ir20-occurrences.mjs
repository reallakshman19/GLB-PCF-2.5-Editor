import {writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {readEngineeringDxfProject} from '../formats/dxf/engineering-project-record.js';
const dir=process.argv[2],p=(x,y,z)=>({x,y,z}),model={routes:[],guides:[],connections:[],components:[{id:'tag',type:'ANNOTATION',geometry:{origin:p(100,200,300)},attributes:{text:'TAG-100',dxfTextHeight:20}},{id:'valve',type:'VALVE',geometry:{origin:p(1000,0,100),ep1:p(900,0,100),ep2:p(1100,0,100),odMm:114.3,wallThicknessMm:6.02},attributes:{'CATALOGUE-RECORD-ID':'authored-valve','SIZE':'100'}},{id:'detached-pipe',type:'PIPE',geometry:{origin:p(400,500,600),ep1:p(400,500,600),ep2:p(3400,500,2100),odMm:114.3,wallThicknessMm:6.02},attributes:{'CATALOGUE-RECORD-ID':'authored-pipe','SIZE':'100'}}]};
const connected={routes:[{id:'A',nodes:[{id:'a',...p(0,0,3000)},{id:'b',...p(3000,0,3000)}],segments:[{id:'p',from:'a',to:'b',kind:'PIPE'}],spec:{size:'100',odMm:114.3,wallThicknessMm:6.02}},{id:'B',nodes:[{id:'a',...p(3000,0,3000)},{id:'b',...p(3000,0,6000)}],segments:[{id:'p',from:'a',to:'b',kind:'PIPE'}],spec:{size:'100',odMm:114.3,wallThicknessMm:6.02}}],components:[],guides:[],connections:[{id:'AB',a:{routeId:'A',nodeId:'b'},b:{routeId:'B',nodeId:'a'}}]};
if(process.argv[3]==='verify'){
 for(const name of ['rewrite','translation','definition','duplicate','rotation','removed','pipe-translation','scale','hidden-insert','thick-insert']){
  const result=readEngineeringDxfProject(readFileSync(join(dir,'ir20-'+name+'.dxf'),'utf8'));
  if(name==='rewrite')assert.deepEqual(result.project?.model,model,result.warnings.join('; '));
  else if(name==='translation'){assert.ok(result.project,result.warnings.join('; '));const [tag,valve]=result.project.model.components;assert.deepEqual(tag,model.components[0]);assert.deepEqual(valve.geometry.ep1,p(925,50,175));assert.deepEqual(valve.geometry.ep2,p(1125,50,175));assert.equal(valve.attributes['CATALOGUE-RECORD-ID'],'authored-valve');}
  else if(name==='pipe-translation'){assert.ok(result.project,result.warnings.join('; '));const pipe=result.project.model.components[2];assert.deepEqual(pipe.geometry.ep1,p(410,480,630));assert.deepEqual(pipe.geometry.ep2,p(3410,480,2130));assert.equal(pipe.geometry.odMm,114.3);assert.equal(pipe.attributes['CATALOGUE-RECORD-ID'],'authored-pipe');assert.deepEqual(result.project.model.components.slice(0,2),model.components.slice(0,2));}
  else assert.equal(result.project,null,name);
  console.log('IR20_OCCURRENCE '+JSON.stringify({name,result:'PASS'}));
 }
 for(const name of ['network-rewrite','network-translation','network-scale','network-body-edit']){
  const result=readEngineeringDxfProject(readFileSync(join(dir,'ir24-'+name+'.dxf'),'utf8'));
  if(name==='network-rewrite')assert.deepEqual(result.project?.model,connected,result.warnings.join('; '));
  else if(name==='network-translation'){const expected=structuredClone(connected);for(const r of expected.routes)for(const n of r.nodes){n.x+=25;n.y-=50;n.z+=100;}assert.deepEqual(result.project?.model,expected,result.warnings.join('; '));}
  else assert.equal(result.project,null,name);
  console.log('IR24_NETWORK '+JSON.stringify({name,result:'PASS'}));
 }
}else{const net=serializeEngineeringExport('dxf',{model:connected,policy:{exportDxfConnectedNetworkBlock:1}});assert.equal(net.metrics.projectMetadata,1);assert.deepEqual(readEngineeringDxfProject(net.text).project?.model,connected);writeFileSync(join(dir,'ir24-network-original.dxf'),net.text);const result=serializeEngineeringExport('dxf',{model,policy:{exportDxfOccurrenceBlocks:1,exportDxfFittingMeshes:0}});assert.equal(result.metrics.projectMetadata,1);assert.deepEqual(readEngineeringDxfProject(result.text).project?.model,model);writeFileSync(join(dir,'ir20-original.dxf'),result.text);}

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

import {createCatalogueLibrary,createDesignerCatalogueResolver} from '../data/catalogue/library.js';
import {createMasterDbStore} from '../data/masterdb-store.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {planCatalogueRiser,riserCommands} from '../hud/catalogue-riser.js';
if(process.argv[3]!=='verify'){
 const lib=createCatalogueLibrary({read:async name=>JSON.parse(readFileSync(new URL('../data/catalogue/snapshot/'+name,import.meta.url),'utf8'))}),rows=await lib.loadFamily('FITTING'),row=rows.find(r=>r.component==='ELBOW'&&r.angle===90&&r.centerToEnd>0&&r.centerToEnd<1000&&r.odMm>0&&r.size&&!lib.hasConflict(r.id));assert.ok(row);
 const resolver=createDesignerCatalogueResolver(createMasterDbStore(),lib),q=Object.fromEntries(['component','subtype','size','rating','schedule','endType','facing','angle','branchSize'].filter(k=>row[k]!=null&&row[k]!=='').map(k=>[k,row[k]])),hit=resolver.resolveComponent({...q,recordId:row.id});assert.ok(hit.ok);
 const e=createRouteEngine();e.createPolyline([p(0,0,3000),p(3000,0,3000)],{size:row.size,schedule:row.schedule,odMm:row.odMm});
 const start=e.getRoutes()[0],plan=planCatalogueRiser(start,{riseMm:3000,lateralMm:4000,runMm:3000,cornerMode:'catalogue',elbowRecordId:row.id});await e.executePrepared(riserCommands(start,plan,hit));const first=e.getRoutes()[0],end=first.nodes.at(-1);
 assert.equal(first.engineering.length,2);assert.ok(first.engineering.every(f=>f.ports&&f.payload.catalogueRecordId===row.id));
 const second={id:'continuation',nodes:[{id:'a',...p(end.x,end.y,end.z)},{id:'b',...p(end.x+3000,end.y,end.z)}],segments:[{id:'p',from:'a',to:'b',kind:'PIPE'}],spec:first.spec};
 const fixture={routes:[first,second],components:[],guides:[],connections:[{id:'AB',a:{routeId:first.id,nodeId:end.id},b:{routeId:second.id,nodeId:'a'}}]};
 const x=serializeEngineeringExport('dxf',{model:fixture,policy:{exportDxfConnectedNetworkBlock:1}});assert.match(x.text,/GLBPCF_CONNECTED_NETWORK/);assert.deepEqual(readEngineeringDxfProject(x.text).project.model,fixture);writeFileSync(join(dir,'ir25-elbow-original.dxf'),x.text);writeFileSync(join(dir,'ir25-elbow-expected.json'),JSON.stringify(fixture));e.dispose();
}else{
 const expected=JSON.parse(readFileSync(join(dir,'ir25-elbow-expected.json'),'utf8'));
 for(const name of ['rewrite','translation','scale','duplicate']){
  const result=readEngineeringDxfProject(readFileSync(join(dir,'ir25-elbow-'+name+'.dxf'),'utf8'));
  if(name==='rewrite')assert.deepEqual(result.project?.model,expected,result.warnings.join('; '));
  else if(name==='translation'){const moved=structuredClone(expected);for(const r of moved.routes){for(const n of r.nodes){n.x+=25;n.y-=50;n.z+=100;}for(const f of r.engineering||[]){f.lastPoint.x+=25;f.lastPoint.y-=50;f.lastPoint.z+=100;}}assert.deepEqual(result.project?.model,moved,result.warnings.join('; '));}
  else assert.equal(result.project,null,name);
  console.log('IR25_ELBOW_NETWORK '+JSON.stringify({name,result:'PASS'}));
 }
}

if(process.argv[3]==='verify'){
 const expected=JSON.parse(readFileSync(join(dir,'ir25-elbow-expected.json'),'utf8')),actual=readEngineeringDxfProject(readFileSync(join(dir,'ir26-elbow-rotation.dxf'),'utf8'));
 assert.ok(actual.project,actual.warnings.join('; '));const out=actual.project.model;
 assert.deepEqual(out.connections,expected.connections);
 for(const [i,r] of expected.routes.entries()){
  const next=out.routes[i];assert.deepEqual(next.segments,r.segments);assert.deepEqual(next.spec,r.spec);
  const check=(a,b)=>{assert.ok(Math.abs(b.x-(-a.y+25))<1e-7);assert.ok(Math.abs(b.y-(a.x-50))<1e-7);assert.ok(Math.abs(b.z-(a.z+100))<1e-7);};
  r.nodes.forEach((n,j)=>{assert.equal(next.nodes[j].id,n.id);check(n,next.nodes[j]);});
  (r.engineering||[]).forEach((f,j)=>{const g=next.engineering[j];assert.deepEqual(g.ports,f.ports);assert.deepEqual(g.payload,f.payload);check(f.lastPoint,g.lastPoint);});
 }
 console.log('IR26_ELBOW_NETWORK_ROTATION PASS');
}

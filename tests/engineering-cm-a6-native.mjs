import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createCatalogueLibrary} from '../data/catalogue/library.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {readEngineeringDxfProject} from '../formats/dxf/engineering-project-record.js';
const root=process.argv[2],pt=(x,y=0,z=0)=>({x,y,z});
if(process.argv[3]==='verify'){
 const ledger=JSON.parse(await readFile(join(root,'nozzle-ledger.json'),'utf8'));
 for(const c of ledger){const r=readEngineeringDxfProject(await readFile(join(root,'external-'+c.i+'.dxf'),'utf8'));assert.ok(r.project,JSON.stringify(r.warnings));const e=r.project.model.routes[0].engineering[0];assert.equal(e.payload.catalogueRecordId,c.recordId);assert.equal(e.anchor.fraction,c.fraction);console.log('CM_A6_EXTERNAL_REOPEN',c.i,'PASS');}
}else{
 await mkdir(root,{recursive:true});const lib=createCatalogueLibrary({read:async n=>JSON.parse(await readFile(new URL('../data/catalogue/snapshot/'+n,import.meta.url)))}),[pipes,rows]=await Promise.all([lib.loadFamily('PIPE'),lib.loadFamily('OLET')]),pipe=pipes.find(r=>r.size==='100'&&r.schedule==='40'&&r.wallThicknessMm>0&&r.odMm>0),outlets=['WELDOLET','SOCKOLET','THREDOLET'].map(t=>rows.find(r=>r.subtype===t&&r.size&&r.oletHeightMm>0&&r.oletOdMm>r.oletHoleMm&&r.oletHoleMm>0&&r.oletOdMm<pipe.odMm&&r.oletHoleMm<pipe.odMm-2*pipe.wallThicknessMm)),ledger=[];
 assert.ok(outlets.every(Boolean));
 for(let i=0;i<12;i++){const row=outlets[i%3],end=[pt(1000),pt(0,1000),pt(600,800)][i%3],direction=[pt(0,1),pt(0,0,1),pt(0,0,1)][i%3],e=createRouteEngine();try{const id=e.createPolyline([pt(0),end],{size:pipe.size,odMm:pipe.odMm,wallThicknessMm:pipe.wallThicknessMm}),r=e.getRoutes()[0],stationMm=250+100*(i%4);await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{id:'OUT',component:'OLET',routeId:id,segmentId:r.segments[0].id,stationMm,outlet:{row,bodyOdMm:row.oletOdMm,boreMm:row.oletHoleMm,riseMm:row.oletHeightMm,direction}})]);const c=e.getDerivedComponents().find(c=>c.id==='OUT'),j=c.geometry.equipmentJoint;assert.ok(j);const result=serializeEngineeringExport('dxf',{model:e.getState().model,policy:{exportDxfPipeMeshes:1,exportDxfFittingMeshes:1,exportDxfPipeRadialSegments:96}});assert.equal(result.metrics.meshes,2);assert.equal(result.metrics.unresolved,0);await writeFile(join(root,'nozzle-'+i+'.dxf'),result.text);ledger.push({i,root:c.geometry.ep1,face:c.geometry.ep2,meshCount:2,recordId:row.id,fraction:stationMm/1000,wall:pipe.wallThicknessMm,radius:pipe.odMm/2});}finally{e.dispose();}}
 await writeFile(join(root,'nozzle-ledger.json'),JSON.stringify(ledger));
}

import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {editEquipmentRecords} from '../core/engineering/equipment-edit.js';
import {projectEquipmentJoints} from '../core/engineering/equipment-joint-projection.js';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
const dir=process.argv[2];mkdirSync(dir,{recursive:true});const ledger=[];
for(const [i,[y,z]] of [[0,0],[0,80],[40,0],[40,80],[-40,80],[-40,-80]].entries()){
 const shell={id:'S',type:'EQUIPMENT-SHELL',fixed:true,attributes:{'PIPELINE-REFERENCE':'SHELL'},geometry:{ep1:{x:20,y:0,z:0},ep2:{x:20,y:0,z:3000},odMm:1000,wallThicknessMm:20}},nozzle={id:'N',type:'NOZZLE',fixed:true,attributes:{'PIPELINE-REFERENCE':'NOZZLE'},geometry:{ep1:{x:500,y:0,z:1500},ep2:{x:700,y,z:1500+z},odMm:100,wallThicknessMm:5},metadata:{shellJoint:{shellId:'S'}}};
 const edited=editEquipmentRecords([shell,nozzle],{id:'N',operation:'reseatNozzle'}),rows=projectEquipmentJoints(edited.components);assert.equal(edited.warnings.length,0);assert.ok(rows[1].geometry.equipmentJoint);
 const result=serializeEngineeringExport('dxf',{model:{routes:[],components:edited.components,guides:[],connections:[]},policy:{exportDxfPipeMeshes:1,exportDxfFittingMeshes:1,exportDxfPipeRadialSegments:96}});assert.equal(result.metrics.meshes,2,JSON.stringify(result.warnings));assert.equal(result.metrics.unresolved,0);
 writeFileSync(join(dir,'nozzle-'+i+'.dxf'),result.text);ledger.push({i,root:rows[1].geometry.ep1,face:rows[1].geometry.ep2});
}
// Three noninteracting physical openings on one translated shell, bound faces retained.
const shell={id:'MS',type:'EQUIPMENT-SHELL',fixed:true,attributes:{'PIPELINE-REFERENCE':'MULTI-SHELL'},geometry:{ep1:{x:20,y:0,z:0},ep2:{x:20,y:0,z:3000},odMm:1000,wallThicknessMm:20}};
const nozzles=[1000,1500,2000].map((z,i)=>({id:'MN'+i,type:'NOZZLE',fixed:true,attributes:{'PIPELINE-REFERENCE':'MULTI-N'+i},geometry:{ep1:{x:500,y:0,z},ep2:{x:700,y:0,z:z+(i-1)*60},odMm:100,wallThicknessMm:5},metadata:{shellJoint:{shellId:'MS'},portRefs:{EP2:{routeId:'R'+i,nodeId:'N'}}}}));
const multi=editEquipmentRecords([shell,...nozzles],{id:'MS',operation:'reseatAllNozzles'}),projected=projectEquipmentJoints(multi.components);assert.equal(multi.warnings.length,0);assert.equal(projected[0].geometry.equipmentJoints.length,3);for(const [i,n] of nozzles.entries()){assert.deepEqual(multi.components[i+1].geometry.ep2,n.geometry.ep2);assert.deepEqual(multi.components[i+1].metadata.portRefs,n.metadata.portRefs);}
const out=serializeEngineeringExport('dxf',{model:{routes:[],components:multi.components,guides:[],connections:[]},policy:{exportDxfPipeMeshes:1,exportDxfFittingMeshes:1,exportDxfPipeRadialSegments:96}});assert.equal(out.metrics.meshes,4,JSON.stringify(out.warnings));assert.equal(out.metrics.unresolved,0);writeFileSync(join(dir,'nozzle-6.dxf'),out.text);ledger.push({i:6,meshCount:4,bores:projected.slice(1).map(n=>({root:n.geometry.ep1,face:n.geometry.ep2}))});writeFileSync(join(dir,'nozzle-ledger.json'),JSON.stringify(ledger));

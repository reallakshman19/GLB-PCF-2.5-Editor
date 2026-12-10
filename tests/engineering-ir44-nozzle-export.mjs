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
}writeFileSync(join(dir,'nozzle-ledger.json'),JSON.stringify(ledger));

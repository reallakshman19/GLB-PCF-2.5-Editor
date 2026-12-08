import {writeFileSync} from 'node:fs';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
const source=[
 {id:'S',type:'SUPPORT',attributes:{'PIPELINE-REFERENCE':'SUPPORTS'},geometry:{origin:{x:10,y:20,z:30},supportProfile:'BOX_ASSEMBLY',supportPlateAzimuthDeg:0,supportAssemblySections:'0,0,-10,200,100,20;0,0,-50,40,40,100'}},
 {id:'B',type:'DERIVED-SOLID',attributes:{'PIPELINE-REFERENCE':'DERIVED'},geometry:{origin:{x:12345,y:67,z:89},solidMesh:{version:1,operation:'intersection',operands:['a','b'],positionsMm:[0,0,0,100,0,0,0,100,0,0,0,100],indices:[0,2,1,0,1,3,1,2,3,0,3,2],basis:'independent fixture'}}},
 {id:'P',type:'PIPE',attributes:{'PIPELINE-REFERENCE':'PIPES'},geometry:{ep1:{x:0,y:0,z:0},ep2:{x:1000,y:0,z:0},odMm:100,wallThicknessMm:5}},
 {id:'U',type:'PIPE',attributes:{'PIPELINE-REFERENCE':'UNRESOLVED'},geometry:{ep1:{x:0,y:1000,z:0},ep2:{x:1000,y:1000,z:0},odMm:100}}
];
const result=serializeEngineeringExport('dxf',{model:{routes:[],components:source,guides:[]},policy:{exportDxfPipeMeshes:1,exportDxfFittingMeshes:1,exportDxfPipeRadialSegments:96}});
if(result.metrics.meshes!==3||result.metrics.unresolved!==1)throw Error('Independent fixture export mismatch');
writeFileSync(process.argv[2],result.text);

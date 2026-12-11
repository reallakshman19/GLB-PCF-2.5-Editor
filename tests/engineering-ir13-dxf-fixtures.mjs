import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {industrialNativeModels} from './engineering-ir13-industrial-fixtures.mjs';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
const dir=process.argv[2];mkdirSync(dir,{recursive:true});
const ledger=[];for(const {name,model} of industrialNativeModels()){
 const result=serializeEngineeringExport('dxf',{model,policy:{exportDxfPipeMeshes:1,exportDxfFittingMeshes:1,exportDxfPipeRadialSegments:96,flangeRadialSegments:96,reducerRadialSegments:96,valveRadialSegments:96,bendRadialSegments:96,bendLongitudinalSegments:96,teeRadialSegments:96}});
 const expected=model.routes.filter(r=>r.segments.length).map(r=>({layer:r.spec.pipelineRef,lengthMm:Math.hypot(r.nodes[0].x-r.nodes[1].x,r.nodes[0].y-r.nodes[1].y,r.nodes[0].z-r.nodes[1].z),odMm:r.spec.odMm,wallMm:r.spec.wallThicknessMm}));
 writeFileSync(join(dir,name+'.dxf'),result.text);ledger.push({name,model,expected,fittings:model.components.map(c=>({id:c.id,type:c.type,layer:c.attributes['PIPELINE-REFERENCE'],geometry:c.geometry})),warnings:result.warnings,metrics:result.metrics});
}writeFileSync(join(dir,'ledger.json'),JSON.stringify(ledger,null,2));

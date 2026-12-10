import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {industrialNativeModels} from './engineering-ir13-industrial-fixtures.mjs';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
const dir=process.argv[2];mkdirSync(dir,{recursive:true});
const ledger=[];for(const {name,model} of industrialNativeModels()){
 const result=serializeEngineeringExport('dxf',{model,policy:{exportDxfPipeMeshes:1,exportDxfFittingMeshes:1,exportDxfPipeRadialSegments:96}});
 const expected=model.routes.filter(r=>r.segments.length).map(r=>({layer:r.spec.pipelineRef,lengthMm:Math.hypot(r.nodes[0].x-r.nodes[1].x,r.nodes[0].y-r.nodes[1].y,r.nodes[0].z-r.nodes[1].z),odMm:r.spec.odMm,wallMm:r.spec.wallThicknessMm}));
 writeFileSync(join(dir,name+'.dxf'),result.text);ledger.push({name,expected,warnings:result.warnings});
}writeFileSync(join(dir,'ledger.json'),JSON.stringify(ledger,null,2));

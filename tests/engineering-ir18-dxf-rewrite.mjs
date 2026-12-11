import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {readEngineeringDxfProject} from '../formats/dxf/engineering-project-record.js';
const dir=process.argv[2],cases=JSON.parse(readFileSync(join(dir,'ledger.json'),'utf8'));
for(const {name,model} of cases){
 const result=readEngineeringDxfProject(readFileSync(join(dir,name+'.rewrite.dxf'),'utf8'));
 assert.deepEqual(result.project?.model,model,name+': '+result.warnings.join('; '));
 console.log('IR18_EXTERNAL_REWRITE '+JSON.stringify({name,result:'PASS',warnings:result.warnings}));
}
for(const name of ['changed-geometry','changed-crease','changed-units','added-line','changed-layer','stripped-record','connected-span-displaced']){
 const result=readEngineeringDxfProject(readFileSync(join(dir,name+'.dxf'),'utf8'));
 assert.equal(result.project,null,name);console.log('IR18_EXTERNAL_REWRITE '+JSON.stringify({name,result:'PASS',warnings:result.warnings}));
}

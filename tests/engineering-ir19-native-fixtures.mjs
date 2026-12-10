import {writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {readEngineeringDxfProject} from '../formats/dxf/engineering-project-record.js';
import assert from 'node:assert/strict';
const dir=process.argv[2],p=(x,y,z)=>({x,y,z}),empty={routes:[],components:[],guides:[],connections:[]};
const fixtures=[
 ['arc',{...empty,components:[{id:'arc',type:'ARC',geometry:{ep1:p(100,0,200),cp:p(0,0,200),ep2:p(0,100,200),radius:100,startAngle:0,endAngle:Math.PI/2,extrusion:p(0,0,1)},attributes:{'PIPELINE-REFERENCE':'ARC'}}]}],
 ['text',{...empty,components:[{id:'note',type:'ANNOTATION',geometry:{origin:p(100,200,300)},attributes:{text:'PIPE TAG 100',height:20,dxfTextHeight:20,'PIPELINE-REFERENCE':'NOTES'}}]}],
 ['polyline',{...empty,guides:[{id:'guide',type:'POLYLINE',points:[p(0,0,0),p(100,0,200),p(100,300,200)],attributes:{guideType:'POLYLINE'}}]}]
];
if(process.argv[3]==='verify'){
 const rows=JSON.parse(readFileSync(join(dir,'ir19-ledger.json'),'utf8'));
 for(const {name,model} of rows){const result=readEngineeringDxfProject(readFileSync(join(dir,'ir19-'+name+'-rewrite.dxf'),'utf8'));assert.deepEqual(result.project?.model,model,name+' '+result.warnings.join('; '));const changed=readEngineeringDxfProject(readFileSync(join(dir,'ir19-'+name+'-changed.dxf'),'utf8'));assert.equal(changed.project,null,name);console.log('IR19_NATIVE_ENTITY '+JSON.stringify({name,rewrite:'PASS',changed:'PASS'}));}
}else{
 const rows=[];for(const [name,model] of fixtures){const result=serializeEngineeringExport('dxf',{model});assert.equal(result.metrics.projectMetadata,1);const restored=readEngineeringDxfProject(result.text);assert.ok(restored.project,restored.warnings.join('; '));rows.push({name,model:restored.project.model});writeFileSync(join(dir,'ir19-'+name+'.dxf'),result.text);}writeFileSync(join(dir,'ir19-ledger.json'),JSON.stringify(rows));
}

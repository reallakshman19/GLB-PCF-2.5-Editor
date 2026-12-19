import test from 'node:test';
import assert from 'node:assert/strict';
import {createGuideAnnotation} from '../geometry/engineering-guide-annotation.js';
import {executeMacroAsync,lintMacroScript} from '../macro/macro-engine.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createProject,parseProject,serializeProject} from '../core/engineering/project-format.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {serializeEngineeringUxml} from '../formats/engineering/export-uxml.js';

const p=(x,y,z)=>({x,y,z});
const h={height:140};
test('elevation uses Z delta, not slope, and placement does not affect length',()=>{
 const a=p(0,0,3000),b=p(3000,0,4250),c=p(1200,900,1),d=createGuideAnnotation('DIM_ELEVATION',[a,b,c],h);
 assert.equal(Math.hypot(3000,1250),3250);
 assert.equal(d.value,1250);assert.equal(d.text,'1250 mm');
 assert.deepEqual(d.segments,[[a,p(1200,900,3000)],[b,p(1200,900,4250)],[p(1200,900,3000),p(1200,900,4250)]]);
 assert.deepEqual(d.labelPoint,p(1200,900,3625));
 assert.equal(createGuideAnnotation('DIM_ELEVATION',[b,a,p(1200,900,-400)],h).value,1250);
 assert.throws(()=>createGuideAnnotation('DIM_ELEVATION',[a,p(10,5,3000),c],h),/distinct elevations/);
 assert.throws(()=>createGuideAnnotation('DIM_ELEVATION',[a,p(0,0,4250),a],h),/away/);
 assert.throws(()=>createGuideAnnotation('DIM_ALIGNED',[a,b,c],h),/XY/);
 assert.equal(createGuideAnnotation('DIM_LINEAR',[a,p(100,250,3000),p(80,600,3000)],h).value,100);
 assert.equal(createGuideAnnotation('DIM_ALIGNED',[a,p(0,250,3000),p(80,600,3000)],h).value,250);
});

test('macro dimensions change only guides and survive project history and typed UXML exchange',async()=>{
 const e=createRouteEngine(),reopened=createRouteEngine(),ctx={getRouteEngine:()=>e};
 try{
  e.createPolyline([p(0,0,3000),p(16000,0,3000)],{size:'NPS8'});
  const plain=structuredClone(e.getState().model);
  const cases=[
   ['ENG_DIM LINEAR 0,0,3000 16000,0,3000 8000,-2400,3000 H=140',16000],
   ['ENG_DIM ALIGNED 3500,0,3000 3500,2400,3000 2700,1200,3000 H=140',2400],
   ['ENG_DIM ALIGNED 8000,0,3000 8000,-1450,3000 9700,-700,3000 H=140',1450],
   ['ENG_DIM ELEVATION 5500,0,3000 5500,0,4250 6100,0,3700 H=140',1250]
  ];
  assert.equal(lintMacroScript(cases.map(([s])=>s).join('\n')).ok,true);
  for(const [command,expected] of cases)assert.equal((await executeMacroAsync(command,ctx)).valueMm,expected);
  const edited=structuredClone(e.getState().model);
  assert.deepEqual({...edited,guides:[]},plain);
  for(const raw of ['5500,,3000 5500,0,4250 6100,0,3700 H=140','5500,0,3000 5500,0,3000 6100,0,3700 H=140','5500,0,3000 5500,0,4250 6100,0,3700 H=0']){
   await assert.rejects(executeMacroAsync('ENG_DIM ELEVATION '+raw,ctx));
   assert.deepEqual(e.getState().model,edited);
  }
  reopened.replaceProject(parseProject(serializeProject(createProject(e.getState()),{compact:true})).project);
  assert.deepEqual(reopened.getState().model,edited);
  for(let i=0;i<4;i++)assert.equal(await reopened.undoAsync(),true);
  assert.deepEqual(reopened.getState().model,plain);
  for(let i=0;i<4;i++)assert.equal(await reopened.redoAsync(),true);
  assert.deepEqual(reopened.getState().model,edited);
  const text=serializeEngineeringUxml({model:edited}).text;
  const imported=hydrateEditableUxml(uxmlToCeg(text,{skipCatalogueEnrichment:true}),'macro dimensions.uxml').project.model;
  assert.equal(imported.guides.length,4);
  for(const guide of edited.guides)assert.deepEqual(imported.guides.find(g=>g.id===guide.id)?.annotation,guide.annotation);
 }finally{e.dispose();reopened.dispose();}
});

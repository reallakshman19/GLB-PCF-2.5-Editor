import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cegToUxmlXml,uxmlToCeg,uxmlBlobToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {serializeEngineeringUxmlFile} from '../formats/engineering/export-uxml.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {resolveRestraint} from '../core/engineering/support-restraints.js';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/phase08-editor-native-ceg.json',import.meta.url),'utf8'));
const configs=[['GLOBAL','X',{x:1,y:0,z:0}],['GLOBAL','Y',{x:0,y:1,z:0}],['GLOBAL','Z',{x:0,y:0,z:1}],['PIPE','AXIAL',{x:1,y:0,z:0}],['PIPE','LATERAL',{x:0,y:1,z:0}],['PIPE','LATERAL_2',{x:0,y:0,z:1}]].flatMap(([frame,direction,axis])=>[1,-1].map(sign=>({frame,direction:direction+(sign===1?'+':'-'),axis:Object.fromEntries(Object.entries(axis).map(([k,v])=>[k,v*sign||0]))})));
for(const [i,c] of configs.entries())test('UXML signed restraint pair '+c.frame+' '+c.direction+' hosted and standalone',async()=>{
 for(const hosted of [false,true]){
  const e=createRouteEngine();try{
   e.replaceProject(hydrateEditableUxml(uxmlToCeg(cegToUxmlXml(fixture),{skipCatalogueEnrichment:true})).project);
   const routeId=e.getRoutes()[0].id;
   if(hosted)await e.executeAsync({type:'EDIT_INLINE_COMPONENT',payload:{id:'S1',routeId,operation:'attachSupport',segmentId:'source',stationMm:500,placement:'MOVE_TO_STATION'}});
   const fields={kind:'GUIDE',frame:c.frame,direction:c.direction,reference:{x:0,y:1,z:0},gap:0,stiffness:500+i,unilateral:i%2===0,frictionCoefficient:.25,springRateNPerMm:5,coldLoadN:200,displacementMm:-3,rotationDeg:-2,connectionTargetId:'STEEL-1'};
   await e.executeAsync({type:hosted?'SET_SUPPORT_RESTRAINT':'SET_INLINE_SUPPORT_RESTRAINT',payload:{id:'S1',...(hosted?{routeId}:{}),action:'add',fields}});
   let model=e.getState().model;
   for(let cycle=0;cycle<2;cycle++){
    const {ceg,components}=await uxmlBlobToCeg(serializeEngineeringUxmlFile({model}).blob,{skipCatalogueEnrichment:true});
    const support=ceg.components.S1,rows=JSON.parse(support.attributes['ENGINEERING-RESTRAINTS']),row=rows.at(-1);
    for(const [key,value] of Object.entries(fields))assert.deepEqual(row[key],value,key);
    assert.deepEqual(resolveRestraint(row,{x:1,y:0,z:0}).resolvedAxis,c.axis);assert.equal(Object.keys(ceg.components).length,3);assert.equal(ceg.anchors['P1:EP2'].point.x,1000);
    model=hydrateEditableUxml({ceg,components}).project.model;
    assert.equal(model.routes.some(r=>r.engineering?.some(x=>x.id==='S1')),hosted);assert.equal(model.components.some(x=>x.id==='S1'),!hosted);
   }
  }finally{e.dispose();}
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cegToUxmlXml,uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {serializeEngineeringUxmlFile} from '../formats/engineering/export-uxml.js';
import {uxmlBlobToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/phase08-editor-native-ceg.json',import.meta.url),'utf8'));
const project=()=>hydrateEditableUxml(uxmlToCeg(cegToUxmlXml(fixture),{skipCatalogueEnrichment:true}),'owned',{takeOwnership:true}).project;
test('fresh native private project adopts existing records, edits publish immutable replacement and exact native geometry',async()=>{
 const p=project(),e=createRouteEngine();try{e.replaceProject(p,{takeFreshUxmlModelOwnership:true});const initial=e.getState().model,route=initial.routes[0];assert.equal(initial.routes,p.model.routes);assert.equal(initial.uxmlSource,p.model.uxmlSource);
 await e.executeAsync({type:'SET_ENGINEERING_PROPERTY',payload:{routeId:route.id,segmentId:'source',key:'isonote',value:'OWNED'}});
 assert.notEqual(e.getState().model.routes,initial.routes);assert.equal(initial.routes[0],route);assert.equal(route.segments[0].properties.isonote,undefined);
 const {ceg}=await uxmlBlobToCeg(serializeEngineeringUxmlFile({model:e.getState().model}).blob,{skipCatalogueEnrichment:true});assert.equal(ceg.components.P1.attributes.ISONOTE,'OWNED');assert.equal(ceg.anchors['P1:EP2'].point.x,1000);
 assert.equal(await e.undoAsync(),true);assert.equal(e.getState().model.uxmlSource,initial.uxmlSource);
 }finally{e.dispose();}
});
test('ordinary restore keeps caller-owned routes and source isolated',()=>{const p=project(),e=createRouteEngine();try{e.replaceProject(p);assert.notEqual(e.getState().model.routes,p.model.routes);assert.notEqual(e.getState().model.uxmlSource,p.model.uxmlSource);p.model.routes[0].nodes[1].x=9999;assert.equal(e.getState().model.routes[0].nodes[1].x,1000);}finally{e.dispose();}});
test('explicit source-only recovery restore still copies editable records',()=>{const p=project(),e=createRouteEngine();try{e.replaceProject(p,{takeUxmlSourceOwnership:true});assert.notEqual(e.getState().model.routes,p.model.routes);assert.equal(e.getState().model.uxmlSource,p.model.uxmlSource);}finally{e.dispose();}});

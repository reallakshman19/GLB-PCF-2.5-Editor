import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {cegToUxmlXml,uxmlToCeg,uxmlBlobToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {serializeEngineeringUxmlFile} from '../formats/engineering/export-uxml.js';
import {createRouteEngine} from '../editor/route-engine.js';
const dest=process.argv[2];await mkdir(dest,{recursive:true});const f=JSON.parse(await readFile(new URL('./fixtures/phase08-editor-native-ceg.json',import.meta.url),'utf8')),e=createRouteEngine();
try{const source=cegToUxmlXml(f);await writeFile(join(dest,'source.uxml'),source);const {project}=hydrateEditableUxml(uxmlToCeg(source,{skipCatalogueEnrichment:true}));e.replaceProject(project);const r=e.getRoutes()[0];e.execute({type:'SET_ENGINEERING_PROPERTY',payload:{routeId:r.id,segmentId:'source',key:'material',value:'A106 B'}});e.execute({type:'DELETE_COMPONENT',payload:{id:'T1'}});e.createPolyline([{x:0,y:2000,z:0},{x:800,y:2000,z:0}],{size:'100',odMm:114.3,wallThicknessMm:6.02});let m=e.getState().model;for(let i=1;i<=2;i++){const file=serializeEngineeringUxmlFile({model:m}).blob;await writeFile(join(dest,'cycle'+i+'.uxml'),new Uint8Array(await file.arrayBuffer()));m=hydrateEditableUxml(await uxmlBlobToCeg(file,{skipCatalogueEnrichment:true})).project.model;}}finally{e.dispose();}

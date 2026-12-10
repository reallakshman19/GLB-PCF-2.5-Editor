// Authored, explicitly linked and coincident-unlinked network fixtures.
export async function runConnectedNativeExchange(page){
 const cases=await page.evaluate(async()=>{
  const {buildEngineeringExportGraph,serializeEngineeringExport}=await import('/formats/engineering/export-snapshot.js');
  const {parsePcfText}=await import('/js/vendor/parsePcfText.js'),{normalizePcfModel}=await import('/js/vendor/normalizePcfModel.js');
  const {uxmlToCeg}=await import('/formats/uxml/ceg-uxml-bridge.js'),{DxfDocumentParser}=await import('/formats/dxf/parser/dxf-document-parser.js');
  const {exportSceneToGLB}=await import('/js/glb/exportSceneToGLB.js'),{readEngineeringProject}=await import('/formats/gltf/engineering-glb-project.js');
  const {routeModelToComponents}=await import('/editor/route-engine-utils.js'),{buildMesh}=await import('/domains/piping/geometry-builder.js'),THREE=await import('three'),{GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
  const rows=[],require=(v,m)=>{if(!v)throw Error(m);},near=(a,b,t=1e-6)=>a&&b&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=t;
  for(let i=0;i<6;i++){
   const n=(id,x,y,z)=>({id,x,y,z}),L=1000+i*100,linked=i%2===0,join=n('b',L,i*20,0),end=n('b',2*L,i*40,0);
   const make=(id,a,b)=>({id,spec:{size:'100',odMm:114.3,wallThicknessMm:6.02},nodes:[a,b],segments:[{id:'s',from:a.id,to:b.id,kind:'PIPE'}],engineering:[]});
   const routes=[make('A',n('a',0,0,0),join),make('B',{...join,id:'a'},end)],connections=linked?[{id:'L',a:{routeId:'A',nodeId:'b'},b:{routeId:'B',nodeId:'a'}}]:[];
   const model={routes,connections,components:[],guides:[]},snapshot={model};
   async function check(format,fn){try{rows.push({fixture:i,linked,format,result:'PASS',...await fn()});}catch(e){rows.push({fixture:i,linked,format,result:'FAIL',error:e.message});}}
   await check('PCF',()=>{const graph=buildEngineeringExportGraph(snapshot),r=serializeEngineeringExport('pcf',snapshot),c=normalizePcfModel(parsePcfText(r.text)).components;require(graph.topologyLinks.length===Number(linked),'Graph incidence');require(c.length===2&&near(c[0].ep2,join)&&near(c[1].ep1,join),'PCF endpoints');require(c.filter(x=>x.attributes['ENGINEERING-PORT-LINKS']).length===Number(linked),'PCF link extension');return {bytes:r.text.length,scope:'coordinates and application link extension'};});
   await check('DXF',()=>{const r=serializeEngineeringExport('dxf',{...snapshot,policy:{exportDxfPipeMeshes:0}}),d=DxfDocumentParser.parse(r.text),lines=d.entities.filter(x=>x.type==='LINE');require(d.units.insunits===4&&lines.length===2&&near(lines[0].geometry.end,join)&&near(lines[1].geometry.start,join),'DXF centreline/units');return {bytes:r.text.length,scope:'native geometry only'};});
   await check('UXML',()=>{const r=serializeEngineeringExport('uxml',snapshot),xml=new DOMParser().parseFromString(r.text,'application/xml');require(!xml.querySelector('parsererror'),'Malformed XML');const c=uxmlToCeg(r.text,{skipCatalogueEnrichment:true}).components;require(c.length===2&&c.some(x=>near(x.geometry.ep2,join))&&c.some(x=>near(x.geometry.ep1,join)),'UXML endpoints');return {bytes:r.text.length,scope:'XML syntax and application-reimport coordinates; independent topology semantics unverified'};});
   await check('GLB',async()=>{const g=new THREE.Group();try{for(const c of routeModelToComponents(routes,[],[])){const m=buildMesh(c,'NavisDark',{visualProfile:'3d'});require(m,'No native mesh');g.add(m);}g.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(g),blob=await exportSceneToGLB(g,{model,selection:{ids:[]}}),buf=await blob.arrayBuffer(),gltf=await new Promise((resolve,reject)=>new GLTFLoader().parse(buf,'',resolve,reject));gltf.scene.updateMatrixWorld(true);const after=new THREE.Box3().setFromObject(gltf.scene);require(!box.isEmpty()&&near(box.min,after.min,1e-5)&&near(box.max,after.max,1e-5),'GLB mesh bounds changed');const saved=readEngineeringProject(buf)?.project?.model;require(JSON.stringify(saved?.connections)===JSON.stringify(connections),'Editable GLB incidence lost');return {bytes:buf.byteLength,scope:'native mesh bounds and editable incidence envelope'};}finally{g.traverse(o=>{o.geometry?.dispose();if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material?.dispose();});}});
  }return rows;
 });
 for(const c of cases)console.log('CONNECTED_NATIVE_CASE '+JSON.stringify(c));
 const passed=cases.filter(c=>c.result==='PASS').length;if(cases.length!==24||passed!==24)throw Error('Connected native exchange failures: '+JSON.stringify(cases.filter(c=>c.result!=='PASS')));
 return {cases:cases.length,passed};
}

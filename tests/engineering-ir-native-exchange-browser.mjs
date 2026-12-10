// Native publication/re-import witnesses. Geometry fixtures are explicitly
// authored test inputs, not inferred manufacturer catalogue dimensions.
export async function runIrNativeExchange(page){
 const results=await page.evaluate(async()=>{
  const {serializeEngineeringExport}=await import('/formats/engineering/export-snapshot.js');
  const {parsePcfText}=await import('/js/vendor/parsePcfText.js'),{normalizePcfModel}=await import('/js/vendor/normalizePcfModel.js');
  const {uxmlToCeg}=await import('/formats/uxml/ceg-uxml-bridge.js'),{DxfDocumentParser}=await import('/formats/dxf/parser/dxf-document-parser.js');
  const {exportSceneToGLB}=await import('/js/glb/exportSceneToGLB.js'),{readEngineeringProject}=await import('/formats/gltf/engineering-glb-project.js');
  const {buildMesh}=await import('/domains/piping/geometry-builder.js'),THREE=await import('three'),{GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
  const p=(x,y=0,z=0)=>({x,y,z}),base={odMm:114.3,wallThicknessMm:6.02,bore:100};
  const fixtures=[
   ['VALVE',{...base,ep1:p(100,200,300),ep2:p(405,200,300),faceToFaceMm:305,valveBodyOdMm:170,valveBoreMm:102,valveEndOdMm:114.3,valveBodyLengthMm:185,valveEndLengthMm:60}],
   ['FLANGE',{...base,ep1:p(100,200,300),ep2:p(175,200,300),flangeOdMm:230,flangeThicknessMm:22.3,flangeBoreMm:102.26,flangeHubBaseOdMm:135,flangeHubEndOdMm:114.3,flangeHubLengthMm:52.7,flangeBoltCircleMm:190.5,flangeBoltHoleMm:19.05,flangeBoltCount:8,flangeBoltClockDeg:0}],
   ['ELBOW',{...base,ep1:p(-152,0,0),cp:p(0,0,0),ep2:p(0,152,0)}],
   ['TEE',{...base,ep1:p(-105,0,0),cp:p(0,0,0),ep2:p(105,0,0),bp:p(0,105,0),branchBore:100,branchOdMm:114.3,branchWallThicknessMm:6.02}],
   ['REDUCER',{...base,ep1:p(100,200,300),ep2:p(202,200,300),outletBore:50,reducerSmallOdMm:60.3,reducerSmallWallThicknessMm:3.91}],
   ['SUPPORT',{origin:p(100,200,300),supportProfile:'BOX_ASSEMBLY',supportPlateAzimuthDeg:0,supportAssemblySections:'0,0,-10,300,120,20'}]
  ];
  const require=(ok,msg)=>{if(!ok)throw Error(msg);},near=(a,b,tol=1e-6)=>!!a&&!!b&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=tol;
  const out=[];
  async function check(type,format,fn){try{const details=await fn();out.push({type,format,result:'PASS',...details});}catch(error){out.push({type,format,result:'FAIL',error:String(error.message||error)});}}
  for(const [type,g] of fixtures){
   const id='ir-native-'+type,origin=g.origin||p((g.ep1.x+g.ep2.x)/2,(g.ep1.y+g.ep2.y)/2,(g.ep1.z+g.ep2.z)/2),c={id,type,geometry:{...g,origin},attributes:{'PIPELINE-REFERENCE':'IR-NATIVE','ENGINEERING-PLACEMENT-STATUS':'SPAN_MATCHED','ISONOTE':'IR-NATIVE-'+type},metadata:{}};
   const model={routes:[],components:[c],guides:[],connections:[]},snapshot={model};
   const assertPorts=(actual,coordsKey='origin')=>{if(g.ep1)require(near(actual.ep1,g.ep1),'EP1 mismatch');if(g.ep2)require(near(actual.ep2,g.ep2),'EP2 mismatch');if(g.cp)require(near(actual.cp,g.cp),'CP mismatch');if(g.bp)require(near(actual.bp,g.bp),'Branch mismatch');if(type==='SUPPORT')require(near(actual[coordsKey],g.origin),'Support station mismatch');};
   await check(type,'PCF',()=>{
    const result=serializeEngineeringExport('pcf',snapshot),parsed=normalizePcfModel(parsePcfText(result.text)),item=parsed.components.find(x=>x.id===id);
    require(item,'Missing native component');assertPorts(item,'coOrds');require(item.attributes.ISONOTE===c.attributes.ISONOTE,'Attribute lost');require(item.attributes['ENGINEERING-PLACEMENT-STATUS']==='SPAN_MATCHED','Placement state lost');
    return {bytes:result.text.length,warnings:result.warnings.length,scope:'native coordinates and attributes'};
   });
   await check(type,'UXML',()=>{
    const result=serializeEngineeringExport('uxml',snapshot),item=uxmlToCeg(result.text,{skipCatalogueEnrichment:true}).components.find(x=>x.id===id);
    require(item,'Missing UXML component');assertPorts(item.geometry);require(item.attributes.ISONOTE===c.attributes.ISONOTE,'Attribute lost');require(item.attributes['ENGINEERING-PLACEMENT-STATUS']==='SPAN_MATCHED','Placement state lost');
    return {bytes:result.text.length,scope:'native coordinates and application attributes'};
   });
   await check(type,'DXF',()=>{
    const result=serializeEngineeringExport('dxf',{...snapshot,policy:{exportDxfPipeMeshes:0,exportDxfFittingMeshes:0}}),doc=DxfDocumentParser.parse(result.text);
    const points=doc.entities.flatMap(e=>[e.geometry?.start,e.geometry?.end,e.geometry?.point].filter(Boolean));
    for(const v of [g.ep1,g.ep2,g.cp,g.bp,g.origin].filter(Boolean))require(points.some(q=>near(q,v,1e-3)),'Missing native point '+JSON.stringify(v));
    require(doc.units.insunits===4,'DXF millimetre unit lost');
    return {bytes:result.text.length,entities:doc.entities.length,scope:'native centreline/point only; not engineering metadata'};
   });
   await check(type,'GLB',async()=>{
    const mesh=buildMesh(c,'NavisDark',{visualProfile:'3d'});require(mesh,'No rendered geometry');const group=new THREE.Group();group.add(mesh);group.updateMatrixWorld(true);const before=new THREE.Box3().setFromObject(group);require(!before.isEmpty(),'Empty rendered bounds');
    try{
     const blob=await exportSceneToGLB(group,{model,selection:{ids:[]}}),buf=await blob.arrayBuffer(),view=new DataView(buf),json=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,view.getUint32(12,true))));
     require(json.meshes?.length>0,'No native mesh primitives');const gltf=await new Promise((resolve,reject)=>new GLTFLoader().parse(buf,'',resolve,reject));gltf.scene.updateMatrixWorld(true);const after=new THREE.Box3().setFromObject(gltf.scene);
     require(near(before.min,after.min,1e-5)&&near(before.max,after.max,1e-5),'Native GLB bounds changed');
     const item=readEngineeringProject(buf)?.project?.model?.components?.find(x=>x.id===id);require(item,'Editable project envelope lost');assertPorts(item.geometry);require(item.attributes['ENGINEERING-PLACEMENT-STATUS']==='SPAN_MATCHED','Placement state lost');
     return {bytes:buf.byteLength,meshes:json.meshes.length,scope:'native render bounds and editable metadata; not independent solid validation'};
    }finally{group.traverse(o=>{o.geometry?.dispose();if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material?.dispose();});}
   });
  }
  return out;
 });
 for(const row of results)console.log('IR_NATIVE_CASE '+JSON.stringify(row));
 const passed=results.filter(r=>r.result==='PASS').length;console.log('IR_NATIVE_SUMMARY '+JSON.stringify({planned:24,passed,failed:results.length-passed}));
 if(results.length!==24||passed!==24)throw Error('IR native exchange mismatch: '+JSON.stringify(results.filter(r=>r.result!=='PASS')));
 return {cases:results.length,passed};
}

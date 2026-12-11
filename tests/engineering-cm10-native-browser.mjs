import assert from 'node:assert/strict';
// Source-backed three-network native engineering and MTO witness.
export async function runCm10SourceDeliverables(page){
 const results=await page.evaluate(async()=>{
  const {createCatalogueLibrary}=await import('/data/catalogue/library.js'),{pipeCatalogueProperties}=await import('/core/engineering/catalogue-authoring.js'),{serializeEngineeringExport}=await import('/formats/engineering/export-snapshot.js'),{routeModelToComponents}=await import('/editor/route-engine-utils.js'),{parsePcfText}=await import('/js/vendor/parsePcfText.js'),{normalizePcfModel}=await import('/js/vendor/normalizePcfModel.js'),{uxmlToCeg}=await import('/formats/uxml/ceg-uxml-bridge.js'),{readEngineeringDxfProject}=await import('/formats/dxf/engineering-project-record.js'),{EngineeringInventory}=await import('/core/engineering/inventory.js');
  const l=createCatalogueLibrary(),rows=(await l.loadFamily('PIPE')).filter(p=>p.weightKgPerM>0&&p.odMm>0&&p.wallThicknessMm>0&&p.fieldSources?.weightKgPerM).slice(0,3),out=[],require=(ok,msg)=>{if(!ok)throw Error(msg);};
  require(rows.length===3,'Three pinned source records required');
  for(const [i,p] of rows.entries()){
   const n=(id,x)=>({id,x,y:i*1000,z:0}),spec=pipeCatalogueProperties({},p),route={id:'R'+i,spec,nodes:[n('a',0),n('b',1000),n('c',2000)],segments:[{id:'source',from:'a',to:'b',kind:'PIPE'},{id:'manual',from:'b',to:'c',kind:'PIPE',properties:{schedule:'EXPLICIT-OTHER',odMm:p.odMm,wallThicknessMm:p.wallThicknessMm}}],engineering:[]},model={routes:[route],components:[],connections:[],guides:[]};
   const source='route:'+route.id+':seg:source',manual='route:'+route.id+':seg:manual',expected=routeModelToComponents(model.routes,[],[]);
   function trace(items){const a=items.find(x=>x.id===source)?.attributes,b=items.find(x=>x.id===manual)?.attributes;require(a&&b,'Missing authored occurrence');require(a['CATALOGUE-RECORD-ID']===p.id&&a['CATALOGUE-REVISION']===p.revision,'Source identity changed');require(!b['CATALOGUE-RECORD-ID']&&!b.catalogueWeightKgPerM,'Manual pipe inherited source authority');}
   trace(expected);
   const pcf=serializeEngineeringExport('pcf',{model});trace(normalizePcfModel(parsePcfText(pcf.text)).components);out.push({i,format:'PCF',source:p.id});
   const xml=serializeEngineeringExport('uxml',{model});trace(uxmlToCeg(xml.text,{skipCatalogueEnrichment:true}).components);out.push({i,format:'UXML',source:p.id});
   const dxf=serializeEngineeringExport('dxf',{model,policy:{exportDxfPipeMeshes:1,exportDxfPipeRadialSegments:96}}),back=readEngineeringDxfProject(dxf.text).project?.model;require(back&&JSON.stringify(back.routes)===JSON.stringify(model.routes),'DXF project source changed');trace(routeModelToComponents(back.routes,[],[]));out.push({i,format:'DXF',source:p.id});
   const inv=new EngineeringInventory();inv.updateRoute(route);const report=inv.result(),csv=serializeEngineeringExport('mto',{model});require(report.quantities.catalogueProcurementMassKg.known===1&&Math.abs(report.quantities.catalogueProcurementMassKg.value-p.weightKgPerM)<1e-8,'Procurement mass duplicated');require(csv.text.includes(p.id)&&csv.text.includes('Catalogue pipe stock mass (kg)'),'Native CSV source lost');out.push({i,format:'MTO',source:p.id,mass:p.weightKgPerM});
  }return out;
 });assert.equal(results.length,12);return results;
}

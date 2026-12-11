// Exercise the actual Open project file input rather than only parsing modules.
export async function runIntelligentDxfBrowser(context,address){
 const page=await context.newPage(),out=[];
 try{
  page.on('dialog',d=>d.accept());
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()),{},{timeout:60000});
  const fixtures=await page.evaluate(async()=>{
   const {industrialNativeModels}=await import('/tests/engineering-ir13-industrial-fixtures.mjs'),{serializeEngineeringExport}=await import('/formats/engineering/export-dxf.js').then(m=>({serializeEngineeringExport:(_,s)=>m.serializeEngineeringDxf(s)}));
   return industrialNativeModels().filter(x=>['eccentric-fixed','closed-loop'].includes(x.name)).map(({name,model})=>({name,model,text:serializeEngineeringExport('dxf',{model}).text}));
  });
  for(const {name,model,text} of fixtures){
   try{
    await page.locator('#hifi-input-project').setInputFiles({name:name+'.dxf',mimeType:'application/dxf',buffer:Buffer.from(text)});
    await page.waitForFunction(expected=>{const m=window.__viewerShell.getRouteEngine().getState().model;return JSON.stringify(m.routes)===JSON.stringify(expected.routes)&&JSON.stringify(m.components)===JSON.stringify(expected.components)&&JSON.stringify(m.connections)===JSON.stringify(expected.connections);},model,{timeout:15000});
    out.push({name,result:'PASS'});
   }catch(e){out.push({name,result:'FAIL',error:e.message});}
  }
  return out;
 }finally{await page.close();}
}

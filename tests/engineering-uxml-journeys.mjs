// Execute each actual production canvas journey independently. Preserve
// all observations even when another journey fails; no assertion relaxed.
export async function runUxmlJourneys(context,address){
 const definitions=[['equipment-3d','./engineering-equipment-3d-browser.mjs','runEquipment3dBrowser'],['equipment-configs','./engineering-equipment-3d-config-browser.mjs','runEquipment3dConfigurations'],['lifecycle','./engineering-uxml-lifecycle-browser.mjs','runUxmlLifecycleBrowser'],['equipment','./engineering-uxml-equipment-browser.mjs','runUxmlEquipmentBrowser'],['support','./engineering-uxml-support-browser.mjs','runUxmlSupportBrowser'],['offset','./engineering-uxml-offset-browser.mjs','runUxmlOffsetBrowser'],['restraint','./engineering-uxml-restraint-browser.mjs','runUxmlRestraintBrowser'],['fitting','./engineering-uxml-fitting-browser.mjs','runUxmlFittingBrowser']];
 const results=[];
 for(const [name,path,fn] of definitions){try{const steps=await (await import(path))[fn](context,address);results.push({name,status:'PASS',steps});}catch(e){results.push({name,status:'FAIL',error:e.message});}console.log('UXML_JOURNEY '+JSON.stringify(results.at(-1)));}
 const page=await context.newPage();try{await page.goto(address);const {runUxmlSourceRecovery}=await import('./engineering-uxml-source-recovery-browser.mjs');results.push({name:'source-recovery',status:'PASS',steps:await runUxmlSourceRecovery(page)});}catch(e){results.push({name:'source-recovery',status:'FAIL',error:e.message});}finally{await page.close();}
 console.log('UXML_JOURNEY '+JSON.stringify(results.at(-1)));return results;
}

import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const fixture=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','0','ENDSEC','0','SECTION','2','ENTITIES','0','LINE','5','A','8','0','10','0','20','0','30','10','11','100','21','0','31','10','0','CIRCLE','5','B','8','0','10','0','20','20','30','0','40','10','0','ENDSEC','0','EOF',''].join('\n');
export async function runThreeEditBrowser(context,address){
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const open=async()=>{await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell?.getCadSession?.(),{},{timeout:60000});};
 const load=async(text,name)=>{await page.locator('#hifi-input-project').setInputFiles({name,mimeType:'application/dxf',buffer:Buffer.from(text)});await page.waitForFunction(n=>window.__viewerShell.getCadSession().sourceName===n&&window.__viewerShell.getCadSession().hasDocument(),name);};
 const geometry=()=>page.evaluate(()=>window.__viewerShell.getCadSession().document.entities[0].geometry);
 try{
  await open();await load(fixture,'three-edit.dxf');
  const trigger=page.locator('#hifi-btn-three-edit'),panel=page.getByRole('region',{name:'3D Edit workspace'});
  await trigger.click();await panel.waitFor();
  await page.evaluate(()=>{const shell=window.__viewerShell,s=shell.getCadSession(),e=s.document.entities[0];shell.selectComponent({sourceEntityId:e.id,id:e.id,type:e.type});});
  await panel.getByLabel('ΔZ',{exact:true}).fill('25');await panel.getByRole('button',{name:'Preview',exact:true}).click();
  assert.equal((await geometry()).start.z,10,'preview changed authoritative geometry');
  await panel.getByRole('button',{name:'Apply',exact:true}).click();assert.equal((await geometry()).start.z,35);
  await panel.getByRole('button',{name:'Undo',exact:true}).click();assert.equal((await geometry()).start.z,10);
  await panel.getByRole('button',{name:'Redo',exact:true}).click();assert.equal((await geometry()).start.z,35);
  const start=performance.now();
  for(let i=0;i<20;i++){await trigger.click();await trigger.click();}
  const switchingMs=performance.now()-start;
  assert.equal(await panel.count(),1);
  const downloaded=page.waitForEvent('download');await panel.getByRole('button',{name:'Save DXF',exact:true}).click();
  const bytes=await readFile(await (await downloaded).path());await load(bytes,'reopened.dxf');
  assert.equal((await geometry()).start.z,35);
  await trigger.click();
  const realFiles=[
    'test/AMCRPS_dxf_06-2025/AMCRPS_dxf_04-2025 - Final/AS Piles/AS500-11.0_2025.dxf',
    'test/benchmark-piping-rack.dxf',
    'Comments/dxf-1/STD-98-103440-MP-2343-00001-0018-GG1000SR0523-01.dxf',
  ];
  const observations=[];
  for(const path of realFiles){
    const name=path.split('/').at(-1);await load(await readFile(path),name);
    const before=await page.evaluate(()=>{const s=window.__viewerShell.getCadSession();return {ids:s.document.entities.map(e=>e.id),primitives:s.renderModel.primitives.length,revision:s.document.revision};});
    const t=performance.now();await trigger.click();await panel.waitFor();
    const after=await page.evaluate(()=>{const s=window.__viewerShell.getCadSession();return {ids:s.document.entities.map(e=>e.id),primitives:s.renderModel.primitives.length,revision:s.document.revision};});
    assert.deepEqual(after,before,'workspace switch modified source '+name);
    assert.ok(after.primitives>0,'empty projection '+name);await trigger.click();
    observations.push({name,entities:after.ids.length,primitives:after.primitives,switchMs:performance.now()-t});
  }
  assert.deepEqual(errors,[]);
  return {previewNonMutating:true,writeback:true,undoRedo:true,roundtrip:true,switches:20,switchingMs,realDrawings:observations,errors};
 }finally{await page.close();}
}

import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const fixture=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','0','ENDSEC','0','SECTION','2','ENTITIES','0','LINE','5','A','8','0','10','0','20','0','30','10','11','100','21','0','31','10','0','CIRCLE','5','B','8','0','10','0','20','20','30','0','40','10','0','ENDSEC','0','EOF',''].join('\n');
export async function runThreeEditBrowser(context,address){
 const page=await context.newPage(),errors=[];const evidence=await attachThreeEditEvidence(page,'native');page.on('pageerror',e=>errors.push(e.message));
 const open=async()=>{await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell?.getCadSession?.(),{},{timeout:60000});};
 const load=async(text,name)=>{await page.locator('#hifi-input-pcf').setInputFiles({name,mimeType:'application/dxf',buffer:Buffer.from(text)});await page.waitForFunction(n=>window.__viewerShell.getCadSession().sourceName===n&&window.__viewerShell.getCadSession().hasDocument(),name);};
 const geometry=()=>page.evaluate(()=>window.__viewerShell.getCadSession().document.entities[0].geometry);
 try{
  await open();await load(fixture,'three-edit.dxf');
  const trigger=page.locator('#hifi-btn-three-edit'),panel=page.getByRole('region',{name:'3D Edit workspace'});
  await trigger.click();await panel.waitFor();
  await page.evaluate(()=>{const shell=window.__viewerShell,s=shell.getCadSession(),e=s.document.entities[0];shell.selectComponent({sourceEntityId:e.id,id:e.id,type:e.type});});
  await evidence.capture('01-native-before');await panel.getByLabel('ΔZ',{exact:true}).fill('25');await panel.getByRole('button',{name:'Preview',exact:true}).click();
  assert.equal((await geometry()).start.z,10,'preview changed authoritative geometry');await evidence.capture('02-native-preview');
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
  // Real pointer drag through the six-handle gizmo; exact endpoint snap in original WCS.
  await load(fixture.replace('0\nCIRCLE\n5\nB\n8\n0\n10\n0\n20\n20\n30\n0\n40\n10','0\nLINE\n5\nB\n8\n0\n10\n200\n20\n0\n30\n10\n11\n250\n21\n0\n31\n10'),'snap-journey.dxf');
  await trigger.click();await panel.waitFor();
  await page.evaluate(()=>{const shell=window.__viewerShell,s=shell.getCadSession(),e=s.document.entities[0];shell.selectComponent({sourceEntityId:e.id,id:e.id,type:e.type});});
  await panel.getByText('Snap and precision',{exact:true}).click();await panel.getByLabel('Gizmo anchor').selectOption('First endpoint');
  await panel.getByLabel('Object snap aperture (px, optional)',{exact:true}).fill('20');
  await panel.getByRole('button',{name:'Move gizmo',exact:true}).click();await evidence.capture('03-native-gizmo');
  const drag=await page.evaluate(()=>{const r=window.__viewerShell.renderer,T=r.getThree(),canvas=r._renderer.domElement,box=canvas.getBoundingClientRect(),group=r._cadOverlayRoot.children.find(g=>g.name==='AA3-style CAD translation gizmo');group.updateMatrixWorld(true);const cone=group.children[0].cone,tip=cone.getWorldPosition(new T.Vector3());const project=p=>{const v=p.clone().project(r._camera);return {x:box.left+(v.x+1)*box.width/2,y:box.top+(1-v.y)*box.height/2};};return {a:project(tip),b:project(tip.clone().add(new T.Vector3(200,0,0)))};});
  await page.mouse.move(drag.a.x,drag.a.y);await page.mouse.down();await page.mouse.move(drag.b.x,drag.b.y,{steps:12});await page.mouse.up();
  assert.equal((await geometry()).start.x,0,'drag preview mutated source');
  await panel.getByRole('button',{name:'Apply',exact:true}).click();assert.ok(Math.abs((await geometry()).start.x-200)<1e-6,'object snap missed endpoint');
  assert.deepEqual(errors,[]);
  return {objectSnapDrag:true,previewNonMutating:true,writeback:true,undoRedo:true,roundtrip:true,switches:20,switchingMs,realDrawings:observations,errors};
 }catch(error){await evidence.failure(error);throw error;}finally{await page.close();}
}

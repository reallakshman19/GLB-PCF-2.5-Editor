import assert from 'node:assert/strict';
// Actual application: all eight engineering dialogs, catalogue, inspector,
// BM1 and layer surfaces. Individual observations survive a failed tool.
export async function runEngineeringWorkspaceCss(context,address){
 const page=await context.newPage(),results=[];try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),{},{timeout:60000});
  await page.locator('#hifi-btn-piping').click();
  await page.evaluate(async()=>{const e=window.__viewerShell.getRouteEngine();await e.executePrepared([{type:'ROUTE_POLYLINE_CREATE',payload:{routeId:'CSS-P1',points:[{x:0,y:0,z:0},{x:1000,y:0,z:0}],spec:{size:'100',odMm:114.3,wallThicknessMm:6.02}}}]);});
  const tools=[
   ['Runtime settings','button','Runtime settings'],['Project defaults','button','Project defaults'],['Property definitions','button','Property definitions'],['Materials','button','Materials'],['MTO','id','hifi-btn-engineering-inventory'],['Diagnostics','id','hifi-btn-engineering-diagnostics'],['LAFEA JSON','id','hifi-btn-export-lafea'],['Recover project','id','hifi-btn-project-recover'],['Catalogue','id','hifi-btn-masterdb']
  ];
  for(const [width,height] of [[1100,800],[390,844]])for(const theme of ['dark','light']){
   await page.setViewportSize({width,height});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
   for(const [name,kind,target] of tools){const row={width,height,theme,name,status:'FAIL'};
    try{
     if(kind==='button'){const d=page.locator('.designer-project-settings');if(!await d.evaluate(e=>e.open))await d.locator('summary').click();}
     const trigger=kind==='id'?page.locator('#'+target):page.getByRole('button',{name:target,exact:true});await trigger.click({timeout:8000});
     const dialog=page.locator('dialog[open]').last();await dialog.waitFor({timeout:10000});
     if(name==='MTO')await dialog.getByRole('button',{name:'Download occurrence MTO CSV'}).waitFor({timeout:30000});
     if(name==='MTO'){await dialog.locator('.engineering-disclosure').first().locator('summary').click();assert.ok(await dialog.locator('.engineering-disclosure').first().evaluate(d=>d.open));await dialog.locator('.engineering-disclosure').first().locator('summary').click();}
     const observed=await dialog.evaluate(d=>{const rect=d.getBoundingClientRect(),s=getComputedStyle(d),theme=getComputedStyle(document.documentElement),p=d.querySelector('.engineering-table-viewport'),button=d.querySelector('button:not([hidden])'),point=document.elementFromPoint(rect.left+Math.min(rect.width/2,100),rect.top+12);return {inside:rect.left>=-1&&rect.top>=-1&&rect.right<=innerWidth+1&&rect.bottom<=innerHeight+1,background:s.backgroundColor,foreground:s.color,themeBackground:theme.getPropertyValue('--bg-1').trim(),topHit:d.contains(point)||point===d,position:s.position,table:p?{scrollWidth:p.scrollWidth,clientWidth:p.clientWidth,overflow:getComputedStyle(p).overflowX}:null,button:button?getComputedStyle(button).borderRadius:null,notesCollapsed:d.querySelector('.engineering-disclosure')?.open===false,footer:!!d.querySelector('.engineering-dialog-actions')};});
     Object.assign(row,observed);assert.ok(observed.inside&&observed.topHit);assert.notEqual(observed.background,observed.foreground);assert.notEqual(observed.background,'rgba(0, 0, 0, 0)');assert.ok(observed.button!=='0px');
     if(name==='MTO'){assert.ok(observed.notesCollapsed&&observed.footer&&observed.table);assert.equal(observed.table.overflow,'auto');assert.ok(observed.table.scrollWidth>=observed.table.clientWidth);}
     row.status='PASS';
    }catch(e){row.error=e.message;}finally{await page.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close()));results.push(row);console.log('ENGINEERING_TOOL_CSS '+JSON.stringify(row));}
   }
  }
  // Static tool overlays and inspector are actual mounted surfaces, not dialogs.
  await page.setViewportSize({width:1100,height:800});
  const overlay=await page.evaluate(()=>{const shell=window.__viewerShell,e=shell.getRouteEngine(),c=e.getDerivedComponents()[0];shell.selectComponent(c,null,'css-audit');const panel=document.querySelector('#hifi-viewer-inspector');return {inspector:!!panel.querySelector('button'),dynamicStyle:!!document.querySelector('#hifi-bm1-dashboard-style,#cad-layer-manager-styles'),toolbar:[...document.querySelectorAll('#hifi-viewer-toolbar button:not([hidden])')].filter(b=>!b.closest('details:not([open])')).map(b=>({text:b.textContent.trim(),height:getComputedStyle(b).height,border:getComputedStyle(b).borderRadius}))};});
  assert.ok(overlay.inspector);assert.equal(overlay.dynamicStyle,false);results.push({name:'Inspector and static overlay stylesheet',status:'PASS',...overlay});
  return results;
 }finally{await page.close();}
}

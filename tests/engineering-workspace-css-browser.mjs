import assert from 'node:assert/strict';
// Use the actual application, generated controls and computed CSS, not a
// stand-alone reproduction of the dialog.
export async function runEngineeringWorkspaceCss(context,address){
 const page=await context.newPage(),results=[];try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.());
  await page.locator('#hifi-btn-piping').click();
  for(const [width,height] of [[1100,800],[390,844]]){
   await page.setViewportSize({width,height});
   for(const theme of ['dark','light']){
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    await page.getByRole('button',{name:'Runtime settings',exact:true}).click();
    const row=await page.evaluate(()=>{const d=document.querySelector('dialog.engineering-dialog[open]'),b=[...document.querySelectorAll('button')].find(x=>x.textContent==='Runtime settings'),p=document.querySelector('#hifi-btn-piping'),rect=d?.getBoundingClientRect(),style=getComputedStyle(d);return {dialog:!!d,inside:rect.left>=0&&rect.top>=0&&rect.right<=innerWidth+1&&rect.bottom<=innerHeight+1,scroll:style.overflowY==='auto',buttonClass:b.classList.contains('hifi-btn'),buttonHeight:getComputedStyle(b).height,pipingHeight:getComputedStyle(p).height,background:style.backgroundColor,foreground:style.color,fieldDisplay:getComputedStyle(d.querySelector('label')).display};});
    assert.ok(row.dialog&&row.inside&&row.scroll&&row.buttonClass);assert.equal(row.buttonHeight,row.pipingHeight);assert.equal(row.fieldDisplay,'grid');assert.notEqual(row.background,row.foreground);
    await page.locator('dialog.engineering-dialog[open]').getByRole('button',{name:'Close',exact:true}).click();assert.equal(await page.locator('dialog.engineering-dialog[open]').count(),0);results.push({width,height,theme,...row});
   }
  }
  assert.equal(await page.locator('#hifi-btn-cancel-native-exports').isVisible(),false);
  return results;
 }finally{await page.close();}
}

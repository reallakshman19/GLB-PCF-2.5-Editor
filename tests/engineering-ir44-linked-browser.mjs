import assert from 'node:assert/strict';
export async function runLinkedOverviewBrowser(page){
 const results=[];
 for(const [view,label,plane='xy'] of [['xy','Plan XY'],['xz','Front XZ'],['yz','Right YZ'],['iso','ISO'],['iso','ISO','xz'],['iso','ISO','yz']]){
  const setup=await page.evaluate(async({view,plane})=>{
   const {createRouteEngine}=await import('/editor/route-engine.js'),{appendSceneOverview,sceneCentrelineRows,sceneProjection}=await import('/js/ui/designer-scene-overview.js');
   const e=createRouteEngine({liveAuthority:{}}),host=document.createElement('div');host.id='ir44-overview';host.style.cssText='position:fixed;inset:0;background:white;color:black;z-index:99999;padding:12px;overflow:auto';document.body.append(host);
   const target=view==='iso'&&plane==='xz'?{x:0,y:0,z:1000}:view==='yz'||view==='iso'&&plane==='yz'?{x:0,y:1000,z:0}:{x:1000,y:0,z:0},id=e.createPolyline([{x:0,y:0,z:0},target],{size:'50',odMm:60,wallThicknessMm:4}),c=()=>e.getDerivedComponents().find(c=>c.type==='PIPE'&&c.attributes.ROUTE_ID===id);
   let selected=0,changes=0;
   function render(){host.replaceChildren();appendSceneOverview(host,c(),e,{isCurrent:()=>host.isConnected,onSelectScene:r=>{if(r.routeId!==id)return false;selected++;render();return true;},onChange:()=>{changes++;render();}});}
   window.__ir44={e,host,id,get selected(){return selected;},get changes(){return changes;},geometry:()=>e.getRoutes().find(r=>r.id===id),render};render();host.querySelector('details').open=true;
   const items=sceneProjection(sceneCentrelineRows(e.getState().model),view,320,220);return {points:items[0].points,target};
  },{view,plane});
  try{
   const canvas=page.locator('#ir44-overview canvas[aria-label^="'+label+' selectable"]');await canvas.waitFor();const box=await canvas.boundingBox();const screen=p=>({x:box.x+p[0]*box.width/320,y:box.y+p[1]*box.height/220}),[a,b]=setup.points.map(screen);
   await page.mouse.click((a.x+b.x)/2,(a.y+b.y)/2);await page.waitForFunction(()=>window.__ir44.selected===1&&document.querySelector('#ir44-overview details')?.open);results.push(view+' '+plane+' selection');if(view==='iso')await page.getByLabel('Linked ISO drag plane',{exact:true}).selectOption(plane);
   const fresh=await canvas.boundingBox(),p0={x:fresh.x+setup.points[0][0]*fresh.width/320,y:fresh.y+setup.points[0][1]*fresh.height/220},p1={x:fresh.x+setup.points[1][0]*fresh.width/320,y:fresh.y+setup.points[1][1]*fresh.height/220};
   await page.mouse.move(p1.x,p1.y);await page.mouse.down();await page.mouse.move(p1.x+(p0.x-p1.x)*.2,p1.y+(p0.y-p1.y)*.2,{steps:5});assert.equal(await page.evaluate(()=>window.__ir44.changes),0);await page.mouse.up();await page.waitForFunction(()=>window.__ir44.changes===1,{},{timeout:15000});const actual=await page.evaluate(()=>window.__ir44.geometry().nodes.at(-1));assert.ok(Math.hypot(actual.x-setup.target.x*.8,actual.y-setup.target.y*.8,actual.z-setup.target.z*.8)<15,JSON.stringify({view,actual}));results.push(view+' '+plane+' drag');
   const history=await page.evaluate(async()=>{const s=window.__ir44,undo=await s.e.undoAsync(),original=s.geometry().nodes.at(-1),redo=await s.e.redoAsync(),edited=s.geometry().nodes.at(-1);return {undo,redo,original,edited};});assert.ok(history.undo&&history.redo);assert.ok(Math.hypot(history.original.x-setup.target.x,history.original.y-setup.target.y,history.original.z-setup.target.z)<1e-6);assert.deepEqual(history.edited,actual);results.push(view+' '+plane+' history');
  }finally{await page.evaluate(()=>{const s=window.__ir44;s.e.dispose();s.host.remove();delete window.__ir44;});}
 }return results;
}

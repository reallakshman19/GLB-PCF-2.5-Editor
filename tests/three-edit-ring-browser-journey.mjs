import assert from 'node:assert/strict';
// Actual pointer gesture on the rendered rings. Independently sample the
// visible projected curves to find a point separated from competing rings.
export async function runRotationRingGestures(page,panel,fixture,snapshot,evidence){
 const results=[],failures=[];
 for(const axis of ['X','Y','Z']){
  const label='R27-ring-'+axis;let oriented=false,applied=false;
  try{
   if(axis==='X'){await page.evaluate(id=>{const e=window.__viewerShell.getRouteEngine(),r=e.getRoutes().find(r=>r.id===id);return e.executeNetwork({type:'rotateNetwork',routeId:id,pivot:r.nodes[0],axis:'Y',angle:90});},fixture.a);oriented=true;}
   const before=await snapshot(),pivot=before.routes.find(r=>r.id===fixture.a).nodes[0];
   await page.evaluate(id=>{const t=window.__threeEdit;t.select(t.getComponents().find(c=>c.type==='PIPE'&&c.attributes?.ROUTE_ID===id).id);t.renderer.setView('iso-ne');},fixture.a);
   await panel.getByLabel('Precision HUD placement').selectOption('docked');
   await panel.getByRole('button',{name:'Rotate',exact:true}).click();
   const form=panel.getByRole('form',{name:'Viewport XYZ endpoint editor'});
   await page.waitForFunction(()=>window.__threeEdit.renderer._scene.getObjectByName('AA3-style CAD translation gizmo')?.children.some(o=>o.userData.threeEditHandle==='RX'));
   const gesture=await page.evaluate(axis=>{
    const r=window.__threeEdit.renderer,T=r.getThree(),canvas=r._renderer.domElement,box=canvas.getBoundingClientRect(),group=r._scene.getObjectByName('AA3-style CAD translation gizmo');r._camera.updateMatrixWorld(true);group.updateMatrixWorld(true);
    const point=(h,a)=>{const q=h.localToWorld(new T.Vector3(.83*Math.cos(a),.83*Math.sin(a),0)).project(r._camera);return {x:box.left+(q.x+1)*box.width/2,y:box.top+(1-q.y)*box.height/2};};
    const target=group.children.find(h=>h.userData.threeEditHandle==='R'+axis),other=group.children.filter(h=>h!==target).flatMap(h=>Array.from({length:192},(_,i)=>point(h,i*Math.PI/96)));
    let best=null;for(let i=0;i<192;i++){const angle=i*Math.PI/96,a=point(target,angle),b=point(target,angle+Math.PI/6);if(document.elementFromPoint(a.x,a.y)!==canvas||document.elementFromPoint(b.x,b.y)!==canvas)continue;const separation=Math.min(...other.map(q=>Math.hypot(q.x-a.x,q.y-a.y)));if(!best||separation>best.separation)best={a,b,separation};}return best;
   },axis);
   assert.ok(gesture&&gesture.separation>6,'No separated visible '+axis+' ring sample');
   await page.mouse.move(gesture.a.x,gesture.a.y);await page.mouse.down();const active=await page.evaluate(()=>window.__threeEdit.renderer._scene.getObjectByName('AA3-style CAD translation gizmo').userData.activeHandle);if(active!=='R'+axis){await page.mouse.up();throw Error('Picked '+active+' instead of R'+axis);}
   await page.mouse.move(gesture.b.x,gesture.b.y,{steps:12});await page.mouse.up();
   await page.waitForFunction(()=>window.__threeEdit.renderer._scene.getObjectByName('three-edit-prepared-network-preview')?.userData.changedRows>0);
   assert.deepEqual(await snapshot(),before);
   const actualAxis=await form.getByLabel('Rotation axis').inputValue(),degrees=Number(await form.getByLabel('Rotation angle degrees').inputValue());assert.equal(actualAxis,axis);assert.ok(Math.abs(degrees-30)<3,'Actual ring angle '+degrees);
   await form.getByRole('button',{name:'Apply endpoint',exact:true}).click();await form.waitFor({state:'detached'});applied=true;
   const after=await snapshot(),cos=Math.cos(degrees*Math.PI/180),sin=Math.sin(degrees*Math.PI/180);
   for(const route of after.routes)for(const n of route.nodes){const o=before.routes.find(q=>q.id===route.id).nodes.find(q=>q.id===n.id),x=o.x-pivot.x,y=o.y-pivot.y,z=o.z-pivot.z,v=axis==='X'?[x,y*cos-z*sin,y*sin+z*cos]:axis==='Y'?[x*cos+z*sin,y,-x*sin+z*cos]:[x*cos-y*sin,x*sin+y*cos,z];assert.ok(Math.hypot(n.x-pivot.x-v[0],n.y-pivot.y-v[1],n.z-pivot.z-v[2])<1e-6);}
   assert.deepEqual(after.connections,before.connections);await evidence.capture(label);await page.evaluate(()=>window.__viewerShell.getRouteEngine().undoAsync());applied=false;assert.deepEqual(await snapshot(),before);
   results.push({label,passed:true});console.log('R27_RING_DRAG_PASS '+JSON.stringify({axis,degrees,separation:gesture.separation}));
  }catch(e){failures.push({label,error:e.message});console.error('R27_RING_DRAG_FAIL '+JSON.stringify(failures.at(-1)));await evidence.capture('failure-'+label);}
  finally{const close=panel.getByRole('form',{name:'Viewport XYZ endpoint editor'}).getByRole('button',{name:'Close',exact:true});if(await close.isVisible())await close.click();if(applied)await page.evaluate(()=>window.__viewerShell.getRouteEngine().undoAsync());if(oriented)await page.evaluate(()=>window.__viewerShell.getRouteEngine().undoAsync());}
 }
 return {results,failures};
}

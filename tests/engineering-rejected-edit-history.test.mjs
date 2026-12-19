import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {createRuntimeSettings} from '../core/engineering/runtime-settings.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
const pt=x=>({x,y:0,z:0});
const checks=['sync','async-local','async-worker'];
for(const mode of checks)test('rejected fitSpan preserves both history stacks, exact geometry and selection: '+mode,async()=>{
 const settings=createRuntimeSettings();settings.update({hydrationThreshold:1});
 const e=createRouteEngine(mode==='async-worker'?{liveAuthority:{settings,workerFactory:liveWorker,streamThreshold:1}}:undefined);
 try{
  const id=e.createPolyline([pt(0),pt(1000)],{size:'100',odMm:114.3,wallThicknessMm:6.02});
  const r=e.getActiveRoute(),last=r.nodes.at(-1).id,seg=r.segments[0].id;
  const command=x=>({type:'fitSpan',routeId:id,segmentId:seg,operation:'endpoint',nodeId:last,point:pt(x)});
  const exec=mode==='sync'?(cmd)=>e.executeNetworkSync(cmd):(cmd)=>e.executeNetwork(cmd);
  const undo=()=>mode==='sync'?e.undo():e.undoAsync();
  const redo=()=>mode==='sync'?e.redo():e.redoAsync();
  const checkReject=async(x)=>{
   const before=e.getState(),result=await exec(command(x)),after=e.getState();
   assert.match((result.warnings||[]).join(' '),/collapses.*original geometry retained/i);
   assert.match(after.diagnostics.networkWarnings.join(' '),/original geometry retained/i);
   assert.strictEqual(after.model,before.model);
   assert.strictEqual(after.selection,before.selection);
   assert.strictEqual(after.history.undoStack,before.history.undoStack);
   assert.strictEqual(after.history.redoStack,before.history.redoStack);
  };
  await checkReject(0);
  if(mode==='async-worker')assert.equal(e.getLastProfile()?.authority,'worker','test must exercise authoritative worker receipt');
  const start=e.getState();await exec(command(1100));
  assert.equal(e.getRoutes()[0].nodes.at(-1).x,1100);
  assert.equal(e.getState().history.undoStack.length,start.history.undoStack.length+1);
  assert.equal(await undo(),true);assert.deepEqual(e.getState().model,start.model);assert.equal(e.getState().history.redoStack.length,1);
  await checkReject(-100);assert.equal(await redo(),true);assert.equal(e.getRoutes()[0].nodes.at(-1).x,1100);
  await checkReject(0);assert.equal(await undo(),true);assert.deepEqual(e.getState().model,start.model);
 }finally{e.dispose();}
});

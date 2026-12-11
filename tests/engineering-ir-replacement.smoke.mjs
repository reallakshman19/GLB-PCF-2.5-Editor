import test from 'node:test';
import assert from 'node:assert/strict';
import {replacePipeFitting} from '../core/engineering/replace-pipe-fitting.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
const pt=(x,y=0,z=0)=>({x,y,z});
const make=()=>({id:'R',nodes:[{id:'L',...pt(-1000)},{id:'A',...pt(0)},{id:'B',...pt(229)},{id:'Z',...pt(1000)}],segments:[{id:'S1',kind:'PIPE',from:'L',to:'A'},{id:'S2',kind:'PIPE',from:'B',to:'Z'}],engineering:[{id:'F',type:'VALVE',payload:{size:'100',length:229},properties:{},ports:{runIn:'A',runOut:'B'}}]});
const run=(route,mode,length=305,extra={})=>replacePipeFitting(route,{id:'F',component:'VALVE',placementMode:mode,fields:{length,size:'100',catalogueRecordId:'IR-VALVE'},...extra});
const point=(r,id)=>r.nodes.find(n=>n.id===id);
for(const [mode,a,b] of [['inlet',0,305],['centre',-38,267],['outlet',-76,229]])test('IR local placement '+mode,()=>{
 const before=make(),snapshot=structuredClone(before),r=run(before,mode).route,f=r.engineering[0];
 assert.deepEqual(before,snapshot);assert.equal(point(r,'A').x,a);assert.equal(point(r,'B').x,b);assert.equal(point(r,'L').x,-1000);assert.equal(point(r,'Z').x,1000);
 assert.deepEqual(f.ports,before.engineering[0].ports);assert.equal(f.placement.installedLengthMm,305);assert.equal(f.geometryStatus,'SPAN_MATCHED');
 assert.equal(r.segments,before.segments);
});
test('IR shorter fitting expands adjacent pipe with fixed centre',()=>{const r=run(make(),'centre',200).route;assert.equal(point(r,'A').x,14.5);assert.equal(point(r,'B').x,214.5);assert.equal(r.engineering[0].geometryStatus,'SPAN_MATCHED');});
test('IR keep-port mismatch explicit unresolved',()=>{const before=make(),r=run(before,'keep').route;assert.equal(r.nodes,before.nodes);assert.equal(r.engineering[0].geometryStatus,'UNRESOLVED');assert.equal(r.engineering[0].placement.installedLengthMm,229);});
test('IR linked port prevents automatic move but keeps editable replacement',()=>{const before=make(),r=run(before,'centre',305,{protectedPorts:['B']}).route;assert.equal(r.nodes,before.nodes);assert.equal(r.engineering[0].geometryStatus,'UNRESOLVED');assert.match(r.engineering[0].warning,/linked or shared/);});
test('IR insufficient straight pipe cannot reverse span',()=>{const before=make(),r=run(before,'inlet',1100).route;assert.equal(r.nodes,before.nodes);assert.match(r.engineering[0].warning,/Insufficient straight pipe/);});
test('IR noncollinear pipe stays in original position',()=>{const before=make();before.nodes[3].y=20;const r=run(before,'inlet').route;assert.equal(r.nodes,before.nodes);assert.match(r.engineering[0].warning,/not collinear/);});
test('IR support station remains fixed during adjacent pipe resize',()=>{const before=make();before.engineering.push({id:'S',type:'SUPPORT',payload:{},anchor:{segmentId:'S2',fraction:0.5},lastPoint:pt(614.5)});const r=run(before,'inlet').route,s=r.engineering[1];assert.equal(s.lastPoint.x,614.5);assert.ok(Math.abs(305+(1000-305)*s.anchor.fraction-614.5)<1e-6);});
test('IR overtaken support retained at original unresolved station',()=>{const before=make();before.engineering.push({id:'S',type:'SUPPORT',payload:{},anchor:{segmentId:'S2',fraction:0.01}});const r=run(before,'inlet').route,s=r.engineering[1];assert.equal(s.anchor,null);assert.ok(Math.abs(s.lastPoint.x-236.71)<1e-6);assert.equal(r.engineering[0].geometryStatus,'UNRESOLVED');});
test('IR blind flange closure retained unresolved',()=>{const before=make(),r=run(before,'centre',22.3,{component:'FLANGE',fields:{length:22.3,subtype:'BLIND'}}).route;assert.equal(r.nodes,before.nodes);assert.equal(r.engineering[0].geometryStatus,'UNRESOLVED');assert.match(r.engineering[0].warning,/Blind flange/);});
test('IR prepared placement preview, commit and history agree',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:()=>liveWorker('../runtime/engineering/route-preparation-worker.js')},liveAuthority:{workerFactory:liveWorker}});
 try{
  const id=e.createPolyline([pt(0),pt(3000)],{size:'100'}),r=e.getRoutes().find(r=>r.id===id);
  await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId:id,segmentId:r.segments[0].id,id:'F',component:'VALVE',stationMm:1500,length:229,size:'100'})]);
  const before=e.getState().model,cmd=createCommand(CommandTypes.REPLACE_PIPE_FITTING,{routeId:id,id:'F',component:'VALVE',fields:{length:305,size:'100'},placementMode:'centre'});
  const preview=await e.previewFitting(cmd);assert.equal(e.getState().model,before);assert.equal(preview.placement.installedLengthMm,305);assert.equal(preview.geometryStatus,'SPAN_MATCHED');
  await e.executePrepared([cmd]);const c=e.getDerivedComponents().find(x=>x.id==='F');assert.deepEqual(c.geometry,preview.geometry);assert.equal(c.geometry.ep1.x,1347.5);assert.equal(c.geometry.ep2.x,1652.5);assert.equal(c.attributes['ENGINEERING-PLACEMENT-STATUS'],'SPAN_MATCHED');
  assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);assert.equal(await e.redoAsync(),true);
 }finally{e.dispose();}
});

test('IR29 automatic local fit selects fixed inlet or outlet, or centre when both free',()=>{
 for(const [fixed,mode,a,b] of [['A','inlet',0,305],['B','outlet',-76,229],['','centre',-38,267]]){
  const before=make();if(fixed)point(before,fixed).fixed=true;const r=run(before,'auto').route;
  assert.equal(point(r,'A').x,a);assert.equal(point(r,'B').x,b);assert.equal(r.engineering[0].placement.mode,mode);assert.equal(r.engineering[0].geometryStatus,'SPAN_MATCHED');
 }
});
test('IR29 both fixed fitting ports remain unchanged when auto fit is infeasible',()=>{
 const before=make();point(before,'A').fixed=true;point(before,'B').fixed=true;const r=run(before,'auto').route;
 assert.equal(r.nodes,before.nodes);assert.equal(r.engineering[0].geometryStatus,'UNRESOLVED');assert.match(r.engineering[0].warning,/No feasible local placement/);
});
test('IR29 mismatch on stationary inlet cannot be silently admitted',()=>{
 const before=make();before.spec={odMm:114.3};before.segments[1].properties={odMm:168.3};
 const r=run(before,'inlet',305,{fields:{length:305,size:'100',odMm:168.3}}).route;
 assert.equal(r.nodes,before.nodes);assert.match(r.engineering[0].warning,/OD differs/);
});

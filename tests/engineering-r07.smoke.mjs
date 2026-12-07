import test from 'node:test';
import assert from 'node:assert/strict';
import {historyChangeSet,assembleStoredHistory} from '../core/engineering/history-storage.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {projectChangeSet,assembleProject} from '../core/engineering/project-format.js';
test('incremental history records are written once and undo only changes manifest',()=>{
 const e=createRouteEngine();try{
 const id=e.startRoute({x:0,y:0,z:0}),first=e.getState().history;
 e.addToPoint(id,{x:0,y:0,z:100});const second=e.getState().history;
 const initial=historyChangeSet(undefined,first),delta=historyChangeSet(first,second);
 assert.equal(initial.changes.length,1);assert.equal(delta.changes.length,1);
 e.undo();const third=e.getState().history,undo=historyChangeSet(second,third);
 assert.equal(undo.changes.length,0);assert.equal(undo.manifest.redo.length,1);
 const records=[...initial.changes,...delta.changes];
 const h=assembleStoredHistory(undo.manifest,records);assert.deepEqual(h.undoStack,third.undoStack);assert.deepEqual(h.redoStack,third.redoStack);
 const model=e.getState().model,d=projectChangeSet(null,model),meta={...d,name:'Recovered',selection:e.getState().selection,historyManifest:undo.manifest};
 const restored=assembleProject(meta,[...d.changes,...records]);assert.equal(restored.project.history.redoStack.length,1);
 const broken=assembleProject(meta,d.changes);assert.ok(broken.warnings.length);assert.ok(!broken.project.history);
 e.addToPoint(id,{x:0,y:0,z:200});const branch=historyChangeSet(third,e.getState().history);
 assert.equal(branch.changes.filter(c=>c.value===null).length,1);
 }finally{e.dispose();}
});

test('reusable specifications propagate defaults while preserving explicit route and segment overrides',async()=>{
 const e=createRouteEngine({preparation:{workerFactory:()=>{throw Error('unavailable');}}});try{
 const a=e.startRoute({x:0,y:0,z:0},{size:'150',pipelineRef:'P-1'});e.addToPoint(a,{x:0,y:0,z:100});
 const b=e.startRoute({x:100,y:0,z:0},{size:'80',pipelineRef:'P-2'});e.addToPoint(b,{x:100,y:0,z:100});
 await e.executeNetwork({type:'saveSpecification',specId:'A1',values:{size:'100',schedule:'40',pipingClass:'A1',custom:{service:'Steam'}}});
 for(const routeId of [a,b])await e.executeNetwork({type:'assignSpecification',routeId,specId:'A1',retain:false});
 assert.equal(e.getRoutes()[0].spec.pipelineRef,'P-1');assert.equal(e.getRoutes()[0].spec.schedule,'40');
 await e.executePrepared([{type:'SET_ENGINEERING_PROPERTY',payload:{routeId:a,key:'schedule',value:'80'}}]);
 await e.executeNetwork({type:'saveSpecification',specId:'A1',values:{size:'100',schedule:'60',pipingClass:'A1'}});
 assert.equal(e.getRoutes()[0].spec.schedule,'80');assert.equal(e.getRoutes()[1].spec.schedule,'60');
 await e.executePrepared([{type:'SET_ENGINEERING_PROPERTY',payload:{routeId:a,key:'schedule',value:null}}]);
 assert.equal(e.getRoutes()[0].spec.schedule,'60');e.undo();assert.equal(e.getRoutes()[0].spec.schedule,'80');
 }finally{e.dispose();}
});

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

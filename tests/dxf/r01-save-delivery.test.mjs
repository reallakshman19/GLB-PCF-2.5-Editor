import test from 'node:test';
import assert from 'node:assert/strict';
import { CadDocumentSession } from '../../js/ui/cad/cad-document-session.js';
import { AddEntityCommand } from '../../core/commands/cad/index.js';
import { DxfEntity } from '../../formats/dxf/model/dxf-entity.js';
test('failed download keeps edited document dirty and returns native bytes',()=>{
 const session=new CadDocumentSession();
 session.createBlankDocument();
 session.executeCommand(new AddEntityCommand(new DxfEntity({type:'LINE',layerId:'0',geometry:{start:{x:0,y:0,z:0},end:{x:5,y:0,z:0}}})));
 const oldWindow=globalThis.window,oldDocument=globalThis.document;
 try {
   globalThis.window={};
   globalThis.document={createElement:()=>({click(){throw Error('download denied');}})};
   const result=session.saveDxf();
   assert.equal(result.delivery,'download-failed');
   assert.equal(session.isDirty(),true);
   assert.ok(result.bytes.length>0);
   globalThis.document={createElement:()=>({click(){}})};
   assert.equal(session.saveDxf().delivery,'download-initiated');
   assert.equal(session.isDirty(),false);
 }finally {
   if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;
   if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;
 }
});

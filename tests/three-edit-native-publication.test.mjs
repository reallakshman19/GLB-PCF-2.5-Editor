import test from 'node:test';import assert from 'node:assert/strict';
import {CadDocumentSession} from '../js/ui/cad/cad-document-session.js';
import {makeNativeCommand} from '../js/ui/cad/three-edit-intent.js';
import {captureCadRenderPublication} from '../js/renderer/cad-render-publication.js';
import {planCadPrimitiveReconcile} from '../js/renderer/cad-scene-reconcile.js';
const source=['0','SECTION','2','ENTITIES','0','LINE','5','A','8','0','10','0','20','0','30','10','11','100','21','0','31','10','0','ENDSEC','0','EOF',''].join('\n');
test('actual native authority mutates its publication; renderer snapshot preserves previous revision and primitive',()=>{const s=new CadDocumentSession();s.loadDxf(source);const old=s.renderModel,before=captureCadRenderPublication(old),id=s.document.entities[0].id;s.executeCommand(makeNativeCommand([id],{kind:'move',delta:{x:0,y:0,z:25}}));assert.equal(before.primitives[0].start.z,10);assert.equal(s.renderModel.primitives[0].start.z,35);assert.notEqual(before.sourceDocument.revision,s.document.revision);const plan=planCadPrimitiveReconcile(before.primitives,s.renderModel.primitives);assert.equal(plan.remove.length,1);assert.equal(plan.create.length,1);s.undo();assert.equal(s.renderModel.primitives[0].start.z,10);});

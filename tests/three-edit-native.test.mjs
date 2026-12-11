import test from 'node:test';
import assert from 'node:assert/strict';
import {CadDocumentSession} from '../js/ui/cad/cad-document-session.js';
import {axisRotationAffine} from '../geometry/cad/axis-rotation.js';
import {affinePoint,conicBasis} from '../geometry/cad/affine3d.js';
import {basisCurrent,captureBasis,constrainedDelta,makeNativeCommand,nudgeDelta} from '../js/ui/cad/three-edit-intent.js';
import {encodeCommand,decodeCommand} from '../runtime/cad/session-command-codec.js';

const source=['0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','0','ENDSEC','0','SECTION','2','ENTITIES','0','LINE','5','A','8','0','10','0','20','0','30','10','11','100','21','0','31','10','0','CIRCLE','5','B','8','0','10','0','20','20','30','0','40','10','0','ENDSEC','0','EOF',''].join('\n');
const create=()=>{const s=new CadDocumentSession();s.loadDxf(source,'three-edit.dxf');return s;};
const ids=s=>s.document.entities.map(e=>e.id);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} vs ${b}`);
test('C1 native identity and unaffected entity survive XYZ move',()=>{const s=create(),[a,b]=ids(s),before=structuredClone(s.getEntity(b).geometry);s.executeCommand(makeNativeCommand([a],{kind:'move',delta:{x:2,y:3,z:7}}));assert.deepEqual(ids(s),[a,b]);near(s.getEntity(a).geometry.start.z,17);assert.deepEqual(s.getEntity(b).geometry,before);});
test('C2 true rotation about Y through nonzero pivot',()=>{const p=affinePoint({x:5,y:0,z:2},axisRotationAffine({x:1,y:0,z:2},{x:0,y:1,z:0},90));near(p.x,1);near(p.z,-2);});
test('C3 native rigid rotation and history update original line',()=>{const s=create(),[a]=ids(s);const c=makeNativeCommand([a],{kind:'rotate',pivot:{x:0,y:0,z:0},axis:{x:0,y:1,z:0},angle:90});s.executeCommand(decodeCommand(encodeCommand(c)));near(s.getEntity(a).geometry.end.z,-100);s.undo();near(s.getEntity(a).geometry.end.z,10);s.redo();near(s.getEntity(a).geometry.end.z,-100);});
test('C4 circle remains exact native conic with tilted normal',()=>{const s=create(),[,b]=ids(s);s.executeCommand(makeNativeCommand([b],{kind:'rotate',pivot:{x:0,y:0,z:0},axis:{x:1,y:0,z:0},angle:90}));const e=s.getEntity(b),basis=conicBasis(e);assert.equal(e.type,'CIRCLE');near(e.geometry.radius,10);near(basis.center.z,20);near(basis.n.y,-1);});
test('C5 save and reopen preserve moved 3D coordinates',()=>{const s=create(),[a]=ids(s);s.executeCommand(makeNativeCommand([a],{kind:'move',delta:{x:1,y:2,z:3}}));const bytes=s.saveDxf('three-edit.dxf',{download:false}).bytes;const r=new CadDocumentSession();r.loadDxf(bytes,'reopen.dxf');near(r.document.entities[0].geometry.end.z,13);});
test('G1 stale preview invalidated after another command',()=>{const s=create(),[a]=ids(s);s.selectionManager.select([a]);const b=captureBasis(s);assert.ok(basisCurrent(s,b));s.executeCommand(makeNativeCommand([a],{kind:'move',delta:{x:1,y:0,z:0}}));assert.equal(basisCurrent(s,b),false);});
test('G2 AA3 keyboard mapping and configurable constraints; invalid numbers rejected',()=>{assert.deepEqual(nudgeDelta('PageUp',5),{x:0,y:0,z:5});assert.deepEqual(constrainedDelta({x:7,y:13,z:30},'XY',5),{x:5,y:15,z:0});assert.throws(()=>constrainedDelta({x:'',y:0,z:0},'XYZ',null));assert.throws(()=>axisRotationAffine({x:0,y:0,z:0},{x:0,y:0,z:0},90));});

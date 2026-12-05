import test from 'node:test';
import assert from 'node:assert/strict';
import { conicBasis,conicPoint,affinePoint,scaleAffine,rotationAffine,translationAffine,mirrorAffine,transformConic } from '../../geometry/cad/affine3d.js';
import { CadDocumentSession } from '../../js/ui/cad/cad-document-session.js';
import { DxfEntity } from '../../formats/dxf/model/dxf-entity.js';
import { AddEntityCommand,ScaleEntitiesCommand,MirrorEntitiesCommand } from '../../core/commands/cad/index.js';
import { DxfDocumentParser } from '../../formats/dxf/parser/dxf-document-parser.js';
import { DxfDocumentWriter } from '../../formats/dxf/writer/dxf-document-writer.js';
const p=(x,y,z=0)=>({x,y,z});
const arc={"type":"ARC","geometry":{"center":{"x":1,"y":2,"z":3},"radius":3,"startAngle":300,"endAngle":40,"extrusion":{"x":0,"y":0,"z":1}}},ell={"type":"ELLIPSE","geometry":{"center":{"x":1,"y":2,"z":3},"majorAxis":{"x":3,"y":4,"z":0},"ratio":0.35,"extrusion":{"x":0,"y":0,"z":1},"startParam":5.6,"endParam":0.9}},tilted={"type":"ARC","geometry":{"center":{"x":1,"y":2,"z":3},"radius":3,"startAngle":300,"endAngle":40,"extrusion":{"x":1,"y":2,"z":3}}};
function verify(src,m,dst,reverse=false){
 const a=conicBasis(src),b=conicBasis(dst);
 for(const x of [0,.125,.5,.875,1]){
   const u=affinePoint(conicPoint(a,a.start+a.sweep*(reverse?1-x:x)),m),v=conicPoint(b,b.start+b.sweep*x);
   assert.ok(Math.hypot(u.x-v.x,u.y-v.y,u.z-v.z)<1e-8);
 }
}
test('native affine conic samples',()=>{
 for(const [src,m,reverse] of [[arc,scaleAffine(p(0,0),1,3,1),false],[ell,scaleAffine(p(1,4,2),3,.5,2),false],[tilted,scaleAffine(p(1,4,2),3,.5,2),false],[tilted,rotationAffine(p(3,4),39),false],[tilted,translationAffine(2,3,-4),false],[ell,mirrorAffine(p(2,3),Math.SQRT1_2,Math.SQRT1_2),true],[arc,mirrorAffine(p(0,0),1,0),true]])verify(src,m,transformConic(src,m),reverse);
});
test('production session command, writer, undo and reopen',()=>{
 const s=new CadDocumentSession();s.createBlankDocument();
 const ent=new DxfEntity({...arc,layerId:'0'});s.executeCommand(new AddEntityCommand(ent));
 const handle=ent.handle;
 s.loadDxf(DxfDocumentWriter.writeBytes(s.document),'baseline.dxf');
 const e=s.document.entities.find(e=>e.handle===handle),key=e.id;
 s.executeCommand(new ScaleEntitiesCommand([key],p(0,0),{x:1,y:3,z:1}));
 assert.equal(e.type,'ELLIPSE');assert.equal(e.handle,handle);
 const reopened=DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(s.document));
 verify(arc,scaleAffine(p(0,0),1,3,1),reopened.entities.find(e=>e.handle===handle));
 s.undo();assert.equal(e.type,'ARC');s.redo();assert.equal(e.type,'ELLIPSE');
 s.executeCommand(new MirrorEntitiesCommand([key],p(0,0),p(1,0),{eraseSource:true}));
 const mirrored=DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(s.document));
 verify(transformConic(arc,scaleAffine(p(0,0),1,3,1)),mirrorAffine(p(0,0),1,0),mirrored.entities.find(e=>e.handle===handle),true);
});

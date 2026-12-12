import test from 'node:test';
import assert from 'node:assert/strict';
import {CadDocumentSession} from '../js/ui/cad/cad-document-session.js';
import {createSpatialSnapIndex} from '../core/geometry/cad-spatial-snap-index.js';
import {makeNativeCommand} from '../js/ui/cad/three-edit-intent.js';
import {affinePoint,ocsAffine} from '../geometry/cad/affine3d.js';
import {axisRotationAffine} from '../geometry/cad/axis-rotation.js';
const p=(x,y,z=0)=>({x,y,z}),near=(a,b)=>assert.ok(Math.hypot(a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0))<1e-6,JSON.stringify([a,b]));
const raw=(type,tags,id='A')=>[0,type,5,id,8,'0',...tags];
const line=(id,a,b)=>raw('LINE',[10,a.x,20,a.y,30,a.z,11,b.x,21,b.y,31,b.z],id);
const session=(rows,blocks=[])=>{const s=new CadDocumentSession();s.loadDxf([0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1027',0,'ENDSEC',...blocks,0,'SECTION',2,'ENTITIES',...rows.flat(),0,'ENDSEC',0,'EOF',''].join('\n'),'r03.dxf');return s;};
const blocks=[0,'SECTION',2,'BLOCKS',0,'BLOCK',5,'B1',8,'0',2,'BLK',70,0,10,0,20,0,30,0,...line('B2',p(0,0),p(10,0)),0,'ENDBLK',5,'B3',8,'0',0,'ENDSEC'];
const block=raw('INSERT',[2,'BLK',10,20,20,30,30,40,41,2,42,3,43,4,50,90]);
const attached=raw('INSERT',[2,'BLK',10,20,20,30,30,40,66,1,0,'ATTRIB',5,'C',8,'0',10,25,20,30,30,40,40,2,1,'VALVE-01',2,'TAG',70,0,50,10,0,'SEQEND',5,'D',8,'0']);
const legacy=raw('POLYLINE',[66,1,70,0,10,0,20,0,30,5,0,'VERTEX',5,'C',8,'0',10,0,20,0,30,0,42,1,0,'VERTEX',5,'D',8,'0',10,10,20,0,30,0,0,'SEQEND',5,'E',8,'0']);
const snap=(s,point,kind,acquire=1)=>createSpatialSnapIndex(s.document).resolve({point,anchor:point,lock:'XYZ',acquire,release:acquire,kinds:[kind]}).candidate;
test('true 3D line nearest and centerline share exact source feature',()=>{const s=session([line('A',p(0,0,0),p(10,10,10))]);for(const k of ['NEAR','CENTERLINE'])near(snap(s,p(5,6,4),k,2).point,p(5,5,5));});
test('skew lines with coincident XY projection are not intersections',()=>{const s=session([line('A',p(-10,0,0),p(10,0,0)),line('B',p(0,-10,1),p(0,10,1))]);assert.equal(snap(s,p(0,0,0),'INT',2),null);});
test('true spatial crossing is exact',()=>{const s=session([line('A',p(-10,0,-10),p(10,0,10)),line('B',p(0,-10,0),p(0,10,0))]);near(snap(s,p(0,0,0),'INT').point,p(0,0,0));});
test('tilted circle intersects line out of XY plane',()=>{const s=session([raw('CIRCLE',[10,0,20,0,30,0,40,5,210,0,220,1,230,0]),line('B',p(0,-10,5),p(0,10,5))]);near(snap(s,p(0,0,5),'INT').point,p(0,0,5));});
test('exact placed block child endpoint and centerline retain occurrence root',()=>{const s=session([block],blocks),id=s.document.entities[0].id;for(const [kind,q] of [['END',p(20,50,40)],['CENTERLINE',p(20,40,40)]]){const hit=snap(s,q,kind);near(hit.point,q);assert.equal(hit.entityId,id);}});
test('rotated attributed INSERT and legacy planar POLYLINE preserve native geometry in roundtrip',()=>{
 for(const [src,bs] of [[attached,blocks],[legacy,[]]])for(const axis of [p(1,0),p(0,1),p(0,0,1)]){
  const s=session([src],bs),e=s.document.entities[0],id=e.id,old=s.saveDxf('before.dxf').bytes;
  const points=e=>e.type==='INSERT'?[affinePoint(e.geometry.insertionPoint,ocsAffine(e.geometry.extrusion)),...e.attributes.attribs.map(a=>affinePoint(a.geometry.insertionPoint,ocsAffine(a.geometry.extrusion)))]:e.geometry.vertices.map(q=>affinePoint({...q,z:e.geometry.elevation},ocsAffine(e.geometry.extrusion)));
  const pre=points(e),m=axisRotationAffine(p(1,2,3),axis,90);
  s.executeCommand(makeNativeCommand([id],{kind:'rotate',pivot:p(1,2,3),axis,angle:90}));
  const q=new CadDocumentSession();q.loadDxf(s.saveDxf('r03.dxf').bytes,'r03.dxf');const after=q.document.entities[0];
  assert.equal(after.type,e.type);points(after).forEach((v,i)=>near(v,affinePoint(pre[i],m)));
  if(e.type==='INSERT'){assert.equal(after.attributes.attribs[0].attributes.text,'VALVE-01');assert.equal(after.attributes.attribs[0].handle,'C');}else{assert.equal(after.geometry.vertices[0].bulge,1);assert.deepEqual(after.geometry.vertices.map(v=>v.handle),['C','D']);}
  s.undo();assert.deepEqual(s.saveDxf('undo.dxf').bytes,old);
 }
});
test('dense exact snap comparison 10k line features, 100 queries',()=>{
 const s=session(Array.from({length:10000},(_,i)=>line((i+32).toString(16),p(i%100,Math.floor(i/100),0),p(i%100,Math.floor(i/100),10))));
 const begin=performance.now(),idx=createSpatialSnapIndex(s.document),buildMs=performance.now()-begin,curveBegin=performance.now(),curveCount=idx.curveCount,curveBuildMs=performance.now()-curveBegin,t=performance.now();let maxVisited=0;
 for(let i=0;i<100;i++){const q=p(i,50,4.9),h=idx.resolve({point:q,anchor:q,lock:'XYZ',acquire:.4,release:.5,kinds:['NEAR']});near(h.candidate.point,q);maxVisited=Math.max(maxVisited,h.visited);}
 console.log('3DE_DENSE_SNAP '+JSON.stringify({entities:10000,curves:curveCount,buildMs,curveBuildMs,queries:100,queryMs:performance.now()-t,maxVisited}));
});

for(const [name,src,bs] of [['attributed INSERT',attached,blocks],['legacy planar POLYLINE',legacy,[]]])for(const axis of [p(1,0),p(0,1),p(0,0,1)])test('rotate then native move and undo '+name+' '+JSON.stringify(axis),()=>{
 const s=session([src],bs),id=s.document.entities[0].id;
 const getPoints=e=>e.type==='INSERT'?[affinePoint(e.geometry.insertionPoint,ocsAffine(e.geometry.extrusion)),...e.attributes.attribs.map(a=>affinePoint(a.geometry.insertionPoint,ocsAffine(a.geometry.extrusion)))]:e.geometry.vertices.map(q=>affinePoint({...q,z:e.geometry.elevation},ocsAffine(e.geometry.extrusion)));
 s.executeCommand(makeNativeCommand([id],{kind:'rotate',pivot:p(1,2,3),axis,angle:45}));
 const prior=s.saveDxf('rotated.dxf').bytes,old=getPoints(s.getEntity(id)),delta=p(4,-6,8);
 s.executeCommand(makeNativeCommand([id],{kind:'move',delta}));
 const q=new CadDocumentSession();q.loadDxf(s.saveDxf('moved.dxf').bytes,'moved.dxf');
 getPoints(q.document.entities[0]).forEach((v,i)=>near(v,p(old[i].x+4,old[i].y-6,old[i].z+8)));
 s.undo();assert.deepEqual(s.saveDxf('undo.dxf').bytes,prior);
});

import {planCadPrimitiveReconcile} from '../js/renderer/cad-scene-reconcile.js';
test('coplanar tilted native circles intersect in actual WCS',()=>{const s=session([raw('CIRCLE',[10,0,20,0,30,0,40,5,210,0,220,1,230,0]),raw('CIRCLE',[10,6,20,0,30,0,40,5,210,0,220,1,230,0],'B')]);near(snap(s,p(-3,0,4),'INT',.1).point,p(-3,0,4));});
test('cross-plane circle intersection does not infer projected false crossings',()=>{const s=session([raw('CIRCLE',[10,0,20,0,30,0,40,5]),raw('CIRCLE',[10,0,20,0,30,0,40,5,210,0,220,1,230,0],'B')]);near(snap(s,p(5,0,0),'INT',.1).point,p(5,0,0));assert.equal(snap(s,p(0,5,0),'INT',.1),null);});
test('parallel circles on different planes do not intersect',()=>{const s=session([raw('CIRCLE',[10,0,20,0,30,0,40,5]),raw('CIRCLE',[10,6,20,0,30,1,40,5],'B')]);assert.equal(snap(s,p(3,4,0),'INT',2),null);});
test('incremental publication retains unchanged native primitive identity and orders new primitives',()=>{const a={id:'a',type:'line',start:p(0,0)},b={id:'b',type:'line',start:p(1,0)},c={id:'c',type:'line',start:p(2,0)};assert.deepEqual(planCadPrimitiveReconcile([a,b],[b,{...a,start:p(5,0)},c]),{remove:['a'],create:[{...a,start:p(5,0)},c],keep:['b'],order:['b','a','c']});});
test('incremental publication falls back for ambiguous primitive IDs and text atlas ownership',()=>{const a={id:'a',type:'line'};assert.equal(planCadPrimitiveReconcile([a,a],[a]),null);assert.equal(planCadPrimitiveReconcile([{id:'t',type:'text'}],[]),null);});
test('incremental publication handles native delete and copy without replacing unrelated geometry',()=>{const a={id:'a',type:'line'},b={id:'b',type:'line'};assert.deepEqual(planCadPrimitiveReconcile([a,b],[b]),{remove:['a'],create:[],keep:['b'],order:['b']});assert.deepEqual(planCadPrimitiveReconcile([a],[a,b]),{remove:[],create:[b],keep:['a'],order:['a','b']});});

// Independent expected Rodrigues rotation; verify actual serialized vector grouping,
// not only the permissive internal DXF parser.
for(const type of ['CIRCLE','ARC'])for(const axis of [p(1,0),p(0,1),p(0,0,1)])test('R07 native '+type+' omitted default extrusion vector '+JSON.stringify(axis),()=>{
 const tags=[0,type,5,'A',100,'AcDbEntity',8,'0',100,'AcDbCircle',10,20,20,40,30,12,40,13,...(type==='ARC'?[100,'AcDbArc',50,20,51,100]:[])];
 const s=session([tags]),id=s.document.entities[0].id,old=s.saveDxf('source.dxf').bytes;
 const pivot=p(7,-3,11),angle=30; s.executeCommand(makeNativeCommand([id],{kind:'rotate',pivot,axis,angle}));
 const bytes=s.saveDxf('rotated.dxf').bytes,txt=new TextDecoder().decode(bytes),pairs=txt.trimEnd().split(/\r?\n/);const codes=pairs.filter((_,i)=>i%2===0).map(Number);
 if(axis.z!==1){const i=codes.indexOf(210);assert.ok(i>=0);assert.deepEqual(codes.slice(i,i+3),[210,220,230]);if(type==='ARC')assert.ok(txt.indexOf('AcDbArc')>txt.indexOf('210\n'));}
 const q=new CadDocumentSession();q.loadDxf(bytes);const g=q.document.entities[0].geometry,expected=affinePoint(p(20,40,12),axisRotationAffine(pivot,axis,angle));near(affinePoint(g.center,ocsAffine(g.extrusion)),expected);assert.ok(Math.abs(g.radius-13)<1e-8);s.undo();assert.deepEqual(s.saveDxf('undo.dxf').bytes,old);
});

import {captureCadRenderPublication,canPublishAffectedCad} from '../js/renderer/cad-render-publication.js';
test('R15 native publication source and revision guards, exact geometry and retained identities',()=>{
 const s=session(Array.from({length:1000},(_,i)=>line((i+32).toString(16),p(i*10,0,0),p(i*10+5,5,2))));
 const before=captureCadRenderPublication(s.renderModel),id=s.document.entities[0].id,other=s.document.entities[999].id,unchanged=before.primitives.find(q=>q.sourceEntityId===other);
 const r=s.executeCommand(makeNativeCommand([id],{kind:'move',delta:p(0,0,5)}));assert.equal(canPublishAffectedCad(before,r.renderModel,r.changeSet.affectedIds),true);
 const next=captureCadRenderPublication(r.renderModel);assert.equal(next.primitives.find(q=>q.sourceEntityId===other),unchanged);assert.equal(next.primitives.find(q=>q.sourceEntityId===id).start.z,5);assert.equal(before.primitives.find(q=>q.sourceEntityId===id).start.z,0);
 assert.equal(canPublishAffectedCad(next,r.renderModel,[id]),false);assert.equal(canPublishAffectedCad(before,r.renderModel,[]),false);
 const different=session([line('A',p(0,0),p(5,0))]);assert.equal(canPublishAffectedCad(before,different.renderModel,[id]),false);
 s.undo();assert.equal(s.renderModel.primitivesByEntityId.get(id)[0].start.z,0);s.redo();assert.equal(s.renderModel.primitivesByEntityId.get(id)[0].start.z,5);
});
test('R15 moving extent changes construction line clipping and excludes sparse publication',()=>{
 const s=session([line('A',p(0,0),p(10,10)),raw('XLINE',[10,0,20,0,30,0,11,1,21,0,31,0],'B')]);
 const before=captureCadRenderPublication(s.renderModel),old=before.primitives.find(q=>q.unbounded),id=s.document.entities[0].id;assert.ok(old);const endpoints=JSON.stringify(old.points);
 const r=s.executeCommand(makeNativeCommand([id],{kind:'move',delta:p(100,0,0)}));assert.equal(canPublishAffectedCad(before,r.renderModel,r.changeSet.affectedIds),false);
 assert.notEqual(JSON.stringify(r.renderModel.primitives.find(q=>q.unbounded).points),endpoints);assert.equal(JSON.stringify(old.points),endpoints);
 s.undo();assert.equal(JSON.stringify(s.renderModel.primitives.find(q=>q.unbounded).points),endpoints);
});

import {DrawingOverviewJob} from '../js/ui/cad/drawing-overview-job.js';
import {buildScheduleSummary} from '../js/ui/cad/cad-property-exporter.js';
for(const count of [1,1000,10000])test('R17 revision scoped drawing overview exact totals '+count,()=>{
 const s=session([...Array.from({length:count},(_,i)=>line((i+256).toString(16),p(i,0,0),p(i+3,4,12))),raw('CIRCLE',[10,0,20,0,30,0,40,5],'A')]);
 const before=s.document.revision,job=new DrawingOverviewJob(s.document);while(!job.done)job.step(32);
 const actual=buildScheduleSummary(s.document.entities,s.document);assert.equal(job.summary.unit,actual.unit);assert.equal(job.summary.occurrenceCount,actual.occurrenceCount);assert.ok(Math.abs(job.summary.totalLength-(count*13+10*Math.PI))<1e-6);assert.ok(Math.abs(job.summary.totalLength-actual.totalLength)<1e-6);assert.ok(Math.abs(job.summary.totalArea-actual.totalArea)<1e-6);assert.equal(s.document.revision,before);
});
test('R17 overview cancels stale work after a real move and restores exact totals after undo',()=>{
 const s=session([line('A',p(0,0),p(3,4)),line('B',p(0,0),p(0,12)),block],blocks);
 const job=new DrawingOverviewJob(s.document);job.step(1);const revision=job.revision;const id=s.document.entities[0].id;s.executeCommand(makeNativeCommand([id],{kind:'move',delta:p(0,0,25)}));
 assert.equal(job.current,false);assert.equal(job.step(1),false);assert.equal(job.cursor,1);assert.ok(s.document.revision>revision);
 const next=new DrawingOverviewJob(s.document);while(!next.done)next.step(1);const actual=buildScheduleSummary(s.document.entities,s.document);assert.equal(next.summary.occurrenceCount,actual.occurrenceCount);assert.ok(Math.abs(next.summary.totalLength-actual.totalLength)<1e-6);
 s.undo();const undo=new DrawingOverviewJob(s.document);while(!undo.done)undo.step(1);assert.ok(Math.abs(undo.summary.totalLength-actual.totalLength)<1e-6);assert.equal(undo.summary.occurrenceCount,actual.occurrenceCount);
});

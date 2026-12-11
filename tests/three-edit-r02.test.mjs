import test from 'node:test';
import assert from 'node:assert/strict';
import {CadDocumentSession} from '../js/ui/cad/cad-document-session.js';
import {makeNativeCommand} from '../js/ui/cad/three-edit-intent.js';
import {spatialSnapFeatures} from '../core/geometry/cad-spatial-snap-features.js';
import {createSpatialSnapIndex} from '../core/geometry/cad-spatial-snap-index.js';
import {affinePoint,ocsAffine,conicBasis,conicPoint} from '../geometry/cad/affine3d.js';
import {axisRotationAffine} from '../geometry/cad/axis-rotation.js';
const p=(x,y,z=0)=>({x,y,z}),near=(a,b)=>assert.ok(Math.hypot(a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0))<1e-6,JSON.stringify([a,b]));
const raw=(type,tags,id='A')=>[0,type,5,id,8,'0',...tags];
const line=(id,x=0,z=0)=>raw('LINE',[10,x,20,0,30,z,11,x+10,21,0,31,z],id);
const session=(rows,blocks=[])=>{const s=new CadDocumentSession();s.loadDxf([0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1027',0,'ENDSEC',...blocks,0,'SECTION',2,'ENTITIES',...rows.flat(),0,'ENDSEC',0,'EOF',''].join('\n'),'r02.dxf');return s;};
const rot=(s,axis,angle)=>s.executeCommand(makeNativeCommand([s.document.entities[0].id],{kind:'rotate',pivot:p(0,0),axis,angle}));
const reopen=s=>{const q=new CadDocumentSession();q.loadDxf(s.saveDxf('r02.dxf').bytes,'r02.dxf');return q.document.entities[0];};
const circle=raw('CIRCLE',[10,2,20,3,30,0,40,5]);
const arc=raw('ARC',[10,2,20,3,30,0,40,5,50,0,51,90]);
const lw=raw('LWPOLYLINE',[90,2,70,0,38,2,10,0,20,0,42,1,10,10,20,0]);
const spatial=raw('POLYLINE',[66,1,70,8,10,0,20,0,30,0,0,'VERTEX',5,'B',8,'0',70,32,10,0,20,0,30,2,0,'VERTEX',5,'C',8,'0',70,32,10,10,20,0,30,5,0,'SEQEND',5,'D',8,'0']);
const blocks=[0,'SECTION',2,'BLOCKS',0,'BLOCK',5,'B1',8,'0',2,'BLK',70,0,10,0,20,0,30,0,...line('B2'),0,'ENDBLK',5,'B3',8,'0',0,'ENDSEC'];
const insert=raw('INSERT',[2,'BLK',10,10,20,20,30,30,41,2,42,3,43,4,50,30]);
for(const [name,source,points,block] of [
 ['LINE',line('A',2,4),e=>[e.geometry.start,e.geometry.end]],
 ['CIRCLE',circle,e=>[conicBasis(e).center]],
 ['ARC',arc,e=>{const b=conicBasis(e);return [conicPoint(b,b.start),conicPoint(b,b.start+b.sweep)];}],
 ['bulged lightweight polyline',lw,e=>e.geometry.vertices.map(v=>affinePoint({...v,z:e.geometry.elevation},ocsAffine(e.geometry.extrusion)))],
 ['spatial POLYLINE',spatial,e=>e.geometry.vertices.map(v=>p(v.x,v.y,v.z))],
 ['INSERT occurrence',insert,e=>[affinePoint(e.geometry.insertionPoint,ocsAffine(e.geometry.extrusion))],blocks],
])for(const axis of [p(1,0,0),p(0,1,0)])test('WCS rotate and reopen '+name+' '+JSON.stringify(axis),()=>{
 const s=session([source],block),e=s.document.entities[0],id=e.id,old=structuredClone(points(e)),m=axisRotationAffine(p(0,0),axis,90);
 rot(s,axis,90);assert.equal(s.document.entities[0].id,id);const q=reopen(s);
 assert.equal(q.type,e.type);points(q).forEach((v,i)=>near(v,affinePoint(old[i],m)));
 if(name==='INSERT occurrence')assert.deepEqual(q.geometry.scale,{x:2,y:3,z:4});
 if(name==='bulged lightweight polyline')assert.equal(q.geometry.vertices[0].bulge,1);
 s.undo();points(s.document.entities[0]).forEach((v,i)=>near(v,old[i]));
});
test('six exact WCS feature kinds including tilted conic and bulged curve',()=>{
 const s=session([line('A',0,5),raw('CIRCLE',[10,0,20,0,30,2,40,5,210,0,220,1,230,0],'C'),raw('LWPOLYLINE',[90,2,70,0,10,0,20,0,42,1,10,10,20,0],'D'),raw('INSERT',[2,'BLK',10,1,20,2,30,3],'E')],blocks);
 const rows=s.document.entities.flatMap(spatialSnapFeatures);
 assert.deepEqual([...new Set(rows.map(r=>r.kind))].sort(),['CEN','END','INSERT','MID','QUAD','VERTEX']);
 const center=rows.find(r=>r.kind==='CEN'&&r.entityId===s.document.entities[1].id);near(center.point,p(0,2,0));
 const mid=rows.find(r=>r.kind==='MID'&&r.entityId===s.document.entities[2].id);near(mid.point,p(5,-5,0));
});
test('deterministic snap excludes selection and off-plane targets; retains active candidate within release',()=>{
 const s=session([line('A',0,0),line('B',2,0),line('C',1,8)]),idx=createSpatialSnapIndex(s.document),[a,b]=s.document.entities;
 const query={point:p(2,0,0),anchor:p(0,0,0),lock:'X',acquire:1,release:3,exclude:[a.id],kinds:['END']};
 const first=idx.resolve(query).candidate;assert.equal(first.entityId,b.id);near(first.point,p(2,0,0));
 const next=idx.resolve({...query,point:p(4,0,0),activeId:first.id}).candidate;assert.equal(next.id,first.id);
 assert.equal(idx.resolve({...query,point:p(6,0,0),activeId:first.id}).candidate,null);
});
test('10k entity snap index queries bound corridor and retain brute-force result',()=>{
 const s=session(Array.from({length:10000},(_,i)=>line((i+32).toString(16),i*20,i%5)));
 const t=performance.now(),idx=createSpatialSnapIndex(s.document),buildMs=performance.now()-t;let visited=0;
 const start=performance.now();for(let i=0;i<1000;i++){
  const j=(i*31)%10000,point=p(j*20,0,j%5),q=idx.resolve({point,anchor:point,lock:'XYZ',acquire:.1,release:.2,kinds:['END']});
  near(q.candidate.point,point);visited=Math.max(visited,q.visited);
 }
 const queryMs=performance.now()-start;assert.ok(visited<10);console.log('3DE_SNAP_SCALE '+JSON.stringify({entities:10000,features:idx.featureCount,buildMs,queries:1000,queryMs,maxVisited:visited}));
});

test('tilted INSERT remains editable by original MOVE and COPY commands in WCS',()=>{
 const s=session([insert],blocks),id=s.document.entities[0].id;rot(s,p(1,0,0),90);
 const world=e=>affinePoint(e.geometry.insertionPoint,ocsAffine(e.geometry.extrusion)),old=world(s.getEntity(id));
 s.executeCommand(makeNativeCommand([id],{kind:'move',delta:p(3,5,7)}));near(world(s.getEntity(id)),p(old.x+3,old.y+5,old.z+7));
 s.executeCommand(makeNativeCommand([id],{kind:'copy',delta:p(10,20,30)}));const rows=s.document.entities.filter(e=>e.type==='INSERT');assert.equal(rows.length,2);
 near(world(rows[1]),p(old.x+13,old.y+25,old.z+37));assert.deepEqual(rows[1].geometry.scale,{x:2,y:3,z:4});
 near(world(reopen(s)),p(old.x+3,old.y+5,old.z+7));
});

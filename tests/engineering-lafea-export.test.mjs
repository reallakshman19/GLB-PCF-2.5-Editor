import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLafeaModel} from '../formats/engineering/export-lafea.js';

const point=(x,y,z)=>({x,y,z});
const shell=(id='S',axis=2)=>{const end=[0,0,0];end[axis]=3000;return {id,type:'EQUIPMENT-SHELL',fixed:true,geometry:{ep1:point(0,0,0),ep2:point(...end),odMm:1000,wallThicknessMm:20},attributes:{'EQUIPMENT-ID':id}};};
const nozzle=(s,id='N',station=1000,axial=0,tangential=0)=>{const e=s.geometry.ep2,axis=[e.x,e.y,e.z].findIndex(x=>x!==0),r=(axis+1)%3,t=(axis+2)%3,root=[0,0,0];root[axis]=station;root[r]=500;const face=[...root];face[r]+=200;face[axis]+=axial;face[t]+=tangential;return {id,type:'NOZZLE',fixed:true,geometry:{ep1:point(...root),ep2:point(...face),odMm:100,wallThicknessMm:5},metadata:{shellJoint:{shellId:s.id}}};};
const build=(components,selectedId='S',scope='selected')=>buildLafeaModel({model:{components},revision:7,scope,selectedId});
const by=(d,id)=>d.features.find(f=>f.id===id);
function checkGraph(d){assert.equal(d.schema,'local-stress/1');assert.equal(d.revision,7);const seen=new Set();for(const f of d.features){assert.ok(!seen.has(f.id));for(const i of f.inputs)assert.ok(seen.has(i));seen.add(f.id);}}
test('critical: physical shell and 12 radial/spatial nozzle cases preserve exact open face',()=>{
 for(let axis=0;axis<3;axis++)for(const [a,t] of [[0,0],[60,0],[0,45],[-50,35]]){
  const s=shell('S',axis),n=nozzle(s,'N',1000,a,t),result=build([s,n]);assert.deepEqual(result.warnings,[]);checkGraph(result.document);
  const p='shell:S:nozzle:N',d=result.document;assert.equal(by(d,p+':section').params.outerRadius,50);assert.equal(by(d,p+':bore').params.radius,45);
  const placed=by(d,p+':placed'),L=by(d,p+':axis').params.length,root=n.geometry.ep1,face=n.geometry.ep2;
  assert.ok(L>Math.hypot(face.x-root.x,face.y-root.y,face.z-root.z));
  const host=by(d,'shell:S:world').params, z=[host.nx,host.ny,host.nz],x=[host.ux,host.uy,host.uz],y=[z[1]*x[2]-z[2]*x[1],z[2]*x[0]-z[0]*x[2],z[0]*x[1]-z[1]*x[0]];
  const q=placed.params,phi=q.azimuth*Math.PI/180,local=placed.op==='place-on-surface'?[(500+q.offset+L*Math.cos(q.inclination*Math.PI/180))*Math.cos(phi),(500+q.offset+L*Math.cos(q.inclination*Math.PI/180))*Math.sin(phi),q.station*3000+L*Math.sin(q.inclination*Math.PI/180)]:[q.ox+q.nx*L,q.oy+q.ny*L,q.oz+q.nz*L];
  [face.x,face.y,face.z].forEach((v,i)=>assert.ok(Math.abs(v-(x[i]*local[0]+y[i]*local[1]+z[i]*local[2]))<1e-8));
 }
});
test('critical: multiple openings cut sequentially and trim against original host',()=>{const s=shell(),d=build([s,nozzle(s,'N1',700),nozzle(s,'N2',1700)]).document;checkGraph(d);assert.equal(by(d,'shell:S:nozzle:N2:opening').inputs[0],'shell:S:nozzle:N1:opening');assert.equal(by(d,'shell:S:nozzle:N2:saddle').inputs[1],'shell:S:host');assert.equal(by(d,'shell:S:world').inputs[0],'shell:S:nozzle:N2:opening');});
test('critical: unresolved nozzle wall does not fabricate a bore or drop valid shell',()=>{const s=shell(),n=nozzle(s);n.geometry.wallThicknessMm=null;const r=build([s,n]);assert.deepEqual(r.exported,['S']);assert.equal(r.warnings.length,1);assert.ok(!r.document.features.some(f=>f.op==='subtract'));});
test('general: selected nozzle resolves only its own shell; all scope exports both',()=>{const s=shell(),other=shell('T'),n=nozzle(s);assert.deepEqual(build([s,other,n],'N').exported,['N','S']);assert.deepEqual(build([s,other,n],null,'all').exported,['N','S','T']);});
test('general: source identity survives JSON, invalid revision is not silently substituted',()=>{const s=shell(),r=build([s]);const d=JSON.parse(JSON.stringify(r.document));assert.equal(by(d,'shell:S:section').params.dxFSource.componentId,'S');assert.equal(Object.hasOwn(by(d,'shell:S:section').params.dxFSource,'sourceRevision'),false);assert.throws(()=>buildLafeaModel({model:{components:[s]},scope:'all',revision:-1}));});

test('local scope follows explicit nozzle port and excludes unrelated spans',()=>{const s=shell(),n=nozzle(s);n.metadata.nozzleDefinition='face-axis-v1';n.geometry.origin=n.geometry.ep2;n.metadata.portRefs={EP2:{routeId:'R',nodeId:'A'}};const a={id:'A',...n.geometry.ep2},b={id:'B',x:a.x+500,y:a.y,z:a.z},c={id:'C',x:999,y:999,z:999};const route={id:'R',nodes:[a,b,c],segments:[{id:'P',from:'A',to:'B'},{id:'Q',from:'B',to:'C'}],spec:{odMm:100,wallThicknessMm:5}};const model={components:[s,n],routes:[route]};const r=buildLafeaModel({model,revision:7,scope:'local',selectedId:'S'});assert.deepEqual(r.warnings,[]);assert.ok(r.exported.includes('route:R:seg:P'));assert.ok(!r.exported.includes('route:R:seg:Q'));checkGraph(r.document);assert.equal(by(r.document,'pipe:route%3AR%3Aseg%3AP:axis').params.length,500);
 const moved={...route,nodes:[{...a,x:a.x+1},b,c]};const stale=buildLafeaModel({model:{...model,routes:[moved]},revision:7,scope:'local',selectedId:'S'});assert.ok(stale.warnings.length);assert.ok(!stale.exported.includes('route:R:seg:P'));assert.ok(stale.document.features[0].params.dxFExportWarnings.length);
});

test('critical: overlapping authored openings use the same accepted physical geometry as DXF',()=>{const s=shell(),a=nozzle(s,'A',1000),b=nozzle(s,'B',1030),c=nozzle(s,'C',2000);const r=build([s,a,b,c]);assert.deepEqual(r.exported,['C','S']);assert.equal(r.warnings.length,2);assert.equal(r.document.features.filter(f=>f.op==='subtract').length,1);assert.ok(r.document.features[0].params.dxFExportWarnings.length===2);});

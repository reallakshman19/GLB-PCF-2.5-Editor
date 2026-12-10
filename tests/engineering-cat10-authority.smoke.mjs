import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCatalogueLibrary,createDesignerCatalogueResolver} from '../data/catalogue/library.js';
import {createMasterDbStore} from '../data/masterdb-store.js';
import {applyResolverResult,buildInsertPayload} from '../hud/hud-component-insert.js';
import {normalizeMaterialRegistry,prepareMaterialTransaction,materialAuthority} from '../core/engineering/material-registry.js';
import {engineeringAttributes} from '../core/engineering/engineering-properties.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {executeMacro} from '../macro/macro-engine.js';
const read=async name=>JSON.parse(await readFile(new URL('../data/catalogue/snapshot/'+name,import.meta.url),'utf8'));
const lib=createCatalogueLibrary({read}),manifest=await lib.manifest(),resolver=createDesignerCatalogueResolver(createMasterDbStore(),lib),families=new Map();
for(const f of manifest.families)families.set(f.family,await lib.loadFamily(f.family));
const types=[['PIPE','PIPE'],['FITTING','ELBOW'],['FITTING','TEE'],['VALVE','VALVE'],['FLANGE','FLANGE'],['REDUCER','REDUCER']];
const query=r=>({...Object.fromEntries(['component','subtype','size','rating','schedule','endType','facing','angle','branchSize'].filter(k=>r[k]!=null&&r[k]!=='').map(k=>[k,r[k]])),recordId:r.id});
const actual=(raw,t)=>{const v=raw[t.sourceGroup]?.[t.sourceField]??raw[t.sourceField];return typeof v==='object'?v?.value:v;};
for(const [family,type] of types){
 const candidates=families.get(family).filter(r=>r.component===type&&r.source&&r.size&&!lib.hasConflict(r.id)&&Object.values(r.fieldSources||{}).some(t=>t.recordId===r.id&&t.sourceField));
 assert.ok(candidates.length>=5,type+' real source coverage');
 const selected=Array.from({length:5},(_,i)=>candidates[Math.floor(i*(candidates.length-1)/4)]);
 for(const r of selected)test(type+' exact identity '+r.id,()=>{const hit=resolver.resolveComponent(query(r));assert.ok(hit.ok,JSON.stringify(hit.warnings));assert.equal(hit.resolved.id,r.id);assert.equal(hit.resolved.source,r.source);assert.equal(resolver.resolveComponent({...query(r),size:'DN 9999'}).resolved,null);});
 for(const r of selected.slice(0,3))test(type+' raw source trace '+r.id,()=>{
  const [field,t]=Object.entries(r.fieldSources).find(([,t])=>t.recordId===r.id&&t.sourceField);
  const raw=lib.raw(r.id);assert.equal(t.revision,manifest.revision);assert.equal(t.source,r.source);assert.equal(actual(raw,t),t.sourceValue);assert.equal(r[field],actual(raw,t)*t.factor);
  const hit=resolver.resolveComponent(query(r)),ctx=applyResolverResult({component:r.component,manualFields:{}},hit),payload=buildInsertPayload(ctx,{});
  assert.equal(payload.catalogueFieldSources[field].recordId,r.id);assert.equal(payload.catalogueFieldSources[field].sourceField,t.sourceField);
  const edited=buildInsertPayload({...ctx,manualFields:{[field]:r[field]+1}},{});assert.equal(edited.catalogueFieldSources[field],undefined);
  console.log('CAT10_SOURCE_TRACE '+JSON.stringify({type,id:r.id,field,source:r.source,sourceRow:r.sourceRow,sourceField:t.sourceField,value:r[field],unit:t.unit}));
 });
}
test('all nine family inventories, unsupported fields and missing grade are explicit',()=>{
 assert.equal(families.size,9);assert.equal([...families.values()].flat().length,manifest.rows);
 const audit=[...families].map(([family,rows])=>({family,rows:rows.length,sourceRows:rows.filter(r=>r.source).length,traceRows:rows.filter(r=>Object.keys(r.fieldSources||{}).length).length,missingOD:rows.filter(r=>r.odMm==null).length,missingWall:rows.filter(r=>r.wallThicknessMm==null).length,missingGrade:rows.filter(r=>!r.grade).length}));
 console.log('CAT10_AUTHORITY_COVERAGE '+JSON.stringify(audit));assert.ok(audit.every(r=>r.rows>0));
});
test('ASME declaration requires edition form condition and locator; no material data invented',()=>{
 const records=normalizeMaterialRegistry([{id:'test-declaration',specification:'SA-106',specificationEdition:'test-edition',grade:'B',productForm:'pipe',condition:'test-condition',source:'ASME test declaration (not a verified code record)',locator:'test-locator',densityKgM3:null},{id:'legacy',description:'project material',source:'legacy',densityKgM3:null}]);
 assert.equal(materialAuthority(records[0]),'ASME_DECLARED_NOT_INDEPENDENTLY_VERIFIED');assert.equal(materialAuthority(records[1]),'PROJECT_AUTHORED_UNVERIFIED');
 const route={id:'r',spec:{material:'old',materialGrade:'old',materialDensityKgM3:7850},nodes:[],segments:[],engineering:[]};
 const apply=(r,id)=>prepareMaterialTransaction({command:{type:'applyMaterial',routeId:'r',materialId:id},originals:[r],connections:[],materials:records}).routes[0];
 const a=apply(route,'test-declaration'),attrs=engineeringAttributes(a.spec);assert.equal(attrs['MATERIAL-GRADE'],'B');assert.equal(attrs['MATERIAL-LOCATOR'],'test-locator');assert.equal(a.spec.materialDensityKgM3,undefined);
 const b=apply(a,'legacy');assert.equal(b.spec.materialGrade,undefined);assert.equal(b.spec.materialAuthority,'PROJECT_AUTHORED_UNVERIFIED');assert.equal(engineeringAttributes(a.spec,{material:'different'})['MATERIAL-GRADE'],undefined);
});
test('dimensionless macro retains uncut pipes and can retry explicit radius by node identity',()=>{
 const e=createRouteEngine(),rid=e.createPolyline([{x:0,y:0,z:0},{x:1000,y:0,z:0},{x:1000,y:1000,z:0}],{size:'100'},{routeId:'macro-test'}),r=e.getRoutes()[0],node=r.nodes[1].id,ctx={getRouteEngine:()=>e};
 const first=executeMacro('AUTO_BEND '+node+' ROUTE='+rid+' SUBTYPE=LR ANGLE=90',ctx),old=e.getInlineComponents()[0];assert.match(first.message,/unavailable/);assert.equal(old.geometry.ep1,null);assert.deepEqual(e.getRoutes()[0].segments,r.segments);
 executeMacro('AUTO_BEND '+node+' ROUTE='+rid+' SUBTYPE=LR ANGLE=90 RADIUS_MM=150',ctx);
 const c=e.getInlineComponents().find(c=>c.id===old.id);assert.ok(c.geometry.ep1&&c.geometry.ep2);assert.equal(c.geometry.ep1.x,850);assert.ok(Math.abs(c.geometry.ep2.y-150)<1e-6);assert.equal(e.getInlineComponents().length,1);
 assert.equal(e.undo(),true);assert.equal(e.getInlineComponents()[0].geometry.ep1,null);
});

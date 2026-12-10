import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PCD_REVISION,PCD_FAMILIES} from '../data/catalogue/source-pin.js';
import {createCatalogueLibrary,createDesignerCatalogueResolver} from '../data/catalogue/library.js';
import {createMasterDbStore} from '../data/masterdb-store.js';
import {applyResolverResult,buildInsertPayload} from '../hud/hud-component-insert.js';
const url=new URL('../data/catalogue/snapshot/',import.meta.url);
const bytes=name=>readFile(new URL(name,url));
const read=async name=>JSON.parse(await bytes(name));
const lib=createCatalogueLibrary({read});
const resolver=createDesignerCatalogueResolver(createMasterDbStore(),lib);
const m=await lib.manifest();
const all=new Map();
test('snapshot pinned; reconcile both actual upstream indexes',()=>{
 assert.equal(m.revision,PCD_REVISION);assert.deepEqual(m.families.map(f=>f.family),PCD_FAMILIES);
 assert.equal(m.families.reduce((n,f)=>n+f.rowCount,0),m.rows);
 assert.equal(m.rows-m.runtimeOnly,m.publicUnique-m.publicOnly);
 assert.equal(m.publicEntries-m.publicUnique,m.publicDuplicateEntries);
 assert.equal(m.publicOnlyIds.length,m.publicOnly);
});
for(const f of m.families){
 const rows=await lib.loadFamily(f.family);
 all.set(f.family,rows);
 test(f.family+' actual pack and identity coverage',async()=>{
  assert.equal(rows.length,f.rowCount);assert.equal(f.rowCount,f.advertisedRows);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  assert.equal(createHash('sha256').update(await bytes(f.file)).digest('hex'),f.sha256);
  for(const r of rows){assert.ok(r.id);assert.equal(r.revision,PCD_REVISION);assert.ok(lib.raw(r.id));}
 });
}
const pipe=all.get('PIPE').find(r=>r.size==='150'&&r.schedule==='40'&&r.odMm!==null&&r.wallThicknessMm!==null&&!lib.hasConflict(r.id));
assert.ok(pipe,'source-backed DN150 SCH40 pipe not found');
const identity=r=>Object.fromEntries(['component','subtype','size','rating','schedule','endType','facing','angle','branchSize'].filter(k=>r[k]!==null&&r[k]!==undefined&&r[k]!=='').map(k=>[k,r[k]]));
test('DN and explicitly prefixed NPS select same source pipe; wrong DN never resolves',()=>{
 const q={...identity(pipe),recordId:pipe.id};
 const dn=resolver.resolveComponent({...q,size:'DN '+pipe.size}),nps=resolver.resolveComponent({...q,size:'NPS '+pipe.nominalNps});
 assert.ok(dn.ok);assert.ok(nps.ok);assert.equal(dn.resolved.id,nps.resolved.id);
 assert.equal(dn.resolved.odMm,pipe.odMm);assert.equal(dn.resolved.wallThicknessMm,pipe.wallThicknessMm);
 assert.equal(resolver.resolveComponent({...q,size:'DN 9999'}).resolved,null);
});
test('partial source row never manufactures wall or mass',()=>{
 const partial=all.get('PIPE').find(r=>r.wallThicknessMm===null&&r.size&&r.schedule);
 assert.ok(partial);const hit=resolver.resolveComponent({...identity(partial),recordId:partial.id});
 assert.ok(hit.ok);assert.equal(hit.resolved.wallThicknessMm,null);
 assert.equal(hit.resolved.weightKgPerM,partial.weightKgPerM);
 assert.ok(hit.warnings.includes('CATALOGUE_PARTIAL_DATA'));
});
const candidates=[...all.get('FITTING'),...all.get('VALVE'),...all.get('FLANGE'),...all.get('REDUCER')].filter(r=>r.size&&r.source&&r.dataStatus&&['VALVE','FLANGE','ELBOW','TEE','REDUCER'].includes(r.component));
for(const [i,r] of candidates.filter((_,i)=>i%Math.max(1,Math.floor(candidates.length/60))===0).slice(0,60).entries()){
 test('source-backed explicit record '+i+' '+r.component,()=>{
  const hit=resolver.resolveComponent({...identity(r),recordId:r.id});
  assert.equal(hit.ok,true);assert.equal(hit.resolved.id,r.id);
  assert.equal(hit.resolved.source,r.source);assert.equal(hit.source,'pipe-component-data');
  const ctx=applyResolverResult({component:r.component,manualFields:{}},hit);
  const payload=buildInsertPayload(ctx,{});
  assert.equal(payload.catalogueRecordId,r.id);assert.equal(payload.catalogueSource,r.source);
  assert.equal(resolver.resolveComponent({...identity(r),recordId:r.id,size:'DN 9999'}).resolved,null);
 });
}
test('unloaded family is advisory, no legacy seed dimension fallback',()=>{
 const fresh=createDesignerCatalogueResolver(createMasterDbStore(),createCatalogueLibrary({read}));
 const hit=fresh.resolveComponent({component:'ELBOW',subtype:'LR',size:'100',angle:90,rating:'STD'});
 assert.equal(hit.resolved,null);assert.ok(hit.warnings.includes('CATALOGUE_NOT_LOADED'));
});
test('resolved source identity cleared on miss and manual values survive',()=>{
 const hit=resolver.resolveComponent({...identity(pipe),recordId:pipe.id});
 const ctx=applyResolverResult({component:'PIPE',manualFields:{length:123}},hit);
 const miss=resolver.resolveComponent({...identity(pipe),recordId:pipe.id,size:'9999'});
 const next=applyResolverResult(ctx,miss);
 assert.equal(next.catalogueRecordId,null);assert.equal(next.odMm,undefined);assert.equal(next.length,123);
});
console.log('CATALOGUE_TEST_INVENTORY '+JSON.stringify({rows:m.rows,publicEntries:m.publicEntries,publicUnique:m.publicUnique,publicDuplicateEntries:m.publicDuplicateEntries,publicOnlyIds:m.publicOnlyIds,runtimeOnly:m.runtimeOnly,publicOnly:m.publicOnly,families:m.families.map(({family,rowCount,conflictingIds})=>({family,rowCount,conflictingIds}))}));

import {enrichCegFromCatalogue} from '../data/catalogue/ceg-enrichment.js';
test('import preserves authored dimensions and ports, adds only missing source fields',async()=>{
 const c={id:'import-1',type:'PIPE',attributes:{NPS:pipe.nominalNps,SCHEDULE:pipe.schedule,'CATALOGUE-RECORD-ID':pipe.id},ports:[{id:'end',point:[1,2,3]}],derived:{dimensions:{odMm:167.9}}};
 const g={components:{'import-1':c}};const hit=await enrichCegFromCatalogue(g,resolver);const out=hit.ceg.components['import-1'];assert.equal(hit.enriched,1);assert.equal(out.derived.dimensions.odMm,167.9);assert.equal(out.derived.dimensions.wallMm,pipe.wallThicknessMm);assert.deepEqual(out.ports,c.ports);assert.equal(out.derived.pipeData.fieldSources.wallMm.recordId,pipe.id);assert.equal(c.derived.dimensions.wallMm,undefined);
});
test('import retains existing revision rather than mixing engineering sources',async()=>{const c={id:'old',type:'PIPE',attributes:{NPS:pipe.nominalNps,SCHEDULE:pipe.schedule,'CATALOGUE-RECORD-ID':pipe.id},derived:{dimensions:{odMm:167.9},pipeData:{revision:'older-source',catalogueRecordId:pipe.id}}};const out=await enrichCegFromCatalogue({components:{old:c}},resolver);assert.equal(out.enriched,0);assert.deepEqual(out.ceg.components.old.derived,c.derived);assert.ok(out.ceg.components.old.diagnostics.some(d=>d.code==='CATALOGUE_EXISTING_SOURCE_RETAINED'));});

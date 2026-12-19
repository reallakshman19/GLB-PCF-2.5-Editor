import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EngineeringInventory} from '../core/engineering/inventory.js';
import {recordLocalRouteChange} from '../core/engineering/route-dependencies.js';
import {MTO_COLUMNS,OCCURRENCE_COLUMNS,inventoryCsv,encodeOccurrenceCsv} from '../formats/engineering/export-mto-csv.js';

const origin={x:100,y:0,z:0};
const plate={supportProfile:'RECTANGULAR_PLATE',supportPlateLengthMm:100,supportPlateWidthMm:80,supportPlateThicknessMm:10,supportPlateOffsetMm:0,supportPlateAzimuthDeg:0};
const support=(id,g={},a={})=>({id,type:'SUPPORT',geometry:{origin,odMm:999,wallThicknessMm:99,...g},attributes:{'SUPPORT-KIND':'REST',...a},metadata:{warnings:[]}});
const route={
 id:'R',spec:{size:'NPS 8',odMm:219.1,wallThicknessMm:8.18},
 nodes:[{id:'A',x:0,y:0,z:0},{id:'B',x:1000,y:0,z:0}],
 segments:[{id:'S',from:'A',to:'B',kind:'PIPE',properties:{size:'NPS 6',odMm:168.3,wallThicknessMm:7.11}}],
 engineering:[{id:'R1',type:'SUPPORT',anchor:{segmentId:'S',fraction:0.2},payload:{id:'R1',component:'SUPPORT',supportType:'REST',odMm:999,wallThicknessMm:99},lastPoint:origin}]
};
const build=(r=route,components=[])=>{const inv=new EngineeringInventory();inv.updateRoute(r);inv.updateInline(components);return inv;};
test('MTO uses actual host segment dimensions; attachment dimensions never masquerade as hardware',()=>{
 const inv=build(),result=inv.result({includeOccurrences:true});
 for(const rows of [result.physicalRows,result.occurrenceRows]){
  const s=rows.find(r=>r.type==='SUPPORT'),p=rows.find(r=>r.type==='PIPE');
  assert.equal(s.supportHardwareStatus,'Function only · hardware unspecified');
  assert.deepEqual([s.hostPipeOdMm,s.hostPipeWallMm,s.actualOdMm,s.actualWallMm,s.dryMassKg,s.known.dryMassKg],[168.3,7.11,null,null,null,0]);
  assert.deepEqual([p.actualOdMm,p.actualWallMm,p.hostPipeOdMm,p.supportHardwareStatus],[168.3,7.11,undefined,undefined]);
 }
 assert.equal(result.supports.length,1);
});
test('host segment edit updates cached grouping; missing host dimensions stay blank',()=>{
 const inv=build();
 const next=recordLocalRouteChange(route,{...route,segments:[{...route.segments[0],properties:{...route.segments[0].properties,odMm:177,wallThicknessMm:6}}]},{segments:['S']});
 inv.updateRoute(next);
 const pick=r=>r.physicalRows.find(x=>x.type==='SUPPORT');
 assert.deepEqual(pick(inv.result()),pick(build(next).result()));
 assert.equal(pick(inv.result()).hostPipeOdMm,177);
 assert.equal(pick(inv.result()).hostPipeWallMm,6);
 const detached={...route,engineering:[{...route.engineering[0],anchor:null}]};
 const s=pick(build(detached).result());
 assert.deepEqual([s.hostPipeOdMm,s.hostPipeWallMm,s.actualOdMm,s.actualWallMm],[null,null,null,null]);
});
test('function only, valid plate, incomplete plate, unassigned solid, and explicit zero remain distinct',()=>{
 const components=[support('unknown'),support('zero',{}, {'DRY-MASS-KG':0}),support('plate',plate,{'MATERIAL-DENSITY-KG-M3':7850}),support('incomplete',{...plate,supportPlateThicknessMm:null}),support('solid',{supportProfile:'SOLID_ASSEMBLY'}),support('linked',{}, {'CATALOGUE-RECORD-ID':'REFERENCE'})];
 const {occurrenceRows,physicalRows}=build(route,components).result({includeOccurrences:true});
 const by=Object.fromEntries(occurrenceRows.map(x=>[x.occurrenceId,x]));
 assert.deepEqual([by.unknown.dryMassKg,by.unknown.known.dryMassKg,by.zero.dryMassKg,by.zero.known.dryMassKg],[null,0,0,1]);
 assert.equal(by.zero.supportHardwareStatus,'Mass specified · geometry unspecified');
 assert.equal(by.plate.supportHardwareStatus,'Hardware geometry modelled');
 assert.ok(Math.abs(by.plate.dryMassKg-0.628)<1e-12);
 for(const r of [by.incomplete,by.solid]){
  assert.equal(r.supportHardwareStatus,'Authored hardware geometry unresolved');assert.equal(r.dryMassKg,null);
 }
 assert.equal(by.linked.supportHardwareStatus,'Catalogue linked · geometry not verified');
 assert.equal(by.unknown.hostPipeOdMm,null);
 assert.equal(physicalRows.filter(r=>r.type==='SUPPORT'&&r.supportHardwareStatus==='Function only · hardware unspecified').length,2);
});
test('CSV appends support fields without moving existing columns; worker and synchronous CSV agree',async()=>{
 const inv=build(),result=inv.result({includeOccurrences:true}),columns=MTO_COLUMNS.slice(-3);
 assert.deepEqual(columns.map(([,header])=>header),['Support hardware status','Host pipe OD (mm)','Host pipe wall (mm)']);
 const text=inventoryCsv(result,OCCURRENCE_COLUMNS),parts=await encodeOccurrenceCsv(inv.occurrences(),{chunkRows:1});
 assert.equal(Buffer.concat(parts.csvChunks.map(chunk=>Buffer.from(chunk))).toString(),text);
 assert.match(text,/"Function only · hardware unspecified","168.3","7.11"\n/);
});

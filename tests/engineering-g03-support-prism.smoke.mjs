import test from 'node:test';
import assert from 'node:assert/strict';
import {supportPrism,supportPrismProfile,polygonSection} from '../geometry/support-polygon-prism.js';
import {componentQuantities} from '../core/engineering/engineering-quantities.js';
import {supportScheduleRecord} from '../core/engineering/support-schedule.js';
import {physicalDxfMesh} from '../formats/dxf/engineering-mesh-export.js';
import {pcfComponentsToCeg} from '../formats/pcf/pcf-to-ceg.js';
import {writeEngineeringPcf} from '../formats/pcf/engineering-pcf-writer.js';
import {parsePcf} from '../domains/piping/parser.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {liveWorker} from './engineering-live-worker-adapter.mjs';
function volume(mesh){let v=0;for(let i=0;i<mesh.indices.length;i+=3){const [a,b,c]=Array.from(mesh.indices.slice(i,i+3)).map(j=>Array.from(mesh.positions.slice(j*3,j*3+3)));v+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;}return v;}
function closed(mesh){const e=new Map();for(let i=0;i<mesh.indices.length;i+=3)for(let k=0;k<3;k++){const a=mesh.indices[i+k],b=mesh.indices[i+(k+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(','),old=e.get(key)||[0,0];old[0]++;old[1]+=a<b?1:-1;e.set(key,old);}return [...e.values()].every(([n,d])=>n===2&&d===0);}
const p=(x=0,y=0,z=0)=>({x,y,z}),outline='0,0;200,0;200,50;50,50;50,150;0,150';
const fixture=(extra={})=>({id:'prism',type:'SUPPORT',geometry:{origin:p(100,200,300),supportProfile:'POLYGON_PRISM',supportPrismVertices:outline,supportPlateThicknessMm:20,supportPlateOffsetMm:0,supportPlateAzimuthDeg:0,...extra},attributes:{MATERIAL:'CS','MATERIAL-DENSITY-KG-M3':7850,'INSULATION-THICKNESS':0},metadata:{}});
const close=(a,b,t=1e-10)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);
test('G03D2 CF01 actual concave polygon material, exposed area and mass match hand calculation and closed mesh',()=>{
 const c=fixture(),mesh=supportPrism(c,{mesh:true}),q=componentQuantities(c);
 assert.ok(mesh.closed&&closed(mesh));close(volume(mesh),.0003,1e-10);close(q.metalVolumeM3,.0003);close(q.supportExposedAreaM2,.044);close(q.dryMassKg,2.355);assert.equal(q.pipingLateralAreaM2,null);assert.equal(supportScheduleRecord(c).physicalParts,1);
});
test('G03D2 CF02 self crossing or absent depth and offset preserve source but no physical material',()=>{
 for(const g of [{supportPrismVertices:'0,0;100,100;0,100;100,0'},{supportPlateThicknessMm:undefined},{supportPlateOffsetMm:undefined}]){
  const c=fixture(g);assert.equal(supportPrismProfile(c),null);assert.equal(componentQuantities(c).metalVolumeM3,null);assert.match(supportScheduleRecord(c).warning,/unresolved/);
 }
});
test('G03D2 CF03 native PCF extension and DXF MESH preserve authored non-box solid geometry',()=>{
 const c=fixture(),graph=pcfComponentsToCeg([c]).graph,rows=parsePcf(writeEngineeringPcf(graph).text,{info(){},warn(){},error(){},count(){return 0;}});
 assert.equal(rows.length,1);for(const [k,v] of Object.entries(c.geometry))assert.deepEqual(rows[0].geometry[k],v,k);
 const mesh=physicalDxfMesh(Object.values(graph.components)[0],graph,{});assert.ok(mesh);assert.equal(mesh.vertices.length,12);assert.equal(mesh.indices.length,60);
 const converted={positions:mesh.vertices.flatMap(v=>[v.x/1000,v.y/1000,v.z/1000]),indices:mesh.indices};close(volume(converted),.0003,1e-9);
});
test('G03D2 GF01 reversed winding and authored rotated frame preserve volume and separate area bases',()=>{
 const c=fixture({supportPrismVertices:outline.split(';').reverse().join(';'),supportPlateNormal:p(1,0,0),supportPlateLengthDirection:p(0,0,1)});
 const mesh=supportPrism(c,{mesh:true});assert.ok(closed(mesh));close(volume(mesh),.0003,1e-10);
 const q=componentQuantities({type:'PIPE',geometry:{ep1:p(0),ep2:p(1000),odMm:100,wallThicknessMm:5},attributes:{}});close(q.pipingLateralAreaM2,Math.PI*.1);assert.equal(q.supportExposedAreaM2,null);
});
test('G03D2 GF02 actual worker authored profile property transaction and undo retains polygon geometry',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:liveWorker}});try{
 const id=e.createPolyline([p(0),p(1000)],{odMm:100,wallThicknessMm:5}),seg=e.getRoutes()[0].segments[0].id;
 await e.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{routeId:id,segmentId:seg,id:'S',component:'SUPPORT',stationMm:500})]);
 const before=e.getState().model,fields={supportProfile:'POLYGON_PRISM',supportPrismVertices:outline,supportPlateThicknessMm:20,supportPlateOffsetMm:0,supportPlateAzimuthDeg:0};
 await e.executePrepared(Object.entries(fields).map(([key,value])=>createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:id,id:'S',key,value})));
 const c=e.getDerivedComponents().find(c=>c.id==='S');close(componentQuantities(c).metalVolumeM3,.0003);assert.equal(c.geometry.supportPrismVertices,outline);
 assert.equal(await e.undoAsync(),true);assert.deepEqual(e.getState().model,before);assert.equal(await e.redoAsync(),true);assert.equal(e.getDerivedComponents().find(c=>c.id==='S').geometry.supportPrismVertices,outline);
 }finally{e.dispose();}
});

import {perforatedPolygonSection} from '../geometry/support-polygon-prism.js';
import {cegToUxmlXml,uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
const rectangle='0,0;200,0;200,150;0,150',hole='50,50;100,50;100,100;50,100';
test('G03D3 CF02 authored through-hole subtracts material and adds actual inner exposed wall',()=>{
 const c=fixture({supportPrismVertices:rectangle,supportPrismHoles:hole}),m=supportPrism(c,{mesh:true}),q=componentQuantities(c);
 assert.ok(m?.closed&&closed(m));close(q.metalVolumeM3,.00055);close(volume(m),.00055,1e-10);close(q.supportExposedAreaM2,.073);close(q.dryMassKg,4.3175);
});
test('G03D3 CF03 invalid overlapping, nested, touching and outside holes retain unresolved support',()=>{
 for(const h of ['0,20;40,20;40,40;0,40','300,20;340,20;340,40;300,40',hole+'|75,75;125,75;125,125;75,125',hole+'|60,60;70,60;70,70;60,70']){
  const c=fixture({supportPrismVertices:rectangle,supportPrismHoles:h});assert.equal(supportPrism(c),null);assert.equal(componentQuantities(c).metalVolumeM3,null);assert.match(supportScheduleRecord(c).warning,/unresolved/);
 }
});
test('G03D3 GF02 two reversed through-holes retain independent geometry and native PCF/UXML/DXF semantics',()=>{
 const c=fixture({supportPrismVertices:rectangle.split(';').reverse().join(';'),supportPrismHoles:hole.split(';').reverse().join(';')+'|120,20;160,20;160,40;120,40'}),graph=pcfComponentsToCeg([c]).graph;
 const m=supportPrism(c,{mesh:true});assert.ok(m.closed&&closed(m));close(volume(m),.000534,1e-10);
 const rows=parsePcf(writeEngineeringPcf(graph).text,{info(){},warn(){},error(){},count(){return 0;}});assert.equal(rows[0].geometry.supportPrismHoles,c.geometry.supportPrismHoles);
 const u=uxmlToCeg(cegToUxmlXml(graph)).components.find(x=>x.id===c.id);assert.equal(u.geometry.supportPrismHoles,c.geometry.supportPrismHoles);close(componentQuantities(u).metalVolumeM3,.000534);
 const d=physicalDxfMesh(Object.values(graph.components)[0],graph,{});assert.ok(d);close(volume({positions:d.vertices.flatMap(v=>[v.x/1000,v.y/1000,v.z/1000]),indices:d.indices}),.000534,1e-9);
});

import assert from 'node:assert/strict';
import {createThreeEditCommandPlane} from '../js/ui/three-edit-command-plane.js';
import {resolveViewportEndpoints} from '../editor/viewport-endpoint-intent.js';
const r={id:'route-A',nodes:[{id:'N1',x:430665.59,y:-1165434.706,z:3036.542},{id:'N2',x:430665.59,y:-1150792.706,z:3036.542}],segments:[{id:'S1',from:'N1',to:'N2'}]},model={routes:[r]};
const component={id:'route:route-A:seg:S1',attributes:{ROUTE_ID:r.id,SEGMENT_ID:'S1'}};
assert.equal(resolveViewportEndpoints(model,component).segment.id,'S1');
assert.equal(resolveViewportEndpoints(model,{id:component.id,metadata:{source:{routeId:r.id,segmentId:'S1'}}}).route,r);
assert.equal(resolveViewportEndpoints(model,{id:component.id}).segment.id,'S1');
assert.equal(resolveViewportEndpoints(model,{...component,metadata:{source:{routeId:'wrong'}}}),null);
assert.equal(resolveViewportEndpoints(model,{...component,attributes:{ROUTE_ID:r.id,SEGMENT_ID:'missing'}}),null);
assert.equal(resolveViewportEndpoints(model,{id:'unrelated'}),null);
const reports=[],plane=createThreeEditCommandPlane(r=>reports.push(r));
let count=0;plane.register('copy',()=>{count++;return {kind:'notice',message:'opened'};});assert.equal((await plane.dispatch('copy')).kind,'notice');assert.equal(count,1);
plane.replace('copy',()=>{throw Error('single error');});assert.equal((await plane.dispatch('copy')).kind,'error');assert.equal(reports.at(-1).message,'single error');
assert.equal((await plane.dispatch('missing')).kind,'error');
let release;plane.register('long',()=>new Promise(r=>release=r));const pending=plane.dispatch('long');assert.equal((await plane.dispatch('long')).kind,'notice');release();await pending;assert.equal((await plane.dispatch('missing')).kind,'error');
console.log('3D command plane / exact identity assertions passed');

import {createThreeEditIdentityIndex} from '../js/ui/three-edit-identity.js';
import {measurePortSeparation} from '../core/engineering/topofix-port-audit.js';
const identityModel={routes:[],uxmlSource:{projectionIds:[['live:a','source:a'],['live:b','source:b']],graph:{document:{sjsonInventory:{rows:[{id:'source:a',type:'PIPE'},{id:'source:b',type:'SUPPORT'},{id:'branch',type:'BRANCH'}]}}}}};
const ix=createThreeEditIdentityIndex(identityModel,[{id:'live:a',type:'PIPE',attributes:{'SOURCE-ID':'shared'}},{id:'live:b',type:'SUPPORT',attributes:{'SOURCE-ID':'shared'}}]);
assert.equal(ix.resolve('live:a'),'live:a');assert.equal(ix.resolve('source:a'),'live:a');assert.equal(ix.resolve('shared'),null);assert.ok(ix.match('live:a','live:a'));assert.ok(ix.match('live:a','source:a'));assert.equal(ix.audit().total,3);assert.deepEqual(ix.audit().counts,{LIVE:2,BRANCH_METADATA:1});
const measure=measurePortSeparation({point:{x:430665.59,y:-1165434.706,z:3036.542},normal:[1,0,0]},{point:{x:430668.79,y:-1165430.706,z:3036.542}});
assert.ok(Math.abs(measure.axialMm-3.2)<1e-8);assert.equal(measure.lateralMm,4);assert.ok(Math.abs(measure.gapMm-Math.hypot(3.2,4))<1e-8);
assert.equal(measurePortSeparation({point:{x:0,y:0,z:0},normal:null},{point:{x:3.2,y:0,z:0}}).axialMm,null);
console.log('R02 identity and axial/lateral measurements passed');

import {needsSourceNetworkPreparation,historyChangesSource} from '../editor/source-aware-network.js';
for(const type of ['topoFixClose','topoFixDrop','topoFixDuplicate','deletePipeScope'])assert.equal(needsSourceNetworkPreparation({type}),true);
for(const type of ['copyNetwork','fitSpan','translate','rotateNetwork','bulkProperty'])assert.equal(needsSourceNetworkPreparation({type}),false);
assert.equal(historyChangesSource({history:{undoStack:[],redoStack:[]}},'undo'),false);
console.log('R03 source-aware dispatch policy passed');

import {resolveThreeEditPick} from '../js/ui/three-edit-pick-intent.js';
const visible=id=>id==='live:a';
assert.deepEqual(resolveThreeEditPick(ix,{comp:{id:'live:a'}},visible),{kind:'hit',id:'live:a'});
assert.deepEqual(resolveThreeEditPick(ix,{comp:{sourceEntityId:'source:a'}},visible),{kind:'hit',id:'live:a'});
assert.equal(resolveThreeEditPick(ix,{comp:{id:'live:b'}},visible).kind,'unresolved');
assert.equal(resolveThreeEditPick(ix,{comp:{id:'shared'}},visible).kind,'unresolved');
assert.equal(resolveThreeEditPick(ix,null,visible).kind,'empty');
assert.equal(resolveThreeEditPick(ix,{comp:{id:'unknown',compId:'live:a'}},visible).id,'live:a');
console.log('R04 actual publication pick resolution assertions passed');

import {worldPerCssPixel,rankScreenOwners,intersectionMissDistance,isExactSurfaceHit} from '../js/renderer/engineering-screen-pick-policy.js';
assert.equal(worldPerCssPixel({isOrthographicCamera:true,top:1,bottom:-1,zoom:2},100,1),.01);
assert.equal(worldPerCssPixel({isOrthographicCamera:true,top:.01,bottom:-.01,zoom:1},100,1),.0002);
assert.ok(Math.abs(worldPerCssPixel({isPerspectiveCamera:true,fov:90,zoom:1},100,10)-.2)<1e-12);
assert.equal(worldPerCssPixel({isOrthographicCamera:true,top:1,bottom:-1,zoom:0},100,1),null);
const ranked=rankScreenOwners([{id:'near symbol',surface:false,errorPx:7,depth:1},{id:'pipe',surface:true,errorPx:0,depth:2},{id:'outside',surface:false,errorPx:9,depth:0},{id:'exact line',surface:false,errorPx:0,depth:3}],8);assert.deepEqual(ranked.map(r=>r.id),['pipe','exact line','near symbol']);
assert.equal(intersectionMissDistance({distanceToRay:.0032,point:{}},{distanceSqToPoint:()=>0}),.0032);
assert.equal(intersectionMissDistance({point:{}},{distanceSqToPoint:()=>.000016}),.004);
assert.equal(isExactSurfaceHit({isMesh:true,isLine2:true}),false);
assert.equal(isExactSurfaceHit({isMesh:true}),true);

import {pickBroadPhaseDepth,withinPickClip,matchesPickFamily} from '../js/renderer/engineering-screen-pick-policy.js';
assert.equal(pickBroadPhaseDepth({isPerspectiveCamera:true,far:120},12),120);
assert.equal(pickBroadPhaseDepth({isOrthographicCamera:true,far:120},12),12);
assert.equal(withinPickClip({near:-10,far:20},-5),true);
assert.equal(withinPickClip({near:1,far:20},.5),false);
assert.equal(withinPickClip({near:1,far:20},21),false);
assert.equal(matchesPickFamily({type:'SUPPORT'},'SUPPORT'),true);
assert.equal(matchesPickFamily({type:'PIPE'},'GASKET'),false);
assert.equal(matchesPickFamily({type:'PIPE'},''),true);
assert.equal(matchesPickFamily(null,''),false);

import {prepareNetworkDraft,readNetworkDelta,draftRevisionCurrent} from '../js/ui/three-edit-network-draft.js';
const originalCopy={type:'copyNetwork',dx:25,dy:0,dz:0,meta:{source:'a'}},preparedCopy=prepareNetworkDraft(originalCopy,()=> 'fixed-test-identity');assert.equal(preparedCopy.copyId,'fixed-test-identity');assert.equal(originalCopy.copyId,undefined);preparedCopy.meta.source='b';assert.equal(originalCopy.meta.source,'a');assert.equal(prepareNetworkDraft(preparedCopy,()=> 'wrong').copyId,'fixed-test-identity');assert.deepEqual(readNetworkDelta(['25','0','-4.2']),{dx:25,dy:0,dz:-4.2});assert.throws(()=>readNetworkDelta(['','0','0']));assert.throws(()=>readNetworkDelta(['Infinity','0','0']));const baseDraft={};assert.ok(draftRevisionCurrent(baseDraft,baseDraft,true,true));assert.equal(draftRevisionCurrent(baseDraft,{},true,true),false);assert.equal(draftRevisionCurrent(baseDraft,baseDraft,false,true),false);

import {indexCoincidentSupports,augmentCoincidentOwners} from '../js/ui/three-edit-support-sites.js';
import {createPickReceipt,mayContinuePickMenu} from '../js/ui/three-edit-pick-lifecycle.js';
const sites08=indexCoincidentSupports([{id:'a',type:'SUPPORT',geometry:{origin:{x:1,y:2,z:3}}},{id:'b',type:'SUPPORT',geometry:{origin:{x:1,y:2,z:3}}},{id:'c',type:'SUPPORT',geometry:{origin:{x:1,y:2,z:3.2}}},{id:'u',type:'SUPPORT',geometry:{}},{id:'p',type:'PIPE',geometry:{origin:{x:1,y:2,z:3}}}]);assert.equal(sites08.summary().occurrences,4);assert.equal(sites08.summary().sites.length,2);assert.deepEqual(sites08.at('a').ids,['a','b']);assert.deepEqual(augmentCoincidentOwners(['a'],sites08,id=>id==='b'),['a','b']);assert.deepEqual(augmentCoincidentOwners(['a'],sites08,()=>false),['a']);assert.deepEqual(sites08.summary().unresolved,['u']);const receipt08=createPickReceipt();assert.equal(receipt08.record({kind:'hit',id:'a'},'SUPPORT').sequence,1);receipt08.clear();assert.equal(receipt08.read(),null);assert.equal(receipt08.record({kind:'empty'},'PIPE').sequence,2);assert.equal(mayContinuePickMenu('contextmenu',1,2,'a',()=>true),false);assert.equal(mayContinuePickMenu('contextmenu',1,1,'a',()=>true),true);assert.equal(mayContinuePickMenu('pointerup',1,1,'a',()=>true),false);

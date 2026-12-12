import test from 'node:test';
import assert from 'node:assert/strict';
import {nearestGizmoTip,nearestGizmoRing} from '../js/ui/cad/gizmo-screen-pick.js';
test('screen handle priority ignores depth ordering, rejects outside and clipped tips',()=>{const tips=[{mode:'X',x:100,y:140,z:.7},{mode:'Y',x:115,y:140,z:-.5},{mode:'Z',x:100,y:100,z:.1}];for(const t of tips)assert.equal(nearestGizmoTip(tips,t,14),t.mode);assert.equal(nearestGizmoTip(tips,{x:0,y:0},14),null);assert.equal(nearestGizmoTip([{...tips[0],z:2}],tips[0],14),null);assert.equal(nearestGizmoTip(tips,{x:113,y:140},14),'Y');});

import {navigationPixelRatio} from '../js/ui/three-edit-navigation-resolution.js';
test('ring selection compares projected segments and clips invalid paths',()=>{const rings=[{mode:'RX',points:[{x:0,y:0,z:0},{x:100,y:0,z:0}]},{mode:'RY',points:[{x:30,y:20,z:0},{x:30,y:100,z:0}]}];assert.equal(nearestGizmoRing(rings,{x:80,y:2},10),'RX');assert.equal(nearestGizmoRing(rings,{x:29,y:60},10),'RY');assert.equal(nearestGizmoRing(rings,{x:90,y:90},10),null);assert.equal(nearestGizmoRing([{mode:'RZ',points:[{x:0,y:0,z:2},{x:100,y:0,z:2}]}],{x:80,y:0},10),null);});
test('optional navigation resolution restores native and does not magnify a smaller device ratio',()=>{for(const mode of ['adaptive75','adaptive50'])for(const native of [.4,1,2]){assert.equal(navigationPixelRatio(mode,native,false),native);assert.ok(navigationPixelRatio(mode,native,true)<=native);}assert.equal(navigationPixelRatio('0.75',2,true),.75);assert.equal(navigationPixelRatio('',2,true),2);});

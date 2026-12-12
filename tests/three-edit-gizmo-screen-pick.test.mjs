import test from 'node:test';
import assert from 'node:assert/strict';
import {nearestGizmoTip} from '../js/ui/cad/gizmo-screen-pick.js';
test('screen handle priority ignores depth ordering, rejects outside and clipped tips',()=>{const tips=[{mode:'X',x:100,y:140,z:.7},{mode:'Y',x:115,y:140,z:-.5},{mode:'Z',x:100,y:100,z:.1}];for(const t of tips)assert.equal(nearestGizmoTip(tips,t,14),t.mode);assert.equal(nearestGizmoTip(tips,{x:0,y:0},14),null);assert.equal(nearestGizmoTip([{...tips[0],z:2}],tips[0],14),null);assert.equal(nearestGizmoTip(tips,{x:113,y:140},14),'Y');});

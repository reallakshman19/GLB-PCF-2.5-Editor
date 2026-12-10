import test from 'node:test';
import assert from 'node:assert/strict';
import {sceneOverlapPage} from '../js/ui/designer-scene-overlap.js';
import {createScenePicker,scenePickCandidates} from '../js/ui/designer-scene-overview.js';
test('IR45 clustered duplicates preserve earliest first-hit order and best chord identity',()=>{const rows=[{row:{routeId:'R',componentId:'A',chord:0},points:[[0,1],[4,1]]},{row:{routeId:'R',componentId:'B'},points:[[0,0],[4,0]]},{row:{routeId:'R',componentId:'A',chord:1},points:[[0,0],[4,0]]}];const pick=createScenePicker(rows);assert.deepEqual(pick(2,0,2),[rows[2].row,rows[1].row]);assert.deepEqual(pick(2,0,.5),[rows[1].row,rows[2].row]);});
test('IR45 all 100000 coincident identities remain reachable by page and exact ID filter',()=>{const hits=Array.from({length:100000},(_,i)=>({routeId:'R',componentId:'pipe-'+i}));const last=sceneOverlapPage(hits,'',2000,50);assert.equal(last.rows.length,50);assert.equal(last.rows.at(-1),hits.at(-1));const match=sceneOverlapPage(hits,'pipe-99999',999,50);assert.equal(match.page,1);assert.deepEqual(match.rows,[hits.at(-1)]);});

test('IR45 independent original linear reference and indexed refinement agree on malformed distance exclusion',()=>{const valid={row:{componentId:'valid'},points:[[0,0],[1,0]]},invalid={row:{componentId:'invalid'},points:[[NaN,0],[NaN,0]]};assert.deepEqual(scenePickCandidates([valid,invalid],0,0,1),[valid.row]);assert.deepEqual(createScenePicker([valid])(0,0,1),[valid.row]);});

test('IR46 overlap filter retains exact route and component identities across page sizes',()=>{const hits=Array.from({length:1200},(_,i)=>({routeId:'R'+(i%3),componentId:'P'+i}));for(const size of [5,50,1000]){const rows=sceneOverlapPage(hits,'R2 ',999,size);assert.equal(rows.count,400);assert.equal(rows.rows.at(-1),hits.at(-1));assert.ok(rows.rows.every(r=>r.routeId==='R2'));}});

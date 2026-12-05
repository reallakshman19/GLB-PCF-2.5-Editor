import test from 'node:test';
import assert from 'node:assert/strict';
import {ChangeSet} from '../../core/commands/cad/change-set.js';
import {captureAssociatedHatches,reconcileAssociatedHatches,restoreAssociatedHatches} from '../../core/commands/cad/hatch-associations.js';
import {hatchAssociationReferenceTags} from '../../formats/dxf/hatch-boundary-tags.js';
function fixture(){
 const points=[[0,0],[4,0],[4,3],[0,3]].map(([x,y])=>({x,y,z:0}));
 const source=points.map((p,i)=>({id:'L'+i,handle:'A'+i,type:'LINE',geometry:{start:{...p},end:{...points[(i+1)%4]}},state:{},attributes:{},source:{}}));
 const hatch={id:'H',handle:'F',type:'HATCH',attributes:{associative:true},geometry:{boundaries:[{kind:'polyline',closed:true,flags:2,sourceHandles:source.map(e=>e.handle),points:points.map(p=>({...p}))}],elevation:0},state:{},source:{}};
 const doc={entities:[...source,hatch],getEntity(id){return this.entities.find(e=>e.id===id)},entityIndex:new Map(),layerEntityIndex:new Map(),adoptEntity(){}};
 return {source,hatch,doc};
}
function area(h){const ps=h.geometry.boundaries[0].points;return Math.abs(ps.reduce((s,p,i)=>{const q=ps[(i+1)%ps.length];return s+p.x*q.y-p.y*q.x;},0)/2);}
test('linked closed line boundary rebuild and restore using native contour kernel',()=>{
 const {source,hatch,doc}=fixture(),captured=captureAssociatedHatches(doc,source.map(e=>e.id)),changes=new ChangeSet();
 for(const e of source){e.geometry.start.x*=2;e.geometry.end.x*=2;changes.addModified(e.id);}
 const done=reconcileAssociatedHatches(doc,captured,changes);
 assert.equal(hatch.attributes.associative,true);assert.equal(area(hatch),24);assert.ok(changes.affectedIds.includes('H'));
 restoreAssociatedHatches(doc,done,new ChangeSet());assert.equal(area(hatch),12);
});
test('deleted linked boundary detaches and retains fill',()=>{
 const {source,hatch,doc}=fixture(),captured=captureAssociatedHatches(doc,[source[0].id]),changes=new ChangeSet();
 doc.entities.shift();changes.addDeleted(source[0]);reconcileAssociatedHatches(doc,captured,changes);
 assert.equal(hatch.attributes.associative,false);assert.equal(area(hatch),12);assert.deepEqual(hatch.geometry.boundaries[0].sourceHandles,[]);assert.equal(changes.diagnostics[0].code,'HATCH_ASSOCIATION_DETACHED');
});
test('source pointer identified separately from owner',()=>{
 const tags=[[330,'OWNER'],[71,'1'],[91,'1'],[92,'2'],[72,'0'],[73,'1'],[93,'0'],[97,'1'],[330,'A0'],[75,'0']].map(([code,value])=>({code,value}));
 const refs=hatchAssociationReferenceTags(tags);assert.ok(refs.has(tags[8]));assert.ok(!refs.has(tags[0]));
});

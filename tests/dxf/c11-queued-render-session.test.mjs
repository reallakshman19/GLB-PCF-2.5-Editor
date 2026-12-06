import test from 'node:test';
import assert from 'node:assert/strict';
import {DocumentSessionClient} from '../../runtime/cad/document-session-client.js';
import {DocumentAuthority} from '../../runtime/cad/document-authority.js';

test('UI queue uses acknowledged revisions, captures commands, and continues after failure',async()=>{
 const client=new DocumentSessionClient({transport:{onMessage(){return ()=>{}},terminate(){}}});
 client.documentId='d';client.currentRevision=0;
 const seen=[];
 client.executeCommand=async c=>{seen.push([client.currentRevision,c.value]);if(c.value===2)throw Error('test failure');client.currentRevision++;return c;};
 const input={value:1};
 const first=client.submitCommand(input);input.value=999;
 const second=client.submitCommand({value:2});const third=client.submitCommand({value:3});
 await first;await assert.rejects(second);await third;
 assert.deepEqual(seen,[[0,1],[1,2],[1,3]]);
 client.dispose();
});
test('queued edits never reach replacement document',async()=>{
 const client=new DocumentSessionClient({transport:{onMessage(){return ()=>{}},terminate(){}}});
 client.documentId='d';client.executeCommand=async()=>{throw Error('must not run')};
 const pending=client.submitCommand({value:1});client._invalidate();client.documentId='replacement';
 await assert.rejects(pending,/superseded/);client.dispose();
});
test('bounded revision-pinned render paging',async()=>{
 const authority=new DocumentAuthority();authority.status='READY';authority.document={};authority.documentId='d';authority.sourceRevision=4;
 authority._renderCache={revision:4,model:{primitives:Array.from({length:5000},(_,i)=>({id:i})),bounds:{},stats:{},diagnostics:[]}};
 const a=authority.query('RENDER_PAGE',{offset:0,limit:2048,revision:4});
 const b=authority.query('RENDER_PAGE',{offset:a.nextOffset,limit:2048,revision:4});
 const c=authority.query('RENDER_PAGE',{offset:b.nextOffset,limit:2048,revision:4});
 assert.deepEqual([a.primitives.length,b.primitives.length,c.primitives.length],[2048,2048,904]);assert.equal(c.nextOffset,null);
 assert.throws(()=>authority.query('RENDER_PAGE',{revision:3}),/superseded/);
});

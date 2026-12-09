import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {RoutePreparationClient} from '../runtime/engineering/route-preparation-client.js';
import {captureNetworkTransaction,prepareNetworkTransaction,mergeNetworkTransaction,networkPreparationInput} from '../core/engineering/network-transaction.js';
import {captureAuxiliaryCommand,prepareAuxiliaryCommand,mergeAuxiliaryCommand} from '../editor/auxiliary-engineering-command.js';
import {createRouteEngine} from '../editor/route-engine.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {fixedCollectionChange} from '../editor/fixed-collection-change.js';

const route=(id,z=0)=>({id,nodes:[{id:'a',x:0,y:0,z},{id:'b',x:0,y:0,z:z+100}],segments:[{id:'s',from:'a',to:'b',orientation:'VERTICAL'}]});
function actualWorker(path,observe=()=>{}){
 const w=new Worker(new URL('./engineering-worker-thread.mjs',import.meta.url),{workerData:{module:new URL(path,import.meta.url).href}});
 const adapter={postMessage:m=>{observe(m);w.postMessage(m);},terminate:()=>w.terminate()};
 w.on('message',data=>adapter.onmessage?.({data}));w.on('error',e=>adapter.onerror?.(e));return adapter;
}

test('G01C actual preparation worker transfers only local connections and restores full identity',async()=>{
 const routes=Array.from({length:1000},(_,i)=>route('r'+i,i*100));
 const connections=Array.from({length:500},(_,i)=>({id:'l'+i,a:{routeId:'r'+i*2,nodeId:'b'},b:{routeId:'r'+(i*2+1),nodeId:'a'}}));
 const state={model:{routes,connections,components:[]},selection:{},diagnostics:{}};
 const capture=captureNetworkTransaction(state,{type:'nodeEdit',routeId:'r10',commands:[createCommand(CommandTypes.ROUTE_NODE_MOVE,{routeId:'r10',nodeId:'b',dz:20})]});
 let posted;
 const client=new RoutePreparationClient({workerFactory:()=>actualWorker('../runtime/engineering/route-preparation-worker.js',m=>{posted=m;})});
 try{
  const result=await client.prepare(capture);
  assert.equal(posted.capture.connections.length,1);
  assert.equal(posted.capture.originals.length,2);
  assert.equal(result.connections,connections);
  assert.deepEqual(result,prepareNetworkTransaction(capture));
  const patch=mergeNetworkTransaction(state,capture,result);
  assert.equal(patch.model.routes[10].nodes[1].z,1120);
  assert.equal(patch.model.routes[11].nodes[0].z,1120);
  assert.equal(patch.model.routes[12],routes[12]);
  const link=captureNetworkTransaction(state,{type:'unlink',id:'l0'});
  assert.equal(networkPreparationInput(link),link);
  const removed=await client.prepare(link);
  assert.equal(removed.connections.length,499);
  assert.equal(posted.capture.connections.length,500);
 }finally{client.dispose();}
});

test('G01C ordered guide command scopes preserve unrelated identities and exact deletion order',()=>{
 const guides=Array.from({length:1000},(_,i)=>({id:'g'+i,type:'LINE',points:[{x:i,y:0,z:0},{x:i,y:100,z:0}]}));
 const state={model:{routes:[],guides,components:[]},selection:{},diagnostics:{}};
 const move=captureAuxiliaryCommand(state,createCommand(CommandTypes.GUIDE_MOVE,{id:'g500',dx:5,dy:2,dz:1}));
 assert.deepEqual(move.request.model.guides,[guides[500]]);
 const patch=mergeAuxiliaryCommand(state,move,prepareAuxiliaryCommand(move.request));
 assert.deepEqual(fixedCollectionChange(guides,patch.model.guides),[500]);
 assert.equal(patch.model.guides[0],guides[0]);assert.equal(guides[500].points[0].x,500);
 assert.deepEqual(patch.model.guides[500].points[0],{x:505,y:2,z:1});
 const next={...state,...patch};
 const del=captureAuxiliaryCommand(next,createCommand(CommandTypes.GUIDE_DELETE,{id:['g1','g500']}));
 assert.equal(del.request.model.guides.length,2);
 const deleted=mergeAuxiliaryCommand(next,del,prepareAuxiliaryCommand(del.request));
 assert.deepEqual(deleted.model.guides.map(g=>g.id),guides.filter(g=>!['g1','g500'].includes(g.id)).map(g=>g.id));
 const create=captureAuxiliaryCommand(next,createCommand(CommandTypes.GUIDE_CREATE,{id:'new-guide',points:[{x:0,y:0,z:0},{x:10,y:0,z:0}]}));
 assert.equal(create.request.model.guides.length,0);
 const added=mergeAuxiliaryCommand(next,create,prepareAuxiliaryCommand(create.request));
 assert.equal(added.model.guides.at(-1).id,'new-guide');assert.equal(added.model.guides[500],next.model.guides[500]);
});

test('G01C actual live authority creates a new implicit route and resolves active route edit with exact history',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:()=>actualWorker('../runtime/engineering/live-authority-worker.js')}});
 try{
  const old=e.startRoute({x:50,y:0,z:0});
  const result=await e.executePrepared([createCommand(CommandTypes.ROUTE_START,{x:0,y:0,z:0}),createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{to:{x:0,y:0,z:300}})]);
  assert.notEqual(result.id,old);assert.equal(result.nodes.length,2);assert.equal(e.getLastProfile().authority,'worker');
  const nodeId=result.nodes[1].id;
  await e.executeAsync(createCommand(CommandTypes.ROUTE_NODE_MOVE,{nodeId,dz:25}));
  assert.equal(e.getActiveRoute().nodes[1].z,325);
  assert.equal(e.getLastProfile().authority,'worker');
  assert.equal(await e.undoAsync(),true);assert.equal(e.getActiveRoute().nodes[1].z,300);
  assert.equal(await e.redoAsync(),true);assert.equal(e.getActiveRoute().nodes[1].z,325);
  assert.equal(e.getRoutes().length,2);
 }finally{e.dispose();}
});

test('G01C actual live worker guide operations preserve unrelated records through undo and redo',async()=>{
 const e=createRouteEngine({liveAuthority:{workerFactory:()=>actualWorker('../runtime/engineering/live-authority-worker.js')}});
 try{
  for(const id of ['a','b'])await e.executeAsync(createCommand(CommandTypes.GUIDE_CREATE,{id,points:[{x:0,y:0,z:0},{x:100,y:0,z:0}]}));
  const old=e.getState().model.guides[0];
  await e.executeAsync(createCommand(CommandTypes.GUIDE_MOVE,{id:'b',dx:10,dy:0,dz:0}));
  assert.equal(e.getState().model.guides[0],old);
  assert.equal(e.getState().model.guides[1].points[0].x,10);
  assert.equal(await e.undoAsync(),true);
  assert.equal(e.getState().model.guides[1].points[0].x,0);
  assert.equal(await e.redoAsync(),true);
  assert.equal(e.getState().model.guides[0],old);assert.equal(e.getState().model.guides[1].points[0].x,10);
 }finally{e.dispose();}
});

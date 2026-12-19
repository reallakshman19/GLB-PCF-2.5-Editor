import {editTopologyRecord,localTopologyTypes} from '../../editor/local-topology-command.js';
import {editLocalNodes,localNodeTypes} from '../../editor/local-node-command.js';
import {applyPublishedModelDelta} from '../../editor/published-model-delta.js';
import {assembleStoredHistory} from '../../core/engineering/history-storage.js';
import {AuthorityHydration} from './authority-hydration.js';
import {AuthorityFragmentReceiver} from './authority-fragments.js';
import {createEditorStore} from '../../editor/editor-state-store.js';
import {registerDefaultRouteHandlers} from '../../editor/route-engine-handlers.js';
import {networkEditForCommands} from '../../editor/engineering-network-dispatch.js';
import {captureRouteCommand,prepareRouteCommand,mergePreparedRoute} from '../../editor/scoped-route-command.js';
import {captureNetworkTransaction,prepareNetworkTransaction,mergeNetworkTransaction} from '../../core/engineering/network-transaction.js';
import {captureAuxiliaryCommand,prepareAuxiliaryCommand,mergeAuxiliaryCommand} from '../../editor/auxiliary-engineering-command.js';
import {publishedModelDelta} from '../../editor/published-model-delta.js';
import {createCommand} from '../../editor/command-types.js';
let owner=null,store=null,revision=0,hydration=null,syncStage=null;
registerDefaultRouteHandlers();
function network(state,command){
 const capture=captureNetworkTransaction(state,command),result=prepareNetworkTransaction(capture);
 return {patch:mergeNetworkTransaction(state,capture,result),result:{kind:'network',warnings:result.warnings||[],routeIds:result.routes.map(r=>r.id),componentIds:result.components.map(c=>c.id)},command:createCommand('NETWORK_TRANSACTION',command,{source:'engineering-network'})};
}
function execute(operation){
 const before=store.getState();
 if(operation.kind==='undo'||operation.kind==='redo'){
  const stack=operation.kind==='undo'?before.history.undoStack:before.history.redoStack,recordId=stack.at(-1)?.id||null;
  const ok=store[operation.kind]();
  return {action:operation.kind,ok,recordId};
 }
 let patch,command,result;
 if(operation.kind==='route'){
  const n=networkEditForCommands(before,operation.commands);
  if(n){const prepared=network(before,n);patch=prepared.patch;command=prepared.command;result={kind:'route',routeId:n.routeId};}
  else{
   const capture=captureRouteCommand(before,operation.commands,{getRoute:id=>store.getRoute(id)});
   // Single fixed-topology edits and split/break read canonical ID records directly.
   // Other topology commands retain the shared compatibility handlers.
   const local=!capture.advisoryComponents?.length&&capture.original&&capture.commands.length===1&&localNodeTypes.has(capture.commands[0].type);
   const topology=!capture.advisoryComponents?.length&&capture.original&&capture.commands.length===1&&localTopologyTypes.has(capture.commands[0].type);
   const lookup=(kind,id)=>store.getRecord(capture.id,kind,id);
   const prepared=local?{id:capture.id,route:editLocalNodes(capture.original,capture.commands[0],lookup)}:topology?{id:capture.id,...editTopologyRecord(capture.original,capture.commands[0],lookup)}:prepareRouteCommand(capture);
   patch=mergePreparedRoute(before,capture,prepared,{getPosition:id=>store.getRoutePosition(id)});command=createCommand('ROUTE_PREPARED_TRANSACTION',{commands:capture.commands},{source:capture.commands[0].meta?.source||'worker'});result={kind:'route',routeId:capture.id};
  }
 }else if(operation.kind==='auxiliary'){
  const capture=captureAuxiliaryCommand(before,operation.command),prepared=prepareAuxiliaryCommand(capture.request);
  patch=mergeAuxiliaryCommand(before,capture,prepared);command=operation.command;result={kind:'auxiliary'};
 }else if(operation.kind==='network'){
  ({patch,command,result}=network(before,operation.command));
 }else throw Error('Unknown live engineering transaction');
 let historyDelta;const next=store.applyPatch(patch,command,null,{onHistoryDelta:delta=>{historyDelta=delta;}}),record=next.history.undoStack.at(-1);
 const header=record&&record!==before.history.undoStack.at(-1)?{id:record.id,ts:record.ts,meta:record.meta}:null;
 return {delta:publishedModelDelta(before,next,historyDelta),command,header,result,diagnosticsOnly:!patch.model&&!patch.selection};
}
self.onmessage=({data:m})=>{
 const receivedAt=performance.timeOrigin+performance.now(),initStart=performance.now();
 try{
  if(m.hydrate||m.hydrateBatch){
   const hydrationStart=performance.now();if(store)throw Error('Authority already initialized');
   if(!hydration){hydration=new AuthorityHydration({retainCompact:true});owner=m.owner;}
   if(owner!==m.owner)throw Error('Authority hydration owner mismatch');
   let seed=null;for(const packet of m.hydrateBatch||[m.hydrate])seed=hydration.accept(packet)||seed;
   if(seed){store=createEditorStore(seed,m.maxHistory,{adoptSeed:true,normalizeModel:true,compactHistory:true});hydration=null;revision=0;}
   self.postMessage({id:m.id,owner,revision:0,hydrationAck:true,hydrationSequence:m.hydrationSequence,hydrationWorkerMs:performance.now()-hydrationStart});return;
  }
  if(m.seed){
   if(store)throw Error('Authority already initialized');
   owner=m.owner;store=createEditorStore(m.seed,m.maxHistory,{adoptSeed:true,normalizeModel:true,compactHistory:true});revision=0;
  }
  if(!store||owner!==m.owner||revision!==m.expected)throw Error('Authority revision changed');
  if(m.syncBatch){
   const start=performance.now();
   for(const packet of m.syncBatch){
    if(packet.kind==='syncStart'){
     if(syncStage)throw Error('Authority sync already staged');syncStage={id:m.id,receiver:new AuthorityFragmentReceiver(packet.header,packet.arrays),complete:false};
    }else{
     if(!syncStage||syncStage.id!==m.id||syncStage.complete)throw Error('Invalid authority sync fragment');
     if(packet.kind==='syncPart')syncStage.receiver.accept(packet);
     else if(packet.kind==='syncEnd'){syncStage.value=syncStage.receiver.finish();syncStage.complete=true;}
     else throw Error('Unknown authority sync fragment');
    }
   }
   self.postMessage({id:m.id,owner,revision,hydrationAck:true,hydrationSequence:m.hydrationSequence,hydrationWorkerMs:performance.now()-start});return;
  }
  let sync=m.sync;
  if(m.syncStaged){if(!syncStage?.complete||syncStage.id!==m.id||sync)throw Error('Incomplete authority staged sync');sync=syncStage.value;syncStage=null;}
  else if(syncStage)throw Error('Unconsumed authority staged sync');
  const initMs=performance.now()-initStart,syncStart=performance.now();
  if(sync){
   const state=store.getState(),patch=applyPublishedModelDelta(state,sync.delta);let history=state.history;
   if(sync.history){const records=new Map([...state.history.undoStack,...state.history.redoStack].map(value=>[value.id,{kind:'history',id:value.id,value}]));
    for(const c of sync.history.changes){if(c.value===null)records.delete(c.id);else records.set(c.id,c);}
    history=assembleStoredHistory(sync.history.manifest,[...records.values()],patch.model,{retainCompact:true});
   }
   store.setState({...state,...patch,history});
  }
  const syncMs=performance.now()-syncStart;
  if(!m.operation){self.postMessage({id:m.id,owner,revision,ready:true,syncMs,initMs,receivedAt,replyAt:performance.timeOrigin+performance.now()});return;}
  // The worker is the live commit owner for this epoch. It publishes a
  // revision receipt only after the production handler and history commit.
  const start=performance.now(),result=execute(m.operation);revision++;
  self.postMessage({id:m.id,owner,revision,result,workerMs:performance.now()-start,syncMs,initMs,receivedAt,replyAt:performance.timeOrigin+performance.now()});
 }catch(e){self.postMessage({id:m.id,owner:m.owner,revision,error:String(e.message||e)});}
};

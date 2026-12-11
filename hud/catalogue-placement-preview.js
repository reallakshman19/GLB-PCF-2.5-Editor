import {createCommand,CommandTypes} from '../editor/command-types.js';
import {buildInsertPayload} from './hud-component-insert.js';
import {uid} from '../editor/route-engine-utils.js';
const hosted=new Set(['VALVE','FLANGE','TEE','REDUCER','SUPPORT']);
export function createPlacementPreview({store,shellApi,isCadActive}){
 let latest=null,active=false,closed=false,previousContext=null,previousModel=null;
 const clear=()=>{if(store.getState().placementPreview)store.patch({placementPreview:null});};
 function update(){
  if(closed)return;
  const state=store.getState(),engine=shellApi.getRouteEngine?.(),ctx=state.mode==='insert-component'&&state.visible&&!isCadActive?.()?state.insertContext:null,model=engine?.getState?.().model;
  if(ctx===previousContext&&model===previousModel)return;
  previousContext=ctx;previousModel=model;latest=null;
  if(!ctx?.segmentId||!hosted.has(ctx.component)||!engine?.previewFitting){clear();return;}
  latest={ctx,engine,model};
  clear();pump();
 }
 async function pump(){
  if(active||closed||!latest)return;
  active=true;const job=latest;latest=null;
  const {ctx,engine,model}=job;
  try{
   const payload={...buildInsertPayload(ctx,shellApi),id:uid('preview')};
   const command=createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,payload,{source:'catalogue-preview'});
   const result=await engine.previewFitting(command);
   if(!closed&&store.getState().mode==='insert-component'&&store.getState().insertContext===ctx&&engine.getState().model===model&&!isCadActive?.()){
    store.patch({placementPreview:result});
   }
  }catch(e){
   if(!closed&&store.getState().insertContext===ctx&&engine.getState().model===model)store.patch({placementPreview:{warnings:[e.message],geometry:null,portCount:0}});
  }finally{active=false;pump();}
 }
 return {update,dispose(){closed=true;latest=null;}};
}

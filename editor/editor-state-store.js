import {NormalizedModelStore} from './normalized-model-store.js';
import {reconcileRemovedEndpoints} from './reconcile-topology.js';
import {createInitialEditorState} from '../core/state.js';
import {createHistoryRecord,createInitialHistoryState} from './history.js';
import {makeHistoryDelta,applyHistoryDelta} from './route-history-delta.js';
import {clone} from './route-engine-utils.js';
import {compactRuntimeHistory,encodeRuntimeHistoryRecord,replayRuntimeHistory} from './runtime-route-history.js';
export const ROUTE_ENGINE_VERSION='1.0.0-ai2';
export function createEditorStore(seedState, maxHistory=200,{adoptSeed=false,normalizeModel=false,compactHistory=false}={}) {
  let state = adoptSeed?seedState:{ ...clone(seedState || createInitialEditorState()), history: createInitialHistoryState() };
  if(compactHistory)state={...state,history:compactRuntimeHistory(state.history)};
  const normalized=normalizeModel?new NormalizedModelStore(state.model):null;
  const publish=next=>{if(normalized)next={...next,model:normalized.publish(next.model)};state=next;};
  const listeners = new Set();
  return {
    getState: () => state,
    getRoute(id){return normalized?normalized.getRoute(id):(state.model.routes||[]).find(r=>r.id===id)||null;},
    getRoutePosition(id){return normalized?normalized.getCollectionPosition('routes',id):(state.model.routes||[]).findIndex(r=>r.id===id);},
    getRecord(routeId,kind,id){return normalized?normalized.getRecord(routeId,kind,id):this.getRoute(routeId)?.[kind]?.find(r=>r.id===id);},
    setState(nextState) { publish(compactHistory?{...nextState,history:compactRuntimeHistory(nextState.history)}:nextState); listeners.forEach((fn) => fn(state)); },
    applyPatch(patch, command, recordHeader=null,{published=false,onHistoryDelta=null}={}) {
      if(!published)patch=reconcileRemovedEndpoints(state,patch);
      const history = state.history || createInitialHistoryState();
      const nextState = {
        ...state,
        ...patch,
        model: patch.model ? (published?patch.model:{ ...(state.model || {}), ...patch.model }) : (state.model || {}),
        selection: patch.selection ? { ...(state.selection || {}), ...patch.selection } : (state.selection || {}),
        diagnostics: patch.diagnostics ? { ...(state.diagnostics || {}), ...patch.diagnostics } : (state.diagnostics || {}),
      };
      if (!patch.model && !patch.selection) nextState.history = history;
      else if (!command?.meta?.skipHistory && !command?.meta?.transient) {
        const delta=makeHistoryDelta(state,nextState);
        onHistoryDelta?.(delta);
        const record = recordHeader?{...recordHeader,command,patch:delta}:createHistoryRecord(command, delta, { routeEngineVersion: ROUTE_ENGINE_VERSION, deltaFormat:1 });
        nextState.history = { ...history, undoStack: [...(history.undoStack || []), compactHistory?encodeRuntimeHistoryRecord(record):record].slice(-maxHistory), redoStack: [] };
      } else nextState.history = (patch.model&&patch.model!==state.model)?createInitialHistoryState():history;
      publish(nextState);
      listeners.forEach((fn) => fn(state, command, patch));
      return state;
    },
    undo(){return replay('undoStack','redoStack','before');},
    redo(){return replay('redoStack','undoStack','after');},
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  function replay(from,to,side){
    const history=state.history,record=history[from].at(-1);if(!record)return false;
    publish(compactHistory?replayRuntimeHistory(state,record,side):applyHistoryDelta(state,record.patch,side));
    state.history={...history,[from]:history[from].slice(0,-1),[to]:[...history[to],record]};
    listeners.forEach(fn=>fn(state,{type:side==='before'?'ROUTE_UNDO':'ROUTE_REDO'}));return true;
  }
}

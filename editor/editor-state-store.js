import {reconcileRemovedEndpoints} from './reconcile-topology.js';
import {createInitialEditorState} from '../core/state.js';
import {createHistoryRecord,createInitialHistoryState} from './history.js';
import {makeHistoryDelta,applyHistoryDelta} from './route-history-delta.js';
import {clone} from './route-engine-utils.js';
export const ROUTE_ENGINE_VERSION='1.0.0-ai2';
export function createEditorStore(seedState, maxHistory=200,{adoptSeed=false}={}) {
  let state = adoptSeed?seedState:{ ...clone(seedState || createInitialEditorState()), history: createInitialHistoryState() };
  const listeners = new Set();
  return {
    getState: () => state,
    setState(nextState) { state = nextState; listeners.forEach((fn) => fn(state)); },
    applyPatch(patch, command, recordHeader=null,{published=false}={}) {
      if(!published)patch=reconcileRemovedEndpoints(state,patch);
      const history = state.history || createInitialHistoryState();
      const nextState = {
        ...state,
        ...patch,
        model: patch.model ? (published?patch.model:{ ...(state.model || {}), ...patch.model }) : (state.model || {}),
        selection: patch.selection ? { ...(state.selection || {}), ...patch.selection } : (state.selection || {}),
        diagnostics: patch.diagnostics ? { ...(state.diagnostics || {}), ...patch.diagnostics } : (state.diagnostics || {}),
      };
      if (!command?.meta?.skipHistory && !command?.meta?.transient) {
        const delta=makeHistoryDelta(state,nextState);
        const record = recordHeader?{...recordHeader,command,patch:delta}:createHistoryRecord(command, delta, { routeEngineVersion: ROUTE_ENGINE_VERSION, deltaFormat:1 });
        nextState.history = { ...history, undoStack: [...(history.undoStack || []), record].slice(-maxHistory), redoStack: [] };
      } else nextState.history = (patch.model&&patch.model!==state.model)?createInitialHistoryState():history;
      state = nextState;
      listeners.forEach((fn) => fn(state, command, patch));
      return nextState;
    },
    undo(){return replay('undoStack','redoStack','before');},
    redo(){return replay('redoStack','undoStack','after');},
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  function replay(from,to,side){
    const history=state.history,record=history[from].at(-1);if(!record)return false;
    state=applyHistoryDelta(state,record.patch,side);
    state.history={...history,[from]:history[from].slice(0,-1),[to]:[...history[to],record]};
    listeners.forEach(fn=>fn(state,{type:side==='before'?'ROUTE_UNDO':'ROUTE_REDO'}));return true;
  }
}

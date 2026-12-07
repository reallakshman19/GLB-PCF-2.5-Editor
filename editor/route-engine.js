import {OrderedEngineeringMutations} from '../runtime/engineering/ordered-mutations.js';
import {isAuxiliaryCommand,captureAuxiliaryCommand,mergeAuxiliaryCommand} from './auxiliary-engineering-command.js';
import { createInitialEditorState } from '../core/state.js';
import { emit } from '../core/event-bus.js';
import { createHistoryRecord, createInitialHistoryState } from './history.js';
import { makeHistoryDelta, applyHistoryDelta } from './route-history-delta.js';
import {captureNetworkTransaction,mergeNetworkTransaction,prepareNetworkTransaction} from '../core/engineering/network-transaction.js';
import { createCommand, CommandTypes } from './command-types.js';
import { executeEditorCommand } from './command-executor.js';
import { createRouteProjectionCache, createRouteMetricsCache } from './route-projection-cache.js';
import { captureRouteCommand, mergePreparedRoute } from './scoped-route-command.js';
import { RoutePreparationClient } from '../runtime/engineering/route-preparation-client.js';
import { normalizeAxisDelta, normalizePoint } from './coordinate-normalizer.js';
import { registerDefaultRouteHandlers } from './route-engine-handlers.js';
import { clone, routeBendCandidate, routeModelToComponents, routeTeeCandidate, uid } from './route-engine-utils.js';

export const ROUTE_ENGINE_VERSION = '1.0.0-ai2';
export { registerDefaultRouteHandlers, routeModelToComponents };

function createEditorStore(seedState, maxHistory=200) {
  let state = { ...clone(seedState || createInitialEditorState()), history: createInitialHistoryState() };
  const listeners = new Set();
  return {
    getState: () => state,
    setState(nextState) { state = nextState; listeners.forEach((fn) => fn(state)); },
    applyPatch(patch, command) {
      const history = state.history || createInitialHistoryState();
      const nextState = {
        ...state,
        ...patch,
        model: patch.model ? { ...(state.model || {}), ...patch.model } : (state.model || {}),
        selection: patch.selection ? { ...(state.selection || {}), ...patch.selection } : (state.selection || {}),
        diagnostics: patch.diagnostics ? { ...(state.diagnostics || {}), ...patch.diagnostics } : (state.diagnostics || {}),
      };
      if (!command?.meta?.skipHistory && !command?.meta?.transient) {
        const delta=makeHistoryDelta(state,nextState);
        const record = createHistoryRecord(command, delta, { routeEngineVersion: ROUTE_ENGINE_VERSION, deltaFormat:1 });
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

export function createRouteEngine(options = {}) {
  registerDefaultRouteHandlers();
  const store = createEditorStore(options.initialState || createInitialEditorState(),options.maxHistory||200);
  const projection = createRouteProjectionCache(), metrics = createRouteMetricsCache();
  const preparation = new RoutePreparationClient(options.preparation || {});
  let disposed=false,warmTimer=null;const mutations=new OrderedEngineeringMutations();
  const profile=(phase,details)=>{try{options.onProfile?.({phase,...details});}catch{}};
  const listeners = new Set();
  const getState = () => store.getState();
  const getRoutes = () => getState().model?.routes || [];
  const getInlineComponents = () => getState().model?.components || [];
  const getActiveRoute = () => getRoutes().find((route) => route.id === getState().selection?.activeRouteId) || null;
  const notifyTrace = (event, details = {}, ok = true) => {
    const trace = { scope: 'route-engine', event, ok, details, timestamp: Date.now(), version: ROUTE_ENGINE_VERSION };
    emit('debug:trace', trace);
    options.onTrace?.(trace);
    return trace;
  };
  store.subscribe((nextState, command) => {
    nextState.diagnostics = nextState.diagnostics || { traces: [], metrics: {} };
    nextState.diagnostics.metrics = {
      ...(nextState.diagnostics.metrics || {}),
      ...metrics(nextState.model?.routes || []),
    };
    listeners.forEach((fn) => fn(nextState, command));
  });
  const connectedTypes=new Set([CommandTypes.ROUTE_NODE_MOVE,CommandTypes.ROUTE_STRETCH,CommandTypes.ROUTE_SEGMENT_EDIT]);
  function networkEdit(commands){
    const state=getState(),routeId=commands[0]?.payload?.routeId||state.selection?.activeRouteId;
    if(!routeId||!commands.every(c=>connectedTypes.has(c.type)&&(c.payload.routeId||routeId)===routeId))return null;
    const route=state.model.routes.find(r=>r.id===routeId);
    if(!route)return null;
    if(!route.engineering?.some(e=>e.ports)&&!(state.model.connections||[]).some(l=>l.a.routeId===routeId||l.b.routeId===routeId))return null;
    return {type:'nodeEdit',routeId,commands:commands.map(c=>({...c,payload:{...c.payload,routeId}}))};
  }
  function execute(command) {
    const network=networkEdit([command]);
    let applied;
    if(network){const capture=captureNetworkTransaction(getState(),network),result=prepareNetworkTransaction(capture);applied=store.applyPatch(mergeNetworkTransaction(getState(),capture,result),command);}
    else applied = executeEditorCommand(store, command);
    notifyTrace('COMMAND_EXECUTED', { commandType: command.type, routeId: command.payload?.routeId || getState().selection?.activeRouteId || null }, true);
    return applied;
  }
  async function prepareAndPublish(commands,{isCurrent=()=>true}={}){
    const started=performance.now();clearTimeout(warmTimer);warmTimer=null;
    const network=networkEdit(commands);if(network){const result=await prepareAndPublishNetwork(network,{isCurrent});return result?getRoutes().find(r=>r.id===network.routeId):null;}
    const capture=captureRouteCommand(getState(),commands),captured=performance.now();
    const prepared=await preparation.prepare(capture),preparedAt=performance.now();
    if(disposed||!isCurrent())return null;
    const patch=mergePreparedRoute(getState(),capture,prepared),merged=performance.now();
    const command=createCommand('ROUTE_PREPARED_TRANSACTION',{commands:capture.commands},{source:capture.commands[0].meta?.source||'worker'});
    store.applyPatch(patch,command);
    profile('route-transaction',{captureMs:captured-started,preparationMs:preparedAt-captured,mergeMs:merged-preparedAt,publicationMs:performance.now()-merged,totalMs:performance.now()-started});
    notifyTrace('ROUTE_PREPARED_COMMITTED',{routeId:capture.id,commandCount:commands.length},true);
    return prepared.route;
  }
  async function prepareAndPublishAuxiliary(command,{isCurrent=()=>true}={}){
    if(!isAuxiliaryCommand(command.type))return prepareAndPublish([command],{isCurrent});
    const capture=captureAuxiliaryCommand(getState(),command),result=await preparation.prepare(capture.request);
    if(disposed||!isCurrent())return null;
    return store.applyPatch(mergeAuxiliaryCommand(getState(),capture,result),command);
  }
  async function prepareAndPublishNetwork(command,{isCurrent=()=>true}={}){
    const capture=captureNetworkTransaction(getState(),command),prepared=await preparation.prepare(capture);
    if(disposed||!isCurrent())return null;
    const patch=mergeNetworkTransaction(getState(),capture,prepared);
    store.applyPatch(patch,createCommand('NETWORK_TRANSACTION',command,{source:'engineering-network'}));return prepared;
  }
  const executePrepared=(commands,{isCurrent=()=>true}={})=>mutations.run(current=>prepareAndPublish(commands,{isCurrent:current}),isCurrent);
  const executeAsync=(command,{isCurrent=()=>true}={})=>mutations.run(current=>prepareAndPublishAuxiliary(command,{isCurrent:current}),isCurrent);
  const executeNetwork=(command,{isCurrent=()=>true}={})=>mutations.run(current=>prepareAndPublishNetwork(command,{isCurrent:current}),isCurrent);
  const run = (type, payload, meta = {}, ret = () => getActiveRoute()) => { execute(createCommand(type, payload, meta)); return ret(); };
  const startRoute = (point, spec = {}, meta = {}) => {
    const p = normalizePoint(point);
    run(CommandTypes.ROUTE_START, { ...p, spec, routeId: meta.routeId }, meta);
    return getState().selection?.activeRouteId;
  };
  const addSegment = (deltaOrPayload, meta = {}) => run(CommandTypes.ROUTE_SEGMENT_ADD,
    deltaOrPayload?.dx != null || deltaOrPayload?.dy != null || deltaOrPayload?.dz != null ? { ...normalizeAxisDelta(deltaOrPayload), routeId: deltaOrPayload.routeId } : { ...deltaOrPayload }, meta);
  const addToPoint = (routeId, point, meta = {}) => run(CommandTypes.ROUTE_SEGMENT_ADD, { routeId, to: normalizePoint(point) }, meta);
  const vertical = (lengthMm, routeId, sign, meta, source) => {
    const len = Number(lengthMm);
    if (!Number.isFinite(len) || len <= 0) throw new Error(`${source === 'route-engine-rise' ? 'rise' : 'drop'}(lengthMm) requires a positive number`);
    return addSegment({ routeId, dx: 0, dy: 0, dz: sign * len }, { ...meta, source: meta.source || source });
  };
  const moveNode = (routeId, nodeId, absoluteOrDelta, meta = {}) => run(CommandTypes.ROUTE_NODE_MOVE,
    absoluteOrDelta?.x != null || absoluteOrDelta?.y != null || absoluteOrDelta?.z != null ? { routeId, nodeId, absolute: normalizePoint(absoluteOrDelta) } : { routeId, nodeId, ...normalizeAxisDelta(absoluteOrDelta) }, meta);
  const commandWithPoint = (type, routeId, segmentId, point = null, meta = {}) => run(type, { routeId, segmentId, point: point ? normalizePoint(point) : null }, meta);
  const stretchNode = (routeId, nodeId, delta, meta = {}) => run(CommandTypes.ROUTE_STRETCH, { routeId, nodeId, ...normalizeAxisDelta(delta) }, meta);
  const rotateNodes = (routeId, pivot, angle, axis = 'Z', nodeIds = null, meta = {}) => run(CommandTypes.ROUTE_ROTATE, { routeId, pivot: normalizePoint(pivot), angle, axis, nodeIds }, meta);
  const insertComponent = (payload = {}, meta = {}) => run(CommandTypes.INSERT_COMPONENT, payload, meta, () => getState().model?.components || []);
  const autoBend = (payload = {}, meta = {}) => run(CommandTypes.AUTO_BEND, payload, meta, () => getState().model?.components || []);
  const autoTee = (payload = {}, meta = {}) => run(CommandTypes.AUTO_TEE, payload, meta, () => getState().model?.components || []);
  const createPolyline = (points, spec = {}, meta = {}) => {
    if (!points || points.length < 2) throw new Error('Polyline requires at least two points');
    const routeId = meta.routeId || uid('route');
    run(CommandTypes.ROUTE_POLYLINE_CREATE, { routeId, points: points.map((p) => normalizePoint(p)), spec }, meta);
    return routeId;
  };
  const createGuide = (points, guideType = 'LINE', meta = {}) => {
    const id = meta.id || uid('guide');
    run(CommandTypes.GUIDE_CREATE, { id, points: points.map((p) => normalizePoint(p)), guideType }, meta, () => id);
    return id;
  };
  const moveGuide = (id, delta, meta = {}) => run(CommandTypes.GUIDE_MOVE, { id, ...normalizeAxisDelta(delta) }, meta, () => id);
  const deleteGuide = (id, meta = {}) => run(CommandTypes.GUIDE_DELETE, { id }, meta, () => undefined);
  const getAutoBendCandidate = (routeId = null, nodeId = null) => {
    const routes = getRoutes();
    const route = routes.find((item) => item.id === (routeId || getState().selection?.activeRouteId)) || routes[0] || null;
    return route ? routeBendCandidate(route, nodeId) : null;
  };
  const getAutoTeeCandidate = (routeId = null, nodeId = null) => {
    const routes = getRoutes();
    const route = routes.find((item) => item.id === (routeId || getState().selection?.activeRouteId)) || routes[0] || null;
    return route ? routeTeeCandidate(routes, route, nodeId) : null;
  };
  return {
    version: ROUTE_ENGINE_VERSION,
    store,
    execute,
    executePrepared,executeNetwork,executeAsync,
    warmActiveRoute:()=>preparation.warm(getActiveRoute()),
    scheduleWarmActiveRoute(){clearTimeout(warmTimer);const route=getActiveRoute();if(disposed||mutations.pending||!route||route.nodes.length+route.segments.length+(route.engineering?.length||0)>10000)return;warmTimer=setTimeout(()=>{warmTimer=null;if(!disposed&&getActiveRoute()===route)preparation.warm(route).catch(()=>{});},300);},
    setReference(reference){const state=getState();if(state.model.reference===reference)return;const model={...state.model};if(reference)model.reference=reference;else delete model.reference;store.setState({...state,model});},
    replaceProject(project){mutations.invalidate();store.setState({...createInitialEditorState(),model:clone(project.model),selection:clone(project.selection||{ids:[]}),history:project.history?clone(project.history):createInitialHistoryState()});},
    undo:()=>store.undo(),redo:()=>store.redo(),
    dispose(){disposed=true;mutations.dispose();clearTimeout(warmTimer);preparation.dispose();listeners.clear();},
    createGuide,
    moveGuide,
    deleteGuide,
    createPolyline,
    startRoute,
    addSegment,
    addToPoint,
    rise: (lengthMm, routeId = null, meta = {}) => vertical(lengthMm, routeId, 1, meta, 'route-engine-rise'),
    drop: (lengthMm, routeId = null, meta = {}) => vertical(lengthMm, routeId, -1, meta, 'route-engine-drop'),
    moveNode,
    splitSegment: (routeId, segmentId, point = null, meta = {}) => commandWithPoint(CommandTypes.ROUTE_SPLIT_SEGMENT, routeId, segmentId, point, meta),
    stretchNode,
    rotateNodes,
    breakSegment: (routeId, segmentId, point = null, meta = {}) => commandWithPoint(CommandTypes.ROUTE_BREAK, routeId, segmentId, point, meta),
    insertComponent,
    getAutoBendCandidate,
    autoBend,
    getAutoTeeCandidate,
    autoTee,
    getState,
    getRoutes,
    getInlineComponents,
    getDerivedComponents: () => projection.get(getRoutes(), getInlineComponents(), getState().model?.guides),
    getMetrics: () => metrics(getRoutes()).routes,
    getActiveRoute,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

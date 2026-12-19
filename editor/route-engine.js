import {needsSourceNetworkPreparation,historyChangesSource} from './source-aware-network.js';
import {normalizeHostedInsertion} from './hosted-insertion-command.js';
import {coldScopedRoute} from './cold-scoped-route.js';
import {recordsByIds} from './fixed-collection-change.js';
import {advisoryOnly} from '../core/engineering/advisory-support-association.js';
import {routeRecords,componentRecords} from '../core/engineering/network-record-index.js';
import {applyRouteDefaults} from '../core/engineering/project-defaults.js';
import {useBinaryProjectReference} from '../core/engineering/project-format.js';
import {createEditorStore,ROUTE_ENGINE_VERSION} from './editor-state-store.js';
import {networkEditForCommands} from './engineering-network-dispatch.js';
import {LiveEngineeringAuthorityClient,sameAuthorityModel} from '../runtime/engineering/live-authority-client.js';
import {applyPublishedModelDelta} from './published-model-delta.js';
import {OrderedEngineeringMutations} from '../runtime/engineering/ordered-mutations.js';
import {isAuxiliaryCommand,captureAuxiliaryCommand,mergeAuxiliaryCommand,prepareAuxiliaryCommand} from './auxiliary-engineering-command.js';
import { createInitialEditorState } from '../core/state.js';
import { emit } from '../core/event-bus.js';
import {createInitialHistoryState} from './history.js';

import {captureNetworkTransaction,mergeNetworkTransaction,prepareNetworkTransaction} from '../core/engineering/network-transaction.js';
import { createCommand, CommandTypes } from './command-types.js';
import { executeEditorCommand } from './command-executor.js';
import { createRouteProjectionCache, createRouteMetricsCache } from './route-projection-cache.js';
import { captureRouteCommand, mergePreparedRoute, prepareRouteCommand } from './scoped-route-command.js';
import { RoutePreparationClient } from '../runtime/engineering/route-preparation-client.js';
import { normalizeAxisDelta, normalizePoint } from './coordinate-normalizer.js';
import {routeInputPoint} from './route-elevation.js';
import { registerDefaultRouteHandlers } from './route-engine-handlers.js';
import { clone, routeBendCandidate, routeModelToComponents, routeAttachmentToComponent, routeTeeCandidate, uid } from './route-engine-utils.js';

export {ROUTE_ENGINE_VERSION};
export { registerDefaultRouteHandlers, routeModelToComponents };


export function createRouteEngine(options = {}) {
  registerDefaultRouteHandlers();
  const store = createEditorStore(options.initialState || createInitialEditorState(),options.maxHistory||200);
  const projection = createRouteProjectionCache(), metrics = createRouteMetricsCache();
  const preparation = new RoutePreparationClient(options.preparation || {});
  const authority=options.liveAuthority?new LiveEngineeringAuthorityClient({...options.liveAuthority,maxHistory:options.maxHistory||200,scheduler:options.liveAuthority.scheduler||options.preparation?.scheduler}):null;
  let disposed=false,warmTimer=null,lastPublicationTiming={};const mutations=new OrderedEngineeringMutations();
  let lastProfile=null;const profile=(phase,details)=>{lastProfile={phase,...details};try{options.onProfile?.(lastProfile);}catch{}};
  const listeners = new Set();
  const getState = () => store.getState();
  const getRoutes = () => getState().model?.routes || [];
  const getInlineComponents = () => getState().model?.components || [];
  const getActiveRoute = () => routeRecords(getRoutes()).get(getState().selection?.activeRouteId)||null;
  const notifyTrace = (event, details = {}, ok = true) => {
    const trace = { scope: 'route-engine', event, ok, details, timestamp: Date.now(), version: ROUTE_ENGINE_VERSION };
    emit('debug:trace', trace);
    options.onTrace?.(trace);
    return trace;
  };
  let modelRevision=0,lastRevisionModel=getState().model;
  store.subscribe((nextState, command) => {
    if(nextState.model!==lastRevisionModel){lastRevisionModel=nextState.model;modelRevision++;}
    const start=performance.now();nextState.diagnostics = nextState.diagnostics || { traces: [], metrics: {} };
    nextState.diagnostics.metrics = {
      ...(nextState.diagnostics.metrics || {}),
      ...metrics(nextState.model?.routes || []),
    };
    const measured=performance.now();listeners.forEach((fn) => fn(nextState, command));
    lastPublicationTiming={metricsMs:measured-start,subscriberMs:performance.now()-measured};
  });
  const networkEdit=commands=>networkEditForCommands(getState(),commands);
  const requireWritableFitting=command=>{
    if(command.payload?.layoutPreviewOnly===true||command.payload?.usage==='LAYOUT_ONLY')throw Error('Layout references cannot be committed to the model');
  };
  function execute(command) {
    requireWritableFitting(command);
    command=applyRouteDefaults(normalizeHostedInsertion(command),getState().model.projectDefaults);
    authority?.beforeCompatibilityMutation();const network=networkEdit([command]);
    let applied;
    if(network){const capture=captureNetworkTransaction(getState(),network),result=prepareNetworkTransaction(capture);applied=store.applyPatch(mergeNetworkTransaction(getState(),capture,result),command);}
    else if([CommandTypes.ROUTE_REPLACE_SPAN,CommandTypes.ROUTE_BREAK,CommandTypes.ROUTE_SPLIT_SEGMENT,CommandTypes.ROUTE_NODE_MOVE,CommandTypes.ROUTE_STRETCH,CommandTypes.ROUTE_SEGMENT_EDIT,CommandTypes.ROUTE_SEGMENT_ADD,CommandTypes.INSERT_PIPE_ATTACHMENT,CommandTypes.REPLACE_PIPE_FITTING,CommandTypes.DELETE_PIPE_ATTACHMENT,CommandTypes.EXTEND_TEE_BRANCH].includes(command.type)&& (componentRecords(getState().model.components).scoped.get(command.payload?.routeId||getState().selection?.activeRouteId)||[]).some(advisoryOnly)){
      const capture=captureRouteCommand(getState(),[command]);applied=mergePreparedRoute(getState(),capture,prepareRouteCommand(capture));store.applyPatch(applied,command);
    }else applied = executeEditorCommand(store, command);
    notifyTrace('COMMAND_EXECUTED', { commandType: command.type, routeId: command.payload?.routeId || getState().selection?.activeRouteId || null }, true);
    return applied;
  }
  async function prepareAndPublish(commands,{isCurrent=()=>true,directLocal=false,scopedProfile=null,validate=()=>{}}={}){
    const started=performance.now();clearTimeout(warmTimer);warmTimer=null;
    const network=networkEdit(commands);if(network){const result=await prepareAndPublishNetwork(network,{isCurrent,directLocal});return result?getRoutes().find(r=>r.id===network.routeId):null;}
    const capture=captureRouteCommand(getState(),commands),captured=performance.now();
    const prepared=directLocal?prepareRouteCommand(capture):await preparation.prepare(capture),preparedAt=performance.now();
    if(disposed||!isCurrent())return null;
    validate();const patch=mergePreparedRoute(getState(),capture,prepared),merged=performance.now();
    const command=createCommand('ROUTE_PREPARED_TRANSACTION',{commands:capture.commands},{source:capture.commands[0].meta?.source||'worker'});
    store.applyPatch(patch,command);
    profile('route-transaction',{captureMs:captured-started,preparationMs:preparedAt-captured,mergeMs:merged-preparedAt,publicationMs:performance.now()-merged,totalMs:performance.now()-started,authority:directLocal?'local-fallback':scopedProfile?'cold-scoped-preparation':'preparation',...scopedProfile,...lastPublicationTiming});
    notifyTrace('ROUTE_PREPARED_COMMITTED',{routeId:capture.id,commandCount:commands.length},true);
    return prepared.route;
  }
  async function prepareAndPublishAuxiliary(command,{isCurrent=()=>true,directLocal=false}={}){
    if(!isAuxiliaryCommand(command.type))return prepareAndPublish([command],{isCurrent,directLocal});
    const capture=captureAuxiliaryCommand(getState(),command),result=directLocal?prepareAuxiliaryCommand(capture.request):await preparation.prepare(capture.request);
    if(disposed||!isCurrent())return null;
    return store.applyPatch(mergeAuxiliaryCommand(getState(),capture,result),command);
  }
  function executeNetworkSync(command){
    requireWritableFitting(command);authority?.beforeCompatibilityMutation();const state=getState(),capture=captureNetworkTransaction(state,command),result=prepareNetworkTransaction(capture);
    store.applyPatch(mergeNetworkTransaction(state,capture,result),createCommand('NETWORK_TRANSACTION',command,{source:'engineering-network'}));return result;
  }
  async function prepareAndPublishNetwork(command,{isCurrent=()=>true,directLocal=false}={}){
    const capture=captureNetworkTransaction(getState(),command),prepared=directLocal?prepareNetworkTransaction(capture):await preparation.prepare(capture);
    if(disposed||!isCurrent())return null;
    const patch=mergeNetworkTransaction(getState(),capture,prepared);
    store.applyPatch(patch,createCommand('NETWORK_TRANSACTION',command,{source:'engineering-network',...(!patch.model?{skipHistory:true}:{})}));return prepared;
  }
  async function authoritative(operation,current,fallback){
    if(!authority)return fallback();
    clearTimeout(warmTimer);warmTimer=null;let before=getState();const start=performance.now();
    const scoped=coldScopedRoute(before,authority,operation,options.liveAuthority?.settings?.get(),networkEdit);
    if(scoped){
      // Cancel only uncommitted background initialization; the current UI
      // snapshot remains the sole durable owner. Preparation returns a delta.
      if(authority.pending)authority.relinquish('Background full-model seed superseded by scoped edit');
      return prepareAndPublish(operation.commands,{isCurrent:current,scopedProfile:scoped,validate:()=>{if(!sameAuthorityModel(before.model,getState().model))throw Error('Engineering model changed during scoped preparation; repeat the requested edit');}});
    }
    // Reuse both queued and running hydration for the same immutable model.
    // Selection changes during the wait are synchronized from the latest state.
    if(authority.pending&&!authority.pending.operation){
      if(authority.warmMatches(before))await authority.warm(before,{foreground:true});
      else authority.relinquish();
      if(!current())return null;
      if(!sameAuthorityModel(getState().model,before.model))throw Error('Pipe changed during preparation; repeat the requested edit');
      before=getState();
    }
    if(!authority.retryAvailable()){notifyTrace('ENGINEERING_AUTHORITY_LOCAL_FALLBACK',{message:authority.lastTransportError,retryDeferred:true},false);return fallback(true);}
    let receipt;
    try{receipt=await authority.request(before,operation);}
    catch(e){
      if(!current())return null;
      if(!e.authorityTransport||getState().model!==before.model)throw e;
      // Worker is terminated. Its unobserved state cannot affect the project.
      notifyTrace('ENGINEERING_AUTHORITY_LOCAL_FALLBACK',{message:e.message},false);return fallback(true);
    }
    if(disposed||!current()){authority.relinquish();return null;}
    if(getState().model!==before.model){authority.relinquish();throw Error('Pipe changed during preparation; repeat the requested edit');}
    try{
      if(receipt.action){
        const stack=receipt.action==='undo'?before.history.undoStack:before.history.redoStack;
        if(receipt.recordId!==(stack.at(-1)?.id||null))throw Error('Authority history record identity mismatch');
        const ok=store[receipt.action]();if(ok!==receipt.ok)throw Error('Authority history replica mismatch');
        authority.acknowledge(getState());return ok;
      }
      const t=performance.now(),patch=applyPublishedModelDelta(before,receipt.delta);
      // A warning-only worker response is not a model or selection replacement.
      store.applyPatch(receipt.diagnosticsOnly?{diagnostics:patch.diagnostics}:patch,receipt.command,receipt.header,{published:true});authority.acknowledge(getState());
      profile('route-transaction',{captureMs:0,preparationMs:t-start,mergeMs:0,publicationMs:performance.now()-t,totalMs:performance.now()-start,authority:'worker',...receipt.timing,...lastPublicationTiming});
      if(receipt.result.kind==='route')return routeRecords(getRoutes()).get(receipt.result.routeId);
      if(receipt.result.kind==='network')return {kind:'network',warnings:receipt.result.warnings,routes:recordsByIds(getRoutes(),receipt.result.routeIds),components:recordsByIds(getInlineComponents(),receipt.result.componentIds),connections:getState().model.connections,specifications:getState().model.specifications};
      return getState();
    }catch(e){authority.relinquish();throw e;}
  }
  const executePrepared=(commands,{isCurrent=()=>true}={})=>mutations.run(current=>{
    for(const command of commands)requireWritableFitting(command);const normalized=commands.map(normalizeHostedInsertion);return authoritative({kind:'route',commands:normalized},current,directLocal=>prepareAndPublish(normalized,{isCurrent:current,directLocal}));
  },isCurrent);
  const executeAsync=(command,{isCurrent=()=>true}={})=>mutations.run(current=>{
    requireWritableFitting(command);const normalized=normalizeHostedInsertion(command);return authoritative(isAuxiliaryCommand(normalized.type)?{kind:'auxiliary',command:normalized}:{kind:'route',commands:[normalized]},current,directLocal=>prepareAndPublishAuxiliary(normalized,{isCurrent:current,directLocal}));
  },isCurrent);
  const executeNetwork=(command,{isCurrent=()=>true}={})=>mutations.run(current=>{
    requireWritableFitting(command);if(needsSourceNetworkPreparation(command)){
      // Preview and apply both use full source custody; abandon only the idle
      // stripped replica, not the authoritative UI store or its history.
      clearTimeout(warmTimer);warmTimer=null;authority?.relinquish();
      return prepareAndPublishNetwork(command,{isCurrent:current});
    }
    return authoritative({kind:'network',command},current,directLocal=>prepareAndPublishNetwork(command,{isCurrent:current,directLocal}));
  },isCurrent);
  const historyAsync=action=>mutations.run(current=>{if(historyChangesSource(getState(),action)){clearTimeout(warmTimer);warmTimer=null;authority?.relinquish();return store[action]();}return authoritative({kind:action},current,()=>store[action]());});
  // Source bytes remain owned by the UI/I/O layer. Order descriptor changes
  // behind durable edits instead of revoking a pending worker receipt.
  function setReference(reference){const state=getState();if(state.model.reference===reference)return;if(authority?.pending?.operation)authority.beforeCompatibilityMutation();const model={...state.model};if(reference)model.reference=reference;else delete model.reference;store.setState({...state,model});return getState();}
  const run = (type, payload, meta = {}, ret = () => getActiveRoute()) => { execute(createCommand(type, payload, meta)); return ret(); };
  const startRoute = (point, spec = {}, meta = {}) => {
    const p = routeInputPoint(point);
    run(CommandTypes.ROUTE_START, { ...p, spec, routeId: meta.routeId }, meta);
    return getState().selection?.activeRouteId;
  };
  const addSegment = (deltaOrPayload, meta = {}) => run(CommandTypes.ROUTE_SEGMENT_ADD,
    deltaOrPayload?.dx != null || deltaOrPayload?.dy != null || deltaOrPayload?.dz != null ? { ...normalizeAxisDelta(deltaOrPayload), routeId: deltaOrPayload.routeId } : { ...deltaOrPayload }, meta);
  const addToPoint = (routeId, point, meta = {}) => run(CommandTypes.ROUTE_SEGMENT_ADD, { routeId, to: routeInputPoint(point) }, meta);
  const vertical = (lengthMm, routeId, sign, meta, source) => {
    const len = Number(lengthMm);
    if (!Number.isFinite(len) || len <= 0) throw new Error(`${source === 'route-engine-rise' ? 'rise' : 'drop'}(lengthMm) requires a positive number`);
    return addSegment({ routeId, dx: 0, dy: 0, dz: sign * len }, { ...meta, source: meta.source || source });
  };
  const moveNode = (routeId, nodeId, absoluteOrDelta, meta = {}) => run(CommandTypes.ROUTE_NODE_MOVE,
    absoluteOrDelta?.x != null || absoluteOrDelta?.y != null || absoluteOrDelta?.z != null ? { routeId, nodeId, absolute: routeInputPoint(absoluteOrDelta) } : { routeId, nodeId, ...normalizeAxisDelta(absoluteOrDelta) }, meta);
  const commandWithPoint = (type, routeId, segmentId, point = null, meta = {}) => run(type, { routeId, segmentId, point: point ?? null }, meta);
  const stretchNode = (routeId, nodeId, delta, meta = {}) => run(CommandTypes.ROUTE_STRETCH, { routeId, nodeId, ...normalizeAxisDelta(delta) }, meta);
  const rotateNodes = (routeId, pivot, angle, axis = 'Z', nodeIds = null, meta = {}) => run(CommandTypes.ROUTE_ROTATE, { routeId, pivot: normalizePoint(pivot), angle, axis, nodeIds }, meta);
  const insertComponent = (payload = {}, meta = {}) => {
    const command=normalizeHostedInsertion(createCommand(CommandTypes.INSERT_COMPONENT,payload,meta));execute(command);
    if(command.type===CommandTypes.INSERT_PIPE_ATTACHMENT){const model=getState().model;return projection.get(model.routes||[],model.components||[],model.guides).filter(c=>c.id===command.payload.id);}
    return getInlineComponents();
  };
  const autoBend = (payload = {}, meta = {}) => run(CommandTypes.AUTO_BEND, payload, meta, () => getState().model?.components || []);
  const autoTee = (payload = {}, meta = {}) => run(CommandTypes.AUTO_TEE, payload, meta, () => getState().model?.components || []);
  const createPolyline = (points, spec = {}, meta = {}) => {
    if (!points || points.length < 2) throw new Error('Polyline requires at least two points');
    const routeId = meta.routeId || uid('route');
    run(CommandTypes.ROUTE_POLYLINE_CREATE, { routeId, points: points.map(p=>routeInputPoint(p)), spec }, meta);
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
    getModelRevision:()=>modelRevision,
    execute,
    executePrepared,executeNetwork,executeNetworkSync,executeAsync,
    async previewNetwork(command){
      const state=getState(),revision=modelRevision,capture=captureNetworkTransaction(state,command),prepared=await preparation.prepare(capture);
      if(getState().model!==state.model||modelRevision!==revision)throw Error('Model changed; preview current geometry again');
      return prepared;
    },
    async previewSpanReplacement(command){
      if(command.type!==CommandTypes.ROUTE_REPLACE_SPAN)throw Error('Preview requires a span replacement');
      const state=getState(),capture=captureRouteCommand(state,[command]),prepared=await preparation.prepare(capture);
      if(getState().model!==state.model)throw Error('Model changed; preview current span again');
      return {routes:[prepared.route],components:prepared.components||[],warnings:prepared.warnings||[]};
    },
    async previewFitting(command){
      if(![CommandTypes.INSERT_PIPE_ATTACHMENT,CommandTypes.REPLACE_PIPE_FITTING].includes(command.type))throw Error('Preview requires a fitting operation');
      const state=getState(),normalized=normalizeHostedInsertion(command),network=networkEditForCommands(state,[normalized]),capture=network?captureNetworkTransaction(state,network):captureRouteCommand(state,[normalized]),prepared=await preparation.prepare(capture),preparedRoute=network?(prepared.routes.find(r=>r.id===network.routeId)||capture.originals.find(r=>r.id===network.routeId)):prepared.route;
      if(getState().model!==state.model)throw Error('Model changed; preview refreshed from current geometry');
      const record=preparedRoute.engineering?.find(e=>e.id===command.payload.id);if(!record)throw Error('Prepared fitting missing');
      const component=routeAttachmentToComponent(preparedRoute,record),warnings=[...new Set([...(prepared.warnings||[]),...(component.metadata?.warnings||[])])];
      return {geometry:component.geometry,portCount:Object.keys(record.ports||{}).length,warnings,placement:record.placement||null,geometryStatus:record.geometryStatus||null,recordId:record.payload.catalogueRecordId||null,type:record.type,preparedRoutes:network?prepared.routes:[prepared.route],beforeRoutes:network?capture.originals:[capture.original].filter(Boolean)};
    },
    getAuthorityWarmProfile:()=>authority?.lastWarmTiming??null,
    warmActiveRoute:({foreground=true}={})=>authority?authority.warm(getState(),{foreground}):preparation.warm(getActiveRoute()),
    scheduleWarmActiveRoute(){clearTimeout(warmTimer);const route=getActiveRoute(),policy=options.liveAuthority?.settings?.get()||options.preparation?.settings?.get();if(disposed||mutations.pending||!route||route.nodes.length+route.segments.length+(route.engineering?.length||0)>(policy?.warmRouteRecords??10000))return;warmTimer=setTimeout(()=>{warmTimer=null;if(!disposed&&getActiveRoute()===route&&!mutations.pending){const count=getRoutes().reduce((n,r)=>n+r.nodes.length+r.segments.length+(r.engineering?.length||0),0);if(authority){if(count<=(policy?.warmModelRecords??250000))authority.warm(getState()).catch(()=>{});}else preparation.warm(route).catch(()=>{});}},policy?.warmIdleDelayMs??300);},
    setReference,
    setReferenceAsync:(reference,{isCurrent=()=>true}={})=>mutations.run(()=>setReference(reference),isCurrent),
    replaceProject(project,{takeUxmlSourceOwnership=false,takeFreshUxmlModelOwnership=false}={}){mutations.invalidate();clearTimeout(warmTimer);warmTimer=null;authority?.resetProject();const {reference,uxmlSource,...source}=useBinaryProjectReference(project).model,model=takeFreshUxmlModelOwnership&&uxmlSource?source:clone(source);if(reference)model.reference=reference;if(uxmlSource!==undefined)model.uxmlSource=takeUxmlSourceOwnership||takeFreshUxmlModelOwnership?uxmlSource:clone(uxmlSource);store.setState({...createInitialEditorState(),model,selection:clone(project.selection||{ids:[]}),history:project.history?clone(project.history):createInitialHistoryState()});},
    undo:()=>{authority?.beforeCompatibilityMutation();return store.undo();},redo:()=>{authority?.beforeCompatibilityMutation();return store.redo();},undoAsync:()=>historyAsync('undo'),redoAsync:()=>historyAsync('redo'),
    dispose(){disposed=true;mutations.dispose();clearTimeout(warmTimer);authority?.dispose();preparation.dispose();listeners.clear();},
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
    getProjectDefaults:()=>getState().model.projectDefaults||{},
    getState,
    getLastProfile:()=>lastProfile,
    getRoutes,
    getInlineComponents,
    getDerivedComponents: (model=getState().model) => projection.get(model?.routes||[],model?.components||[],model?.guides),
    getMetrics: () => metrics(getRoutes()).routes,
    getActiveRoute,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

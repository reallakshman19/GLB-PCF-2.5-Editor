import {attachThreeEditWorkspace} from '../ui/cad/three-edit-workspace.js';
import {openViewportEndpointEditor} from '../ui/viewport-endpoint-editor.js';
import {EngineeringGeometryClient} from '../../runtime/engineering/geometry-client.js';
import {configureFittingResolution} from '../vendor/buildDraftingScene.js';
import {createRuntimeSettings} from '../../core/engineering/runtime-settings.js';
import {createViewerEngineeringCommands} from './viewer-engineering-commands.js';
import {captureSolidContactSnapshot,captureSolidPairCandidates} from '../renderer/engineering-solid-snapshot.js';
import {captureGlbReference} from '../../core/engineering/glb-reference.js';
import {restoreEngineeringGLB} from '../glb/restoreEngineeringGLB.js';
import { SceneRenderer } from '../renderer/scene-renderer.js';
import {reconcileEngineeringSelection} from '../renderer/engineering-selection-reconcile.js';
import { attachEngineeringWorkspace } from '../ui/engineering-workspace.js';
import { renderPanel, clearPanel } from '../ui/component-panel.js';
import { appendEngineeringPropertyEditor } from '../ui/engineering-property-editor.js';
import {catalogueModelActions} from './catalogue-model-actions.js';
import { appendEngineeringAttachmentEditor } from '../ui/engineering-attachment-editor.js';
import { exportToDXF, exportCegToDXF } from '../glb/exportToDXF.js';
import { uxmlToCegWithCatalogue, looksLikeUxml, exportModelToUXML, pcfToUxmlCeg } from '../../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../../formats/uxml/editable-uxml-import.js';
import { getActiveDomain } from '../../core/domain-registry.js';
import { emit } from '../../core/event-bus.js';
import { appLogger } from '../debug/logger.js';
import { createRouteEngine } from '../../editor/route-engine.js';
import { RouteSpatialClient } from '../../runtime/engineering/spatial-client.js';
import { createCommand,CommandTypes } from '../../editor/command-types.js';
import { createHudOrchestrator } from '../../hud/hud-orchestrator.js';
import { createHudCadBridge } from '../../hud/hud-cad-bridge.js';
import { createMasterDbStore } from '../../data/masterdb-store.js';
import {createDesignerCatalogue} from '../ui/designer-catalogue.js';
import {renderDesignerProperties,propertyDetails} from '../ui/designer-properties.js';
import {installDesignerInteractions} from '../ui/designer-interaction.js';
import { createCatalogueLibrary, createDesignerCatalogueResolver } from '../../data/catalogue/library.js';
import { createMasterDbPopup } from '../../data/masterdb-popup.js';
import { initMacroTerminal } from '../../macro/macro-terminal.js';
import { initViewerUiBindings } from '../ui/viewer-ui-bindings.js';
import { createViewerUiStore, VIEWER_UI_ACTIONS, VIEWER_UI_MODES } from '../ui/viewer-ui-state.js';
import { VIEWER_UI_IDS, byId } from '../ui/viewer-ui-contract.js';
import { summarizeRouteRenderDiff } from '../renderer/route-render-reconciler.js';
import { RouteGroupReconciler } from '../renderer/route-group-reconciler.js';
import { createSceneSnapshotCache, createSceneLoadMetadata } from '../renderer/scene-component-snapshot.js';
import { EngineeringWorkScheduler } from '../../runtime/engineering/work-scheduler.js';
import { createViewerCadCoordinator } from './viewer-cad-coordinator.js';
import { autoBendRouteOp, autoTeeRouteOp, deleteSelectedRouteComponentOp } from './viewer-route-ops.js';

let _sceneRenderer = null, _disposeThreeEdit = null;
let _cad = createViewerCadCoordinator();
let _components = [];
let _selectedComponentId = null, _selectedComponent = null;
let _lastLoadMeta = null;
let _resizeObserver = null;
let _routeSpatial = null, _engineeringScheduler = null, _engineeringWorkspace = null;
let _disposeFittingPolicy=null,_engineeringGeometry=null;
let _viewerUiStore = null, _viewerUiBindings = null, _routeEngine = null, _hudApi = null, _cadHudBridge = null;
let _designerCatalogue=null,_disposeDesignerInteractions=null,_masterDbStore = null, _masterDbResolver = null, _masterDbPopup = null, _macroTerminalApi = null;
let _cegGraph = null, _routeRenderSnapshot = new RouteGroupReconciler(), _autoFitEnabled = false;

function _exposeSceneRenderer(renderer) { if (typeof window !== 'undefined') window._sceneRenderer = renderer; }
function getDomain() { return getActiveDomain(); }
function getComponents() { return _components; }
function getSelectedComponent() { return _selectedComponent; }
function getLastLoadMeta() { return _lastLoadMeta; }
function getRouteEngine() { return _routeEngine; }
const sceneSnapshots=createSceneSnapshotCache();
function captureSceneComponents(){return sceneSnapshots.capture(_components,_routeEngine?.getState().model,_routeEngine?.getDerivedComponents);}
function getSceneComponents(){return captureSceneComponents().read();}
function getEditorState() { return _routeEngine?.getState?.() || null; }
function setViewerStatus(text, tone = 'idle') {
  const viewerStatus = byId(VIEWER_UI_IDS.statusInline);
  const statusDot = byId(VIEWER_UI_IDS.statusDot);
  const statusText = byId(VIEWER_UI_IDS.statusText);
  const msg = text || 'Ready';
  if (viewerStatus) viewerStatus.textContent = msg;
  if (statusText) statusText.textContent = msg;
  if (statusDot) {
    statusDot.classList.remove('idle', 'active', 'ok', 'error');
    statusDot.classList.add('hifi-status-dot', tone || 'idle');
  }
}
function setComponents(next) { _components = Array.isArray(next) ? next : []; return _components; }
function appendComponent(comp) { if (comp) _components = [..._components, comp]; return _components; }
function appendComponents(comps) { const add = Array.isArray(comps) ? comps.filter(Boolean) : []; if (add.length) _components = [..._components, ...add]; return _components; }
function getMasterDbSummary() {
  const state = _masterDbStore?.getState?.() || null;
  return state ? { rowCount: (state.rows || []).length, open: Boolean(state.open), dirty: Boolean(state.dirty), lastResolution: state.lastResolution || null } : null;
}
function buildLoadMeta(reason='refresh-scene',meta={}){
  return createSceneLoadMetadata(reason,meta,meta.snapshot||captureSceneComponents(),{domain:getDomain(),selectedId:_selectedComponentId,routeMetrics:_routeEngine?.getMetrics?.(),editorState:_routeEngine?.getState?.()||null,hudState:_hudApi?.getState?.()||null,masterDb:getMasterDbSummary()});
}
function refreshScene(reason = 'refresh-scene', meta = {}) {
  const domain = getDomain();
  if (!_sceneRenderer || !domain) return;
  _sceneRenderer.loadComponents(getSceneComponents(), domain, _autoFitEnabled);
  _routeRenderSnapshot.reset(_routeEngine?.getState().model);
  _lastLoadMeta = buildLoadMeta(reason, meta);
  emit('model-loaded', _lastLoadMeta);
}
function setViewerMode(mode) {
  if (!_viewerUiStore) return;
  if (mode !== VIEWER_UI_MODES.draft2d && mode !== VIEWER_UI_MODES.stick && mode !== VIEWER_UI_MODES.mode3d) throw new Error(`Unsupported viewer mode: ${mode}`);
  _viewerUiStore.dispatch({ type: VIEWER_UI_ACTIONS.setActiveMode, mode });
  _sceneRenderer?.applyVisualProfile?.(mode);
  if (_sceneRenderer?._activeViewPreset) {
    _viewerUiBindings?.setActiveViewPreset?.(_sceneRenderer._activeViewPreset);
    _cad.viewCube?.setActivePreset?.(_sceneRenderer._activeViewPreset);
  }
}
function openComponentPanel(component, mesh = null) {
  const sidePanel = byId(VIEWER_UI_IDS.inspector);
  if (!sidePanel) return;
  if (_cad.syncPanel(component, mesh, sidePanel)) return;
  if (!component) { clearPanel(sidePanel); return; }
  const domain = getDomain();
  const opened=new Set([...sidePanel.querySelectorAll('details[open]>summary')].map(n=>n.textContent));
  const engine=_routeEngine,id=component.id;
  const editOptions={querySpatial:(point,opts)=>_routeSpatial?.query(point,opts),
    isCurrent:()=>_routeEngine===engine&&_selectedComponent?.id===id&&!_cad.hasDocument(),
    onChange:()=>{if(_selectedComponent?.id===id)openComponentPanel(_selectedComponent);}
  };
  renderDesignerProperties(sidePanel,component,engine,{...editOptions,onCatalogue:(type,mode)=>_designerCatalogue?.open(type,mode),prepareCatalogue:c=>_masterDbResolver?.prepare(c),resolveComponent:q=>_masterDbResolver?.resolveComponent(q),onStatus:s=>setViewerStatus(s,'active'),onSelectScene:row=>{const c=getSceneComponents().find(c=>row.routeId?c.attributes?.ROUTE_ID===row.routeId&&(c.attributes?.SEGMENT_ID===row.componentId||c.attributes?.ENGINEERING_ATTACHMENT_ID===row.componentId):c.id===row.componentId);if(!c)return false;selectComponent(c,null,'linked-model-view');return true;},onViewPreset:p=>{_sceneRenderer?.setView?.(p);_viewerUiBindings?.setActiveViewPreset?.(p);_cad.viewCube?.setActivePreset?.(p);}});
  const geometry=propertyDetails('Geometry and source data'),advanced=propertyDetails('Advanced engineering properties'),network=propertyDetails('Connections and component operations');
  const info=document.createElement('div');renderPanel(domain?.getInfoPanelSections?.(component)||[],info);geometry.append(info);appendEngineeringPropertyEditor(advanced,component,engine,{...editOptions,catalogueResolver:_masterDbResolver});appendEngineeringAttachmentEditor(network,component,engine,editOptions);
  for(const d of [geometry,advanced,network])if(d.children.length>1){d.open=opened.has(d.querySelector('summary').textContent);sidePanel.append(d);}
  for(const d of sidePanel.querySelectorAll('details'))if(opened.has(d.querySelector('summary')?.textContent))d.open=true;
}
function selectComponent(component, mesh = null, reason = 'select-component') {
  _selectedComponent = component || null;
  _selectedComponentId = component?.sourceEntityId || component?.compId || component?.id || null;
  _viewerUiStore?.dispatch({ type: VIEWER_UI_ACTIONS.setSelectedComponentId, componentId: _selectedComponentId });
  if(!_cad.hasDocument()&&getDomain()?.name==='piping')_sceneRenderer?.highlightEntityIds(_selectedComponentId?[_selectedComponentId]:[]);else _sceneRenderer?.highlight(mesh || null);
  openComponentPanel(component || null, mesh || null);
  if(_cad.hasDocument())_cad.syncSelection(_selectedComponentId);
  emit('component-selected', { id: _selectedComponentId, comp: _selectedComponent, component: _selectedComponent, mesh: mesh || null, reason, at: Date.now() });
}
function showInspector(){_viewerUiStore?.dispatch({type:VIEWER_UI_ACTIONS.setPanelVisibility,panelKey:'inspector',open:true});}
function canDesignerPick(){const mode=_hudApi?.getState?.()?.mode;return Boolean(_sceneRenderer&&!_cad.hasDocument()&&!_cad.isAnyToolActive()&&!_cad.shouldSuppressCanvasClick?.()&&(!mode||mode==='idle'));}
function pickDesigner(ev){const rect=byId(VIEWER_UI_IDS.canvas)?.getBoundingClientRect();if(!rect?.width||!rect.height)return null;return _sceneRenderer?.pick(((ev.clientX-rect.left)/rect.width)*2-1,1-((ev.clientY-rect.top)/rect.height)*2);}
async function openTextModel(textOrBytes, sourceName = 'text-model') {
  const domain = getDomain();
  if (!domain) throw new Error('No active domain registered');
  setViewerStatus(`Loading ${sourceName}...`, 'active');
  appLogger.info('VIEWER_TAB_OPEN_TEXT_START', { sourceName });
  try {
    const lowerName = String(sourceName || '').toLowerCase();
    const isDxf = lowerName.endsWith('.dxf');
    if (isDxf) {
      const { document: cadDoc, renderModel } = _cad.openDxf(textOrBytes, sourceName);
      appLogger.info('VIEWER_TAB_OPEN_DXF_NATIVE_DONE', { sourceName, entityCount: cadDoc.entities.length, primitiveCount: renderModel.primitives.length });
      return [];
    }
    const file=textOrBytes instanceof Blob?textOrBytes:null;
    let text=file?(lowerName.endsWith('.uxml')?file:await file.slice(0,65536).text()):typeof textOrBytes==='string'?textOrBytes:new TextDecoder('utf-8').decode(textOrBytes);
    let isUxml=lowerName.endsWith('.uxml')||(lowerName.endsWith('.xml')&&looksLikeUxml(text));
    if(file&&!isUxml){text=await file.text();isUxml=lowerName.endsWith('.xml')&&looksLikeUxml(text);}
    if(file&&isUxml)text=file;
    if(isUxml){
      const result=await uxmlToCegWithCatalogue(text,{name:sourceName},_masterDbResolver),hydrated=hydrateEditableUxml(result,sourceName,{takeOwnership:true});
      if(!await _engineeringWorkspace.restoreProject({...hydrated,takeFreshUxmlModelOwnership:true,restoreMeta:{sourceName,sourceType:'uxml'}}))return [];
      setViewerStatus(hydrated.warnings.length?hydrated.warnings.join('; '):result.components.length+' UXML components loaded into editable model',hydrated.warnings.length?'active':'ok');
      appLogger.info('VIEWER_TAB_UXML_IMPORT',{sourceName,...result.enrichment,routes:hydrated.project.model.routes.length});return getSceneComponents();
    }
    _cad.session?.clear?.();
    const components=domain.parse(text,sourceName,appLogger);
    _cegGraph=pcfToUxmlCeg(components,sourceName);
    if(typeof window!=='undefined')window.__cegGraph=_cegGraph;
    _sceneRenderer?.clearReferenceGLB();setComponents(components);await _routeEngine?.setReferenceAsync({kind:'pcf',name:sourceName,components,graph:_cegGraph});
    setViewerMode(VIEWER_UI_MODES.draft2d);
    refreshScene('file-import', { sourceName, sourceType: isUxml ? 'uxml' : 'text' });
    selectComponent(null, null, 'file-import');
    setViewerStatus(`${components.length} components loaded`, 'ok');
    appLogger.info('VIEWER_TAB_OPEN_TEXT_DONE', { sourceName, componentCount: components.length });
    return components;
  } catch (err) {
    setViewerStatus(`Load failed: ${sourceName}`, 'error');
    appLogger.error('VIEWER_TAB_OPEN_TEXT_FAIL', { sourceName, message: String(err?.message || err) });
    throw err;
  }
}
async function openGLBFile(file) {
  if (!_sceneRenderer) throw new Error('SceneRenderer not initialized');
  if (!file) throw new Error('No GLB file provided');
  const url = URL.createObjectURL(file);
  setViewerStatus(`Loading ${file.name}...`, 'active');
  appLogger.info('VIEWER_TAB_OPEN_GLB_START', { sourceName: file.name });
  try {
    if(await restoreEngineeringGLB(file,_engineeringWorkspace))return;
    const reference=await captureGlbReference(file);await _sceneRenderer.loadReferenceGLB(reference);
    _cad.session?.clear?.();
    _cegGraph = null;
    if (typeof window !== 'undefined') window.__cegGraph = null;
    setComponents([]);await _routeEngine?.setReferenceAsync(reference);setViewerMode(VIEWER_UI_MODES.mode3d);refreshScene('glb-reference',{sourceName:file.name,sourceType:'glb'});
    selectComponent(null, null, 'glb-import');
    _lastLoadMeta = buildLoadMeta('glb-import', { sourceName: file.name, sourceType: 'glb' });
    emit('model-loaded', _lastLoadMeta);
    setViewerStatus(`GLB loaded: ${file.name}`, 'ok');
    appLogger.info('VIEWER_TAB_OPEN_GLB_DONE', { sourceName: file.name });
  } catch (err) {
    setViewerStatus(`GLB load failed: ${file.name}`, 'error');
    appLogger.error('VIEWER_TAB_OPEN_GLB_FAIL', { sourceName: file.name, message: String(err?.message || err) });
    throw err;
  } finally {
    URL.revokeObjectURL(url);
  }
}
function ensureCadWorkspace() {
  if (_cad.hasDocument()) return true;
  if (_engineeringWorkspace?.isPiping()) return false;
  const mode = _viewerUiStore?.getState?.()?.activeMode;
  const hasRoutes = (_routeEngine?.getRoutes?.()?.length || 0) > 0;
  if (mode === VIEWER_UI_MODES.draft2d && !_components.length && !hasRoutes) {
    if (typeof window !== 'undefined' && window.__cegGraph) return false;
    return Boolean(_cad.newBlankDocument('drawing-2d.dxf'));
  }
  return false;
}
function buildViewerUiBindingsConfig() {
  return {
    store: _viewerUiStore,
    onNewDxf: () => _cad.newBlankDocument('drawing-2d.dxf'),
    onUndo: () => _cad.hasDocument()?_cad.undo():_routeEngine?.undoAsync().catch(e=>setViewerStatus(e.message,'error')),
    onRedo: () => _cad.hasDocument()?_cad.redo():_routeEngine?.redoAsync().catch(e=>setViewerStatus(e.message,'error')),
    isDirty: () => Boolean(_cad.session?.isDirty?.()),
    onPointerMoveCanvas: (ndcX, ndcY) => {
      const snapPt = _cad.getSnapController?.()?.lastCandidate?.point;
      const pt = snapPt || _sceneRenderer?.pickPlane?.(ndcX, ndcY, 0);
      if (pt) _viewerUiBindings?.setCursorPoint?.(pt);
    },
    onOpenTextModel: openTextModel,
    onOpenGlbFile: openGLBFile,
    onModeChange: (mode) => setViewerMode(mode),
    onToggleLineDiagram: (enabled) => setViewerMode(enabled ? VIEWER_UI_MODES.stick : VIEWER_UI_MODES.draft2d),
    onCameraAction: (action, payload) => {
      if (action === 'fit-all') {
        _sceneRenderer?.fitAll?.();
        if (_sceneRenderer?._activeViewPreset) {
          _viewerUiBindings?.setActiveViewPreset?.(_sceneRenderer._activeViewPreset);
          _cad.viewCube?.setActivePreset?.(_sceneRenderer._activeViewPreset);
        }
      }
      if (action === 'set-view') {
        _sceneRenderer?.setView?.(payload);
        _viewerUiBindings?.setActiveViewPreset?.(payload);
        _cad.viewCube?.setActivePreset?.(payload);
      }
      if (action === 'toggle-view-cube') _cad.viewCube?.toggle?.();
    },
    onHeatmapChange: (field) => {
      const f = field || 'none';
      const res = _sceneRenderer?.setHeatmap?.(f, getSceneComponents());
      setViewerStatus(f === 'none' ? 'Heatmap cleared' : `Heatmap: ${f}${res?.mode === 'cad' ? ' (CAD)' : ''}`, f === 'none' ? 'idle' : 'ok');
    },
    onLabelsVisibleChange: (visible) => _sceneRenderer?.setLabelsVisible?.(Boolean(visible)),
    onThemeChange: (theme) => _sceneRenderer?.setTheme?.(theme || 'NavisDark'),
    onExportGlb: async () => {
      setViewerStatus('Preparing GLB export...', 'active');
      const res = await _sceneRenderer?.exportGLB?.(!_cad.hasDocument()&&(_routeEngine?.getRoutes().length||_routeEngine?.getInlineComponents().length||_routeEngine?.getState().model.guides?.length||_routeEngine?.getState().model.reference)?_routeEngine.getState():null,_engineeringWorkspace?.encodeGlbProject);
      if (res?.ok) setViewerStatus('GLB download requested (scene.glb)'+(res.warnings?.length?' — '+res.warnings.slice(0,3).join('; '):''),res.warnings?.length?'active':'ok');
      else setViewerStatus(`GLB export failed: ${res?.error || 'no 3D geometry'}`, 'error');
    },
    onExportDxf: async () => {
      if (_cad.hasDocument()) {
        _cad.saveDxf();
      } else {
        const snapshot={sourceGraph:_cegGraph,sourceComponents:_components,model:_routeEngine?.getState().model||{}};
        try{
          if(_engineeringWorkspace?.export)await _engineeringWorkspace.export('dxf',snapshot);
          else {const result=_cegGraph?exportCegToDXF(_cegGraph):exportToDXF(getSceneComponents());setViewerStatus(result.warning,'active');}
        }catch(e){setViewerStatus(e.message,'error');}
      }
    },
    onExportUxml: async () => {
      if(!_cad.hasDocument()&&(_routeEngine?.getDerivedComponents().length||_routeEngine?.getState().model.uxmlSource)&&_engineeringWorkspace?.export){try{await _engineeringWorkspace.export('uxml',{sourceGraph:_cegGraph,sourceComponents:_components,model:_routeEngine.getState().model});}catch(e){setViewerStatus(e.message,'error');}return;} const res = exportModelToUXML({
        cegGraph: _cegGraph,
        cadDoc: _cad.hasDocument() ? _cad.getDocument() : null,
        sourceName: _cad.session?.sourceName || 'DXF Export',
        sceneComponents: getSceneComponents(),
      });
      setViewerStatus(res.ok ? 'UXML download requested (scene.uxml)' : res.message, res.ok ? 'ok' : 'error');
    },
    onOpenMasterDb: () => _designerCatalogue?.open(),
    onShowHudLineMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('line') : _hudApi?.showLineMode?.()),
    onShowHudPolylineMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('polyline') : _hudApi?.showPolylineMode?.()),
    onShowHudRectangleMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('rectangle') : _hudApi?.showPolylineMode?.()),
    onShowHudPolygonMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('polygon') : _hudApi?.showPolylineMode?.()),
    onShowHudSplineMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('spline') : _hudApi?.showSplineMode?.()),
    onShowHudCircleMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('circle') : _hudApi?.showCircleMode?.()),
    onShowHudArcMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('arc') : _hudApi?.showArcMode?.()),
    onShowHudEllipseMode: () => (ensureCadWorkspace() ? _cad.activateDraftTool('ellipse') : _hudApi?.showCircleMode?.()),
    onShowHudInsertMode: (component) => (ensureCadWorkspace() ? _cad.activateInsertTool(component) : _hudApi?.showInsertMode?.(component)),
    onShowHudBlockMode: () => (ensureCadWorkspace() ? _cad.activateBlockInsertTool() : setViewerStatus('Open or create a 2D drawing first', 'idle')),
    onActivateModifyTool: (tool) => {
      if (_cad.hasDocument() && _cad.activateModifyTool(tool) !== false) return;
      if (!_cad.hasDocument() && String(tool || '').toUpperCase() === 'DELETE' && deleteSelectedRouteComponent()) return;
      _hudApi?.activateModifyTool?.(tool);
    },
    onActivateAnnotateTool: (tool) => {
      if (ensureCadWorkspace()) _cad.activateAnnotateTool(tool);
      else setViewerStatus('Open or create a 2D drawing first', 'idle');
    },
    onToggleSnap: (enabled) => _cad.setSnapEnabled(enabled),
    onToggleOrtho: (enabled) => _cad.setOrthoEnabled(enabled),
    onTogglePolar: (enabled) => _cad.setPolarEnabled(enabled),
    onToggleEscMode: (mode) => _cad.setEscMode?.(mode),
    onAutoBend: () => autoBendRoute({ source: 'toolbar-auto-bend' }),
    onAutoTee: () => autoTeeRoute({ source: 'toolbar-auto-tee' }),
    onOcrConvert: () => (ensureCadWorkspace() ? _cad.activateOcrConvertTool?.() : setViewerStatus('Open or create a 2D drawing first', 'idle')),
    onPanelChange: (panelKey, open) => {
      const tone = open ? 'active' : 'idle';
      if (panelKey === 'layers') { _cad.layerManager?.toggle(open); setViewerStatus(open ? 'Layer manager open' : 'Layer manager closed', tone); return; }
      if (panelKey === 'macro') { if (open) _macroTerminalApi?.updateBadges?.(); setViewerStatus(open ? 'Macro tray open' : 'Macro tray closed', tone); return; }
      if (panelKey === 'inspector') { setViewerStatus(open ? 'Inspector open' : 'Inspector collapsed', tone); return; }
      if (panelKey === 'leftPalette') { setViewerStatus(open ? 'Left tools expanded' : 'Left tools collapsed', tone); return; }
      if (panelKey === 'rightViewbar') { setViewerStatus(open ? 'View bar expanded' : 'View bar collapsed', tone); return; }
      if (panelKey === 'viewLock') _sceneRenderer?.setLocked?.(open, setViewerStatus);
    },
    onSelect: (componentId) => {
      if (_selectedComponentId === componentId) return;
      _viewerUiStore?.dispatch({ type: VIEWER_UI_ACTIONS.setSelectedComponentId, componentId: componentId || null });
    },
  };
}
function routeOpCtx() {
  return {
    cad: _cad, routeEngine: _routeEngine, selectedComponent: _selectedComponent, selectedComponentId: _selectedComponentId,
    components: _components, setComponents, masterDbResolver: _masterDbResolver, refreshScene, selectComponent, emit, setViewerStatus,
  };
}
function autoBendRoute(meta={}){return autoBendRouteOp(routeOpCtx(),meta).catch(e=>{setViewerStatus(e.message,'error');return null;});}
function autoTeeRoute(meta={}){return autoTeeRouteOp(routeOpCtx(),meta).catch(e=>{setViewerStatus(e.message,'error');return null;});}
function deleteSelectedRouteComponent() { return deleteSelectedRouteComponentOp(routeOpCtx()); }
function onNonCadKeyDown(ev) {
  if (_cad.hasDocument() || ev?.defaultPrevented || ev?.ctrlKey || ev?.metaKey || ev?.altKey) return;
  const tag = String(ev.target?.tagName || (typeof document !== 'undefined' ? document.activeElement?.tagName : '') || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (ev.key === 'Delete' || ev.key === 'Backspace') {
    if (deleteSelectedRouteComponent()) { ev.preventDefault?.(); ev.stopPropagation?.(); }
  }
}
function destroyViewerTab() {
  _disposeThreeEdit?.();_disposeThreeEdit=null;
  if (typeof window !== 'undefined') window.removeEventListener('keydown', onNonCadKeyDown);
  const container = byId(VIEWER_UI_IDS.canvas);
  _disposeDesignerInteractions?.();_disposeDesignerInteractions=null;_designerCatalogue?.destroy();_designerCatalogue=null;
  if (_resizeObserver && container) _resizeObserver.unobserve(container);
  if (_resizeObserver) _resizeObserver.disconnect();
  _resizeObserver = null;
  _viewerUiBindings?.destroy?.();
  _viewerUiBindings = null;
  _viewerUiStore = null;
  _cadHudBridge?.destroy?.(); _cadHudBridge = null;
  _hudApi?.destroy?.(); _hudApi = null;
  _masterDbPopup?.destroy?.();
  _masterDbPopup = null;
  _macroTerminalApi?.host?.remove?.();
  _macroTerminalApi = null;
  _masterDbResolver = null;
  _masterDbStore = null;
  _routeSpatial?.dispose(); _routeSpatial = null;
  _disposeFittingPolicy?.();_disposeFittingPolicy=null;_engineeringWorkspace?.dispose(); _engineeringWorkspace=null; _routeEngine?.dispose?.(); _routeEngine = null; _engineeringGeometry?.dispose();_engineeringGeometry=null;_engineeringScheduler?.dispose(); _engineeringScheduler=null;
  _sceneRenderer?.dispose?.();
  _sceneRenderer = null;
  _cad.destroy();
  _cegGraph = null;sceneSnapshots.clear();_lastLoadMeta=null;
  _autoFitEnabled = false;
  _routeRenderSnapshot = new RouteGroupReconciler();
  if (typeof window !== 'undefined') {
    window._sceneRenderer = null; window.__viewerShell = null; window.__viewerTab = null; window.__routeEngine = null;
    window.__hudApi = null; window.__cegGraph = null;
  }
}
export function getViewerShellApi() {
  return {
    get renderer() { return _sceneRenderer; },
    getCadSession: () => _cad.session,
    getCadGripController: () => _cad.gripController,
    getCadGripOverlay: () => _cad.gripOverlay,
    getCadInsertController: () => _cad.insertController,
    getCadAnnotateController: () => _cad.annotateController,
    getCadModifyController: () => _cad.modifyController,
    getCadDraftController: () => _cad.draftController,
    getCadMarqueeController: () => _cad.marqueeController,
    getCadInspectorController: () => _cad.inspectorController,
    newBlankCadDocument: (name) => _cad.newBlankDocument(name),
    undoCad: () => _cad.undo(),
    redoCad: () => _cad.redo(),
    activateCadModifyTool: (t, o) => _cad.activateModifyTool(t, o),
    activateCadDraftTool: (t, o) => _cad.activateDraftTool(t, o),
    activateCadAnnotateTool: (t, o) => _cad.activateAnnotateTool(t, o),
    getCegGraph: () => _cegGraph,
    getComponents,
    getSceneComponents,
    getScenePublicationStats:sceneSnapshots.stats,
    getDomain,
    getSelectedComponent,
    getLastLoadMeta,
    getRouteEngine,
    queryRouteSpatial: (point, options) => _routeSpatial?.query(point, options) || Promise.resolve(null),
    getEditorState,
    setComponents,
    appendComponent,
    appendComponents,
    refreshScene,
    selectComponent,
    openTextModel,
    openGLBFile,
    setViewerStatus,
    ...createViewerEngineeringCommands(getRouteEngine),
    autoBendRoute,
    autoTeeRoute,
    deleteSelectedRouteComponent,
    createEditorCommand: (type, payload = {}, meta = {}) => createCommand(type, payload, meta),
    fitAll: () => _sceneRenderer?.fitAll?.(),
    setView: (preset) => _sceneRenderer?.setView?.(preset),
    getHudState: () => _hudApi?.getState?.() || null,
    showHudLineMode: () => _hudApi?.showLineMode?.(),
    showHudPolylineMode: () => _hudApi?.showPolylineMode?.(),
    showHudSplineMode: () => _hudApi?.showSplineMode?.(),
    showHudInsertMode: (component,record=null) => _hudApi?.showInsertMode?.(component,record),
    activateModifyTool: (tool) => _hudApi?.activateModifyTool?.(tool),
    getMasterDbState: () => _masterDbStore?.getState?.() || null,
    openMasterDb: () => _designerCatalogue?.open(),
    closeMasterDb: () => {_designerCatalogue?.close();_masterDbPopup?.close?.();},
    prepareCatalogue: (component) => _masterDbResolver?.prepare(component),
    resolveComponent: (query) => {
      const result = _masterDbResolver?.resolveComponent?.(query) || null;
      emit('debug:trace', { scope: 'masterdb', event: 'RESOLVE_COMPONENT', ok: Boolean(result?.ok), timestamp: Date.now(), details: { query, result } });
      return result;
    },
    getLastResolverResult: () => _masterDbStore?.getState?.()?.lastResolution || null,
    destroy: destroyViewerTab,
  };
}
export function initViewerTab() {
  const container = byId(VIEWER_UI_IDS.canvas);
  const sidePanel = byId(VIEWER_UI_IDS.inspector);
  if (!container) { console.warn('[viewer-tab] Missing viewer canvas container'); return; }
  _sceneRenderer = new SceneRenderer(container);
  _cad.init({
    container,
    sidePanel,
    renderer: _sceneRenderer,
    selectComponent,
    setViewerStatus,
    emit,
    setViewerMode,
    onConvertNative:async(record,isCurrent)=>{const engine=_routeEngine;if(!engine)throw Error('Piping workspace unavailable');const result=await engine.executeAsync(createCommand(CommandTypes.ADD_NATIVE_PIPING,record,{source:'native-cad-conversion'}),{isCurrent:()=>_routeEngine===engine&&isCurrent()});if(!result)throw Error('Source changed before conversion');return result;},
    resetNonCadModel: () => {
      _cegGraph = null;
      if (typeof window !== 'undefined') window.__cegGraph = null;
      setComponents([]);
    },
    emitModelLoaded: (reason, meta) => {
      _lastLoadMeta = buildLoadMeta(reason, meta);
      emit('model-loaded', _lastLoadMeta);
    },
    setActiveViewPresetUi: (preset) => {
      _viewerUiBindings?.setActiveViewPreset?.(preset);
      _cad.viewCube?.setActivePreset?.(preset);
    },
    setActiveToolUi: (tool) => _viewerUiStore?.dispatch({ type: VIEWER_UI_ACTIONS.setActiveTool, tool: tool || null }),
    clearActiveToolUi: () => _viewerUiStore?.dispatch({ type: VIEWER_UI_ACTIONS.setActiveTool, tool: null }),
    syncEscModeUi: (mode) => _viewerUiStore?.dispatch({ type: VIEWER_UI_ACTIONS.toggleEscMode, mode }),
    showInspector,isMasterDbOpen: () => Boolean(_designerCatalogue?.isOpen()||_masterDbPopup?.isOpen?.()),
    closeMasterDb: () => _masterDbPopup?.close?.(),
    syncCadHud: (prompt, tool = null, options = {}) => { _hudApi?.setCadStatus?.(prompt, tool); _cadHudBridge?.sync?.(options); },
    syncDraftAidUi: (kind, enabled, extra = {}) => {
      if (!_viewerUiStore) return;
      if (kind === 'snap') {
        _viewerUiStore.dispatch({ type: VIEWER_UI_ACTIONS.toggleSnap, enabled: Boolean(enabled) });
      } else if (kind === 'ortho') {
        _viewerUiStore.dispatch({ type: VIEWER_UI_ACTIONS.toggleOrtho, enabled: Boolean(enabled) });
      } else if (kind === 'polar') {
        _viewerUiStore.dispatch({
          type: VIEWER_UI_ACTIONS.togglePolar,
          enabled: Boolean(enabled),
          polarIncrementDeg: extra.polarIncrementDeg,
        });
      }
    },
    getMacroTerminal: () => _macroTerminalApi,
  });
  let storage;try{storage=globalThis.localStorage;}catch{}
  const runtimeSettings=createRuntimeSettings({storage,onWarning:message=>appLogger.warn('ENGINEERING_SETTINGS',{message})});
  configureFittingResolution(runtimeSettings.get());
  let previousFittingPolicy=runtimeSettings.get(),fittingEpoch=0,closedFittingPolicy=false;
  const unsubscribeFittings=runtimeSettings.subscribe(next=>{
    const viewChanged=['showPipeInsulation','insulationOpacityPercent','pipeInstanceCapacity','pipeLineCapacity','pipeSpatialCellMm','pipeOverviewThresholdPx','pipeFarThresholdPx','pipeOverviewRadialSegments','pipeOverviewMode','pipeOverviewCapacity','pipeOverviewCellMm'].some(k=>next[k]!==previousFittingPolicy[k]);
    const changed=['bendRadialSegments','bendLongitudinalSegments','reducerRadialSegments','teeRadialSegments','flangeRadialSegments','valveRadialSegments'].some(k=>next[k]!==previousFittingPolicy[k]);
    previousFittingPolicy=next;_sceneRenderer?.invalidatePresentation();if(viewChanged&&_sceneRenderer&&!_cad.hasDocument()){_sceneRenderer.loadComponents(getSceneComponents(),getDomain(),false);}
    if(!changed)return;configureFittingResolution(next);
    const epoch=++fittingEpoch,ids=getSceneComponents().filter(c=>['ELBOW','BEND','REDUCER','CONCENTRIC-REDUCER','ECCENTRIC-REDUCER','TEE','EQUAL-TEE','REDUCING-TEE','FLANGE','BLIND-FLANGE','VALVE','CHECK-VALVE','CONTROL-VALVE','SAFETY-VALVE'].includes(c.type)).map(c=>c.id),domain=getDomain();
    // Only affected fitting meshes are regenerated; yield between bounded units.
    // A current component is looked up at execution, never overwrite newer edits.
    const rebuild=async()=>{for(const id of ids){if(closedFittingPolicy||epoch!==fittingEpoch||_cad.hasDocument()||!_sceneRenderer||!domain)return;
      const component=_sceneRenderer._compIndex.get(id);if(component&&component.id===id)_sceneRenderer.reconcileComponents({updated:[component]},domain);
      await new Promise(resolve=>setTimeout(resolve,0));
    }};
    rebuild().catch(e=>appLogger.warn('FITTING_RESOLUTION',{message:e.message}));
  });
  _disposeFittingPolicy=()=>{closedFittingPolicy=true;fittingEpoch++;unsubscribeFittings();};
  _engineeringScheduler=new EngineeringWorkScheduler({settings:runtimeSettings});
  _engineeringGeometry=new EngineeringGeometryClient({scheduler:_engineeringScheduler,settings:runtimeSettings});
  _sceneRenderer.setEngineeringGeometryClient(_engineeringGeometry,runtimeSettings);
  _routeEngine = createRouteEngine({preparation:{scheduler:_engineeringScheduler,settings:runtimeSettings},liveAuthority:{scheduler:_engineeringScheduler,settings:runtimeSettings}});
  _engineeringWorkspace=attachEngineeringWorkspace({engine:_routeEngine,getSelectedId:()=>_selectedComponentId,onEquipmentView:()=>setViewerMode(VIEWER_UI_MODES.mode3d),onEquipmentSelect:id=>{const c=getSceneComponents().find(row=>row.id===id);if(!c||_cad.hasDocument())return false;selectComponent(c,null,'equipment-3d');showInspector();return true;},onEquipmentFit:()=>_sceneRenderer?.fitAll?.(),onSelectContactSource:id=>{const matches=getSceneComponents().filter(c=>c.id===id);if(matches.length!==1)return false;selectComponent(matches[0],null,'engineering-contact-finding');return true;},runtimeSettings,getSolidSnapshot:(isCurrent,session,pairIds)=>{const model=_routeEngine.getState().model,domain=getDomain(),root=_sceneRenderer._glbReference.root,options={isCurrent,geometryClient:_engineeringGeometry,policy:runtimeSettings.get(),engineeringModel:model};return pairIds?captureSolidPairCandidates(getSceneComponents(),domain,root,pairIds,options):session?session.captureModel(_components,model,getSceneComponents,domain,root,options):captureSolidContactSnapshot(getSceneComponents(),domain,root,options);},restoreReference:async ref=>{_sceneRenderer.clearReferenceGLB();_components=ref?.components||[];_cegGraph=ref?.graph||null;if(typeof window!=='undefined')window.__cegGraph=_cegGraph;if(ref?.kind==='glb')await _sceneRenderer.loadReferenceGLB(ref);},getExportSnapshot:()=>({sourceGraph:_cegGraph,sourceComponents:_components,model:_routeEngine.getState().model}),scheduler:_engineeringScheduler,isCadActive:()=>_cad.hasDocument(),status:setViewerStatus,activate:()=>{if(_cad.session?.isDirty?.()&&!globalThis.confirm('Switch from current CAD drawing? Save DXF first if needed.'))return false;_cad.session?.clear?.();refreshScene('piping-workspace');return !_cad.hasDocument();},onRestore:(warnings,meta)=>{selectComponent(null);if(meta?.sourceType==='uxml'){setViewerMode(VIEWER_UI_MODES.draft2d);refreshScene('file-import',meta);}else refreshScene('engineering-project');setViewerStatus(warnings.length?warnings.join('; '):'Engineering project restored',warnings.length?'active':'ok');}});
  _routeSpatial = new RouteSpatialClient({deferUpdates:true,scheduler:_engineeringScheduler,settings:runtimeSettings,onWarning: message => appLogger.warn('ROUTE_SPATIAL_WORKER', {message})});
  _masterDbStore = createMasterDbStore();
  _masterDbResolver = createDesignerCatalogueResolver(_masterDbStore,createCatalogueLibrary());
  _masterDbPopup = createMasterDbPopup({ store: _masterDbStore, container: document.body });
  _designerCatalogue=createDesignerCatalogue({library:_masterDbResolver.library,getSelected:getSelectedComponent,...catalogueModelActions({getEngine:()=>_routeEngine,getResolver:()=>_masterDbResolver,getSelected:getSelectedComponent,isCadActive:()=>_cad.hasDocument(),status:setViewerStatus}),openOverrides:()=>_masterDbPopup?.open?.(),onPreviewReplacement:(payload,target)=>_routeEngine.previewFitting(createCommand(CommandTypes.REPLACE_PIPE_FITTING,payload,{source:'catalogue-replacement-preview'})),onReplace:async(payload,target)=>{const engine=_routeEngine,model=engine.getState().model,current=()=>_routeEngine===engine&&engine.getState().model===model&&getSelectedComponent()?.id===target.id&&!_cad.hasDocument();if(!current())return false;const result=await engine.executePrepared([createCommand(CommandTypes.REPLACE_PIPE_FITTING,payload,{source:'catalogue-replacement'})],{isCurrent:current});if(result)setViewerStatus('Catalogue replacement applied; review physical placement and warnings','active');return Boolean(result);},onInsert:record=>{if(_cad.hasDocument())setViewerStatus('Native CAD drawing retained; use Piping 2.5D to insert a piping component','active');else _hudApi?.showInsertMode?.(record.component,record);}});
  _masterDbStore.subscribe((state) => {
    emit('debug:trace', { scope: 'masterdb', event: 'STATE_CHANGE', ok: true, timestamp: Date.now(), details: { rowCount: (state.rows || []).length, open: Boolean(state.open), dirty: Boolean(state.dirty), lastResolution: state.lastResolution || null } });
  });
  _routeEngine.subscribe(state => {
    const domain = getDomain();
    if (!_sceneRenderer || !domain) {_routeSpatial?.sync(state.model.routes||[]);return;}
    const diff = _routeRenderSnapshot.diff(state.model),snapshot=captureSceneComponents();
    if (diff.changed) {
      const result = _sceneRenderer.reconcileComponents?.(diff, domain, { componentSnapshot:snapshot.read, autoFit: _autoFitEnabled });
      if(!_cad.hasDocument())reconcileEngineeringSelection(diff,_selectedComponent,{update:next=>{_selectedComponent=next;openComponentPanel(next);},remove:()=>selectComponent(null,null,'engineering-record-removed')});
      if (!result) { _routeSpatial?.sync(state.model.routes||[]);refreshScene('route-engine-reconcile-fallback', { sourceName: 'route-engine', sourceType: 'route' }); return; }
      emit('debug:trace', { scope: 'viewer', event: 'ROUTE_RENDER_RECONCILE', ok: true, timestamp: Date.now(), details: { diff: summarizeRouteRenderDiff(diff), result } });
    }
    _routeSpatial?.sync(state.model.routes||[]);_routeEngine.scheduleWarmActiveRoute();
    _lastLoadMeta = buildLoadMeta('route-engine-reconcile', { sourceName: 'route-engine', sourceType: 'route', snapshot,reconcile: summarizeRouteRenderDiff(diff) });
    emit('model-loaded', _lastLoadMeta);
  });
  _exposeSceneRenderer(_sceneRenderer);
  if (sidePanel) clearPanel(sidePanel);
  setViewerStatus('Viewer ready', 'idle');
  _disposeDesignerInteractions=installDesignerInteractions(container,{canPick:canDesignerPick,pick:pickDesigner,select:selectComponent,showInspector,getSelected:getSelectedComponent,onCatalogue:type=>_designerCatalogue?.open(type),onInsert:type=>_hudApi?.showInsertMode?.(type),onDelete:deleteSelectedRouteComponent,onFit:()=>_sceneRenderer?.fitAll?.(),onEditEndpoint:comp=>{const engine=_routeEngine;openViewportEndpointEditor(container,comp,engine,{isCurrent:()=>_routeEngine===engine&&getSelectedComponent()?.id===comp.id&&canDesignerPick(),onStatus:m=>setViewerStatus(m,'active'),onChange:()=>showInspector()});}});
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onNonCadKeyDown);
    window.addEventListener('keydown', onNonCadKeyDown);
  }
  _viewerUiStore = createViewerUiStore({
    activeMode: VIEWER_UI_MODES.draft2d, lineDiagramEnabled: false,
    panelVisibility: { leftPalette: true, rightViewbar: true, inspector: true, macro: false, hud: true },
    inspectorSection: 'component', selectedComponentId: null,
  });
  _resizeObserver = new ResizeObserver(() => _sceneRenderer?.onResize());
  _resizeObserver.observe(container);
  _lastLoadMeta = buildLoadMeta('viewer-init', { sourceName: 'viewer-init', sourceType: 'shell' });
  emit('model-loaded', _lastLoadMeta);
  if (typeof window !== 'undefined') {
    window.__viewerShell = getViewerShellApi(); window.__viewerTab = getViewerShellApi(); window.__routeEngine = _routeEngine;
    window.__masterDbStore = _masterDbStore;
  }
  try {
    _hudApi = createHudOrchestrator({ container, shellApi: getViewerShellApi(), isCadActive: () => _cad.hasDocument() });
    if (_hudApi?.getSnapController) _cad.setSnapController(_hudApi.getSnapController());
    _cadHudBridge = createHudCadBridge({ coordinator: _cad, hudApi: _hudApi, getMacroTerminal: () => _macroTerminalApi, setViewerStatus });
    _hudApi.setCadBridge(_cadHudBridge, () => _cad.hasDocument());
    _cadHudBridge.init();
    if (typeof window !== 'undefined') window.__hudApi = _hudApi;
  } catch (err) {
    appLogger.warn('VIEWER_TAB_HUD_INIT_WARN', { message: String(err?.message || err) });
  }
  try {
    _macroTerminalApi = initMacroTerminal({
      container: byId(VIEWER_UI_IDS.macroTray) || container,
      renderer: _sceneRenderer,
      getComponents,
      setComponents,
      getDomain,
      getRouteEngine,
      getCadCoordinator: () => _cad,
      setStatus: (tone, text) => setViewerStatus(text, tone),
      refreshModel: () => refreshScene('macro-terminal', { sourceName: 'macro-terminal', sourceType: 'macro' }),
    });
    if (typeof window !== 'undefined') window.__macroTerminal = _macroTerminalApi;
  } catch (err) {
    appLogger.warn('VIEWER_TAB_MACRO_INIT_WARN', { message: String(err?.message || err) });
  }
  try {
    _viewerUiBindings = initViewerUiBindings(buildViewerUiBindingsConfig());
    _disposeThreeEdit=attachThreeEditWorkspace({toolbar:byId(VIEWER_UI_IDS.topToolbar),stage:container.parentElement,renderer:_sceneRenderer,session:_cad.session,getMode:()=>_viewerUiStore.getState().activeMode,setMode:setViewerMode,setView:p=>{_sceneRenderer.setView(p);_viewerUiBindings?.setActiveViewPreset(p);_cad.viewCube?.setActivePreset(p);},undo:()=>_cad.hasDocument()?_cad.undo():_routeEngine.undoAsync(),redo:()=>_cad.hasDocument()?_cad.redo():_routeEngine.redoAsync(),save:()=>_cad.hasDocument()?_cad.saveDxf():_engineeringWorkspace.export('dxf',{sourceGraph:_cegGraph,sourceComponents:_components,model:_routeEngine.getState().model}),refreshNative:r=>{_sceneRenderer.renderCadModel(r.renderModel,{autoFit:false,incremental:true});const ids=_cad.session.selectionManager?.getIds()||[];_sceneRenderer.highlightEntityIds(ids);_cad.gripController?.setSelectedEntity(ids.length===1?_cad.getEntity(ids[0]):null);},getEngineeringSelection:getSelectedComponent,editEngineering:c=>openViewportEndpointEditor(container,c,_routeEngine,{isCurrent:()=>getSelectedComponent()?.id===c.id&&!_cad.hasDocument(),onStatus:setViewerStatus,onChange:showInspector}),showEngineeringInspector:showInspector,authorRoute:()=>_hudApi.showLineMode(),insertEngineering:type=>_hudApi.showInsertMode(type),openCatalogue:(type,mode)=>_designerCatalogue.open(type,mode),autoBend:()=>autoBendRoute(),autoTee:()=>autoTeeRoute(),deleteEngineering:deleteSelectedRouteComponent,status:setViewerStatus});
  } catch (err) {
    appLogger.warn('VIEWER_TAB_UI_BINDINGS_INIT_WARN', { message: String(err?.message || err) });
  }
  const themeSelect = byId(VIEWER_UI_IDS.theme);
  if (themeSelect?.value) {
    _sceneRenderer?.setTheme?.(themeSelect.value);
    _viewerUiStore?.dispatch({ type: VIEWER_UI_ACTIONS.setTheme, theme: themeSelect.value });
  }
  setViewerMode(VIEWER_UI_MODES.draft2d);_routeEngine.warmActiveRoute().catch(()=>{});
  const syncBtn = byId(VIEWER_UI_IDS.incrementalSync);
  if (syncBtn) {
    const syncTitle = () => (_autoFitEnabled ? 'Auto-Fit ON: View will automatically zoom to fit when geometry updates' : 'Auto-Fit OFF: View will not zoom when geometry updates');
    syncBtn.title = syncTitle();
    syncBtn.addEventListener('click', () => {
      _autoFitEnabled = !_autoFitEnabled;
      syncBtn.classList.toggle('active', _autoFitEnabled);
      syncBtn.title = syncTitle();
      setViewerStatus(_autoFitEnabled ? 'Auto-Fit enabled' : 'Auto-Fit disabled', _autoFitEnabled ? 'ok' : 'idle');
    });
  }
}

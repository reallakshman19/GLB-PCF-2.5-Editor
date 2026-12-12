import {APP_NAME} from '../../core/branding.js';
/**
 * js/tabs/viewer-cad-coordinator.js
 *
 * Centralizes lifecycle, tool dispatch, blank-doc creation, Undo/Redo,
 * DXF open/save, and selection/inspector syncing for native 2D CAD controllers.
 */

import { createCadDocumentSession } from '../ui/cad/cad-document-session.js';
import { formatCadInspectorSections } from '../ui/cad/cad-inspector-adapter.js';
import { CadInspectorController } from '../ui/cad/cad-inspector-controller.js';
import { CadGripOverlay } from '../renderer/cad-grip-overlay.js';
import { CadGripController } from '../renderer/cad-grip-controller.js';
import { CadModifyController } from '../renderer/cad-modify-controller.js';
import { CadLayerManager } from '../ui/cad/cad-layer-manager.js';
import { CadDraftController } from '../renderer/cad-draft-controller.js';
import { CadMarqueeController } from '../renderer/cad-marquee-controller.js';
import { CadHoverController } from '../renderer/cad-hover-controller.js';
import { CadInputRouter } from '../renderer/cad-input-router.js';
import { installSpacePanArbitrator } from '../renderer/cad-viewport-controls.js';
import { CadInsertController } from '../renderer/cad-insert-controller.js';
import { CadAnnotateController } from '../renderer/cad-annotate-controller.js';
import { CadOcrConvertController } from '../renderer/cad-ocr-convert-controller.js';
import { CadContextMenu } from '../ui/cad/cad-context-menu.js';
import { CadViewCube } from '../ui/cad/cad-view-cube.js';
import { installCadTextDblClickEditor, openInlineTextEditForEntity } from '../ui/cad/cad-text-edit-helper.js';
import { renderPanel } from '../ui/component-panel.js';
import { VIEWER_UI_MODES } from '../ui/viewer-ui-state.js';
import { VIEWER_UI_IDS, byId } from '../ui/viewer-ui-contract.js';
import { CadCommandBar } from '../ui/cad/cad-command-bar.js';
import { applySelectionOp, collectSimilarEntities, copySelectionOp, pasteClipboardOp, selectAllVisibleOp, selectSimilarOp, zoomToSelectionOp } from '../ui/cad/cad-selection-helpers.js';
import { createBlockFromSelectionOp, cutSelectionOp, pasteCutSnapshotsOp, runQuickLayerActionOp } from '../ui/cad/cad-layer-quick-ops.js';

const MODIFY_TOOLS = new Set([
  'MOVE', 'STRETCH', 'ROTATE', 'SCALE', 'COPY', 'MIRROR',
  'BREAK', 'JOIN', 'AUTO_BEND', 'AUTO_TEE',
  'FILLET', 'CHAMFER', 'OFFSET', 'TRIM', 'EXTEND',
  'EXPLODE', 'MATCHPROP', 'DIST', 'DELETE',
  'ARRAY', 'AREA', 'SELECTSIMILAR',
]);

export class ViewerCadCoordinator {
  constructor() {
    this.session = createCadDocumentSession();
    this.gripOverlay = null;
    this.gripController = null;
    this.modifyController = null;
    this.layerManager = null;
    this.draftController = null;
    this.marqueeController = null;
    this.hoverController = null;
    this.contextMenu = null;
    this.viewCube = null;
    this._panArbitrator = null;
    this.inspectorController = null;
    this.insertController = null; this.annotateController = null; this.ocrConvertController = null; this.commandBar = null;
    this._ctx = null; this._snapController = null; this._keyHandler = null; this._unsubSession = null;
    this.escChainMode = 'exit';
    this._clipboardIds = []; this._clipboardCutSnapshots = []; this._pasteCount = 0;
  }

  _handlePromptChange(prompt) {
    if (!this._ctx) return;
    const active = this.isAnyToolActive();
    this.commandBar?.setPrompt(active ? prompt : '');
    if (!active) this._ctx.clearActiveToolUi?.();
    if (prompt) {
      const tone = /error|failed|cannot/i.test(prompt) ? 'error' : (active ? 'active' : 'ok');
      this._ctx.setViewerStatus(prompt, tone);
    } else {
      this._ctx.setViewerStatus('Ready', 'idle');
    }
    this._ctx.syncCadHud?.(active ? prompt : '', this._getActiveToolName?.() || null);
  }

  init(ctx) {
    this._ctx = ctx;
    const { container, sidePanel, renderer, selectComponent, setViewerStatus, emit } = ctx;
    const THREE = renderer?.getThree?.() || (typeof window !== 'undefined' && window.THREE) || null;
    const onPromptChange = (p) => this._handlePromptChange(p);

    this.gripOverlay = new CadGripOverlay(THREE);
    renderer.addOverlayGroup?.(this.gripOverlay.group,{cadOnly:true});

    this.gripController = new CadGripController({
      container, renderer, overlay: this.gripOverlay, cadSession: this.session,
      standaloneKeyEvents: false,
      shouldAllowDeselect: () => !this.isAnyToolActive(),
      onDeselect: () => {
        this.session.selectionManager?.clear?.();
        selectComponent(null, null, 'grip-escape');
        setViewerStatus('Selection cleared', 'idle');
      }, emit,
    });
    this.modifyController = new CadModifyController({
      container, renderer, cadSession: this.session,
      overlay: this.gripOverlay, gripController: this.gripController,
      standaloneKeyEvents: false,
      onPromptChange, onSelectSimilar: (ent) => this.selectSimilar(ent), emit,
    });
    this.modifyController.shouldAllowShortcut = () => !this.isAnyToolActive();
    const stageContainer = (container?.parentElement?.id === 'hifi-viewer-stage' ? container.parentElement : null) || byId('hifi-panel-viewer') || container;
    this.layerManager = new CadLayerManager({
      container: stageContainer, renderer, cadSession: this.session,
      onLayerStateChange: (ev) => {
        if (ev?.type === 'panel-close' && byId(VIEWER_UI_IDS.layerToggle)?.classList?.contains('active')) {
          byId(VIEWER_UI_IDS.layerToggle).click();
        }
        this._syncLayerPill();
      },
    });
    this.draftController = new CadDraftController({
      container, renderer, cadSession: this.session,
      standaloneKeyEvents: false,
      onPromptChange, emit,
    });
    this.inspectorController = new CadInspectorController({
      container: sidePanel, renderer, cadSession: this.session,
      gripController: this.gripController, emit,
    });
    this.inspectorController.onConvertNative=ctx.onConvertNative;
    this.hoverController = new CadHoverController({
      container, renderer, cadSession: this.session,
      gripController: this.gripController,
      standaloneKeyEvents: false,
      isSelectIdle: () => !this.isAnyToolActive() && !this._panArbitrator?.isSpacePanning?.(),
    });
    this.contextMenu = new CadContextMenu({ container, coordinator: this, renderer, standaloneKeyEvents: false });
    this._panArbitrator = installSpacePanArbitrator({
      container, renderer, cadSession: this.session,
      onRightClick: (ev) => this.contextMenu?.openAt?.(ev),
    });
    this.viewCube = new CadViewCube({
      container,
      onSelectView: (preset) => { renderer?.setView?.(preset); this._ctx?.setActiveViewPresetUi?.(preset); },
      onFitAll: () => renderer?.fitAll?.(),
      isLocked: () => Boolean(renderer?._viewLocked),
      onToggleState: (open) => byId(VIEWER_UI_IDS.viewCube)?.classList?.toggle?.('active', Boolean(open)),
    });
    this.marqueeController = new CadMarqueeController({
      container, renderer, cadSession: this.session,
      gripController: this.gripController, draftController: this.draftController, modifyController: this.modifyController,
      hoverController: this.hoverController, isSpacePanning: () => this._panArbitrator?.isSpacePanning?.() || false,
      standaloneKeyEvents: false,
      onSelectionChange: (ids, entities) => {
        this.ocrConvertController?.onSelectionChanged();
        renderer?.highlightEntityIds?.(ids);
        this.inspectorController?.renderSelection(entities);
        setViewerStatus(ids.length ? `Selected ${ids.length} entities` : 'Selection cleared', 'idle');
        this._ctx?.syncCadHud?.();
      }, emit,
    });
    this.insertController = new CadInsertController({
      container, renderer, cadSession: this.session,
      standaloneKeyEvents: false,
      onPromptChange, emit,
    });
    this.annotateController = new CadAnnotateController({ container, renderer, cadSession: this.session, gripController: this.gripController, standaloneKeyEvents: false, onPromptChange, emit });
    this.ocrConvertController = new CadOcrConvertController({ container, renderer, cadSession: this.session, onPromptChange, emit });
    this.marqueeController.insertController = this.insertController;
    this.marqueeController.annotateController = this.annotateController;
    this.commandBar = new CadCommandBar({
      container: byId(VIEWER_UI_IDS.cadCmdBar),
      promptEl: byId(VIEWER_UI_IDS.cadCmdPrompt),
      inputEl: byId(VIEWER_UI_IDS.cadCmdInput),
      coordinator: this,
      getMacroTerminal: () => this._ctx?.getMacroTerminal?.(),
      setViewerStatus,
    });

    this._unsubSession = this.session.subscribe(({ reason }) => {
      this._syncDirtyIndicator();
      this.hoverController?.clear?.();
      if (reason === 'active-layer' || reason === 'clear' || reason === 'load' || reason === 'save') {
        this._syncLayerPill();
        this._syncActiveFileUi();
        return;
      }
      if (reason === 'execute' || reason === 'undo' || reason === 'redo') {
        const curDoc = this.session.document;
        if (curDoc && !curDoc.getLayer?.(this.session.activeLayer) && !curDoc.layerEntityIndex?.get?.(this.session.activeLayer)?.size) {
          this.session.activeLayer = '0';
        }
        const current = (this.inspectorController?.selectedEntities || [])
          .map((e) => this.session.getEntity(e.id))
          .filter((e) => e && !e.state?.deleted);
        this.inspectorController?.renderSelection(current);
        if(reason==='execute')this.layerManager?.refreshIfOpen?.();
        this._syncLayerPill();
        this._ctx?.getMacroTerminal?.()?.updateBadges?.();
      }
    });

    const layerPill = byId(VIEWER_UI_IDS.activeLayerPill);
    this._onLayerPillClick = () => {
      const btn = byId(VIEWER_UI_IDS.layerToggle);
      if (btn) btn.click();
      else this.layerManager?.toggle?.();
    };
    if (layerPill) layerPill.addEventListener('click', this._onLayerPillClick);
    this._syncLayerPill();

    this._inputRouter = new CadInputRouter(this);
    this._inputRouter.attach();
    this._detachTextDblClick = installCadTextDblClickEditor({ container, coordinator: this, renderer });
    this._exposeWindowRefs(true);
  }

  _exposeWindowRefs(active) {
    if (typeof window === 'undefined') return;
    window.__cadCoordinator = active ? this : null;
    window.__cadSession = active ? this.session : null;
    window.__cadGripController = active ? this.gripController : null;
    window.__cadGripOverlay = active ? this.gripOverlay : null;
    window.__cadModifyController = active ? this.modifyController : null;
    window.__cadDraftController = active ? this.draftController : null;
    window.__cadMarqueeController = active ? this.marqueeController : null;
    window.__cadInspectorController = active ? this.inspectorController : null;
    window.__cadInsertController = active ? this.insertController : null;
    window.__cadAnnotateController = active ? this.annotateController : null;
    const selfCheckEnabled = Boolean(
      window.__GLB_PCF_DEV__ || /\bcadSelfCheck=1\b/.test(window.location?.search || ''),
    );
    window.__cadSelfCheck = (active && selfCheckEnabled)
      ? async () => {
        const { runCadSelfCheck } = await import('../renderer/cad-self-check.js');
        return runCadSelfCheck({ coordinator: this, renderer: this._ctx?.renderer });
      }
      : null;
  }

  hasDocument() { return Boolean(this.session?.hasDocument?.()); }
  getDocument() { return this.session?.document || null; }
  getEntity(entityId) { return this.session?.getEntity?.(entityId) || null; }
  getRenderPrimitive(id) { return this.session?.getRenderPrimitive?.(id) || null; }
  isAnyToolActive() {
    return Boolean(
      this.gripController?.isInteractionActive?.() ||
      this.modifyController?.isToolActive?.() ||
      this.draftController?.isToolActive?.() ||
      this.insertController?.isToolActive?.() ||
      this.annotateController?.isToolActive?.() ||
      this.ocrConvertController?.isToolActive?.() ||
      this.marqueeController?.isDragging
    );
  }

  shouldSuppressCanvasClick() {
    return Boolean(this.marqueeController?.consumePostDragClick?.() || this.gripController?.consumePostDragClick?.());
  }

  setSnapController(snapController) {
    this._snapController = snapController || null;
    [this.gripController, this.draftController, this.modifyController, this.insertController, this.annotateController]
      .forEach((ctrl) => { if (ctrl) ctrl.snapController = snapController; });
  }

  getSnapController() {
    return this._snapController
      || this.draftController?.snapController
      || this.gripController?.snapController
      || null;
  }

  setSnapEnabled(enabled) {
    const next = Boolean(enabled);
    const snapCtrl = this.getSnapController();
    snapCtrl?.setSnapEnabled?.(next);
    this._ctx?.syncDraftAidUi?.('snap', next);
    this._ctx?.setViewerStatus?.(`Snap ${next ? 'ON' : 'OFF'}`, next ? 'ok' : 'idle');
    return next;
  }

  toggleSnap() {
    const cur = this.getSnapController()?.isSnapEnabled?.() ?? true;
    return this.setSnapEnabled(!cur);
  }

  setOrthoEnabled(enabled) {
    const next = Boolean(enabled);
    const snapCtrl = this.getSnapController();
    snapCtrl?.setOrthoEnabled?.(next);
    this._ctx?.syncDraftAidUi?.('ortho', next);
    this._ctx?.setViewerStatus?.(`ORTHO ${next ? 'ON (90°)' : 'OFF'}`, next ? 'active' : 'idle');
    return next;
  }

  toggleOrtho() {
    const cur = this.getSnapController()?.isOrthoEnabled?.() ?? false;
    return this.setOrthoEnabled(!cur);
  }

  setPolarEnabled(enabled, angleDeg = null) {
    const next = Boolean(enabled);
    const snapCtrl = this.getSnapController();
    if (angleDeg != null) snapCtrl?.setPolarIncrementDeg?.(angleDeg);
    snapCtrl?.setPolarEnabled?.(next);
    const inc = snapCtrl?.polarIncrementDeg || 45;
    this._ctx?.syncDraftAidUi?.('polar', next, { polarIncrementDeg: inc });
    this._ctx?.setViewerStatus?.(`POLAR ${next ? `ON (${inc}°)` : 'OFF'}`, next ? 'active' : 'idle');
    return next;
  }

  togglePolar() {
    const cur = this.getSnapController()?.isPolarEnabled?.() ?? false;
    return this.setPolarEnabled(!cur);
  }

  syncPanel(component, mesh, sidePanel) {
    if (!this.hasDocument()) return false;
    if (!component) {
      this.inspectorController?.renderSelection([]);
      return true;
    }
    const entityId = component.sourceEntityId || component.compId || component.id;
    const entity = this.getEntity(entityId);
    if (entity) {
      this.inspectorController?.renderSelection([entity]);
      return true;
    }
    const prim = this.getRenderPrimitive(component.primitiveId || entityId) || mesh?.userData || component;
    if (prim && sidePanel) renderPanel(formatCadInspectorSections(null, prim), sidePanel);
    return true;
  }

  syncSelection(selectedId) {
    if (this.hasDocument() && selectedId) {
      this.session.selectionManager?.select([selectedId]);
      this.gripController?.setSelectedEntity(this.getEntity(selectedId));
      this._ctx?.renderer?.highlightEntityIds?.([selectedId]);
    } else {
      this.session.selectionManager?.clear?.();
      this.gripController?.clearSelection();
      this._ctx?.renderer?.highlightEntityIds?.([]);
    }
  }

  _syncActiveFileUi() {
    const name = this.hasDocument() ? (this.session?.sourceName || '') : '';
    const pill = byId('hifi-active-file-pill');
    if (pill) {
      pill.textContent = name || 'No DXF';
      pill.title = name || 'No DXF loaded';
    }
    if (typeof document !== 'undefined') {
      document.title = name ? `${APP_NAME} — ${name}` : APP_NAME;
    }
  }

  _syncLayerPill() {
    const pill = byId(VIEWER_UI_IDS.activeLayerPill);
    if (!pill) return;
    pill.textContent = `LAYER: ${this.session?.activeLayer || '0'}`;
  }

  _syncDirtyIndicator() {
    const exportBtn = byId(VIEWER_UI_IDS.exportDxf);
    if (!exportBtn) return;
    exportBtn.textContent = this.session?.isDirty?.() ? 'Export DXF *' : 'Export DXF';
  }

  setEscMode(mode = 'exit') {
    this.escChainMode = mode === 'step-first' ? 'step-first' : 'exit';
    this._ctx?.syncEscModeUi?.(this.escChainMode);
    this._ctx?.setViewerStatus?.(`Esc mode: ${this.escChainMode === 'step-first' ? '2-Step (Reset chain then exit)' : 'Exit tool immediately'}`, 'active');
    return this.escChainMode;
  }
  toggleEscMode() { return this.setEscMode(this.escChainMode === 'step-first' ? 'exit' : 'step-first'); }
  _deactivateAllTools(except = null) {
    if (except !== 'draft') { this.draftController?.deactivateTool?.(); this.draftController?.cancel?.(); }
    if (except !== 'insert') { this.insertController?.deactivateTool?.(); this.insertController?.cancel?.(); }
    if (except !== 'annotate') { this.annotateController?.cancelTool?.(); this.annotateController?.cancel?.(); }
    if (except !== 'modify') { this.modifyController?.cancelTool?.(); this.modifyController?.cancel?.(); }
    if (except !== 'ocr') { this.ocrConvertController?.cancelTool?.(); }
    if (!except) this._ctx?.clearActiveToolUi?.();
  }

  newBlankDocument(fileName = 'drawing-2d.dxf') {
    const ctx = this._ctx;
    if (!ctx) return null;
    this._deactivateAllTools();
    const { document: cadDoc, renderModel } = this.session.createBlankDocument(fileName);
    ctx.resetNonCadModel();
    ctx.setViewerMode(VIEWER_UI_MODES.draft2d);
    ctx.renderer?.setView?.('plan');
    ctx.setActiveViewPresetUi?.('plan');
    ctx.renderer?.renderCadModel(renderModel, { autoFit: false });
    const THREE = ctx.renderer?.getThree?.() || (typeof window !== 'undefined' && window.THREE) || null;
    if (THREE && typeof ctx.renderer?.fitBox === 'function') {
      const box = new THREE.Box3(new THREE.Vector3(-1000, -1000, 0), new THREE.Vector3(7000, 4000, 0));
      ctx.renderer.fitBox(box, 0.04);
    } else {
      ctx.renderer?.fitAll?.();
    }
    ctx.selectComponent(null, null, 'new-blank-dxf');
    ctx.syncCadHud?.('', null);
    this.layerManager?.refresh?.();
    this._syncLayerPill();
    ctx.getMacroTerminal?.()?.updateBadges?.();
    ctx.setViewerStatus(`New 2D drawing (${fileName})`, 'ok');
    ctx.emitModelLoaded('new-blank-dxf', { sourceName: fileName, sourceType: 'dxf' });
    return { document: cadDoc, renderModel };
  }

  openDxf(text, sourceName) {
    const ctx = this._ctx;
    if (!ctx) return null;
    this._deactivateAllTools();
    const { document: cadDoc, renderModel } = this.session.loadDxf(text, sourceName);
    ctx.resetNonCadModel();
    ctx.setViewerMode(VIEWER_UI_MODES.draft2d);
    ctx.renderer?.renderCadModel(renderModel, { autoFit: true });
    ctx.setActiveViewPresetUi?.('plan');
    ctx.selectComponent(null, null, 'file-import');
    ctx.syncCadHud?.('', null);
    this.layerManager?.refresh?.();
    this._syncLayerPill();
    ctx.getMacroTerminal?.()?.updateBadges?.();
    const count = cadDoc.entities.length;
    ctx.setViewerStatus(`${count} CAD entities loaded (${renderModel.primitives.length} primitives)`, 'ok');
    ctx.emitModelLoaded('file-import', { sourceName, sourceType: 'dxf', entityCount: count, primitiveCount: renderModel.primitives.length });
    return { document: cadDoc, renderModel };
  }

  saveDxf(fileName = null) {
    if (!this.hasDocument()) return false;
    const out = this.session.saveDxf(fileName);
    this._ctx?.setViewerStatus(out.delivery==='download-failed' ? `DXF bytes prepared; download failed: ${out.error}` : `DXF ${out.delivery==='download-initiated'?'download requested':'bytes prepared'} (${out.fileName})`,out.delivery==='download-failed'?'error':'ok');
    return out;
  }

  undo() {
    if (!this.hasDocument()) return null;
    const res = this.session.undo();
    if (!res) {
      this._ctx?.setViewerStatus('Nothing to undo', 'idle');
      return null;
    }
    this._afterHistoryStep(res, 'Undo applied');
    return res;
  }

  redo() {
    if (!this.hasDocument()) return null;
    const res = this.session.redo();
    if (!res) {
      this._ctx?.setViewerStatus('Nothing to redo', 'idle');
      return null;
    }
    this._afterHistoryStep(res, 'Redo applied');
    return res;
  }

  _afterHistoryStep(res, message) {
    const changed=res.changeSet,local=Boolean(changed?.affectedIds?.length&&!changed.resources?.length);
    this._ctx?.renderer?.renderCadModel?.(res.renderModel, { autoFit: false,incremental:local,affectedSourceIds:local?changed.affectedIds:null,deferFrame:local });
    this._ctx?.renderer?.highlightEntityIds?.([]);
    this.session.selectionManager?.clear?.();
    this.gripController?.clearSelection?.();
    this.inspectorController?.renderSelection([]);
    this.layerManager?.refreshIfOpen?.();
    this._ctx?.setViewerStatus(message, 'ok');
    this._ctx?.syncCadHud?.('', null);
  }

  activateDraftTool(tool, opts) {
    this._deactivateAllTools('draft');
    const res = this.draftController?.activateTool(tool, opts);
    this._ctx?.setActiveToolUi?.(String(tool || '').toLowerCase());
    this._ctx?.syncCadHud?.('', String(tool || '').toLowerCase(), { reopen: true });
    return res;
  }
  activateInsertTool(component, opts) {
    this._deactivateAllTools('insert');
    const res = this.insertController?.activateTool(component, opts);
    this._ctx?.setActiveToolUi?.(String(component || '').toLowerCase());
    this._ctx?.syncCadHud?.('', String(component || '').toUpperCase(), { reopen: true });
    return res;
  }
  activateAnnotateTool(tool, opts) {
    this._deactivateAllTools('annotate');
    const res = this.annotateController?.activateTool(tool, opts);
    this._ctx?.setActiveToolUi?.(String(tool || '').toLowerCase().replace(/_/g, '-'));
    this._ctx?.syncCadHud?.('', String(tool || '').toLowerCase(), { reopen: true });
    return res;
  }
  activateModifyTool(tool, meta) {
    if (tool === 'OCR_CONVERT') return this.activateOcrConvertTool(meta);
    this._deactivateAllTools('modify');
    if (tool === 'DELETE' && (this.session.selectionManager?.count || 0) > 0) {
      const delRes = this.modifyController?.deleteSelection?.();
      this._ctx?.clearActiveToolUi?.();
      this._ctx?.syncCadHud?.('', null);
      return delRes;
    }
    if (MODIFY_TOOLS.has(tool)) {
      const ok = this.modifyController?.activateTool(tool, meta);
      if (this.modifyController?.isToolActive?.()) {
        this._ctx?.setActiveToolUi?.(String(tool || '').toLowerCase().replace(/_/g, '-'));
        this._ctx?.syncCadHud?.('', tool, { reopen: true });
      } else {
        this._ctx?.clearActiveToolUi?.();
        this._ctx?.syncCadHud?.('', null);
      }
      return ok;
    }
    return false;
  }

  copySelection() { return copySelectionOp(this); }
  cutSelection() { return cutSelectionOp(this); }
  createBlockFromSelection(name, basePoint = null, opts = {}) { return createBlockFromSelectionOp(this, name, basePoint, opts); }
  activateBlockInsertTool(name = null, opts = {}) {
    this._deactivateAllTools('insert');
    const blocks = this.session?.document?.blocks ? Object.keys(this.session.document.blocks).filter((n) => !String(n).startsWith('*')) : [];
    const targetName = name || blocks[0] || '';
    if (!targetName) {
      this._ctx?.clearActiveToolUi?.();
      this._ctx?.setViewerStatus('BLOCK: No named blocks in drawing yet (right-click selection -> Create Block)', 'idle');
      return false;
    }
    const res = this.insertController?.activateBlockTool?.(targetName, opts);
    this._ctx?.setActiveToolUi?.('block');
    this._ctx?.syncCadHud?.('', 'BLOCK', { reopen: true });
    return res;
  }
  isolateSelectedLayers() { return runQuickLayerActionOp(this, 'LAYISO'); }
  turnOffSelectedLayers() { return runQuickLayerActionOp(this, 'LAYOFF'); }
  turnAllLayersOn() { return runQuickLayerActionOp(this, 'LAYON'); }
  makeEntityLayerCurrent() { return runQuickLayerActionOp(this, 'LAYCUR'); }
  pasteClipboard() { return pasteClipboardOp(this, pasteCutSnapshotsOp); }
  _applySelection(entities, label) { return applySelectionOp(this, entities, label); }
  handleShortcutKey(key, shiftKey = false) {
    if (key === 'a' && !this.isAnyToolActive()) return (this.selectAllVisible(), true);
    if (key === 'z' && !shiftKey) return (this.undo(), true);
    if (key === 'y' || (key === 'z' && shiftKey)) return (this.redo(), true);
    if (key === 'c' && !this.isAnyToolActive()) return Boolean(this.copySelection());
    if (key === 'x' && !this.isAnyToolActive()) return Boolean(this.cutSelection());
    if (key === 'v' && !this.isAnyToolActive()) return Boolean(this.pasteClipboard());
    if (key === 's') return (this.saveDxf(), true);
    return false;
  }
  clearSelection() { return applySelectionOp(this, [], 'Selection cleared'); }
  zoomToSelection() { return zoomToSelectionOp(this); }
  editTextEntity(entity, screenPos) { return openInlineTextEditForEntity(this, entity, screenPos); }
  selectAllVisible() { return selectAllVisibleOp(this); }
  selectSimilar(seedEntity = null) { return selectSimilarOp(this, seedEntity, collectSimilarEntities); }

  activateOcrConvertTool(opts = {}) {
    if (!this.hasDocument()) return false;
    this._deactivateAllTools('ocr');
    const ok = this.ocrConvertController?.activate(opts);
    if (ok) { this._ctx?.setActiveToolUi?.('ocr-convert'); this._ctx?.syncCadHud?.('', 'OCR_CONVERT', { reopen: true }); }
    return ok;
  }
  destroy() {
    this._inputRouter?.destroy?.(); this._inputRouter = null; this._detachTextDblClick?.(); this._detachTextDblClick = null;
    const layerPill = byId(VIEWER_UI_IDS.activeLayerPill);
    if (layerPill && this._onLayerPillClick) layerPill.removeEventListener('click', this._onLayerPillClick);
    this._onLayerPillClick = null; this._unsubSession?.(); this._unsubSession = null;
    this._panArbitrator?.destroy?.(); this._panArbitrator = null;
    this.contextMenu?.destroy?.(); this.contextMenu = null; this.viewCube?.destroy?.(); this.viewCube = null;
    this.hoverController?.destroy?.(); this.hoverController?.detach?.(); this.hoverController = null;
    this.gripController?.destroy?.(); this.gripController = null; if(this.gripOverlay)this._ctx?.renderer?.removeOverlayGroup?.(this.gripOverlay.group); this.gripOverlay?.destroy?.(); this.gripOverlay = null;
    this.modifyController?.destroy?.(); this.modifyController = null; this.layerManager?.destroy?.(); this.layerManager = null;
    this.draftController?.destroy?.(); this.draftController = null; this.marqueeController?.destroy?.(); this.marqueeController = null;
    this.inspectorController?.destroy?.();this.inspectorController = null; this.insertController?.destroy?.(); this.insertController = null;
    this.annotateController?.destroy?.(); this.annotateController = null;
    this.ocrConvertController?.destroy?.(); this.ocrConvertController = null;
    this.commandBar?.destroy?.(); this.commandBar = null; this.session?.clear?.(); this._ctx = null; this._exposeWindowRefs(false);
  }
}

export function createViewerCadCoordinator() {
  return new ViewerCadCoordinator();
}

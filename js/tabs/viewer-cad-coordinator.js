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
import { CadInsertController } from '../renderer/cad-insert-controller.js';
import { CadAnnotateController } from '../renderer/cad-annotate-controller.js';
import { renderPanel } from '../ui/component-panel.js';
import { VIEWER_UI_MODES } from '../ui/viewer-ui-state.js';
import { VIEWER_UI_IDS, byId } from '../ui/viewer-ui-contract.js';
import { CadCommandBar } from '../ui/cad/cad-command-bar.js';
import { CopyEntitiesCommand } from '../../core/commands/cad/index.js';
import { collectVisibleEntities, collectSimilarEntities } from '../ui/cad/cad-selection-helpers.js';
import {
  createBlockFromSelectionOp,
  cutSelectionOp,
  pasteCutSnapshotsOp,
  runQuickLayerActionOp,
} from '../ui/cad/cad-layer-quick-ops.js';

const MODIFY_TOOLS = new Set([
  'MOVE', 'STRETCH', 'ROTATE', 'SCALE', 'COPY', 'MIRROR',
  'BREAK', 'JOIN', 'AUTO_BEND', 'AUTO_TEE',
  'FILLET', 'CHAMFER', 'OFFSET', 'TRIM', 'EXTEND',
  'EXPLODE', 'MATCHPROP', 'DIST',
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
    this.inspectorController = null;
    this.insertController = null;
    this.annotateController = null;
    this.commandBar = null;
    this._ctx = null;
    this._snapController = null;
    this._keyHandler = null;
    this._unsubSession = null;
    this._clipboardIds = [];
    this._clipboardCutSnapshots = [];
    this._pasteCount = 0;
  }

  _handlePromptChange(prompt) {
    if (!this._ctx) return;
    this.commandBar?.setPrompt(this.isAnyToolActive() ? prompt : '');
    if (prompt) {
      this._ctx.setViewerStatus(prompt, 'active');
    } else {
      this._ctx.setViewerStatus('Ready', 'idle');
      if (!this.isAnyToolActive()) this._ctx.clearActiveToolUi?.();
    }
  }

  init(ctx) {
    this._ctx = ctx;
    const { container, sidePanel, renderer, selectComponent, setViewerStatus, emit } = ctx;
    const THREE = renderer?.getThree?.() || (typeof window !== 'undefined' && window.THREE) || null;
    const onPromptChange = (p) => this._handlePromptChange(p);

    this.gripOverlay = new CadGripOverlay(THREE);
    renderer.addOverlayGroup?.(this.gripOverlay.group);

    this.gripController = new CadGripController({
      container, renderer, overlay: this.gripOverlay, cadSession: this.session,
      onDeselect: () => selectComponent(null, null, 'grip-escape'), emit,
    });
    this.modifyController = new CadModifyController({
      container, renderer, cadSession: this.session,
      overlay: this.gripOverlay, gripController: this.gripController,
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
      onPromptChange, emit,
    });
    this.inspectorController = new CadInspectorController({
      container: sidePanel, renderer, cadSession: this.session,
      gripController: this.gripController, emit,
    });
    this.marqueeController = new CadMarqueeController({
      container, renderer, cadSession: this.session,
      gripController: this.gripController, draftController: this.draftController, modifyController: this.modifyController,
      onSelectionChange: (ids, entities) => {
        renderer?.highlightEntityIds?.(ids);
        this.inspectorController?.renderSelection(entities);
        setViewerStatus(ids.length ? `Selected ${ids.length} entities` : 'Selection cleared', 'idle');
      }, emit,
    });
    this.insertController = new CadInsertController({
      container, renderer, cadSession: this.session,
      onPromptChange, emit,
    });
    this.annotateController = new CadAnnotateController({
      container, renderer, cadSession: this.session, gripController: this.gripController,
      onPromptChange, emit,
    });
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
      if (reason === 'active-layer' || reason === 'clear' || reason === 'load' || reason === 'save') {
        this._syncLayerPill();
        return;
      }
      if (reason === 'execute' || reason === 'undo' || reason === 'redo') {
        if (this.session.document && !this.session.document.getLayer?.(this.session.activeLayer)) {
          this.session.activeLayer = '0';
        }
        const current = (this.inspectorController?.selectedEntities || [])
          .map((e) => this.session.getEntity(e.id))
          .filter((e) => e && !e.state?.deleted);
        this.inspectorController?.renderSelection(current);
        this.layerManager?.refresh?.();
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

    this._bindGlobalShortcuts();
    this._exposeWindowRefs(true);
  }

  _bindGlobalShortcuts() {
    if (typeof window === 'undefined') return;
    this._keyHandler = (ev) => {
      if (!this.hasDocument()) return;
      const fnKey = String(ev.key || '').toUpperCase();
      const tag = document.activeElement?.tagName?.toUpperCase();
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (fnKey === 'F8') {
        ev.preventDefault();
        this.toggleOrtho();
        return;
      }
      if (fnKey === 'F10') {
        ev.preventDefault();
        this.togglePolar();
        return;
      }
      if (fnKey === 'F3' && !isInput) {
        ev.preventDefault();
        this.toggleSnap();
        return;
      }
      if (isInput) return;
      const mod = ev.ctrlKey || ev.metaKey;
      if (!mod) return;
      const key = String(ev.key || '').toLowerCase();
      if (key === 'a' && !this.isAnyToolActive()) {
        ev.preventDefault();
        this.selectAllVisible();
      } else if (key === 'z' && !ev.shiftKey) {
        ev.preventDefault();
        this.undo();
      } else if (key === 'y' || (key === 'z' && ev.shiftKey)) {
        ev.preventDefault();
        this.redo();
      } else if (key === 'c' && !this.isAnyToolActive()) {
        if (this.copySelection()) ev.preventDefault();
      } else if (key === 'x' && !this.isAnyToolActive()) {
        if (this.cutSelection()) ev.preventDefault();
      } else if (key === 'v' && !this.isAnyToolActive()) {
        if (this.pasteClipboard()) ev.preventDefault();
      } else if (key === 's') {
        ev.preventDefault();
        this.saveDxf();
      }
    };
    window.addEventListener('keydown', this._keyHandler);
  }

  _exposeWindowRefs(active) {
    if (typeof window === 'undefined') return;
    window.__cadSession = active ? this.session : null;
    window.__cadGripController = active ? this.gripController : null;
    window.__cadGripOverlay = active ? this.gripOverlay : null;
    window.__cadModifyController = active ? this.modifyController : null;
    window.__cadDraftController = active ? this.draftController : null;
    window.__cadMarqueeController = active ? this.marqueeController : null;
    window.__cadInspectorController = active ? this.inspectorController : null;
    window.__cadInsertController = active ? this.insertController : null;
    window.__cadAnnotateController = active ? this.annotateController : null;
  }

  hasDocument() { return Boolean(this.session?.hasDocument?.()); }
  getEntity(entityId) { return this.session?.getEntity?.(entityId) || null; }
  getRenderPrimitive(id) { return this.session?.getRenderPrimitive?.(id) || null; }
  isAnyToolActive() {
    return Boolean(
      this.gripController?.isInteractionActive?.() ||
      this.modifyController?.isToolActive?.() ||
      this.draftController?.isToolActive?.() ||
      this.insertController?.isToolActive?.() ||
      this.annotateController?.isToolActive?.() ||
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

  _deactivateAllTools(except = null) {
    if (except !== 'draft') {
      this.draftController?.deactivateTool?.();
      this.draftController?.cancel?.();
    }
    if (except !== 'insert') {
      this.insertController?.deactivateTool?.();
      this.insertController?.cancel?.();
    }
    if (except !== 'annotate') {
      this.annotateController?.cancelTool?.();
      this.annotateController?.cancel?.();
    }
    if (except !== 'modify') {
      this.modifyController?.cancelTool?.();
      this.modifyController?.cancel?.();
    }
  }

  newBlankDocument(fileName = 'drawing-2d.dxf') {
    const ctx = this._ctx;
    if (!ctx) return null;
    this._deactivateAllTools();
    const { document: cadDoc, renderModel } = this.session.createBlankDocument(fileName);
    ctx.resetNonCadModel();
    ctx.setViewerMode(VIEWER_UI_MODES.draft2d);
    ctx.renderer?.setView?.('plan');
    ctx.renderer?.renderCadModel(renderModel, { autoFit: false });
    const THREE = ctx.renderer?.getThree?.() || (typeof window !== 'undefined' && window.THREE) || null;
    if (THREE && typeof ctx.renderer?.fitBox === 'function') {
      const box = new THREE.Box3(new THREE.Vector3(-1000, -1000, 0), new THREE.Vector3(7000, 4000, 0));
      ctx.renderer.fitBox(box, 0.04);
    } else {
      ctx.renderer?.fitAll?.();
    }
    ctx.selectComponent(null, null, 'new-blank-dxf');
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
    ctx.selectComponent(null, null, 'file-import');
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
    this._ctx?.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    this._ctx?.renderer?.highlightEntityIds?.([]);
    this.session.selectionManager?.clear?.();
    this.gripController?.clearSelection?.();
    this.inspectorController?.renderSelection([]);
    this.layerManager?.refresh?.();
    this._ctx?.setViewerStatus(message, 'ok');
  }

  activateDraftTool(tool, opts) {
    this._deactivateAllTools('draft');
    const res = this.draftController?.activateTool(tool, opts);
    this._ctx?.setActiveToolUi?.(String(tool || '').toLowerCase());
    return res;
  }
  activateInsertTool(component, opts) {
    this._deactivateAllTools('insert');
    const res = this.insertController?.activateTool(component, opts);
    this._ctx?.setActiveToolUi?.(String(component || '').toLowerCase());
    return res;
  }
  activateAnnotateTool(tool, opts) {
    this._deactivateAllTools('annotate');
    const res = this.annotateController?.activateTool(tool, opts);
    this._ctx?.setActiveToolUi?.(String(tool || '').toLowerCase().replace(/_/g, '-'));
    return res;
  }
  activateModifyTool(tool, meta) {
    this._deactivateAllTools('modify');
    if (tool === 'DELETE') {
      const delRes = this.modifyController?.deleteSelection?.();
      this._ctx?.clearActiveToolUi?.();
      return delRes;
    }
    if (MODIFY_TOOLS.has(tool)) {
      const ok = this.modifyController?.activateTool(tool, meta);
      if (this.modifyController?.isToolActive?.()) {
        this._ctx?.setActiveToolUi?.(String(tool || '').toLowerCase().replace(/_/g, '-'));
      } else {
        this._ctx?.clearActiveToolUi?.();
      }
      return ok;
    }
    return false;
  }

  copySelection() {
    if (!this.hasDocument()) return false;
    const ids = (this.session.selectionManager?.getIds() || []).filter((id) => this.session.getEntity(id));
    if (!ids.length) { this._ctx?.setViewerStatus('Select entities before copying (Ctrl+C)', 'idle'); return false; }
    this._clipboardCutSnapshots = [];
    this._clipboardIds = [...ids];
    this._pasteCount = 0;
    this._ctx?.setViewerStatus(`Copied ${ids.length} entity(s) to clipboard`, 'ok');
    return true;
  }
  cutSelection() { return cutSelectionOp(this); }
  createBlockFromSelection(name, basePoint = null, opts = {}) { return createBlockFromSelectionOp(this, name, basePoint, opts); }
  activateBlockInsertTool(name, opts = {}) { this._deactivateAllTools('insert'); return this.insertController?.activateBlockTool?.(name, opts); }
  isolateSelectedLayers() { return runQuickLayerActionOp(this, 'LAYISO'); }
  turnOffSelectedLayers() { return runQuickLayerActionOp(this, 'LAYOFF'); }
  turnAllLayersOn() { return runQuickLayerActionOp(this, 'LAYON'); }
  makeEntityLayerCurrent() { return runQuickLayerActionOp(this, 'LAYCUR'); }
  pasteClipboard() {
    if (this._clipboardCutSnapshots?.length) return pasteCutSnapshotsOp(this);
    if (!this.hasDocument() || !this._clipboardIds.length) return false;
    const validIds = this._clipboardIds.filter((id) => {
      const e = this.session.getEntity(id);
      return e && !e.state?.deleted;
    });
    if (!validIds.length) return false;
    const offset = (++this._pasteCount) * 250;
    const cmd = new CopyEntitiesCommand(validIds, offset, offset);
    const res = this.session.executeCommand(cmd);
    this._ctx?.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
    const clones = cmd.createdEntities || [];
    if (clones.length) {
      const cloneIds = clones.map((c) => c.id);
      this.session.selectionManager?.select(cloneIds);
      this.gripController?.setSelectedEntities(clones, this.session.document);
      this._ctx?.renderer?.highlightEntityIds?.(cloneIds);
      this.inspectorController?.renderSelection(clones);
    }
    this._ctx?.setViewerStatus(`Pasted ${clones.length} entity(s)`, 'ok');
    return clones;
  }

  _applySelection(entities, label) {
    const ids = entities.map((e) => e.id);
    this.session.selectionManager?.select?.(ids);
    this.gripController?.setSelectedEntities?.(entities, this.session.document);
    this._ctx?.renderer?.highlightEntityIds?.(ids);
    this.inspectorController?.renderSelection?.(entities);
    this._ctx?.setViewerStatus(label, ids.length ? 'ok' : 'idle');
    return entities;
  }

  selectAllVisible() {
    if (!this.hasDocument()) return [];
    const visible = collectVisibleEntities(this.session.document);
    return this._applySelection(visible, `Selected ${visible.length} visible entity(s)`);
  }

  selectSimilar(seedEntity = null) {
    if (!this.hasDocument()) return [];
    const doc = this.session.document;
    let seed = seedEntity;
    if (!seed) {
      const firstId = this.session.selectionManager?.getIds?.()?.[0];
      seed = firstId ? this.session.getEntity(firstId) : null;
    }
    if (!seed || seed.state?.deleted) {
      this._ctx?.setViewerStatus('SELECTSIMILAR: Select or click a source entity first', 'idle');
      return [];
    }
    const seedType = String(seed.type || '').toUpperCase();
    const seedLayer = String(seed.layerId || '0');
    const matched = collectSimilarEntities(doc, seed);
    return this._applySelection(matched, `SELECTSIMILAR: ${matched.length} ${seedType} on layer '${seedLayer}'`);
  }

  destroy() {
    if (typeof window !== 'undefined' && this._keyHandler) {
      window.removeEventListener('keydown', this._keyHandler);
    }
    const layerPill = byId(VIEWER_UI_IDS.activeLayerPill);
    if (layerPill && this._onLayerPillClick) {
      layerPill.removeEventListener('click', this._onLayerPillClick);
    }
    this._onLayerPillClick = null;
    this._keyHandler = null;
    this._unsubSession?.();
    this._unsubSession = null;
    this.gripController?.destroy?.(); this.gripController = null;
    this.gripOverlay?.destroy?.(); this.gripOverlay = null;
    this.modifyController?.destroy?.(); this.modifyController = null;
    this.layerManager?.close?.(); this.layerManager = null;
    this.draftController?.destroy?.(); this.draftController = null;
    this.marqueeController?.destroy?.(); this.marqueeController = null;
    this.inspectorController = null;
    this.insertController?.destroy?.(); this.insertController = null;
    this.annotateController?.destroy?.(); this.annotateController = null;
    this.commandBar?.destroy?.(); this.commandBar = null;
    this.session?.clear?.();
    this._ctx = null;
    this._exposeWindowRefs(false);
  }
}

export function createViewerCadCoordinator() {
  return new ViewerCadCoordinator();
}

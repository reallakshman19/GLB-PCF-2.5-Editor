/**
 * js/renderer/cad-marquee-controller.js
 *
 * Canvas Marquee Selection Controller for 2D CAD drafting.
 * Supports:
 * - Left-to-Right Drag: Solid blue Window selection (strictly fully enclosed entities).
 * - Right-to-Left Drag: Dashed green Crossing selection (intersecting or enclosed entities).
 * - Shift-key toggle / additive multiselect mode.
 * - Integration with DxfSpatialIndex, SelectionManager, and CadGripController.
 */

import { SELECTION_MODES } from '../../core/selection/selection-manager.js';

export class CadMarqueeController {
  /**
   * @param {Object} options
   * @param {HTMLElement} [options.container] Canvas DOM container
   * @param {import('./scene-renderer.js').SceneRenderer} [options.renderer]
   * @param {import('../ui/cad/cad-document-session.js').CadDocumentSession} [options.cadSession]
   * @param {import('./cad-grip-controller.js').CadGripController} [options.gripController]
   * @param {import('./cad-draft-controller.js').CadDraftController} [options.draftController]
   * @param {import('./cad-modify-controller.js').CadModifyController} [options.modifyController]
   * @param {Function} [options.onSelectionChange] Callback(selectedIds, selectedEntities)
   * @param {Function} [options.emit] Custom event emitter
   */
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    gripController = null,
    draftController = null,
    modifyController = null,
    insertController = null,
    annotateController = null,
    hoverController = null,
    isSpacePanning = null,
    standaloneKeyEvents = true,
    onSelectionChange = null,
    emit = null,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.gripController = gripController;
    this.draftController = draftController;
    this.modifyController = modifyController;
    this.insertController = insertController;
    this.annotateController = annotateController;
    this.hoverController = hoverController;
    this.isSpacePanning = isSpacePanning || (() => false);
    this._standaloneKeyEvents = standaloneKeyEvents !== false;
    this.onSelectionChange = onSelectionChange || (() => {});
    this.emit = emit || (() => {});

    this.isDragging = false;
    this.startScreen = null;
    this.startNdc = null;
    this.startWorld = null;
    this.isWindowMode = true; // true = Left-to-Right (Window), false = Right-to-Left (Crossing)
    this.marqueeEl = null;
    this._suppressClickUntil = 0;

    this._boundHandlers = null;

    if (this.container) {
      this._createMarqueeElement();
      this.attachEvents(this.container);
    }
  }

  _createMarqueeElement() {
    if (!this.container || typeof document === 'undefined') return;
    this.marqueeEl = document.createElement('div');
    this.marqueeEl.className = 'cad-marquee-box';
    Object.assign(this.marqueeEl.style, {
      position: 'absolute',
      pointerEvents: 'none',
      display: 'none',
      zIndex: '40',
      boxSizing: 'border-box',
    });
    this.container.appendChild(this.marqueeEl);
  }

  attachEvents(container) {
    if (!container || typeof window === 'undefined') return;
    this.detachEvents();
    this.container = container;
    if (!this.marqueeEl) this._createMarqueeElement();

    const onPointerDown = (ev) => this.handlePointerDown(ev);
    const onPointerMove = (ev) => this.handlePointerMove(ev);
    const onPointerUp = (ev) => this.handlePointerUp(ev);
    const onCancel = () => this._cancelDrag();
    const onKeyDown = (ev) => this.handleKeyDown(ev);

    container.addEventListener('pointerdown', onPointerDown, true);
    container.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    if (this._standaloneKeyEvents) window.addEventListener('keydown', onKeyDown);

    this._boundHandlers = { onPointerDown, onPointerMove, onPointerUp, onCancel, onKeyDown };
  }

  detachEvents() {
    if (!this._boundHandlers) return;
    const { onPointerDown, onPointerMove, onPointerUp, onCancel, onKeyDown } = this._boundHandlers;
    if (this.container) {
      this.container.removeEventListener('pointerdown', onPointerDown, true);
      this.container.removeEventListener('pointermove', onPointerMove);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
      window.removeEventListener('keydown', onKeyDown);
    }
    this._boundHandlers = null;
    if (this.marqueeEl && this.marqueeEl.parentNode) {
      this.marqueeEl.parentNode.removeChild(this.marqueeEl);
      this.marqueeEl = null;
    }
  }

  _cancelDrag() {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.startScreen = null;
    this.startNdc = null;
    this.startWorld = null;
    if (this.marqueeEl) this.marqueeEl.style.display = 'none';
    if (this.container) this.container.style.cursor = '';
    if (this.renderer?._controls && !this.renderer?._viewLocked) {
      this.renderer._controls.enabled = true;
    }
  }

  _isSelectToolIdle() {
    return !(
      this.draftController?.isToolActive?.() ||
      this.insertController?.isToolActive?.() ||
      this.annotateController?.isToolActive?.() ||
      this.modifyController?.isToolActive?.() ||
      this.gripController?.isInteractionActive?.()
    );
  }

  handleKeyDown(ev) {
    if (ev.key !== 'Escape' || !this.cadSession?.hasDocument?.()) return;
    const tag = document?.activeElement?.tagName?.toUpperCase?.() || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (this.isDragging) {
      this._cancelDrag();
      ev.preventDefault?.();
      return;
    }
    if (!this._isSelectToolIdle()) return;
    const selManager = this.cadSession.selectionManager;
    if (selManager && selManager.count > 0) {
      selManager.clear();
      this.gripController?.clearSelection?.();
      this.onSelectionChange([], []);
      ev.preventDefault?.();
    }
  }

  _getNdc(ev) {
    if (!this.container) return null;
    const rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((ev.clientX - rect.left) / rect.width) * 2 - 1,
      y: -((ev.clientY - rect.top) / rect.height) * 2 + 1,
      rect,
    };
  }

  _pickWorldPoint(ev, planeZ = 0) {
    const ndc = this._getNdc(ev);
    if (!ndc || !this.renderer?.pickPlane) return null;
    return this.renderer.pickPlane(ndc.x, ndc.y, planeZ);
  }

  handlePointerDown(ev) {
    if (ev.button !== 0 || !this.cadSession?.hasDocument?.() || this.isSpacePanning?.()) return;
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar, .cad-context-menu')) return;

    // Yield precedence to active drafting, insert, annotate, or pick-first modify tools
    if (this.draftController?.isToolActive?.()) return;
    if (this.insertController?.isToolActive?.()) return;
    if (this.annotateController?.isToolActive?.()) return;
    if (this.modifyController?.isToolActive?.() && (!this.modifyController.transformController?.activeTool || this.modifyController.step > 0)) return;

    // Yield precedence to unmodified grip interactions (Shift/Alt always toggle/subtract selection)
    if (this.gripController?.isInteractionActive?.() || (!(ev.shiftKey || ev.altKey) && this.gripController?.hoveredGrip)) return;

    const ndc = this._getNdc(ev);
    if (!ndc) return;
    const screenX = ev.clientX - ndc.rect.left;
    const screenY = ev.clientY - ndc.rect.top;
    const worldPt = this._pickWorldPoint(ev, 0);

    this.isDragging = true;
    this.startScreen = { x: screenX, y: screenY };
    this.startNdc = { x: ndc.x, y: ndc.y };
    this.startWorld = worldPt ? { ...worldPt } : null;
    this.hoverController?.clear?.();
    if (this.container) this.container.style.cursor = 'crosshair';

    if (this.renderer?._controls) {
      this.renderer._controls.enabled = false;
    }
    ev.stopPropagation?.();

    try {
      this.container.setPointerCapture?.(ev.pointerId);
    } catch (_) {}
  }

  handlePointerMove(ev) {
    if (!this.isDragging || !this.startScreen || !this.marqueeEl) return;

    const rect = this.container.getBoundingClientRect();
    const currX = ev.clientX - rect.left;
    const currY = ev.clientY - rect.top;

    const minX = Math.min(this.startScreen.x, currX);
    const maxX = Math.max(this.startScreen.x, currX);
    const minY = Math.min(this.startScreen.y, currY);
    const maxY = Math.max(this.startScreen.y, currY);

    const width = maxX - minX;
    const height = maxY - minY;

    if (width < 3 && height < 3) {
      this.marqueeEl.style.display = 'none';
      return;
    }

    // Direction detection: Left-to-Right = Window (blue), Right-to-Left = Crossing (green)
    const isWindow = currX >= this.startScreen.x;
    this.isWindowMode = isWindow;
    const isRemove = Boolean(ev.altKey);

    Object.assign(this.marqueeEl.style, {
      display: 'block',
      left: `${minX}px`,
      top: `${minY}px`,
      width: `${width}px`,
      height: `${height}px`,
      border: isRemove
        ? '1.5px dashed #ef4444'
        : (isWindow ? '1.5px solid #2563eb' : '1.5px dashed #16a34a'),
      backgroundColor: isRemove
        ? 'rgba(239, 68, 68, 0.14)'
        : (isWindow ? 'rgba(37, 99, 235, 0.16)' : 'rgba(22, 163, 74, 0.16)'),
    });
  }

  consumePostDragClick() {
    if (Date.now() <= this._suppressClickUntil) {
      this._suppressClickUntil = 0;
      return true;
    }
    this._suppressClickUntil = 0;
    return false;
  }

  _isPlanView() {
    const cam = this.renderer?._camera;
    const THREE = this.renderer?.getThree?.();
    if (!cam?.getWorldDirection || !THREE?.Vector3) return true;
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    return Math.abs(dir.z) >= 0.7;
  }

  handlePointerUp(ev) {
    if (!this.isDragging) return;
    this.isDragging = false;
    if (this.marqueeEl) this.marqueeEl.style.display = 'none';
    if (this.container) this.container.style.cursor = '';
    if (this.renderer?._controls && !this.renderer?._viewLocked) {
      this.renderer._controls.enabled = true;
    }
    try { this.container.releasePointerCapture?.(ev.pointerId); } catch (_) {}

    const startScreen = this.startScreen;
    const startNdc = this.startNdc;
    const startWorld = this.startWorld;
    this.startScreen = null;
    this.startNdc = null;
    this.startWorld = null;
    if (!startScreen) return;

    const ndc = this._getNdc(ev);
    const rect = ndc?.rect || this.container.getBoundingClientRect();
    const currX = ev.clientX - rect.left;
    const currY = ev.clientY - rect.top;
    const selManager = this.cadSession?.selectionManager;
    const spatialIndex = this.cadSession?.spatialIndex;
    const distPx = Math.hypot(currX - startScreen.x, currY - startScreen.y);

    if (distPx < 4) {
      const hoverId = this.hoverController?.getActiveHoverId?.() || null;
      const isPlan = this._isPlanView();
      const pickPt = isPlan ? (this._pickWorldPoint(ev, 0) || startWorld) : null;
      let hitId = hoverId;
      if (!hitId && isPlan && pickPt && spatialIndex) {
        const cam = this.renderer?._camera;
        const tol = cam?.isOrthographicCamera
          ? Math.max((9 * ((cam.top - cam.bottom) / (cam.zoom || 1))) / Math.max(rect.height, 1), 1)
          : Math.max((cam?.position?.distanceTo?.(this.renderer?._controls?.target) || 500) * 0.015, 2);
        const hits = spatialIndex.searchPoint(pickPt.x, pickPt.y, tol, { preferSmallest: true });
        if (hits.length > 0) hitId = hits[0];
      }
      if (!hitId && !isPlan && ndc && spatialIndex?.searchProjectedPoint && this.renderer?.projectWorldToNdc) {
        const ndcTol = Math.max(24 / Math.max(Math.min(rect.width, rect.height), 1), 0.025);
        const hits = spatialIndex.searchProjectedPoint(
          ndc,
          (x, y, z) => this.renderer.projectWorldToNdc(x, y, z),
          ndcTol,
          { preferSmallest: true }
        );
        if (hits.length > 0) hitId = hits[0];
      }
      if (!hitId && ndc && this.renderer?.pick) {
        const meshHit = this.renderer.pick(ndc.x, ndc.y);
        hitId = meshHit?.comp?.sourceEntityId || meshHit?.comp?.id || null;
      }
      this._suppressClickUntil = Date.now() + 250;
      if (hitId && selManager) {
        const clickMode = ev.altKey
          ? SELECTION_MODES.REMOVE
          : (ev.shiftKey ? SELECTION_MODES.TOGGLE : SELECTION_MODES.SET);
        selManager.select([hitId], clickMode);
        const selectedIds = selManager.getIds();
        const selectedEntities = selectedIds.map((id) => this.cadSession.getEntity(id)).filter(Boolean);
        this.gripController?.setSelectedEntities(selectedEntities, this.cadSession.document);
        this.onSelectionChange(selectedIds, selectedEntities);
        return;
      }
      if (!ev.shiftKey && !ev.altKey) {
        selManager?.clear?.();
        this.gripController?.clearSelection?.();
        this.onSelectionChange([], []);
      }
      return;
    }

    this._suppressClickUntil = Date.now() + 300;
    const endWorld = this._pickWorldPoint(ev, 0);
    const mode = ev.altKey
      ? SELECTION_MODES.REMOVE
      : (ev.shiftKey ? SELECTION_MODES.ADD : SELECTION_MODES.SET);
    let box = null;

    if (selManager && spatialIndex) {
      if (startWorld && endWorld && this._isPlanView()) {
        box = {
          minX: Math.min(startWorld.x, endWorld.x),
          maxX: Math.max(startWorld.x, endWorld.x),
          minY: Math.min(startWorld.y, endWorld.y),
          maxY: Math.max(startWorld.y, endWorld.y),
        };
        if (this.isWindowMode) selManager.selectWindow(box, spatialIndex, { mode });
        else selManager.selectCrossing(box, spatialIndex, { mode });
      } else if (startNdc && ndc && spatialIndex.searchProjectedBox && this.renderer?.projectWorldToNdc) {
        const ndcRect = {
          minX: Math.min(startNdc.x, ndc.x),
          maxX: Math.max(startNdc.x, ndc.x),
          minY: Math.min(startNdc.y, ndc.y),
          maxY: Math.max(startNdc.y, ndc.y),
        };
        const projectFn = (x, y, z) => this.renderer.projectWorldToNdc(x, y, z);
        const ids = spatialIndex.searchProjectedBox(ndcRect, projectFn, this.isWindowMode);
        selManager.select(ids, mode);
        box = {
          mode: 'projected-ndc',
          ndcRect,
          contains: (pt) => {
            const q = projectFn(pt?.x ?? 0, pt?.y ?? 0, pt?.z ?? 0);
            return Boolean(q && q.x >= ndcRect.minX - 1e-9 && q.x <= ndcRect.maxX + 1e-9 && q.y >= ndcRect.minY - 1e-9 && q.y <= ndcRect.maxY + 1e-9);
          },
        };
      }

      const selectedIds = selManager.getIds();
      const selectedEntities = selectedIds.map((id) => this.cadSession.getEntity(id)).filter(Boolean);
      this.gripController?.setSelectedEntities(selectedEntities, this.cadSession.document);
      this.onSelectionChange(selectedIds, selectedEntities);
      const tc = this.modifyController?.transformController;
      if (tc?.activeTool === 'STRETCH' && tc.step === 0 && !this.isWindowMode && selectedIds.length > 0) {
        tc.targetEntityIds = [...selectedIds];
        tc.crossingBox = box;
      }

      this.emit('debug:trace', {
        scope: 'cad-marquee',
        event: 'MARQUEE_SELECT',
        ok: true,
        timestamp: Date.now(),
        details: {
          mode: this.isWindowMode ? 'WINDOW' : 'CROSSING',
          selectionMode: mode,
          count: selectedIds.length,
          box,
          additive: Boolean(ev.shiftKey),
        },
      });
    }
  }

  destroy() {
    this.detachEvents();
    this.marqueeEl?.remove?.();
    this.marqueeEl = null;
  }
}

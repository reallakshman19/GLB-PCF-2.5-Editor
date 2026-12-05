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
    this.onSelectionChange = onSelectionChange || (() => {});
    this.emit = emit || (() => {});

    this.isDragging = false;
    this.startScreen = null;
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

    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    this._boundHandlers = { onPointerDown, onPointerMove, onPointerUp };
  }

  detachEvents() {
    if (!this._boundHandlers) return;
    const { onPointerDown, onPointerMove, onPointerUp } = this._boundHandlers;
    if (this.container) {
      this.container.removeEventListener('pointerdown', onPointerDown);
      this.container.removeEventListener('pointermove', onPointerMove);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerup', onPointerUp);
    }
    this._boundHandlers = null;
    if (this.marqueeEl && this.marqueeEl.parentNode) {
      this.marqueeEl.parentNode.removeChild(this.marqueeEl);
      this.marqueeEl = null;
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
    if (ev.button !== 0 || !this.cadSession?.hasDocument?.()) return;
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar')) return;

    // Yield precedence to active drafting, insert, annotate, or pick-first modify tools
    if (this.draftController?.isToolActive?.()) return;
    if (this.insertController?.isToolActive?.()) return;
    if (this.annotateController?.isToolActive?.()) return;
    if (this.modifyController?.isToolActive?.() && (!this.modifyController.transformController?.activeTool || this.modifyController.step > 0)) return;

    // Yield precedence to grip interactions (hovering over grip or hot grip drag)
    if (this.gripController?.isInteractionActive?.() || this.gripController?.hoveredGrip) return;

    const rect = this.container.getBoundingClientRect();
    const screenX = ev.clientX - rect.left;
    const screenY = ev.clientY - rect.top;

    const worldPt = this._pickWorldPoint(ev, 0);
    if (!worldPt) return;

    this.isDragging = true;
    this.startScreen = { x: screenX, y: screenY };
    this.startWorld = { ...worldPt };

    if (this.renderer?._controls) {
      this.renderer._controls.enabled = false;
    }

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

    // Direction detection:
    // Left-to-Right (currX >= startScreen.x): Blue Window selection (enclosed)
    // Right-to-Left (currX < startScreen.x): Green Crossing selection (intersecting/enclosed)
    const isWindow = currX >= this.startScreen.x;
    this.isWindowMode = isWindow;

    Object.assign(this.marqueeEl.style, {
      display: 'block',
      left: `${minX}px`,
      top: `${minY}px`,
      width: `${width}px`,
      height: `${height}px`,
      border: isWindow ? '1.5px solid #2563eb' : '1.5px dashed #16a34a',
      backgroundColor: isWindow ? 'rgba(37, 99, 235, 0.16)' : 'rgba(22, 163, 74, 0.16)',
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

  handlePointerUp(ev) {
    if (!this.isDragging) return;
    this.isDragging = false;

    if (this.marqueeEl) {
      this.marqueeEl.style.display = 'none';
    }

    if (this.renderer?._controls) {
      this.renderer._controls.enabled = true;
    }

    try {
      this.container.releasePointerCapture?.(ev.pointerId);
    } catch (_) {}

    if (!this.startScreen || !this.startWorld) return;

    const rect = this.container.getBoundingClientRect();
    const currX = ev.clientX - rect.left;
    const currY = ev.clientY - rect.top;

    const distPx = Math.hypot(currX - this.startScreen.x, currY - this.startScreen.y);
    if (distPx < 4) {
      const pickPt = this._pickWorldPoint(ev, 0) || this.startWorld;
      const selManager = this.cadSession?.selectionManager;
      const spatialIndex = this.cadSession?.spatialIndex;
      this.startScreen = null;
      this.startWorld = null;
      if (pickPt && selManager && spatialIndex) {
        const cam = this.renderer?._camera;
        const tol = cam?.isOrthographicCamera
          ? Math.max((8 * ((cam.top - cam.bottom) / (cam.zoom || 1))) / Math.max(rect.height, 1), 1)
          : 10;
        const hits = spatialIndex.searchPoint(pickPt.x, pickPt.y, tol);
        if (hits.length > 0) {
          this._suppressClickUntil = Date.now() + 250;
          selManager.select([hits[0]], { mode: ev.shiftKey ? SELECTION_MODES.TOGGLE : SELECTION_MODES.SET });
          const selectedIds = selManager.getIds();
          const selectedEntities = selectedIds.map((id) => this.cadSession.getEntity(id)).filter(Boolean);
          this.gripController?.setSelectedEntities(selectedEntities, this.cadSession.document);
          this.onSelectionChange(selectedIds, selectedEntities);
          return;
        }
      }
      // Point click on empty canvas: deselect unless Shift is held
      if (!ev.shiftKey) {
        this.cadSession?.selectionManager?.clear();
        this.gripController?.clearSelection();
        this.onSelectionChange([], []);
      }
      return;
    }

    // Prevent trailing browser 'click' from wiping out the marquee selection
    this._suppressClickUntil = Date.now() + 300;

    const endWorld = this._pickWorldPoint(ev, 0);
    if (!endWorld) return;

    const box = {
      minX: Math.min(this.startWorld.x, endWorld.x),
      maxX: Math.max(this.startWorld.x, endWorld.x),
      minY: Math.min(this.startWorld.y, endWorld.y),
      maxY: Math.max(this.startWorld.y, endWorld.y),
    };

    const selManager = this.cadSession.selectionManager;
    const spatialIndex = this.cadSession.spatialIndex;
    const mode = ev.shiftKey ? SELECTION_MODES.ADD : SELECTION_MODES.SET;

    if (selManager && spatialIndex) {
      if (this.isWindowMode) {
        selManager.selectWindow(box, spatialIndex, { mode });
      } else {
        selManager.selectCrossing(box, spatialIndex, { mode });
      }

      const selectedIds = selManager.getIds();
      const selectedEntities = selectedIds
        .map((id) => this.cadSession.getEntity(id))
        .filter(Boolean);

      this.gripController?.setSelectedEntities(selectedEntities, this.cadSession.document);
      this.onSelectionChange(selectedIds, selectedEntities);

      this.emit('debug:trace', {
        scope: 'cad-marquee',
        event: 'MARQUEE_SELECT',
        ok: true,
        timestamp: Date.now(),
        details: {
          mode: this.isWindowMode ? 'WINDOW' : 'CROSSING',
          count: selectedIds.length,
          box,
          additive: Boolean(ev.shiftKey),
        },
      });
    }

    this.startScreen = null;
    this.startWorld = null;
  }

  destroy() {
    this.detachEvents();
  }
}

/**
 * js/renderer/cad-hover-controller.js
 *
 * AutoCAD-style rollover hover highlighting, entity pickbox badge, and Tab
 * selection-cycling across overlapping CAD entities when Tool: Select is idle.
 */

export class CadHoverController {
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    gripController = null,
    isSelectIdle = null,
    standaloneKeyEvents = true,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.gripController = gripController;
    this.isSelectIdle = isSelectIdle || (() => true);
    this._standaloneKeyEvents = standaloneKeyEvents !== false;

    this.hits = [];
    this.cycleIndex = 0;
    this.hoveredId = null;
    this._pendingEv = null;
    this._rafId = null;
    this._badgeEl = null;
    this._bound = null;

    if (this.container) this.attach(this.container);
  }

  _ensureBadge() {
    if (this._badgeEl || !this.container || typeof document === 'undefined') return;
    const el = document.createElement('div');
    el.className = 'cad-hover-badge';
    Object.assign(el.style, {
      position: 'absolute',
      right: 'auto',
      bottom: 'auto',
      width: 'auto',
      height: 'auto',
      pointerEvents: 'none',
      display: 'none',
      zIndex: '42',
      padding: '3px 7px',
      borderRadius: '4px',
      fontSize: '10px',
      lineHeight: '1.3',
      fontFamily: "var(--font-code, 'JetBrains Mono', monospace)",
      background: 'rgba(15, 23, 42, 0.92)',
      color: '#f8fafc',
      border: '1px solid rgba(56, 189, 248, 0.55)',
      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.28)',
      whiteSpace: 'nowrap',
    });
    this.container.appendChild(el);
    this._badgeEl = el;
  }

  attach(container) {
    this.detach();
    this.container = container;
    if (!container || typeof window === 'undefined') return;
    this._ensureBadge();

    const onMove = (ev) => {
      this._pendingEv = ev;
      if (this._rafId != null) return;
      const sched = typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (fn) => setTimeout(fn, 0);
      this._rafId = sched(() => {
        this._rafId = null;
        if (this._pendingEv) this._evaluateHover(this._pendingEv);
      });
    };
    const onLeave = () => this.clear();
    const onKeyDown = (ev) => this._handleKeyDown(ev);

    container.addEventListener('pointermove', onMove);
    container.addEventListener('pointerleave', onLeave);
    if (this._standaloneKeyEvents) window.addEventListener('keydown', onKeyDown);
    this._bound = { onMove, onLeave, onKeyDown };
  }

  detach() {
    if (this._rafId != null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this._bound && this.container) {
      this.container.removeEventListener('pointermove', this._bound.onMove);
      this.container.removeEventListener('pointerleave', this._bound.onLeave);
    }
    if (this._bound && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._bound.onKeyDown);
    }
    this._bound = null;
    this.clear();
    this._badgeEl?.remove?.();
    this._badgeEl = null;
  }

  getActiveHoverId() {
    return this.hoveredId || null;
  }

  clear() {
    this.hits = [];
    this.cycleIndex = 0;
    if (this.hoveredId) {
      this.hoveredId = null;
      this.renderer?.highlightHoverEntityId?.(null);
    }
    if (this._badgeEl) this._badgeEl.style.display = 'none';
  }

  _handleKeyDown(ev) {
    if (ev.key !== 'Tab' || this.hits.length <= 1) return;
    const tag = document.activeElement?.tagName?.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (!this.isSelectIdle()) return;
    ev.preventDefault();
    this.cycleIndex = (this.cycleIndex + 1) % this.hits.length;
    this._applyHover(this._pendingEv);
  }

  _evaluateHover(ev) {
    if (!this.cadSession?.hasDocument?.() || !this.isSelectIdle() || this.gripController?.hoveredGrip) {
      this.clear();
      return;
    }
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar, .cad-context-menu')) {
      this.clear();
      return;
    }
    const rect = this.container?.getBoundingClientRect?.();
    if (!rect?.width || !rect?.height) return;
    const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    const spatial = this.cadSession.spatialIndex;
    const cam = this.renderer?._camera;
    const THREE = this.renderer?.getThree?.();
    let isPlan = true;
    if (cam?.getWorldDirection && THREE?.Vector3) {
      const dir = new THREE.Vector3();
      cam.getWorldDirection(dir);
      isPlan = Math.abs(dir.z) >= 0.7;
    }

    let nextHits = [];
    if (isPlan && this.renderer?.pickPlane) {
      const pt = this.renderer.pickPlane(ndcX, ndcY, 0);
      if (pt && spatial?.searchPoint) {
        const tol = cam?.isOrthographicCamera
          ? Math.max((9 * ((cam.top - cam.bottom) / (cam.zoom || 1))) / Math.max(rect.height, 1), 1)
          : Math.max((cam?.position?.distanceTo?.(this.renderer?._controls?.target) || 500) * 0.015, 2);
        nextHits = spatial.searchPoint(pt.x, pt.y, tol, { preferSmallest: true });
      }
    } else if (spatial?.searchProjectedPoint && this.renderer?.projectWorldToNdc) {
      const ndcTol = Math.max(24 / Math.max(Math.min(rect.width, rect.height), 1), 0.025);
      nextHits = spatial.searchProjectedPoint(
        { x: ndcX, y: ndcY },
        (x, y, z) => this.renderer.projectWorldToNdc(x, y, z),
        ndcTol,
        { preferSmallest: true }
      );
    }
    if (!nextHits.length) {
      this.clear();
      return;
    }
    const sameSet = nextHits.length === this.hits.length && nextHits[0] === this.hits[0];
    this.hits = nextHits;
    if (!sameSet) this.cycleIndex = 0;
    this._applyHover(ev, rect);
  }

  _applyHover(ev, rect = this.container?.getBoundingClientRect?.()) {
    const id = this.hits[this.cycleIndex] || this.hits[0] || null;
    if (!id) { this.clear(); return; }
    if (this.hoveredId !== id) {
      this.hoveredId = id;
      this.renderer?.highlightHoverEntityId?.(id);
    }
    const ent = this.cadSession?.getEntity?.(id);
    if (!this._badgeEl || !ent || !ev || !rect) return;
    const cycleNote = this.hits.length > 1 ? ` · [Tab ${this.cycleIndex + 1}/${this.hits.length}]` : '';
    const handle = ent.handle ? ` #${ent.handle}` : '';
    this._badgeEl.textContent = `${ent.type} · ${ent.layerId || '0'}${handle}${cycleNote}`;
    const left = Math.min(Math.max(8, ev.clientX - rect.left + 14), Math.max(8, rect.width - 180));
    const top = Math.min(Math.max(8, ev.clientY - rect.top - 26), Math.max(8, rect.height - 28));
    this._badgeEl.style.left = `${left}px`;
    this._badgeEl.style.top = `${top}px`;
    this._badgeEl.style.display = 'block';
  }
}

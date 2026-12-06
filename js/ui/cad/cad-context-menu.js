/**
 * js/ui/cad/cad-context-menu.js
 *
 * Lightweight CAD canvas right-click quick action menu (triggered only on short
 * right-clicks <4px, preserving right-drag pan cleanly).
 */

export class CadContextMenu {
  constructor({ container = null, coordinator = null, renderer = null, standaloneKeyEvents = true } = {}) {
    this.container = container;
    this.coordinator = coordinator;
    this.renderer = renderer;
    this._standaloneKeyEvents = standaloneKeyEvents !== false;
    this.menuEl = null;
    this._boundClose = null;
  }

  isOpen() {
    return Boolean(this.menuEl);
  }

  close() {
    if (this.menuEl) {
      this.menuEl.remove();
      this.menuEl = null;
    }
    if (this._boundClose && typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this._boundClose.onDown, true);
      window.removeEventListener('keydown', this._boundClose.onKey);
      this._boundClose = null;
    }
  }

  openAt(ev) {
    if (!this.container || !this.coordinator?.hasDocument?.() || typeof document === 'undefined') return;
    if (ev.target?.closest?.('.hud-overlay, .masterdb-popup-portal, .hifi-layer-panel, #hifi-cad-cmdbar, .cad-inline-text-prompt, .cad-context-menu')) return;
    this.close();

    const coord = this.coordinator;
    const selCount = coord.session?.selectionManager?.count || 0;
    const items = selCount > 0
      ? [
        { label: `Clear Selection (${selCount})`, action: () => coord.clearSelection?.() },
        { label: 'Zoom to Selection', action: () => coord.zoomToSelection?.() },
        { label: 'Select Similar', action: () => coord.selectSimilar?.() },
        { label: 'Isolate Selected Layer', action: () => coord.isolateSelectedLayers?.() },
        { label: 'Show All Layers', action: () => coord.turnAllLayersOn?.() },
        { label: 'Section Properties', action: () => coord.inspectorController?._showSectionProperties?.(coord.inspectorController?.selectedEntities || []) },
        { label: 'Delete Selected', action: () => coord.activateModifyTool('DELETE') },
      ]
      : [
        { label: 'Fit Extents', action: () => this.renderer?.fitAll?.() },
        { label: 'Select All Visible (Ctrl+A)', action: () => coord.selectAllVisible?.() },
        { label: 'Show All Layers', action: () => coord.turnAllLayersOn?.() },
        { label: 'Toggle Snap (F3)', action: () => coord.toggleSnap?.() },
        { label: 'Toggle ORTHO (F8)', action: () => coord.toggleOrtho?.() },
        { label: 'Toggle POLAR (F10)', action: () => coord.togglePolar?.() },
        { label: 'Undo (Ctrl+Z)', action: () => coord.undo?.() },
      ];

    const menu = document.createElement('div');
    menu.className = 'cad-context-menu';
    Object.assign(menu.style, {
      position: 'absolute',
      right: 'auto',
      bottom: 'auto',
      width: 'auto',
      height: 'auto',
      zIndex: '70',
      minWidth: '178px',
      padding: '4px',
      borderRadius: '6px',
      border: '1px solid var(--steel, #3a4255)',
      background: 'var(--bg-1, #141720)',
      color: 'var(--text-primary, #e8eaf0)',
      boxShadow: '0 10px 26px rgba(0, 0, 0, 0.38)',
      fontFamily: "var(--font-code, 'JetBrains Mono', monospace)",
      fontSize: '11px',
    });

    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = item.label;
      Object.assign(btn.style, {
        display: 'block',
        width: '100%',
        textAlign: 'left',
        padding: '5px 8px',
        border: 'none',
        borderRadius: '4px',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        fontFamily: 'inherit',
        fontSize: '11px',
      });
      btn.onmouseenter = () => { btn.style.background = 'rgba(56, 189, 248, 0.16)'; };
      btn.onmouseleave = () => { btn.style.background = 'transparent'; };
      btn.onclick = () => {
        this.close();
        try { item.action?.(); } catch (_) {}
      };
      menu.appendChild(btn);
    }

    const rect = this.container.getBoundingClientRect();
    const x = Math.min(Math.max(6, ev.clientX - rect.left), Math.max(6, rect.width - 190));
    const y = Math.min(Math.max(6, ev.clientY - rect.top), Math.max(6, rect.height - items.length * 26 - 12));
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    this.container.appendChild(menu);
    this.menuEl = menu;

    const onDown = (e) => {
      if (!menu.contains(e.target)) this.close();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') this.close();
    };
    window.addEventListener('pointerdown', onDown, true);
    if (this._standaloneKeyEvents) window.addEventListener('keydown', onKey);
    this._boundClose = { onDown, onKey };
  }

  destroy() {
    this.close();
  }
}

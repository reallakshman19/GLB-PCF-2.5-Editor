/**
 * js/ui/cad/cad-view-cube.js
 *
 * Interactive CAD ViewCube overlay toggled by #hifi-btn-view-cube.
 */

const PRESET_BUTTONS = [
  { preset: 'iso-nw', label: 'NW', grid: '1 / 1' },
  { preset: 'plan', label: 'TOP', grid: '1 / 2' },
  { preset: 'iso-ne', label: 'NE', grid: '1 / 3' },
  { preset: 'front', label: 'FRT', grid: '2 / 1' },
  { preset: 'fit-all', label: 'FIT', grid: '2 / 2' },
  { preset: 'right', label: 'RGT', grid: '2 / 3' },
  { preset: 'iso-sw', label: 'SW', grid: '3 / 1' },
  { preset: 'iso-se', label: 'SE', grid: '3 / 3' },
];

export class CadViewCube {
  constructor({
    container = null,
    onSelectView = null,
    onFitAll = null,
    isLocked = null,
    onToggleState = null,
  } = {}) {
    this.container = container;
    this.onSelectView = onSelectView || (() => {});
    this.onFitAll = onFitAll || (() => {});
    this.isLocked = isLocked || (() => false);
    this.onToggleState = onToggleState || (() => {});
    this.visible = false;
    this.activePreset = 'plan';
    this.el = null;
  }

  _ensureEl() {
    if (this.el || !this.container || typeof document === 'undefined') return;
    const dock = this.container.parentElement?.querySelector?.('#hifi-stage-top-right') || null;
    const root = document.createElement('section');
    root.id = 'hifi-view-cube-overlay';
    root.setAttribute('aria-label', 'ViewCube Navigation');
    Object.assign(root.style, {
      position: dock ? 'relative' : 'absolute',
      right: dock ? 'auto' : '12px',
      top: dock ? 'auto' : '44px',
      pointerEvents: 'auto',
      zIndex: '25',
      display: 'none',
      width: '108px',
      padding: '6px',
      borderRadius: '8px',
      border: '1px solid rgba(56, 189, 248, 0.45)',
      background: 'rgba(15, 23, 42, 0.88)',
      color: '#e2e8f0',
      boxShadow: '0 8px 20px rgba(15, 23, 42, 0.35)',
      backdropFilter: 'blur(8px)',
      fontFamily: "var(--font-code, 'JetBrains Mono', monospace)",
    });

    const stop = (e) => e.stopPropagation();
    root.addEventListener('pointerdown', stop);
    root.addEventListener('click', stop);

    const grid = document.createElement('div');
    Object.assign(grid.style, {
      display: 'grid',
      gridTemplateColumns: 'repeat(3, 1fr)',
      gap: '3px',
    });

    for (const item of PRESET_BUTTONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.cubePreset = item.preset;
      btn.textContent = item.label;
      btn.title = item.preset === 'fit-all' ? 'Fit Drawing' : `View: ${item.preset.toUpperCase()}`;
      Object.assign(btn.style, {
        gridRow: item.grid.split('/')[0].trim(),
        gridColumn: item.grid.split('/')[1].trim(),
        height: '24px',
        padding: '0',
        border: '1px solid rgba(148, 163, 184, 0.3)',
        borderRadius: '4px',
        background: item.preset === 'plan' ? 'rgba(245, 158, 11, 0.25)' : 'rgba(30, 41, 59, 0.9)',
        color: '#f8fafc',
        fontSize: '9px',
        fontWeight: '700',
        cursor: 'pointer',
        fontFamily: 'inherit',
      });
      btn.onclick = () => {
        if (this.isLocked()) return;
        if (item.preset === 'fit-all') {
          this.onFitAll();
        } else {
          this.setActivePreset(item.preset);
          this.onSelectView(item.preset);
        }
      };
      grid.appendChild(btn);
    }

    root.appendChild(grid);
    (dock || this.container).appendChild(root);
    this.el = root;
  }

  setActivePreset(preset) {
    this.activePreset = preset || 'plan';
    if (!this.el) return;
    this.el.querySelectorAll('[data-cube-preset]').forEach((btn) => {
      const match = btn.dataset.cubePreset === this.activePreset;
      btn.style.background = match ? 'rgba(245, 158, 11, 0.28)' : 'rgba(30, 41, 59, 0.9)';
      btn.style.borderColor = match ? 'rgba(245, 158, 11, 0.7)' : 'rgba(148, 163, 184, 0.3)';
    });
  }

  setVisible(next) {
    this.visible = Boolean(next);
    if (this.visible) this._ensureEl();
    if (this.el) this.el.style.display = this.visible ? 'block' : 'none';
    this.onToggleState(this.visible);
    return this.visible;
  }

  toggle() {
    return this.setVisible(!this.visible);
  }

  destroy() {
    this.el?.remove?.();
    this.el = null;
  }
}

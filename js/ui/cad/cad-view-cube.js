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
    root.id = 'hifi-view-cube-overlay';root.className='cad-view-cube'+(dock?' is-docked':'');root.hidden=true;
    root.setAttribute('aria-label', 'ViewCube Navigation');
    

    const stop = (e) => e.stopPropagation();
    root.addEventListener('pointerdown', stop);
    root.addEventListener('click', stop);

    const grid = document.createElement('div');
    grid.className='cad-view-cube-grid';

    for (const item of PRESET_BUTTONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.cubePreset = item.preset;
      btn.textContent = item.label;
      btn.title = item.preset === 'fit-all' ? 'Fit Drawing' : `View: ${item.preset.toUpperCase()}`;
      btn.className='cad-view-cube-preset';btn.style.gridRow=item.grid.split('/')[0].trim();btn.style.gridColumn=item.grid.split('/')[1].trim();btn.setAttribute('aria-pressed',String(item.preset===this.activePreset));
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
      btn.setAttribute('aria-pressed',String(match));
    });
  }

  setVisible(next) {
    this.visible = Boolean(next);
    if (this.visible) this._ensureEl();
    if (this.el) this.el.hidden=!this.visible;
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

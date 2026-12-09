/**
 * js/ui/cad/cad-layer-manager.js
 *
 * Interactive AutoCAD-style Layer Management Panel for DWG 2.5:
 * - Lists all layers from the active native CAD document (DxfDocument.tables.layers)
 * - Toggles layer visibility (on/off), freeze/thaw, and lock/unlock
 * - Instant real-time Three.js mesh visibility synchronization
 * - Color swatches derived from AutoCAD ACI color indices and TrueColor
 * - Live entity counts per layer
 * - Search filter and bulk actions (All On, Isolate, Unlock All)
 * - Lossless synchronization with DxfDocument for standard DXF export
 */

import { aciToRgb, rgbToHex } from '../../../formats/dxf/render/dxf-style-resolver.js';
import { CreateLayerCommand } from '../../../core/commands/cad/index.js';
import { DxfRenderAdapter } from '../../../formats/dxf/render/dxf-render-adapter.js';
import { collectDocumentLayerEntries } from './cad-layer-closure.js';

const ACI_SWATCHES = [
  [1, 'Red'], [2, 'Yellow'], [3, 'Green'], [4, 'Cyan'],
  [5, 'Blue'], [6, 'Magenta'], [7, 'White'], [8, 'Gray'],
];

const STYLES = `
.hifi-layer-panel {
  position: absolute; right: 12px; top: 44px; width: 380px; max-height: 520px;
  background: #141720; border: 1px solid #3a4255; border-radius: 8px;
  box-shadow: 0 16px 36px rgba(0, 0, 0, 0.6); color: #e2e8f0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; font-size: 12px;
  display: flex; flex-direction: column; z-index: 1050; user-select: none; overflow: hidden;
}
.hifi-layer-header {
  height: 40px; background: #1e293b; border-bottom: 1px solid #334155;
  display: flex; align-items: center; justify-content: space-between; padding: 0 12px;
}
.hifi-layer-title { display: flex; align-items: center; gap: 8px; font-weight: 600; color: #38bdf8; font-size: 13px; }
.hifi-layer-badge { font-size: 10px; font-weight: 500; background: #0f172a; color: #94a3b8; padding: 2px 6px; border-radius: 4px; border: 1px solid #334155; }
.hifi-layer-close-btn { background: transparent; border: none; color: #94a3b8; font-size: 18px; cursor: pointer; padding: 0 4px; line-height: 1; }
.hifi-layer-close-btn:hover { color: #f87171; }
.hifi-layer-toolbar { padding: 8px 12px; background: #0f172a; border-bottom: 1px solid #242c3d; display: flex; flex-direction: column; gap: 8px; }
.hifi-layer-search { width: 100%; box-sizing: border-box; background: #1a2234; border: 1px solid #334155; border-radius: 4px; color: #f1f5f9; padding: 5px 8px; font-size: 11px; }
.hifi-layer-search:focus { outline: none; border-color: #38bdf8; }
.hifi-layer-actions { display: flex; gap: 6px; }
.hifi-layer-btn { background: #1e293b; color: #cbd5e1; border: 1px solid #334155; border-radius: 4px; padding: 3px 8px; font-size: 10px; font-weight: 500; cursor: pointer; transition: all 0.15s; }
.hifi-layer-btn:hover { background: #334155; color: #fff; border-color: #475569; }
.hifi-layer-table-wrap { flex: 1; overflow-y: auto; max-height: 360px; }
.hifi-layer-table { width: 100%; border-collapse: collapse; text-align: left; font-size: 11px; }
.hifi-layer-table th { position: sticky; top: 0; background: #182030; color: #94a3b8; font-weight: 600; font-size: 10px; padding: 6px 8px; border-bottom: 1px solid #334155; white-space: nowrap; }
.hifi-layer-table td { padding: 5px 8px; border-bottom: 1px solid #1a2234; vertical-align: middle; }
.hifi-layer-row:hover { background: #1c2538; }
.hifi-layer-row.is-active-draft { background: rgba(56, 189, 248, 0.08); }
.hifi-layer-btn-icon { background: transparent; border: none; cursor: pointer; font-size: 13px; line-height: 1; padding: 2px 4px; border-radius: 3px; color: #94a3b8; display: inline-flex; align-items: center; justify-content: center; }
.hifi-layer-btn-icon:hover { background: #334155; }
.hifi-layer-btn-icon.active { color: #38bdf8; }
.hifi-layer-btn-icon.frozen { color: #94a3b8; }
.hifi-layer-btn-icon.thawed { color: #38bdf8; }
.hifi-layer-btn-icon.locked { color: #f59e0b; }
.hifi-layer-btn-icon.off { color: #64748b; opacity: 0.5; }
.hifi-layer-swatch { width: 13px; height: 13px; border-radius: 2px; border: 1px solid rgba(255, 255, 255, 0.25); display: inline-block; }
.hifi-layer-name-cell { font-weight: 500; color: #f1f5f9; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hifi-layer-count-cell { text-align: right; font-family: monospace; color: #94a3b8; font-size: 10px; }
.hifi-layer-footer { height: 28px; background: #1e293b; border-top: 1px solid #334155; display: flex; align-items: center; justify-content: space-between; padding: 0 12px; font-size: 10px; color: #94a3b8; }
`;

export class CadLayerManager {
  /**
   * @param {Object} options
   * @param {HTMLElement} [options.container] Parent DOM container for panel injection
   * @param {import('../../renderer/scene-renderer.js').SceneRenderer} [options.renderer]
   * @param {import('./cad-document-session.js').CadDocumentSession} [options.cadSession]
   * @param {Function} [options.onLayerStateChange] Callback when layer visibility/state mutates
   */
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    onLayerStateChange = null,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.onLayerStateChange = onLayerStateChange || (() => {});

    this.panelElement = null;
    this.tableBody = null;
    this.searchQuery = '';
    this._isOpen = false;

    this._ensureStyles();
    this._buildDom();
  }

  _ensureStyles() {
    if (typeof document === 'undefined') return;
    if (!document.getElementById('cad-layer-manager-styles')) {
      const style = document.createElement('style');
      style.id = 'cad-layer-manager-styles';
      style.textContent = STYLES;
      document.head.appendChild(style);
    }
  }

  _buildDom() {
    if (typeof document === 'undefined') return;
    const parent = this.container || document.getElementById('hifi-viewer-stage') || document.getElementById('hifi-panel-viewer') || document.body;

    const panel = document.createElement('div');
    panel.id = 'hifi-layer-manager-panel';
    panel.className = 'hifi-layer-panel';
    panel.style.display = 'none';
    for (const evName of ['pointerdown', 'mousedown', 'pointerup', 'click', 'wheel']) {
      panel.addEventListener(evName, (e) => e.stopPropagation());
    }

    panel.innerHTML = `
      <div class="hifi-layer-header">
        <div class="hifi-layer-title">
          <span>▤</span>
          <span>Layer Manager</span>
          <span class="hifi-layer-badge" id="hifi-layer-doc-badge">No document</span>
        </div>
        <button class="hifi-layer-close-btn" id="hifi-layer-close" title="Close Layer Manager">&times;</button>
      </div>
      <div class="hifi-layer-toolbar">
        <input type="text" class="hifi-layer-search" id="hifi-layer-search" placeholder="Search layers..." />
        <div style="display:flex;gap:6px;align-items:center;">
          <input type="text" class="hifi-layer-search" id="hifi-layer-new-name" placeholder="New layer name..." style="flex:1;" />
          <select id="hifi-layer-new-color" class="hifi-layer-btn" title="Layer ACI Color" style="padding:3px 4px;">
            ${ACI_SWATCHES.map(([idx, label]) => `<option value="${idx}">${idx}: ${label}</option>`).join('')}
          </select>
          <button class="hifi-layer-btn" id="hifi-layer-btn-add" title="Create layer & set active" style="background:#0e7490;color:#fff;border-color:#0891b2;">+ Add</button>
        </div>
        <div class="hifi-layer-actions">
          <button class="hifi-layer-btn" id="hifi-layer-btn-all-on" title="Turn all layers visible">All On</button>
          <button class="hifi-layer-btn" id="hifi-layer-btn-isolate" title="Isolate active drafting layer">Isolate Active</button>
          <button class="hifi-layer-btn" id="hifi-layer-btn-unlock-all" title="Unlock all layers">Unlock All</button>
        </div>
      </div>
      <div class="hifi-layer-table-wrap">
        <table class="hifi-layer-table">
          <thead>
            <tr>
              <th title="Active Drafting Layer" style="width:24px;">Cur</th>
              <th title="Visibility (On/Off)" style="width:28px;">Vis</th>
              <th title="Freeze/Thaw" style="width:28px;">Frz</th>
              <th title="Lock/Unlock" style="width:28px;">Lck</th>
              <th title="Layer Color" style="width:28px;">Clr</th>
              <th>Name</th>
              <th title="Entities on this layer" style="text-align:right;width:40px;">Count</th>
            </tr>
          </thead>
          <tbody id="hifi-layer-tbody"></tbody>
        </table>
      </div>
      <div class="hifi-layer-footer">
        <span id="hifi-layer-count-summary">0 layers</span>
        <span id="hifi-layer-visible-summary">0 visible</span>
      </div>
    `;

    parent.appendChild(panel);
    this.panelElement = panel;
    this.tableBody = panel.querySelector('#hifi-layer-tbody');

    // Attach DOM event listeners
    panel.querySelector('#hifi-layer-close')?.addEventListener('click', () => {
      this.close();
      this.onLayerStateChange({ type: 'panel-close' });
    });
    panel.querySelector('#hifi-layer-search')?.addEventListener('input', (e) => {
      this.searchQuery = e.target.value.trim().toLowerCase();
      this.refresh();
    });
    panel.querySelector('#hifi-layer-btn-all-on')?.addEventListener('click', () => this.turnAllOn());
    panel.querySelector('#hifi-layer-btn-isolate')?.addEventListener('click', () => this.isolateActiveLayer());
    panel.querySelector('#hifi-layer-btn-unlock-all')?.addEventListener('click', () => this.unlockAll());
    const nameInput = panel.querySelector('#hifi-layer-new-name');
    const colorSel = panel.querySelector('#hifi-layer-new-color');
    const submitAdd = () => {
      const name = String(nameInput?.value || '').trim();
      if (!name) return;
      const created = this.createLayer(name, Number(colorSel?.value || 7));
      if (created && nameInput) nameInput.value = '';
    };
    panel.querySelector('#hifi-layer-btn-add')?.addEventListener('click', submitAdd);
    nameInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitAdd(); } });
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this._isOpen) {
        e.preventDefault();
        e.stopPropagation();
        this.close();
        this.onLayerStateChange({ type: 'panel-close' });
      }
    });
  }

  setSession(cadSession) {
    this.cadSession = cadSession;
    this.refresh();
  }

  setRenderer(renderer) {
    this.renderer = renderer;
  }

  isOpen() {
    return this._isOpen;
  }

  open() {
    this._isOpen = true;
    if (this.panelElement) {
      this.panelElement.style.display = 'flex';
    }
    this.refresh();
  }

  close() {
    this._isOpen = false;
    if (this.panelElement) {
      this.panelElement.style.display = 'none';
    }
  }

  toggle(forceOpen = null) {
    const next = forceOpen == null ? !this._isOpen : Boolean(forceOpen);
    if (next) this.open();
    else this.close();
    return this._isOpen;
  }

  getLayers() {
    const doc = this.cadSession?.document;
    return collectDocumentLayerEntries(doc);
  }

  _ensureLayerForMutation(layerName) {
    const doc = this.cadSession?.document;
    const name = String(layerName || '').trim();
    if (!doc || !name || doc.getLayer?.(name)) return;
    try { this.cadSession.executeCommand(new CreateLayerCommand({ name })); } catch (_) {}
  }

  getActiveLayerName() {
    return this.cadSession?.activeLayer || '0';
  }

  setActiveLayer(layerName) {
    if (!this.cadSession) return;
    const clean = String(layerName || '0');
    if (typeof this.cadSession.setActiveLayer === 'function') this.cadSession.setActiveLayer(clean);
    else this.cadSession.activeLayer = clean;
    this.refresh();
    this.onLayerStateChange({ type: 'active', layer: clean });
  }

  createLayer(name, colorIndex = 7) {
    if (!this.cadSession?.hasDocument?.()) return null;
    const cleanName = String(name || '').trim();
    if (!cleanName) return null;
    const cmd = new CreateLayerCommand({ name: cleanName, colorIndex: Number(colorIndex) || 7 });
    this.cadSession.executeCommand(cmd);
    if (cmd.createdLayer) {
      this.setActiveLayer(cmd.createdLayer.name);
      this.onLayerStateChange({ type: 'create', layer: cmd.createdLayer.name });
    }
    return cmd.createdLayer;
  }

  cycleLayerColor(layerName) {
    const doc = this.cadSession?.document;
    if (!doc) return;
    this._ensureLayerForMutation(layerName);
    const layer = doc.getLayer(layerName);
    if (!layer) return;
    const idx = ACI_SWATCHES.findIndex(([c]) => c === Math.abs(layer.colorIndex || 7));
    const nextColor = ACI_SWATCHES[(idx + 1) % ACI_SWATCHES.length][0];
    doc.setLayerColor(layer.name, nextColor, null);
    this.cadSession.renderModel = DxfRenderAdapter.buildRenderModel(doc);
    this.renderer?.renderCadModel?.(this.cadSession.renderModel, { autoFit: false });
    this.refresh();
    this.onLayerStateChange({ type: 'color', layer: layer.name, colorIndex: nextColor });
  }

  setLayerVisibility(layerName, visible) {
    const doc = this.cadSession?.document;
    if (!doc) return;
    const name = String(layerName);
    this._ensureLayerForMutation(name);
    doc.setLayerVisibility(name, visible);
    const layer = doc.getLayer(name);
    const isVis = layer ? layer.isVisible() : Boolean(visible);
    this._syncMeshVisibility(name, isVis);
    this.refresh();
    this.cadSession?._notify?.('layer-state');
    this.onLayerStateChange({ type: 'visibility', layer: name, visible: isVis });
  }

  setLayerFrozen(layerName, frozen) {
    const doc = this.cadSession?.document;
    if (!doc) return;
    const name = String(layerName);
    this._ensureLayerForMutation(name);
    doc.setLayerFrozen(name, frozen);
    const layer = doc.getLayer(name);
    const isVis = layer ? layer.isVisible() : !frozen;
    this._syncMeshVisibility(name, isVis);
    this.refresh();
    this.cadSession?._notify?.('layer-state');
    this.onLayerStateChange({ type: 'frozen', layer: name, frozen: Boolean(frozen) });
  }

  setLayerLocked(layerName, locked) {
    const doc = this.cadSession?.document;
    if (!doc) return;
    const name = String(layerName);
    this._ensureLayerForMutation(name);
    doc.setLayerLocked(name, locked);
    this.refresh();
    this.cadSession?._notify?.('layer-state');
    this.onLayerStateChange({ type: 'locked', layer: name, locked: Boolean(locked) });
  }

  turnAllOn() {
    const doc = this.cadSession?.document;
    if (!doc) return;
    for (const layer of this.getLayers()) {
      doc.setLayerVisibility(layer.name, true);
      doc.setLayerFrozen(layer.name, false);
      this._syncMeshVisibility(layer.name, true);
    }
    this.refresh();
    this.cadSession?._notify?.('layer-state');
    this.onLayerStateChange({ type: 'all-on' });
  }

  isolateActiveLayer() {
    const active = this.getActiveLayerName();
    this.isolateLayer(active);
  }

  isolateLayer(targetLayerName) {
    const doc = this.cadSession?.document;
    if (!doc) return;
    const upperTarget = String(targetLayerName || '0').trim().toUpperCase();
    for (const layer of this.getLayers()) {
      const isTarget = String(layer.name).trim().toUpperCase() === upperTarget;
      this._ensureLayerForMutation(layer.name);
      doc.setLayerVisibility(layer.name, isTarget);
      this._syncMeshVisibility(layer.name, isTarget);
    }
    this.refresh();
    this.cadSession?._notify?.('layer-state');
    this.onLayerStateChange({ type: 'isolate', layer: targetLayerName });
  }

  unlockAll() {
    const doc = this.cadSession?.document;
    if (!doc) return;
    for (const layer of this.getLayers()) {
      doc.setLayerLocked(layer.name, false);
    }
    this.refresh();
    this.cadSession?._notify?.('layer-state');
    this.onLayerStateChange({ type: 'unlock-all' });
  }

  _syncMeshVisibility(layerName, isVisible) {
    if (!this.renderer) return;
    const targetKey = String(layerName || '').trim().toUpperCase();
    const group = this.renderer._meshGroup || this.renderer.scene;
    if (!group || typeof group.traverse !== 'function') return;

    group.traverse((node) => {
      if (node.userData?.layer) {
        const meshLayer = String(node.userData.layer).trim().toUpperCase();
        if (meshLayer === targetKey) {
          node.visible = Boolean(isVisible);
        }
      }
    });
  }

  refresh() {
    if (!this.panelElement || !this.tableBody) return;

    const doc = this.cadSession?.document;
    const badge = this.panelElement.querySelector('#hifi-layer-doc-badge');
    if (badge) {
      badge.textContent = doc ? (this.cadSession.sourceName || 'Active DXF') : 'No document';
    }

    if (!doc) {
      this.tableBody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:24px 0;">No active CAD document</td></tr>`;
      this._updateFooter(0, 0);
      return;
    }

    const layers = this.getLayers();
    const activeLayer = this.getActiveLayerName();
    let visibleCount = 0;

    const filtered = layers.filter((l) => {
      if (!this.searchQuery) return true;
      return String(l.name || '').toLowerCase().includes(this.searchQuery);
    });

    const rowsHtml = filtered.map((layer) => {
      const isOff = Boolean(layer.off);
      const isFrozen = Boolean(layer.frozen);
      const isLocked = Boolean(layer.locked);
      const isVisible = !isOff && !isFrozen;
      if (isVisible) visibleCount++;

      const isCurrent = String(layer.name).toUpperCase() === activeLayer.toUpperCase();
      const entityCount = doc.getEntityIdsOnLayer ? doc.getEntityIdsOnLayer(layer.name).size : 0;

      // Color representation
      const rgb = layer.trueColor != null ? Number(layer.trueColor) & 0xffffff : aciToRgb(layer.colorIndex ?? 7);
      const hexColor = rgbToHex(rgb);

      const visIcon = isOff ? '⚪' : '👁';
      const frzIcon = isFrozen ? '❄' : '☼';
      const lckIcon = isLocked ? '🔒' : '🔓';

      return `
        <tr class="hifi-layer-row ${isCurrent ? 'is-active-draft' : ''}" data-layer="${escapeHtml(layer.name)}">
          <td style="text-align:center;">
            <input type="radio" name="active-layer-radio" value="${escapeHtml(layer.name)}" ${isCurrent ? 'checked' : ''} title="Set as active drafting layer" />
          </td>
          <td style="text-align:center;">
            <button class="hifi-layer-btn-icon ${isOff ? 'off' : 'active'}" data-action="toggle-vis" title="${isOff ? 'Turn layer ON' : 'Turn layer OFF'}">${visIcon}</button>
          </td>
          <td style="text-align:center;">
            <button class="hifi-layer-btn-icon ${isFrozen ? 'frozen' : 'thawed'}" data-action="toggle-frz" title="${isFrozen ? 'Thaw layer' : 'Freeze layer'}">${frzIcon}</button>
          </td>
          <td style="text-align:center;">
            <button class="hifi-layer-btn-icon ${isLocked ? 'locked' : ''}" data-action="toggle-lck" title="${isLocked ? 'Unlock layer' : 'Lock layer'}">${lckIcon}</button>
          </td>
          <td style="text-align:center;">
            <span class="hifi-layer-swatch" data-action="cycle-color" style="background-color: ${hexColor}; cursor: pointer;" title="ACI: ${layer.colorIndex} (${hexColor}) — click to cycle color"></span>
          </td>
          <td class="hifi-layer-name-cell" title="${escapeHtml(layer.name)}">${escapeHtml(layer.name)}</td>
          <td class="hifi-layer-count-cell">${entityCount}</td>
        </tr>
      `;
    }).join('');

    this.tableBody.innerHTML = rowsHtml || `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:16px 0;">No matching layers</td></tr>`;

    // Bind row clicks
    this.tableBody.querySelectorAll('tr[data-layer]').forEach((row) => {
      const layerName = row.getAttribute('data-layer');

      row.querySelector('input[type="radio"]')?.addEventListener('change', () => {
        this.setActiveLayer(layerName);
      });

      row.querySelector('button[data-action="toggle-vis"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const l = doc.getLayer(layerName);
        this.setLayerVisibility(layerName, l?.off);
      });

      row.querySelector('button[data-action="toggle-frz"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const l = doc.getLayer(layerName);
        this.setLayerFrozen(layerName, !l?.frozen);
      });

      row.querySelector('button[data-action="toggle-lck"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const l = doc.getLayer(layerName);
        this.setLayerLocked(layerName, !l?.locked);
      });

      row.querySelector('[data-action="cycle-color"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cycleLayerColor(layerName);
      });
    });

    this._updateFooter(layers.length, visibleCount);
  }

  _updateFooter(totalCount, visibleCount) {
    const totalEl = this.panelElement?.querySelector('#hifi-layer-count-summary');
    const visEl = this.panelElement?.querySelector('#hifi-layer-visible-summary');
    if (totalEl) totalEl.textContent = `${totalCount} layer${totalCount === 1 ? '' : 's'}`;
    if (visEl) visEl.textContent = `${visibleCount} visible`;
  }

  destroy() {
    this.close();
    this.panelElement?.remove?.();
    this.panelElement = null;
    this.tableBody = null;
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * js/ui/cad/cad-inspector-controller.js
 *
 * Interactive Two-Way CAD Inspector Controller.
 * Mounts editable property controls (layer dropdown, text string/height, circle radius),
 * multi-entity aggregate summaries, and one-click property table export.
 */

import {
  formatCadInspectorSections,
  formatCadMultiEntitySections,
  computeEntityLength,
  computeEntityArea,
} from './cad-inspector-adapter.js';
import {
  exportToCsv,
  exportToJson,
  copyTableToClipboard,
} from './cad-property-exporter.js';
import {
  ChangeLayerCommand,
  DeleteEntitiesCommand,
  EditTextCommand,
} from '../../../core/commands/cad/index.js';

export class CadInspectorController {
  /**
   * @param {Object} options
   * @param {HTMLElement} [options.container] Inspector side panel DOM container
   * @param {import('../../renderer/scene-renderer.js').SceneRenderer} [options.renderer]
   * @param {import('./cad-document-session.js').CadDocumentSession} [options.cadSession]
   * @param {import('../../renderer/cad-grip-controller.js').CadGripController} [options.gripController]
   * @param {Function} [options.emit] Custom event emitter
   */
  constructor({
    container = null,
    renderer = null,
    cadSession = null,
    gripController = null,
    emit = null,
  } = {}) {
    this.container = container;
    this.renderer = renderer;
    this.cadSession = cadSession;
    this.gripController = gripController;
    this.emit = emit || (() => {});

    this.selectedEntities = [];
  }

  setContainer(container) {
    this.container = container;
  }

  /**
   * Render single-entity, multi-entity, or drawing overview sheet.
   * @param {Array<import('../../../formats/dxf/model/dxf-entity.js').DxfEntity>} [entities=[]]
   */
  renderSelection(entities = []) {
    if (!this.container || typeof document === 'undefined') return;
    const list = Array.isArray(entities) ? entities.filter(Boolean) : (entities ? [entities] : []);
    this.selectedEntities = list;

    this.container.innerHTML = '';
    this.container.classList.remove('empty');

    // 1. Render Top Export & Actions Toolbar
    const toolbar = this._createToolbar(list);
    this.container.appendChild(toolbar);

    // 2. Render Body Content
    if (list.length === 0) {
      this._renderDrawingOverview();
    } else if (list.length === 1) {
      this._renderSingleEntitySheet(list[0]);
    } else {
      this._renderMultiEntitySheet(list);
    }
  }

  _createToolbar(entities) {
    const bar = document.createElement('div');
    bar.className = 'cad-inspector-toolbar';
    Object.assign(bar.style, {
      display: 'flex',
      gap: '6px',
      paddingBottom: '10px',
      marginBottom: '10px',
      borderBottom: '1px solid rgba(148, 163, 184, 0.2)',
      flexWrap: 'wrap',
    });

    const targetList = entities.length ? entities : (this.cadSession?.document?.entities || []);

    const btnCsv = document.createElement('button');
    btnCsv.className = 'cad-inspector-btn';
    btnCsv.textContent = 'Export CSV';
    btnCsv.title = 'Download property table as CSV';
    this._styleButton(btnCsv);
    btnCsv.onclick = () => {
      exportToCsv(targetList);
      this.emit('debug:trace', { scope: 'cad-inspector', event: 'EXPORT_CSV', ok: true, count: targetList.length });
    };

    const btnJson = document.createElement('button');
    btnJson.className = 'cad-inspector-btn';
    btnJson.textContent = 'Export JSON';
    btnJson.title = 'Download properties as JSON';
    this._styleButton(btnJson);
    btnJson.onclick = () => {
      exportToJson(targetList);
      this.emit('debug:trace', { scope: 'cad-inspector', event: 'EXPORT_JSON', ok: true, count: targetList.length });
    };

    const btnCopy = document.createElement('button');
    btnCopy.className = 'cad-inspector-btn';
    btnCopy.textContent = 'Copy Table';
    btnCopy.title = 'Copy TSV table to clipboard';
    this._styleButton(btnCopy);
    btnCopy.onclick = async () => {
      await copyTableToClipboard(targetList);
      btnCopy.textContent = 'Copied!';
      setTimeout(() => { btnCopy.textContent = 'Copy Table'; }, 1500);
      this.emit('debug:trace', { scope: 'cad-inspector', event: 'COPY_TABLE', ok: true, count: targetList.length });
    };

    bar.appendChild(btnCsv);
    bar.appendChild(btnJson);
    bar.appendChild(btnCopy);
    return bar;
  }

  _styleButton(btn, isDanger = false) {
    Object.assign(btn.style, {
      background: isDanger ? '#ef4444' : '#1e293b',
      border: isDanger ? '1px solid #dc2626' : '1px solid #475569',
      color: '#f8fafc',
      padding: '4px 8px',
      borderRadius: '4px',
      fontSize: '11px',
      fontWeight: '500',
      cursor: 'pointer',
    });
  }

  _renderDrawingOverview() {
    const doc = this.cadSession?.document;
    if (!doc) {
      const p = document.createElement('div');
      p.style.color = '#94a3b8';
      p.style.fontSize = '12px';
      p.textContent = 'No drawing loaded';
      this.container.appendChild(p);
      return;
    }

    const totalEntities = doc.entities?.length || 0;
    const layers = doc?.getAllLayers ? doc.getAllLayers().map(l => l.name) : Array.from(doc?.tables?.layers?.keys?.() || ['0']);

    let totalLen = 0;
    for (const ent of doc.entities) {
      totalLen += computeEntityLength(ent);
    }

    const sections = [
      {
        title: 'Drawing Overview',
        rows: [
          { label: 'Total Entities', value: String(totalEntities), highlight: true },
          { label: 'Total Layers', value: String(layers.length) },
          { label: 'Cumulative Length', value: `${Number(totalLen).toFixed(2)} mm` },
          { label: 'Selection', value: 'None (select entities or drag marquee)' },
        ],
      },
    ];

    this._renderSectionsTable(sections);
  }

  _renderSingleEntitySheet(entity) {
    const sections = formatCadInspectorSections(entity);
    this._renderSectionsTable(sections, entity);
  }

  _renderMultiEntitySheet(entities) {
    const sections = formatCadMultiEntitySections(entities, this.cadSession?.document);
    this._renderSectionsTable(sections, null, entities);

    // Add Batch Delete Button
    const actionsDiv = document.createElement('div');
    actionsDiv.style.marginTop = '14px';

    const btnDelete = document.createElement('button');
    btnDelete.className = 'cad-inspector-btn danger';
    btnDelete.textContent = `Delete Selected (${entities.length})`;
    this._styleButton(btnDelete, true);
    btnDelete.style.width = '100%';
    btnDelete.style.padding = '6px 12px';

    btnDelete.onclick = () => {
      const ids = entities.map((e) => e.id).filter(Boolean);
      if (!ids.length || !this.cadSession?.hasDocument?.()) return;

      const cmd = new DeleteEntitiesCommand(ids);
      const res = this.cadSession.executeCommand(cmd);
      this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
      this.cadSession.selectionManager?.clear();
      this.gripController?.clearSelection();
      this.renderSelection([]);
    };

    actionsDiv.appendChild(btnDelete);
    this.container.appendChild(actionsDiv);
  }

  _renderSectionsTable(sections, singleEntity = null, multiEntities = null) {
    const doc = this.cadSession?.document;
    const availableLayers = doc?.getAllLayers ? doc.getAllLayers().map(l => l.name) : Array.from(doc?.tables?.layers?.keys?.() || ['0']);

    for (const sec of sections) {
      if (!sec.rows || sec.rows.length === 0) continue;

      const secDiv = document.createElement('div');
      secDiv.className = 'panel-section';
      secDiv.style.marginBottom = '12px';

      const titleDiv = document.createElement('div');
      titleDiv.className = 'panel-section-title';
      titleDiv.textContent = sec.title;
      secDiv.appendChild(titleDiv);

      const table = document.createElement('table');
      table.className = 'panel-table';
      table.style.width = '100%';

      for (const row of sec.rows) {
        const tr = document.createElement('tr');
        if (row.highlight) tr.className = 'row-highlight';

        const tdLabel = document.createElement('td');
        tdLabel.className = 'panel-label';
        tdLabel.textContent = row.label;
        tdLabel.style.width = '40%';

        const tdValue = document.createElement('td');
        tdValue.className = 'panel-value';

        // 1. Interactive Layer Select
        if (row.editable && (row.field === 'layer' || row.field === 'batch-layer')) {
          const select = document.createElement('select');
          select.className = 'cad-inspector-select';
          select.setAttribute('data-cad-field', row.field);
          Object.assign(select.style, {
            background: '#0f172a',
            border: '1px solid #334155',
            color: '#f8fafc',
            padding: '2px 4px',
            borderRadius: '3px',
            width: '100%',
            fontSize: '12px',
          });

          // If multi-entity varies, add placeholder
          if (row.value === '*VARIES*') {
            const optVaries = document.createElement('option');
            optVaries.value = '';
            optVaries.textContent = '*VARIES*';
            optVaries.selected = true;
            select.appendChild(optVaries);
          }

          for (const l of availableLayers) {
            const opt = document.createElement('option');
            opt.value = l;
            opt.textContent = l;
            if (l === row.value) opt.selected = true;
            select.appendChild(opt);
          }

          select.onchange = () => {
            const newLayer = select.value;
            if (!newLayer) return;
            const targetIds = singleEntity
              ? [singleEntity.id]
              : (multiEntities ? multiEntities.map((e) => e.id) : []);

            if (targetIds.length && this.cadSession?.hasDocument?.()) {
              const cmd = new ChangeLayerCommand(targetIds, newLayer);
              const res = this.cadSession.executeCommand(cmd);
              this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
              const fresh = targetIds.map((id) => this.cadSession.getEntity(id)).filter((e) => e && !e.state?.deleted);
              this.renderer?.highlightEntityIds?.(fresh.map((e) => e.id));
              this.renderSelection(fresh);
            }
          };

          tdValue.appendChild(select);
        }
        // 2. Interactive Text Input for Text Content
        else if (row.editable && row.field === 'text' && singleEntity) {
          const input = document.createElement('input');
          input.type = 'text';
          input.className = 'cad-inspector-input';
          input.setAttribute('data-cad-field', row.field);
          input.value = row.value || '';
          this._styleInput(input);

          input.onchange = () => {
            const nextVal = input.value;
            if (singleEntity.id && this.cadSession?.hasDocument?.()) {
              const cmd = new EditTextCommand(singleEntity.id, { text: nextVal });
              const res = this.cadSession.executeCommand(cmd);
              this.renderer?.renderCadModel?.(res.renderModel, { autoFit: false });
              const fresh = this.cadSession.getEntity(singleEntity.id);
              this.renderer?.highlightEntityIds?.([singleEntity.id]);
              if (fresh) this.renderSelection([fresh]);
            }
          };
          tdValue.appendChild(input);
        }
        // 3. Static label
        else {
          tdValue.textContent = row.value || '—';
        }

        tr.appendChild(tdLabel);
        tr.appendChild(tdValue);
        table.appendChild(tr);
      }

      secDiv.appendChild(table);
      this.container.appendChild(secDiv);
    }
  }

  _styleInput(input) {
    Object.assign(input.style, {
      background: '#0f172a',
      border: '1px solid #334155',
      color: '#f8fafc',
      padding: '2px 6px',
      borderRadius: '3px',
      width: '100%',
      boxSizing: 'border-box',
      fontSize: '12px',
    });
  }
}

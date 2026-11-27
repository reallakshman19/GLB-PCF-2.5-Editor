import { MASTERDB_VISIBLE_COLUMNS } from './masterdb-schema.js';
import { toVisibleRow } from './masterdb-normalize.js';

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderMasterDbGrid(container, state, handlers = {}) {
  const filterText = String(state.filterText || '').trim().toLowerCase();
  const tokens = filterText ? filterText.split(/\s+/).filter(Boolean) : [];
  const filtered = (state.rows || []).filter((row) => {
    if (!tokens.length) return true;
    const view = toVisibleRow(row);
    const rowText = MASTERDB_VISIBLE_COLUMNS.map((col) => String(view[col] ?? '').toLowerCase()).join(' ');
    return tokens.every((token) => rowText.includes(token));
  });

  const renderRowsHtml = (rows) => (
    rows.map((row) => {
      const view = toVisibleRow(row);
      return `<tr data-row-id="${esc(row.id)}" class="${state.selectedId === row.id ? 'active' : ''}">
        ${MASTERDB_VISIBLE_COLUMNS.map((col) => `<td><input data-row-id="${esc(row.id)}" data-col="${esc(col)}" value="${esc(view[col])}"></td>`).join('')}
      </tr>`;
    }).join('') || `<tr><td colspan="${MASTERDB_VISIBLE_COLUMNS.length}">No rows</td></tr>`
  );

  const renderFooterHtml = (filteredCount, totalCount) => `
    <span>Rows: ${filteredCount} / ${totalCount}</span>
    <span>${state.lastResolution?.matchKey ? `Last match: ${esc(state.lastResolution.matchKey)}` : 'Last match: —'}</span>
    <span>${state.dirty ? 'Unsaved changes' : 'Saved'}</span>
  `;

  const existingGrid = container.querySelector('.masterdb-grid');
  if (existingGrid) {
    const filterInput = container.querySelector('#masterdb-filter');
    if (filterInput && filterInput.value !== (state.filterText || '')) {
      filterInput.value = state.filterText || '';
    }
    const delBtn = container.querySelector('#btn-masterdb-delete');
    if (delBtn) delBtn.disabled = !state.selectedId;

    const tbody = existingGrid.querySelector('tbody');
    if (tbody) {
      tbody.innerHTML = renderRowsHtml(filtered);
      tbody.querySelectorAll('tr[data-row-id]').forEach((row) => {
        row.addEventListener('click', () => handlers.onSelect?.(row.dataset.rowId));
      });
      tbody.querySelectorAll('input[data-row-id][data-col]').forEach((input) => {
        input.addEventListener('input', (ev) => handlers.onEdit?.(ev.target.dataset.rowId, ev.target.dataset.col, ev.target.value));
      });
    }

    const footer = container.querySelector('.masterdb-footer');
    if (footer) {
      footer.innerHTML = renderFooterHtml(filtered.length, (state.rows || []).length);
    }
    return;
  }

  container.innerHTML = `
    <div class="masterdb-toolbar">
      <input class="masterdb-filter" id="masterdb-filter" placeholder="Filter component, size, rating..." value="${esc(state.filterText || '')}">
      <button id="btn-masterdb-add">+ Row</button>
      <button id="btn-masterdb-delete" ${state.selectedId ? '' : 'disabled'}>Delete</button>
      <button id="btn-masterdb-reset">Reset</button>
      <button id="btn-masterdb-export-json">Export JSON</button>
      <button id="btn-masterdb-export-csv">Export CSV</button>
      <button id="btn-masterdb-close">Close</button>
    </div>
    <div class="masterdb-grid-wrap">
      <table class="masterdb-grid">
        <thead>
          <tr>
            ${MASTERDB_VISIBLE_COLUMNS.map((col) => `<th>${esc(col)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${renderRowsHtml(filtered)}
        </tbody>
      </table>
    </div>
    <div class="masterdb-footer">
      ${renderFooterHtml(filtered.length, (state.rows || []).length)}
    </div>
  `;

  container.querySelector('#masterdb-filter')?.addEventListener('input', (ev) => handlers.onFilter?.(ev.target.value));
  container.querySelector('#btn-masterdb-add')?.addEventListener('click', () => handlers.onAdd?.());
  container.querySelector('#btn-masterdb-delete')?.addEventListener('click', () => {
    const activeRow = container.querySelector('tr[data-row-id].active');
    const rowId = activeRow ? activeRow.dataset.rowId : state.selectedId;
    handlers.onDelete?.(rowId);
  });
  container.querySelector('#btn-masterdb-reset')?.addEventListener('click', () => handlers.onReset?.());
  container.querySelector('#btn-masterdb-export-json')?.addEventListener('click', () => handlers.onExportJson?.());
  container.querySelector('#btn-masterdb-export-csv')?.addEventListener('click', () => handlers.onExportCsv?.());
  container.querySelector('#btn-masterdb-close')?.addEventListener('click', () => handlers.onClose?.());

  container.querySelectorAll('tbody tr[data-row-id]').forEach((row) => {
    row.addEventListener('click', () => handlers.onSelect?.(row.dataset.rowId));
  });
  container.querySelectorAll('tbody input[data-row-id][data-col]').forEach((input) => {
    input.addEventListener('input', (ev) => handlers.onEdit?.(ev.target.dataset.rowId, ev.target.dataset.col, ev.target.value));
  });
}

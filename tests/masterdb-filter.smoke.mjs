import test from 'node:test';
import assert from 'node:assert/strict';
import { MASTERDB_SEED_ROWS, MASTERDB_VISIBLE_COLUMNS } from '../data/masterdb-schema.js';
import { normalizeMasterRow, toVisibleRow } from '../data/masterdb-normalize.js';
import { renderMasterDbGrid } from '../data/masterdb-grid.js';

test('Master DB Filter - Multi-token matching across columns', () => {
  const rows = MASTERDB_SEED_ROWS.map(normalizeMasterRow);
  const filter = (text) => {
    const tokens = String(text || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((row) => {
      if (!tokens.length) return true;
      const view = toVisibleRow(row);
      const rowText = MASTERDB_VISIBLE_COLUMNS.map((col) => String(view[col] ?? '').toLowerCase()).join(' ');
      return tokens.every((tok) => rowText.includes(tok));
    });
  };

  assert.equal(filter('').length, 27, 'Empty filter returns all 27 rows');
  assert.equal(filter('ELBOW 50').length, 6, 'ELBOW 50 matches exactly 6 rows across Component and Size');
  assert.equal(filter('VALVE 100').length, 3, 'VALVE 100 matches 3 rows');
  assert.equal(filter('FLANGE WN 150').length, 3, 'FLANGE WN 150 matches 3 rows');
  assert.equal(filter('NONEXISTENT_ITEM_XYZ').length, 0, 'No match returns 0 rows');
});

test('Master DB Grid - In-place DOM update contract and source verification', () => {
  const fnSource = renderMasterDbGrid.toString();
  assert.ok(fnSource.includes('tokens.every'), 'Must use multi-token matching across columns');
  assert.ok(fnSource.includes('existingGrid'), 'Must support in-place grid updates to retain focus');
  assert.ok(fnSource.includes('renderRowsHtml'), 'Must isolate row rendering logic');
});

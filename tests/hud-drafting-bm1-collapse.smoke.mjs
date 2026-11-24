import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('HUD Drafting - Auto-collapses BM1 dashboard on drafting tool activation', () => {
  const hudSource = readFileSync('hud/hud-orchestrator.js', 'utf8');

  // Verify autoCollapseBm1 helper exists and queries both shellApi and window
  assert.match(hudSource, /const autoCollapseBm1 = \(\) =>/);
  assert.match(hudSource, /shellApi\?\.bm1Dashboard\?\.collapse\?\.\(\)/);
  assert.match(hudSource, /window\.__bm1Dashboard\?\.collapse\?\.\(\)/);

  // Verify autoCollapseBm1 is called across all drafting tool activation paths
  const draftingTools = [
    'activateLine',
    'activatePolyline',
    'activateSpline',
    'activateCircle',
    'activateArc',
    'activateInsert',
  ];

  for (const tool of draftingTools) {
    const pattern = new RegExp(`${tool}\\s*=\\s*\\([^)]*\\)\\s*=>\\s*\\{[\\s\\S]*?autoCollapseBm1\\(\\)`);
    assert.match(hudSource, pattern, `${tool} must call autoCollapseBm1() at activation`);
  }
});

test('App Bootstrap - Exposes bm1Dashboard on shellApi for HUD coordination', () => {
  const appSource = readFileSync('core/app.js', 'utf8');

  assert.match(appSource, /if \(shellApi\) shellApi\.bm1Dashboard = _bm1DashboardApi;/);
  assert.match(appSource, /if \(_bm1DashboardApi && typeof window !== 'undefined'\) window\.__bm1Dashboard = _bm1DashboardApi;/);
});

test('HUD BM1 auto-collapse preserves CAD boundaries without geometry leaks', () => {
  const hudSource = readFileSync('hud/hud-orchestrator.js', 'utf8');

  for (const forbidden of ['fabricatedLength', 'portOffset', 'gasketThickness', 'boltCount']) {
    assert.equal(hudSource.includes(forbidden), false, `HUD must not introduce ${forbidden}`);
  }
});

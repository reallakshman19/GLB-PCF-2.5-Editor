import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function loadPwTest() {
  for (const spec of ['@playwright/test', 'playwright/test']) {
    try { return await import(spec); } catch {}
  }
  const fallback = path.join(path.dirname(process.execPath), 'node_modules', 'playwright', 'test.mjs');
  return import(pathToFileURL(fallback).href);
}

const { test, expect } = await loadPwTest();
const SHOT_DIR = path.resolve('reports/hud-dynamic');

test('Dynamic CAD HUD: interactive tool switching, typing focus survival, preview persistence, geometry commit, and Macro integration', async ({ page }) => {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('http://127.0.0.1:3098/index.html?cadSelfCheck=1', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#hifi-viewer-canvas', { state: 'visible', timeout: 20000 });
  await page.waitForFunction(() => Boolean(window.__cadCoordinator && window.__hudApi && window._sceneRenderer), null, { timeout: 20000 });

  // 1. Fresh Draft 2D CAD workspace: click New 2D -> HUD stays auto-collapsed on idle [HUD] button until opened
  await page.click('#hifi-btn-new-dxf');
  await expect(page.locator('.hud-overlay')).toHaveClass(/is-hidden/);
  await page.locator('.hud-open-btn').click();
  await expect(page.locator('.hud-overlay .hud-header-title')).toHaveText('CAD HUD');
  await expect(page.locator('.hud-overlay [data-field="cmdInput"]')).toBeVisible();
  await page.locator('.hud-overlay [data-action="hide"]').click();

  // 2. Rapid latest-tool-wins cycling across Draw, Insert, Modify, Annotate
  const checks = [
    ['#hifi-tool-line', 'LINE', 'length'],
    ['#hifi-tool-polygon', 'POLYGON', 'sides'],
    ['#hifi-tool-circle', 'CIRCLE', 'radiusVal'],
    ['#hifi-tool-arc', 'ARC', 'startAngle'],
    ['#hifi-tool-ellipse', 'ELLIPSE', 'majorRadius'],
    ['#hifi-tool-valve', 'VALVE', 'size'],
    ['#hifi-tool-fillet', 'FILLET', 'filletRadius'],
    ['#hifi-tool-array', 'ARRAY', 'rows'],
    ['#hifi-tool-mtext', 'MTEXT', 'mtextText'],
  ];

  for (const [btnSel, expectedTitle, expectedField] of checks) {
    await page.click(btnSel);
    await expect(page.locator('.hud-overlay')).toHaveClass(/is-active/);
    await expect(page.locator('.hud-overlay .hud-header-title')).toHaveText(expectedTitle);
    await expect(page.locator(`.hud-overlay [data-field="${expectedField}"]`)).toBeVisible();
  }

  await page.screenshot({ path: path.join(SHOT_DIR, 'hud-mtext-active.png') });

  // 3. Typing focus survival + continuous keyboard input inside LINE HUD
  await page.click('#hifi-tool-line');
  const lenInput = page.locator('.hud-overlay [data-field="length"]');
  await lenInput.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('1450', { delay: 15 });

  // Simulate live mouse moves over canvas while input remains focused
  const canvasBox = await page.locator('#hifi-viewer-canvas').boundingBox();
  await page.mouse.move(canvasBox.x + 220, canvasBox.y + 220);
  await page.mouse.move(canvasBox.x + 300, canvasBox.y + 240);

  const stillFocused = await page.evaluate(() => document.activeElement?.dataset?.field === 'length');
  expect(stillFocused).toBe(true);
  await expect(lenInput).toHaveValue('1450');

  // Typing 'v' / 'f' inside HUD coordInput must NOT switch tool!
  const coordInput = page.locator('.hud-overlay [data-field="coordInput"]');
  await coordInput.click();
  await page.keyboard.type('@800,0');
  await expect(page.locator('.hud-overlay .hud-header-title')).toHaveText('LINE');

  // Commit Line segment via HUD Add Pt button
  await page.locator('.hud-overlay [data-action="cad-draft-add"]').click();
  const afterLineCount = await page.evaluate(() => window.__cadCoordinator.session.document.entities.length);
  expect(afterLineCount).toBe(1);

  // 4. Rubberband preview persistence across multiple requestAnimationFrame ticks
  await page.mouse.move(canvasBox.x + 360, canvasBox.y + 200);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const previewOk = await page.evaluate(() => {
    const sr = window._sceneRenderer;
    return Boolean(sr?._previewGroup?.visible && sr?._previewOwner === 'cad-draft');
  });
  expect(previewOk).toBe(true);
  await page.screenshot({ path: path.join(SHOT_DIR, 'hud-line-preview.png') });

  // 5. Polygon tool: edit Sides, toggle Circumscribed, commit via HUD, append & inspect Macro
  await page.click('#hifi-tool-polygon');
  await page.locator('.hud-overlay [data-field="sides"]').fill('7');
  await page.locator('.hud-overlay [data-action="seg-fit"][data-val="Circumscribed"]').click();
  await page.locator('.hud-overlay [data-field="radius"]').fill('350');
  await page.screenshot({ path: path.join(SHOT_DIR, 'hud-polygon-circumscribed.png') });
  await page.locator('.hud-overlay [data-action="cad-macro-append"]').click();
  await page.locator('.hud-overlay [data-action="cad-draft-polygon"]').click();

  const polyVertices = await page.evaluate(() => window.__cadCoordinator.session.document.entities.at(-1)?.geometry?.vertices?.length);
  expect(polyVertices).toBe(7);

  // 6. Array Polar toggle switches fields cleanly & executes
  await page.click('#hifi-tool-array');
  await page.locator('.hud-overlay [data-action="seg-arrayMode"][data-val="POLAR"]').click();
  await expect(page.locator('.hud-overlay [data-field="count"]')).toBeVisible();
  await expect(page.locator('.hud-overlay [data-field="fillAngle"]')).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, 'hud-array-polar.png') });

  // 7. Escape closes active tool & auto-collapses HUD back to [HUD] pill; Macro script panel has appended script
  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-overlay')).toHaveClass(/is-hidden/);
  const macroScript = await page.evaluate(() => window.__macroTerminal.getScript());
  expect(macroScript).toContain('POLYGON');
  expect(macroScript).toContain('SIDES=7');
  expect(macroScript).toContain('CIRCUMSCRIBED');

  // 8. Run self-check contract
  const selfCheck = await page.evaluate(() => window.__cadSelfCheck?.());
  expect(selfCheck?.failures || []).toEqual([]);
  expect(errors).toEqual([]);
});

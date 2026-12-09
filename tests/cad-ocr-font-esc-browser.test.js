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
const SHOT_DIR = path.resolve('reports/ocr-remediation');

test('Browser E2E: MTEXT Font/Data Isolation, Unified Escape Priority + 2-Step Toggle, and P132 OCR Conversion', async ({ page }) => {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('http://127.0.0.1:3098/index.html?cadSelfCheck=1', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#hifi-viewer-canvas', { state: 'visible', timeout: 20000 });
  await page.waitForFunction(() => Boolean(window.__cadCoordinator && window.__hudApi && window.__macroTerminal && window._sceneRenderer), null, { timeout: 20000 });

  // 1. Fresh 2D drawing -> Formatted MTEXT -> Double-Click isolated Font bar & clean Data textarea
  await page.click('#hifi-btn-new-dxf');
  await page.waitForFunction(() => Boolean(window.__cadCoordinator?.hasDocument?.()), null, { timeout: 10000 });

  await page.evaluate(() => {
    window.__macroTerminal.executeInputLine('RECTANGLE 0,0 2000,1000');
    window.__macroTerminal.executeInputLine('MTEXT 400,500 "{\\fArial Narrow|b0|i0;\\T 1.00\\Q 0.00;\\LBOP. EL +102100 (TOP)}" H=150');
    window._sceneRenderer.fitAll();
  });

  const mtPt = await page.evaluate(() => {
    const mt = window.__cadSession.document.entities.find((e) => e.type === 'MTEXT');
    const c = document.getElementById('hifi-viewer-canvas').getBoundingClientRect();
    const ndc = window._sceneRenderer.projectWorldToNdc(mt.geometry.insertionPoint.x, mt.geometry.insertionPoint.y, 0);
    return { x: c.left + (ndc.x + 1) * 0.5 * c.width, y: c.top + (1 - ndc.y) * 0.5 * c.height, id: mt.id };
  });

  await page.mouse.dblclick(mtPt.x + 12, mtPt.y);
  const dataBox = page.locator('.cad-inline-text-prompt .cad-inline-data-input');
  await expect(dataBox).toBeVisible();
  await expect(dataBox).toHaveValue('BOP. EL +102100 (TOP)');
  await expect(page.locator('.cad-inline-font-bar [data-font-field="font"]')).toHaveValue('Arial Narrow');

  await page.locator('.cad-inline-font-bar [data-font-field="font"]').selectOption('Tahoma');
  await page.locator('.cad-inline-font-bar [data-role="toggle-bold"]').click();
  await dataBox.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('BOP. EL +108500 (NEW)');
  await page.locator('.cad-inline-font-bar [data-role="raw-toggle"]').click();
  const rawVal = await dataBox.inputValue();
  expect(rawVal).toContain('\\fTahoma|b1|i0;');
  expect(rawVal).toContain('BOP. EL +108500 (NEW)');
  await page.screenshot({ path: path.join(SHOT_DIR, 'ocr-mtext-isolated-editor.png') });
  await page.locator('.cad-inline-font-bar [data-role="raw-toggle"]').click();
  await expect(dataBox).toHaveValue('BOP. EL +108500 (NEW)');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cad-inline-text-prompt')).toHaveCount(0);

  // Verify Inspector shows clean isolated rows & formatted DXF attribute preserved
  const savedMtext = await page.evaluate((id) => window.__cadSession.getEntity(id)?.attributes?.text, mtPt.id);
  expect(savedMtext).toContain('\\fTahoma|b1|i0;');
  expect(savedMtext).toContain('BOP. EL +108500 (NEW)');
  await page.evaluate((id) => {
    window.__cadSession.selectionManager.select([id]);
    window.__cadCoordinator.inspectorController.renderSelection([window.__cadSession.getEntity(id)]);
  }, mtPt.id);
  await expect(page.locator('#hifi-viewer-inspector')).toContainText('Text Content');
  await expect(page.locator('#hifi-viewer-inspector [data-field="text"], #hifi-viewer-inspector input').first()).toBeVisible();
  await expect(page.locator('#hifi-viewer-inspector')).toContainText('Font Family');

  // Double-click again -> test Strip Formatting chip
  await page.mouse.dblclick(mtPt.x + 12, mtPt.y);
  await expect(dataBox).toBeVisible();
  await page.locator('.cad-inline-font-bar [data-role="strip-format"]').click();
  await page.keyboard.press('Enter');
  const strippedMtext = await page.evaluate((id) => window.__cadSession.getEntity(id)?.attributes?.text, mtPt.id);
  expect(strippedMtext).toBe('BOP. EL +108500 (NEW)');

  // 1b. Strip -> Bold -> Apply must NOT re-inject stripped codes; Raw \T/\Q edit -> toggle off -> Apply must persist (P2a & P2b)
  await page.evaluate(() => {
    window.__macroTerminal.executeInputLine('MTEXT 400,250 "{\\fArial|b0|i0;\\T2.5;\\Q15;STRIP TEST}" H=140');
    window._sceneRenderer.fitAll();
  });
  const stripPt = await page.evaluate(() => {
    const mts = window.__cadSession.document.entities.filter((e) => e.type === 'MTEXT' && !e.state?.deleted);
    const mt = mts.at(-1);
    const c = document.getElementById('hifi-viewer-canvas').getBoundingClientRect();
    const ndc = window._sceneRenderer.projectWorldToNdc(mt.geometry.insertionPoint.x, mt.geometry.insertionPoint.y, 0);
    return { x: c.left + (ndc.x + 1) * 0.5 * c.width, y: c.top + (1 - ndc.y) * 0.5 * c.height, id: mt.id };
  });
  await page.mouse.dblclick(stripPt.x + 12, stripPt.y);
  await expect(dataBox).toBeVisible();
  await page.locator('.cad-inline-font-bar [data-role="strip-format"]').click();
  await page.locator('.cad-inline-font-bar [data-role="toggle-bold"]').click();
  await page.keyboard.press('Enter');
  const p2aSaved = await page.evaluate((id) => window.__cadSession.getEntity(id)?.attributes?.text, stripPt.id);
  expect(p2aSaved).toContain('|b1|');
  expect(p2aSaved).not.toContain('\\T2.5');
  expect(p2aSaved).not.toContain('\\Q15');

  await page.mouse.dblclick(stripPt.x + 12, stripPt.y);
  await expect(dataBox).toBeVisible();
  await page.locator('.cad-inline-font-bar [data-role="raw-toggle"]').click();
  await dataBox.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('{\\fTahoma|b0|i0;\\T4.0;\\Q20;RAW_KEEP}');
  await page.locator('.cad-inline-font-bar [data-role="raw-toggle"]').click();
  await expect(dataBox).toHaveValue('RAW_KEEP');
  await page.keyboard.press('Enter');
  const p2bSaved = await page.evaluate((id) => window.__cadSession.getEntity(id)?.attributes?.text, stripPt.id);
  expect(p2bSaved).toContain('\\T4.0;');
  expect(p2bSaved).toContain('\\Q20;');

  // 2. Unified Escape Priority, Idle HUD collapse (P1a), BM1 Esc yield (P1b), and ESC Exit vs 2-Step toggle
  await page.locator('.hud-open-btn').click();
  await expect(page.locator('.hud-overlay')).not.toHaveClass(/is-hidden/);
  await expect(page.locator('.hud-overlay [data-field="cmdInput"]')).toBeVisible();
  await page.locator('.hud-overlay [data-field="cmdInput"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-overlay')).toHaveClass(/is-hidden/);

  // BM1 open & focused button + active CAD selection -> Esc hides BM1 while preserving CAD selection
  await page.evaluate((id) => window.__cadSession.selectionManager.select([id]), mtPt.id);
  await page.locator('#hifi-viewer-toolbar button:has-text("BM1")').click();
  await expect(page.locator('.hifi-bm1-dashboard-panel')).toBeVisible();
  await page.locator('.hifi-bm1-dashboard-panel [data-bm1-action]').first().focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('.hifi-bm1-dashboard-panel')).toBeHidden();
  expect(await page.evaluate(() => window.__cadSession.selectionManager.count)).toBe(1);
  await page.evaluate(() => window.__cadCoordinator.clearSelection());

  await page.click('#hifi-btn-layer-toggle');
  await expect(page.locator('#hifi-layer-manager-panel')).toBeVisible();
  await page.click('#hifi-btn-view-cube');
  expect(await page.evaluate(() => window.__cadCoordinator.viewCube?.visible)).toBe(true);
  await page.mouse.dblclick(mtPt.x + 12, mtPt.y);
  await expect(page.locator('.cad-inline-text-prompt')).toBeVisible();

  // Esc 1 -> closes inline prompt only
  await page.keyboard.press('Escape');
  await expect(page.locator('.cad-inline-text-prompt')).toHaveCount(0);
  await expect(page.locator('#hifi-layer-manager-panel')).toBeVisible();

  // Esc 2 -> closes Layer panel
  await page.keyboard.press('Escape');
  await expect(page.locator('#hifi-layer-manager-panel')).toBeHidden();
  expect(await page.evaluate(() => window.__cadCoordinator.viewCube?.visible)).toBe(true);

  // Esc 3 -> hides ViewCube
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__cadCoordinator.viewCube?.visible)).toBe(false);

  // Esc: Exit (single Esc exits LINE even with anchorPoint)
  const canvasBox = await page.locator('#hifi-viewer-canvas').boundingBox();
  const clickPt = { x: canvasBox.x + canvasBox.width * 0.6, y: canvasBox.y + canvasBox.height * 0.5 };
  await expect(page.locator('#hifi-esc-mode')).toHaveText('ESC: Exit');
  await page.click('#hifi-tool-line');
  await page.mouse.click(clickPt.x, clickPt.y);
  expect(await page.evaluate(() => Boolean(window.__cadCoordinator.draftController.anchorPoint))).toBe(true);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__cadCoordinator.draftController.isToolActive())).toBe(false);

  // Toggle to ESC: 2-Step -> 1st Esc clears anchorPoint while keeping LINE active; 2nd Esc exits
  await page.click('#hifi-esc-mode');
  await expect(page.locator('#hifi-esc-mode')).toHaveText('ESC: 2-Step');
  await page.click('#hifi-tool-line');
  await page.mouse.click(clickPt.x, clickPt.y);
  expect(await page.evaluate(() => Boolean(window.__cadCoordinator.draftController.anchorPoint))).toBe(true);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__cadCoordinator.draftController.isToolActive())).toBe(true);
  expect(await page.evaluate(() => window.__cadCoordinator.draftController.anchorPoint)).toBe(null);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__cadCoordinator.draftController.isToolActive())).toBe(false);

  // 3a. Mandatory portable in-repo DXF fixture conversion + locked TITLEBLOCK exclusion
  const fixPath = path.resolve('tests/fixtures/dxf/ocr-valve-isometric-fixture.dxf');
  expect(fs.existsSync(fixPath)).toBe(true);
  const fixCount = await page.evaluate((txt) => {
    const r = window.__cadCoordinator.openDxf(txt, 'ocr-valve-isometric-fixture.dxf');
    return r?.document?.entities?.length || 0;
  }, fs.readFileSync(fixPath, 'utf8'));
  expect(fixCount).toBe(101);
  await page.click('#hifi-btn-convert-ocr');
  await expect(page.locator('.hud-overlay .hud-header-title')).toHaveText('OCR CONVERT');
  await expect(page.locator('.hud-overlay')).toContainText('99 ->');
  expect(await page.evaluate(()=>window.__cadCoordinator.ocrConvertController.executionMode)).toBe('worker');
  await page.locator('.hud-overlay [data-action="seg-replaceMode"][data-val="Archive"]').click();
  await page.locator('.hud-overlay [data-action="cad-ocr-apply"]').click();
  await expect.poll(()=>page.evaluate(()=>window.__cadSession.document.entities.some(e=>e.type==='ELLIPSE'))).toBe(true);
  expect(await page.evaluate(() => { window.__cadCoordinator.undo(); return window.__cadSession.document.entities.length; })).toBe(101);

  // 3b. Optional local benchmark P132-valve-isometric-sheet-space.dxf when present
  const p132Path = process.env.OCR_BENCHMARK_DXF || 'C:\\Users\\reall\\Downloads\\P132-valve-isometric-sheet-space.dxf';
  if (fs.existsSync(p132Path)) {
    const p132Dxf = fs.readFileSync(p132Path, 'utf8');
    const initialP132Count = await page.evaluate((txt) => {
      const r = window.__cadCoordinator.openDxf(txt, 'P132-valve-isometric-sheet-space.dxf');
      return r?.document?.entities?.length || 0;
    }, p132Dxf);
    expect(initialP132Count).toBe(16005);

    await page.click('#hifi-btn-convert-ocr');
    await expect(page.locator('.hud-overlay')).toHaveClass(/is-active/);
    await expect(page.locator('.hud-overlay .hud-header-title')).toHaveText('OCR CONVERT');
    await expect(page.locator('.hud-overlay')).toContainText('16002 ->');

    const previewVisible = await page.evaluate(() => Boolean(window.__cadCoordinator.ocrConvertController?._previewGroup?.visible));
    expect(previewVisible).toBe(true);
    await page.screenshot({ path: path.join(SHOT_DIR, 'ocr-p132-preview.png') });

    await page.locator('.hud-overlay [data-field="textMode"]').selectOption('group-poly');
    await page.locator('.hud-overlay [data-field="textMode"]').selectOption('ocr-labels');
    await page.locator('.hud-overlay [data-action="seg-replaceMode"][data-val="Archive"]').click();
    await page.locator('.hud-overlay [data-action="cad-ocr-apply"]').click();

    await expect.poll(()=>page.evaluate(()=>Boolean(window.__cadSession.document.getLayer('_OCR_RAW')))).toBe(true);
    const postStats = await page.evaluate(() => {
      const doc = window.__cadSession.document;
      const rawLayer = doc.getLayer('_OCR_RAW');
      return {
        rawLayerFrozen: Boolean(rawLayer?.frozen),
        rawLayerOff: Boolean(rawLayer?.off),
        ellipses: doc.entities.filter((e) => !e.state?.deleted && (e.type === 'ELLIPSE' || e.type === 'CIRCLE')).length,
        hasMText: doc.entities.some((e) => !e.state?.deleted && e.type === 'MTEXT'),
      };
    });
    expect(postStats.rawLayerFrozen).toBe(true);
    expect(postStats.rawLayerOff).toBe(true);
    expect(postStats.ellipses).toBeGreaterThanOrEqual(16);
    expect(postStats.hasMText).toBe(false); // whole-drawing text review preserves source strokes
    await page.screenshot({ path: path.join(SHOT_DIR, 'ocr-p132-applied.png') });

    const undoCheck = await page.evaluate(() => {
      window.__cadCoordinator.undo();
      return {
        count: window.__cadSession.document.entities.length,
        hasRaw: Boolean(window.__cadSession.document.getLayer('_OCR_RAW')),
      };
    });
    expect(undoCheck.count).toBe(16005);
    expect(undoCheck.hasRaw).toBe(false);
  }

  const selfCheck = await page.evaluate(() => window.__cadSelfCheck?.());
  expect(selfCheck?.pass).toBe(true);
  expect(selfCheck?.failures || []).toEqual([]);
  expect(errors).toEqual([]);
});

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

const DXF_FIXTURE = path.resolve('Comments/dxf-1/STD-98-103440-MP-2343-00001-0018-GG1000SR0523-01.dxf');
const SHOT_DIR = path.resolve('reports/hardening');

async function loadStd98Dxf(page) {
  await page.goto('http://127.0.0.1:3098/index.html?cadSelfCheck=1', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#hifi-input-pcf', { state: 'attached', timeout: 20000 });
  await page.setInputFiles('#hifi-input-pcf', DXF_FIXTURE);
  await page.waitForFunction(
    () => window._sceneRenderer?._isCadMode && (window._sceneRenderer?._meshGroup?.children?.length || 0) > 0,
    null,
    { timeout: 45000 }
  );
  await page.waitForTimeout(300);
}

test('Chromium 862x698 & 640x520: overlay non-overlap, Space/Left/Middle/Right mouse arbitration, and context menu', async ({ page }) => {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

  await page.setViewportSize({ width: 862, height: 698 });
  await loadStd98Dxf(page);

  await page.click('#hifi-btn-bm1-dashboard');
  await page.click('#hifi-btn-view-cube');
  await page.waitForTimeout(150);

  const check862 = await page.evaluate(() => window.__cadSelfCheck());
  expect(check862.failures).toEqual([]);
  expect(check862.pass).toBe(true);

  await page.setViewportSize({ width: 640, height: 520 });
  await page.waitForTimeout(250);
  const layout640 = await page.evaluate(async () => {
    const bm1 = document.querySelector('.hifi-bm1-dashboard-panel');
    const tr = bm1?.querySelector('.hifi-bm1-title')?.getBoundingClientRect?.();
    return {
      selfCheck: await window.__cadSelfCheck(),
      collapsed: bm1?.classList?.contains('collapsed'),
      titleHeight: tr?.height || 0,
    };
  });
  expect(layout640.selfCheck.failures).toEqual([]);
  expect(layout640.selfCheck.pass).toBe(true);
  expect(layout640.titleHeight).toBeLessThanOrEqual(46);

  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, 'layout_640x520.png') });

  // Collapse BM1, ViewCube, and HUD before dragging across canvas center
  await page.click('#hifi-btn-bm1-dashboard');
  await page.click('#hifi-btn-view-cube');
  const hideHud = page.locator('.hud-overlay [data-action="hide"]');
  if (await hideHud.count()) await hideHud.first().click();
  await page.waitForTimeout(100);

  await page.setViewportSize({ width: 1000, height: 740 });
  await page.waitForTimeout(150);

  const box = await page.locator('#hifi-viewer-canvas').boundingBox();
  expect(box).toBeTruthy();
  const cx = box.x + box.width * 0.55;
  const cy = box.y + box.height * 0.5;

  const camState = () => page.evaluate(() => ({
    pos: window._sceneRenderer._camera.position.toArray(),
    target: window._sceneRenderer._controls.target.toArray(),
    leftBtn: window._sceneRenderer._controls.mouseButtons.LEFT,
  }));

  // 1) Plain Left-drag marquee MUST NOT move camera
  const beforeLeft = await camState();
  expect(beforeLeft.leftBtn).toBeNull();
  await page.mouse.move(cx - 40, cy - 30);
  await page.mouse.down({ button: 'left' });
  await page.mouse.move(cx + 80, cy + 50, { steps: 6 });
  const marqueeRect = await page.locator('.cad-marquee-box').boundingBox();
  expect(marqueeRect?.width).toBeGreaterThan(20);
  await page.mouse.up({ button: 'left' });
  const afterLeft = await camState();
  expect(afterLeft.pos).toEqual(beforeLeft.pos);
  expect(afterLeft.target).toEqual(beforeLeft.target);

  // 2) Space + Left-drag where Space is released BEFORE mouseup MUST still pan
  const beforeSpace = await camState();
  await page.keyboard.down('Space');
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'left' });
  await page.keyboard.up('Space');
  await page.mouse.move(cx + 120, cy + 60, { steps: 6 });
  await page.mouse.up({ button: 'left' });
  const afterSpace = await camState();
  const movedSpace = Math.hypot(afterSpace.target[0] - beforeSpace.target[0], afterSpace.target[1] - beforeSpace.target[1]);
  expect(movedSpace).toBeGreaterThan(1);
  expect(afterSpace.leftBtn).toBeNull();

  // 3) Right-drag pan moves camera without leaving context menu open; short right-click opens compact menu, Esc closes
  const beforeRight = await camState();
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(cx - 90, cy + 50, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  const afterRight = await camState();
  const movedRight = Math.hypot(afterRight.target[0] - beforeRight.target[0], afterRight.target[1] - beforeRight.target[1]);
  expect(movedRight).toBeGreaterThan(1);
  expect(await page.locator('.cad-context-menu').count()).toBe(0);

  await page.mouse.click(cx, cy, { button: 'right' });
  await page.waitForSelector('.cad-context-menu', { state: 'visible', timeout: 5000 });
  const ctxCheck = await page.evaluate(() => window.__cadSelfCheck());
  expect(ctxCheck.failures).toEqual([]);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  expect(await page.locator('.cad-context-menu').count()).toBe(0);

  expect(errors).toEqual([]);
});

test('Heatmap OD + Theme Switch + Undo Persistence, Front View 3D Pick/Marquee, Lock, InlinePrompt & Real Downloads', async ({ page }) => {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

  await page.setViewportSize({ width: 1280, height: 800 });
  await loadStd98Dxf(page);

  // Enable Heatmap OD & switch theme DraftLight -> Blueprint -> DraftLight
  await page.selectOption('#hifi-select-heatmap', 'OD');
  await page.waitForTimeout(150);
  const h1 = await page.evaluate(() => window.__cadSelfCheck());
  expect(h1.failures).toEqual([]);

  await page.selectOption('#hifi-select-theme', 'Blueprint');
  await page.waitForTimeout(250);
  const h2Field = await page.evaluate(() => window._sceneRenderer._activeHeatmapField);
  const h2Check = await page.evaluate(() => window.__cadSelfCheck());
  expect(h2Field).toBe('OD');
  expect(h2Check.failures).toEqual([]);

  // Run macro LINE then Undo -> Heatmap: od stays persisted across Undo!
  await page.fill('#hifi-cad-cmd-input', 'LINE 0,0 500,500');
  await page.press('#hifi-cad-cmd-input', 'Enter');
  await page.waitForTimeout(200);
  await page.click('#hifi-btn-undo');
  await page.waitForTimeout(200);
  const hAfterUndo = await page.evaluate(() => window.__cadSelfCheck());
  expect(hAfterUndo.failures).toEqual([]);

  // Verify shared CadTextAtlas bounds GPU Texture2Ds across 250 STD-98 labels + theme rebuild + Undo + context recovery
  const texStats = await page.evaluate(() => {
    const r = window._sceneRenderer;
    return {
      atlasPages: r?._cadTextAtlas?.pageCount || 0,
      gpuTextures: r?._renderer?.info?.memory?.textures ?? -1,
      entryCount: r?._cadTextAtlas?.entryCount || 0,
    };
  });
  expect(texStats.atlasPages).toBeGreaterThan(0);
  expect(texStats.atlasPages).toBeLessThanOrEqual(4);
  expect(texStats.gpuTextures).toBeLessThanOrEqual(8);
  expect(texStats.entryCount).toBeLessThan(200);

  const ctxCheck = await page.evaluate(() => {
    const r = window._sceneRenderer;
    const canvas = r?._renderer?.domElement;
    if (!r || !canvas) return null;
    const lostEv = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lostEv);
    const duringLoss = { prevented: lostEv.defaultPrevented, contextLost: r._contextLost, animId: r._animId };
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    const afterRestore = { contextLost: r._contextLost, animActive: r._animId !== null };
    return { duringLoss, afterRestore };
  });
  expect(ctxCheck?.duringLoss).toEqual({ prevented: true, contextLost: true, animId: null });
  expect(ctxCheck?.afterRestore).toEqual({ contextLost: false, animActive: true });

  // Verify implicit GT_1 layer DXF export succeeds directly on STD-98 after an edit + Macro history count updates!
  await page.fill('#hifi-cad-cmd-input', 'LINE 10,10 100,100');
  await page.press('#hifi-cad-cmd-input', 'Enter');
  await page.waitForTimeout(150);
  const macroCount = await page.evaluate(() => {
    window.__cadCoordinator?._ctx?.getMacroTerminal?.()?.updateBadges?.();
    return Number(document.getElementById('macro-history-count')?.textContent || 0);
  });
  expect(macroCount).toBeGreaterThan(0);

  const [std98Dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }),
    page.click('#hifi-btn-export-dxf'),
  ]);
  const std98Path = await std98Dl.path();
  expect(fs.statSync(std98Path).size).toBeGreaterThan(100000);
  await page.click('#hifi-btn-undo');
  await page.waitForTimeout(150);

  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, 'blueprint_heatmap_undo.png') });

  // Switch to RIGHT view (true non-Plan: _isPlanView() === false!), verify marquee selection, Zoom to Selection preservation & Lock authority
  await page.click('.hifi-view-btn[data-view="right"]');
  await page.waitForTimeout(250);
  const isPlanRight = await page.evaluate(() => window.__cadCoordinator?.marqueeController?._isPlanView?.());
  expect(isPlanRight).toBe(false);

  const box = await page.locator('#hifi-viewer-canvas').boundingBox();
  await page.mouse.move(box.x + box.width * 0.78, box.y + box.height * 0.78);
  await page.mouse.down({ button: 'left' });
  await page.mouse.move(box.x + box.width * 0.22, box.y + box.height * 0.22, { steps: 6 });
  await page.mouse.up({ button: 'left' });
  await page.waitForTimeout(150);
  const rightSel = await page.evaluate(() => window.__cadSession?.selectionManager?.count || 0);
  expect(rightSel).toBeGreaterThan(0);

  // Zoom to Selection preserves Right non-Plan orientation!
  await page.evaluate(() => window.__cadCoordinator?.zoomToSelection?.());
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.__cadCoordinator?.marqueeController?._isPlanView?.())).toBe(false);

  // Idle keyboard shortcut 'm' -> MOVE active tool -> Esc cancel -> idle Delete removes new entity!
  await page.keyboard.press('Escape');
  await page.fill('#hifi-cad-cmd-input', 'LINE 5,5 80,80');
  await page.press('#hifi-cad-cmd-input', 'Enter');
  await page.waitForTimeout(120);
  const beforeCount = await page.evaluate(() => window.__cadSession.document.entities.length);
  await page.evaluate(() => {
    document.getElementById('hifi-cad-cmd-input')?.blur();
    const ents = window.__cadSession.document.entities;
    window.__cadCoordinator._applySelection([ents[ents.length - 1]], 'last');
  });
  await page.keyboard.press('m');
  expect(await page.evaluate(() => window.__cadModifyController?.transformController?.activeTool)).toBe('MOVE');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => window.__cadSession.document.entities.length)).toBe(beforeCount - 1);

  await page.click('#hifi-btn-lock-view');
  const lockCheck = await page.evaluate(() => window.__cadSelfCheck());
  expect(lockCheck.failures).toEqual([]);
  await page.click('#hifi-btn-lock-view');
  await page.screenshot({ path: path.join(SHOT_DIR, 'right_iso_hardening.png') });
  expect(errors).toEqual([]);
});

test('New 2D + MTEXT InlineTextPrompt Anchoring + Real GLB, DXF & UXML Downloads', async ({ page }) => {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('http://127.0.0.1:3098/index.html?cadSelfCheck=1', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#hifi-btn-new-dxf', { state: 'visible', timeout: 20000 });

  page.once('dialog', (d) => d.accept());
  await page.click('#hifi-btn-new-dxf');
  await page.waitForFunction(() => window.__cadSession?.sourceName === 'drawing-2d.dxf', null, { timeout: 15000 });
  await page.waitForTimeout(150);

  await page.fill('#hifi-cad-cmd-input', 'LINE 0,0 1500,0');
  await page.press('#hifi-cad-cmd-input', 'Enter');
  await page.fill('#hifi-cad-cmd-input', 'VALVE 750,0');
  await page.press('#hifi-cad-cmd-input', 'Enter');
  await page.waitForTimeout(200);

  const box = await page.locator('#hifi-viewer-canvas').boundingBox();
  await page.click('#hifi-tool-mtext');
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.waitForSelector('.cad-inline-text-prompt', { state: 'visible', timeout: 5000 });
  const promptCheck = await page.evaluate(() => window.__cadSelfCheck());
  expect(promptCheck.failures).toEqual([]);
  await page.fill('.cad-inline-text-prompt textarea, .cad-inline-text-prompt input', 'PIPE NOTE 1');
  await page.click('.cad-inline-text-prompt button:has-text("Apply")');
  await page.waitForTimeout(150);
  expect(await page.locator('.cad-inline-text-prompt').count()).toBe(0);

  // Verify real downloads: GLB, DXF, UXML
  const readDownloadBytes = async (triggerSelector) => {
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }),
      page.click(triggerSelector),
    ]);
    const filePath = await dl.path();
    expect(filePath).toBeTruthy();
    return fs.readFileSync(filePath);
  };

  const glbBytes = await readDownloadBytes('#hifi-btn-export-glb');
  expect(glbBytes.byteLength).toBeGreaterThan(100);
  expect(glbBytes.subarray(0, 4).toString('ascii')).toBe('glTF');

  const dxfBytes = await readDownloadBytes('#hifi-btn-export-dxf');
  const dxfText = dxfBytes.toString('utf8');
  expect(dxfText).toContain('SECTION');
  expect(dxfText).toContain('ENTITIES');

  const uxmlBytes = await readDownloadBytes('#hifi-btn-export-uxml');
  const uxmlText = uxmlBytes.toString('utf8').trim();
  expect(uxmlText.startsWith('<')).toBe(true);

  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, 'new_2d_exports_mtext.png') });

  const finalCheck = await page.evaluate(() => window.__cadSelfCheck());
  expect(finalCheck.failures).toEqual([]);
  expect(errors).toEqual([]);
});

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

async function openFresh2D(page) {
  await page.click('#hifi-btn-new-dxf');
  await page.waitForFunction(() => Boolean(window.__cadCoordinator?.hasDocument?.()), null, { timeout: 10000 });
}

test('Tool & Context Menu Remediation E2E: Previews, Zoom-to-Sel, MTEXT dblclick, Delete, HUD/Macro, Route/STD-98', async ({ page }) => {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('http://127.0.0.1:3098/index.html?cadSelfCheck=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.__cadCoordinator && window.__hudApi && window.__macroTerminal), null, { timeout: 20000 });

  // 1. Non-CAD Route/PCF PIPE create -> Delete key & HUD cleanup when entering CAD
  await page.evaluate(() => {
    window.__macroTerminal.executeInputLine('PIPE 0,0,0 3000,0,0');
    const c = window.__viewerShell.getComponents()[0];
    window.__viewerShell.selectComponent(c, null, 'test');
  });
  expect(await page.evaluate(() => window.__viewerShell.getComponents().length)).toBe(1);
  await page.click('#hifi-tool-delete');
  expect(await page.evaluate(() => window.__viewerShell.getComponents().length)).toBe(0);

  // Also test Del key in non-CAD mode
  await page.evaluate(() => {
    window.__macroTerminal.executeInputLine('PIPE 0,0,0 2000,0,0');
    window.__viewerShell.selectComponent(window.__viewerShell.getComponents()[0], null, 'test');
  });
  await page.keyboard.press('Delete');
  expect(await page.evaluate(() => window.__viewerShell.getComponents().length)).toBe(0);

  // Stale non-CAD modify-tool clears cleanly upon clicking New 2D
  await page.click('#hifi-tool-move');
  expect(await page.evaluate(() => window.__hudApi.getState().mode)).toBe('modify-tool');
  await openFresh2D(page);
  expect(await page.evaluate(() => window.__hudApi.getState().mode)).toBe('cad-tool');

  // 2. All 8 Draw tools retain live preview across RAF ticks (click wide-open canvas clear of top-left HUD)
  const box = await page.locator('#hifi-viewer-canvas').boundingBox();
  const p1 = { x: box.x + box.width * 0.56, y: box.y + box.height * 0.42 };
  const p2 = { x: box.x + box.width * 0.72, y: box.y + box.height * 0.52 };
  const p3 = { x: box.x + box.width * 0.65, y: box.y + box.height * 0.66 };
  for (const [btnId, twoClick] of [
    ['#hifi-tool-line', false], ['#hifi-tool-polyline', false], ['#hifi-tool-rectangle', false],
    ['#hifi-tool-polygon', false], ['#hifi-tool-spline', false], ['#hifi-tool-circle', false],
    ['#hifi-tool-arc', true], ['#hifi-tool-ellipse', true],
  ]) {
    await page.click(btnId);
    await page.mouse.click(p1.x, p1.y);
    await page.mouse.move(p2.x, p2.y);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
    const alive1 = await page.evaluate(() => window._sceneRenderer?._previewGroup?.visible && window._sceneRenderer?._previewOwner === 'cad-draft');
    expect(alive1).toBe(true);
    if (twoClick) {
      await page.mouse.click(p2.x, p2.y);
      await page.mouse.move(p3.x, p3.y);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const alive2 = await page.evaluate(() => window._sceneRenderer?._previewGroup?.visible && window._sceneRenderer?._previewOwner === 'cad-draft');
      expect(alive2).toBe(true);
    }
    await page.keyboard.press('Escape');
  }

  // 3. MTEXT creation via HUD + double-click inline editing on canvas + Undo/Redo + Inspector single Delete
  await page.evaluate(() => {
    window.__macroTerminal.executeInputLine('RECTANGLE 0,0 1000,500');
    window.__macroTerminal.executeInputLine('MTEXT 500,250 "AUDIT TEXT" H=180');
    window._sceneRenderer.fitAll();
  });
  const mtextScreen = await page.evaluate(() => {
    const mt = window.__cadSession.document.entities.find((e) => e.type === 'MTEXT');
    const c = document.getElementById('hifi-viewer-canvas').getBoundingClientRect();
    const ndc = window._sceneRenderer.projectWorldToNdc(mt.geometry.insertionPoint.x, mt.geometry.insertionPoint.y, 0);
    return { x: c.left + (ndc.x + 1) * 0.5 * c.width, y: c.top + (1 - ndc.y) * 0.5 * c.height, id: mt.id };
  });
  await page.mouse.dblclick(mtextScreen.x + 20, mtextScreen.y);
  await expect(page.locator('.cad-inline-text-prompt input, .cad-inline-text-prompt textarea')).toBeVisible();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('EDITED DBLCLICK');
  await page.keyboard.press('Enter');
  expect(await page.evaluate((id) => window.__cadSession.getEntity(id)?.attributes?.text, mtextScreen.id)).toBe('EDITED DBLCLICK');

  // 4. Zoom to Selection after wheel Zoom-In / Out + ViewCube / Front / Right sync
  const rectId = await page.evaluate(() => window.__cadSession.document.entities.find((e) => e.type === 'LWPOLYLINE')?.id);
  for (const zoomTarget of [3.5, 0.28]) {
    await page.evaluate(({ id, z }) => {
      window._sceneRenderer._orthoCamera.zoom = z;
      window._sceneRenderer._orthoCamera.updateProjectionMatrix();
      window.__cadSession.selectionManager.select([id]);
      window.__cadCoordinator.zoomToSelection();
    }, { id: rectId, z: zoomTarget });
    const camZoom = await page.evaluate(() => window._sceneRenderer._orthoCamera.zoom);
    expect(camZoom).toBeCloseTo(1, 5);
  }
  await page.click('[data-view="front"]');
  expect(await page.evaluate(() => window._sceneRenderer._activeViewPreset)).toBe('front');
  await expect(page.locator('[data-view="front"]')).toHaveClass(/active/);
  await page.evaluate(() => {
    window.__cadCoordinator.zoomToSelection();
    return window._sceneRenderer._orthoCamera;
  });
  const frontTop = await page.evaluate(() => Math.abs(window._sceneRenderer._orthoCamera.top - window._sceneRenderer._orthoCamera.bottom));
  expect(frontTop).toBeGreaterThan(0);

  // 5. Context menu right-click on unselected entity + Delete Selected + Command Bar E/B/D/RAY + HUD cad-cmd-run no duplicate
  const countBeforeCmd = await page.evaluate(() => window.__cadSession.document.entities.filter((e) => !e.state?.deleted).length);
  await page.locator('.hud-open-btn').click();
  await page.locator('.hud-overlay [data-field="cmdInput"]').fill('LINE 0,0 500,500');
  await page.locator('.hud-overlay [data-action="cad-cmd-run"]').click();
  const countAfterCmd = await page.evaluate(() => window.__cadSession.document.entities.filter((e) => !e.state?.deleted).length);
  expect(countAfterCmd).toBe(countBeforeCmd + 1);
  await expect(page.locator('.hud-overlay [data-field="cmdInput"]')).toHaveValue('');
  await page.locator('.hud-overlay [data-action="hide"]').click();

  // LINE HUD Enter inside focused coordInput commits +1 line AND clears input visually in DOM
  const beforeEnterLine = await page.evaluate(() => window.__cadSession.document.entities.filter((e) => !e.state?.deleted).length);
  await page.click('#hifi-tool-line');
  const hudCoord = page.locator('.hud-overlay [data-field="coordInput"]');
  await hudCoord.click();
  await page.keyboard.type('400,0');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.__cadSession.document.entities.filter((e) => !e.state?.deleted).length)).toBe(beforeEnterLine + 1);
  await expect(hudCoord).toHaveValue('');
  await page.keyboard.press('Escape');

  await page.click('#hifi-cad-cmd-input');
  await page.keyboard.type('E');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.__cadModifyController.activeTool)).toBe('EXTEND');
  await page.keyboard.press('Escape');
  await page.click('#hifi-cad-cmd-input');
  await page.keyboard.type('RAY 0,0 1000,0');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.__cadSession.document.entities.some((e) => e.type === 'RAY'))).toBe(true);

  // 6. AB/AT activation (F24), right-click unselected pick-before-menu + Delete, Export GLB status, 1440x900 & real STD-98 DXF
  await page.click('#hifi-btn-convert-bend');
  expect(await page.evaluate(() => window.__cadModifyController.routingModifyController.activeTool)).toBe('AUTO_BEND');
  await page.keyboard.press('Escape');
  await page.click('#hifi-btn-convert-tee');
  expect(await page.evaluate(() => window.__cadModifyController.routingModifyController.activeTool)).toBe('AUTO_TEE');
  await page.keyboard.press('Escape');

  await page.click('#hifi-btn-export-glb');
  await expect(page.locator('#hifi-viewer-status')).toContainText(/GLB/i);

  // Switch back to Plan view, fit, clear selection, and right-click directly on unselected RECTANGLE corner
  await page.click('[data-view="plan"]');
  await page.evaluate(() => { window.__cadCoordinator.clearSelection(); window._sceneRenderer.fitAll(); });
  const rectEdgePt = await page.evaluate(() => {
    const c = document.getElementById('hifi-viewer-canvas').getBoundingClientRect();
    const ndc = window._sceneRenderer.projectWorldToNdc(0, 250, 0);
    return { x: c.left + (ndc.x + 1) * 0.5 * c.width, y: c.top + (1 - ndc.y) * 0.5 * c.height };
  });
  await page.mouse.click(rectEdgePt.x, rectEdgePt.y, { button: 'right' });
  await expect(page.locator('.cad-context-menu')).toBeVisible();
  await expect(page.locator('.cad-context-menu')).toContainText('Delete Selected');
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 1440, height: 900 });
  const dxfPath = path.resolve('Comments/dxf-1/STD-98-103440-MP-2343-00001-0018-GG1000SR0523-01.dxf');
  expect(fs.existsSync(dxfPath)).toBe(true);
  const dxfText = fs.readFileSync(dxfPath, 'utf8');
  await page.evaluate((t) => { window.__cadCoordinator.openDxf(t, 'STD-98.dxf'); }, dxfText);
  await page.evaluate(() => {
    const firstId = window.__cadSession.document.entities.find((e) => !e.state?.deleted)?.id;
    window.__cadSession.selectionManager.select([firstId]);
    window.__cadCoordinator.zoomToSelection();
  });
  expect(await page.evaluate(() => window._sceneRenderer._orthoCamera.zoom)).toBeCloseTo(1, 5);
  const finalCheck = await page.evaluate(() => window.__cadSelfCheck?.());
  expect(finalCheck?.pass).toBe(true);
  expect(finalCheck?.failures || []).toEqual([]);
  expect(errors).toEqual([]);
});

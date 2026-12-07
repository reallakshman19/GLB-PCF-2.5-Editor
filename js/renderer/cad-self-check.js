/**
 * js/renderer/cad-self-check.js
 *
 * Runtime CAD viewport, mouse/lock authority, overlay parity, and DOM layout
 * self-check (auto-exposed when ?cadSelfCheck=1 or window.__GLB_PCF_DEV__).
 */

function isVisibleRect(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return null;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return null;
  }
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : null;
}

function rectsOverlap(a, b, tol = 1.5) {
  const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return ox > tol && oy > tol;
}

export function runCadSelfCheck({ coordinator = null, renderer = null } = {}) {
  const failures = [];
  const coords = coordinator || (typeof window !== 'undefined' ? window.__cadCoordinator : null);
  const rend = renderer || coords?._ctx?.renderer || (typeof window !== 'undefined' ? window._sceneRenderer : null);

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    const dockSelectors = [
      ['activePill', '#hifi-canvas-active-pill'],
      ['viewBadge', '#hifi-canvas-view-badge'],
      ['hudOverlay', '.hud-overlay'],
      ['bm1Panel', '.hifi-bm1-dashboard-panel'],
      ['cmdBar', '#hifi-cad-cmdbar'],
      ['snapBar', '#hifi-canvas-snapbar'],
      ['viewCube', '#hifi-view-cube-overlay'],
    ];

    const boxes = [];
    for (const [name, sel] of dockSelectors) {
      const el = document.querySelector(sel);
      const r = isVisibleRect(el);
      if (!r) continue;
      if (r.left < -1 || r.right > window.innerWidth + 1) {
        failures.push(`Overlay ${name} (${sel}) clipped horizontally: [${r.left.toFixed(1)}, ${r.right.toFixed(1)}] vs innerWidth=${window.innerWidth}`);
      }
      boxes.push({ name, rect: r });
    }

    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        if (rectsOverlap(boxes[i].rect, boxes[j].rect)) {
          failures.push(`Overlay overlap between ${boxes[i].name} and ${boxes[j].name}`);
        }
      }
    }

    for (const sel of ['.cad-hover-badge', '.cad-context-menu', '.cad-inline-text-prompt']) {
      const els = [...document.querySelectorAll(sel)];
      if (els.length > 1) failures.push(`Duplicate floating popover count=${els.length} for ${sel}`);
      for (const el of els) {
        const r = isVisibleRect(el);
        if (r && r.width >= 380) {
          failures.push(`Popover ${sel} stretched to width=${r.width.toFixed(1)} (>=380)`);
        }
      }
    }

    for (const [name, sel] of [['bm1Panel', '.hifi-bm1-dashboard-panel:not(.hidden):not(.collapsed)'], ['hudOverlay', '.hud-overlay:not(.is-hidden)']]) {
      const el = document.querySelector(sel);
      const r = isVisibleRect(el);
      if (!r) continue;
      if (r.width < 200) {
        failures.push(`Panel ${name} crushed to width=${r.width.toFixed(1)} (<200)`);
      }
      if ((el.scrollWidth || 0) > (el.clientWidth || r.width) + 2) {
        failures.push(`Panel ${name} overflows horizontally: scrollWidth=${el.scrollWidth} > clientWidth=${el.clientWidth}`);
      }
    }

    const bm1Title = document.querySelector('.hifi-bm1-dashboard-panel:not(.hidden) .hifi-bm1-title');
    const bm1TitleRect = isVisibleRect(bm1Title);
    if (bm1Title && bm1TitleRect && bm1TitleRect.height > 46) {
      failures.push(`BM1 header title wrapped excessively (height=${bm1TitleRect.height.toFixed(1)} > 46)`);
    }

    const heatmapSel = document.getElementById('hifi-select-heatmap');
    if (heatmapSel && rend?._isCadMode && rend?._meshGroup) {
      const val = heatmapSel.value || 'none';
      if ((rend._activeHeatmapField || 'none') !== val) {
        failures.push(`Heatmap parity mismatch: UI=${val} vs renderer=${rend._activeHeatmapField}`);
      }
      if (val !== 'none') {
        let tagged = 0;
        rend._meshGroup.traverse((n) => {
          if ((n.isMesh || n.isLine || n.isPoints) && n.material && n.userData?._origColor !== undefined) tagged += 1;
        });
        if (tagged === 0 && (rend._meshGroup.children?.length || 0) > 0) {
          failures.push(`Heatmap=${val} active but 0 CAD materials have _origColor applied`);
        }
      }
    }

    const filePill = document.getElementById('hifi-active-file-pill');
    if (filePill && coords?.hasDocument?.() && coords.session?.sourceName) {
      const txt = String(filePill.textContent || '').trim();
      if (txt !== coords.session.sourceName) {
        failures.push(`Active file pill "${txt}" !== session.sourceName "${coords.session.sourceName}"`);
      }
    }

    if (rend?._meshGroup) {
      let labelMismatch = 0;
      rend._meshGroup.traverse((n) => {
        if (n.userData?.isCadLabel && n.visible !== Boolean(rend._labelsVisible)) labelMismatch += 1;
      });
      if (labelMismatch > 0) {
        failures.push(`${labelMismatch} isCadLabel objects disagree with _labelsVisible=${rend._labelsVisible}`);
      }
    }

    // SC-5: Viewbar & ViewCube preset parity
    if (rend?._isCadMode && rend?._activeViewPreset) {
      const preset = String(rend._activeViewPreset).toLowerCase();
      const activeViews = [...document.querySelectorAll('[data-view].active')].map((b) => b.getAttribute('data-view'));
      if (activeViews.length > 1 || (activeViews.length === 1 && activeViews[0] !== preset)) {
        failures.push(`SC-5 View preset mismatch: renderer=${preset} vs activeViewbar=${JSON.stringify(activeViews)}`);
      }
      if (coords?.viewCube?.activePreset && String(coords.viewCube.activePreset).toLowerCase() !== preset) {
        failures.push(`SC-5 ViewCube mismatch: renderer=${preset} vs cube=${coords.viewCube.activePreset}`);
      }
    }

    // SC-6: UI/HUD & button contract parity when CAD doc open
    const hudSt = window.__hudApi?.getState?.();
    if (hudSt && coords?.hasDocument?.() && !coords.isAnyToolActive?.() && ['modify-tool', 'line-draw', 'insert-component'].includes(hudSt.mode)) {
      failures.push(`SC-6 Stale non-CAD HUD mode '${hudSt.mode}' active while CAD document is idle`);
    }
    if (document.getElementById('hifi-tool-extend') && !document.getElementById('hifi-tool-block')) {
      failures.push('SC-6 Missing #hifi-tool-block button in Insert palette');
    }
  }

  // SC-1: Controller THREE & overlay group integrity when renderer exposes getThree()
  const hasThreeApi = typeof rend?.getThree === 'function';
  if (coords?.hasDocument?.() && hasThreeApi && rend?.getThree?.()) {
    const checks = [
      ['draft', coords.draftController, null],
      ['insert', coords.insertController, '_overlayGroup'],
      ['annotate', coords.annotateController, '_previewGroup'],
      ['breakJoin', coords.modifyController?.breakJoinController, '_markerGroup'],
      ['routingModify', coords.modifyController?.routingModifyController, '_markerGroup'],
    ];
    for (const [name, ctrl, grpKey] of checks) {
      if (!ctrl) continue;
      if (grpKey && !ctrl.THREE) failures.push(`SC-1 ${name} controller missing THREE instance`);
      if (grpKey && !ctrl[grpKey]) failures.push(`SC-1 ${name} controller missing overlay ${grpKey}`);
    }
    if (coords.gripOverlay && !coords.gripOverlay.group) {
      failures.push('SC-1 gripOverlay missing Three.js group');
    }
  }

  // SC-2: Preview ownership & active draft live preview parity
  if (rend?._previewGroup) {
    const owner = rend._previewOwner || 'hud';
    if (!['hud', 'cad-draft'].includes(owner)) {
      failures.push(`SC-2 Invalid _previewOwner=${owner}`);
    }
    if (rend._previewGroup.visible && owner === 'cad-draft' && coords?.draftController && !coords.draftController.isToolActive?.()) {
      failures.push('SC-2 _previewGroup visible with owner=cad-draft while draftController is inactive');
    }
  }

  // SC-3: Ortho camera zoom & controls target finiteness
  if (rend?._orthoCamera) {
    const z = rend._orthoCamera.zoom;
    if (!Number.isFinite(z) || z <= 0) failures.push(`SC-3 Invalid ortho zoom=${z}`);
  }
  if (rend?._controls?.target) {
    const t = rend._controls.target;
    if (!Number.isFinite(t.x) || !Number.isFinite(t.y) || !Number.isFinite(t.z)) {
      failures.push('SC-3 Non-finite OrbitControls target');
    }
  }

  // SC-4: Selection / highlight / inspector consistency
  if (coords?.hasDocument?.()) {
    const selIds = coords.session?.selectionManager?.getIds?.() || [];
    for (const id of selIds) {
      const ent = coords.session?.getEntity?.(id);
      if (!ent || ent.state?.deleted) failures.push(`SC-4 Deleted/missing entity in selectionManager: ${id}`);
    }
    const hlIds = rend?._selectedEntityIds || [];
    for (const id of hlIds) {
      const ent = coords.session?.getEntity?.(id);
      if (!ent || ent.state?.deleted) failures.push(`SC-4 Stale/deleted entity in renderer highlight: ${id}`);
    }
  }

  if (rend?._controls) {
    if (rend._isCadMode && !rend._spacePanning && rend._controls.mouseButtons?.LEFT !== null) {
      failures.push(`CAD mouse authority violated: LEFT=${rend._controls.mouseButtons?.LEFT} (expected null)`);
    }
    if (rend._viewLocked && rend._controls.enabled !== false) {
      failures.push('Lock authority violated: _viewLocked=true but _controls.enabled !== false');
    }
  }

  return { pass: failures.length === 0, failures };
}

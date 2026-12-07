import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createCadDocumentSession } from '../js/ui/cad/cad-document-session.js';
import { CadDraftController } from '../js/renderer/cad-draft-controller.js';
import { CadInsertController } from '../js/renderer/cad-insert-controller.js';
import { CadModifyController } from '../js/renderer/cad-modify-controller.js';
import { CadAnnotateController } from '../js/renderer/cad-annotate-controller.js';
import { buildCadToolViewSpec, formatToolMacroPreview } from '../hud/hud-cad-schema.js';
import { createHudCadBridge } from '../hud/hud-cad-bridge.js';
import { patchHudRoot, renderCadSpecHtml } from '../hud/hud-dom-patch.js';
import { installHudKeyboard } from '../hud/hud-keyboard.js';
import { executeMacroScriptReport } from '../macro/macro-engine.js';
import { VIEWER_UI_IDS } from '../js/ui/viewer-ui-contract.js';

function makeCoordinatorHarness() {
  const session = createCadDocumentSession();
  session.createBlankDocument('hud-falsifier.dxf');
  const macroCalls = [];
  const scriptLines = [];
  let promptValue = '';
  let bridge = null;
  let lastHudState = { visible: false, mode: 'idle', cadToolState: null, cadPrompt: '' };

  const onPrompt = (p) => {
    promptValue = String(p || '');
    lastHudState.cadPrompt = promptValue;
    bridge?.sync?.();
  };

  const mockRenderer = {
    _previewOwner: 'hud',
    renderCadModel: () => {},
    updateHudPreview: (_d, owner = 'hud') => { mockRenderer._previewOwner = owner; },
    addOverlayGroup: () => {},
    clearSnapGlyph: () => {},
    setSnapGlyph: () => {},
    highlightEntityIds: () => {},
    fitAll: () => {},
  };

  const draftController = new CadDraftController({ cadSession: session, renderer: mockRenderer, onPromptChange: onPrompt, standaloneKeyEvents: false });
  const insertController = new CadInsertController({ cadSession: session, renderer: mockRenderer, onPromptChange: onPrompt, standaloneKeyEvents: false });
  const modifyController = new CadModifyController({ cadSession: session, renderer: mockRenderer, onPromptChange: onPrompt });
  const annotateController = new CadAnnotateController({ cadSession: session, renderer: mockRenderer, onPromptChange: onPrompt, standaloneKeyEvents: false });

  const coordinator = {
    session,
    draftController,
    insertController,
    modifyController,
    annotateController,
    _ctx: { renderer: mockRenderer, syncCadTree: () => {} },
    commandBar: { submit: () => true },
    layerManager: { toggle: () => {} },
    hasDocument: () => session.hasDocument(),
    isAnyToolActive: () => Boolean(draftController.activeTool || insertController.activeComponent || insertController.activeBlockName || modifyController.isToolActive() || annotateController.activeTool),
    _deactivateAllTools(except = null) {
      if (except !== 'draft') draftController.deactivateTool();
      if (except !== 'insert') insertController.deactivateTool?.();
      if (except !== 'modify') modifyController.cancelTool();
      if (except !== 'annotate') annotateController.cancelTool();
    },
    activateDraftTool(tool, opts) { this._deactivateAllTools('draft'); return draftController.activateTool(tool, opts); },
    activateInsertTool(comp, opts) { this._deactivateAllTools('insert'); return insertController.activateTool(comp, opts); },
    activateModifyTool(tool, opts) { this._deactivateAllTools('modify'); return modifyController.activateTool(tool, opts); },
    activateAnnotateTool(tool, opts) { this._deactivateAllTools('annotate'); return annotateController.activateTool(tool, opts); },
    activateBlockInsertTool(name, opts) { this._deactivateAllTools('insert'); return insertController.activateBlockTool(name, opts); },
    clearSelection: () => session.selectionManager?.clear?.(),
  };

  const hudApi = {
    getState: () => lastHudState,
    setCadToolState: (cadToolState, cadPrompt = '', opts = {}) => {
      lastHudState = {
        ...lastHudState,
        mode: 'cad-tool',
        cadToolState,
        cadPrompt: String(cadPrompt ?? ''),
        cadTool: cadToolState?.tool || null,
        visible: opts.visible !== undefined ? opts.visible : lastHudState.visible,
        errors: opts.errors || [],
      };
    },
  };

  const macroTerminal = {
    recordCadMacro: (line, meta) => { macroCalls.push({ line, meta }); return true; },
    appendScriptLine: (line) => { scriptLines.push(line); return scriptLines.join('\n'); },
  };

  bridge = createHudCadBridge({
    coordinator,
    hudApi,
    getMacroTerminal: () => macroTerminal,
    setViewerStatus: () => {},
  });
  bridge.init();

  return { session, coordinator, bridge, getHud: () => lastHudState, macroCalls, scriptLines };
}

test('F-HUD-01: Latest-Tool-Wins dynamically switches CAD HUD specs across all tool families and auto-collapses on Esc', () => {
  const { coordinator, bridge, getHud } = makeCoordinatorHarness();

  // Starts idle and auto-collapsed
  assert.equal(getHud().mode, 'cad-tool');
  assert.equal(getHud().cadToolState.tool, 'idle');
  assert.equal(getHud().visible, false);

  const cycle = [
    () => coordinator.activateDraftTool('line'),
    () => coordinator.activateDraftTool('polygon'),
    () => coordinator.activateDraftTool('rectangle'),
    () => coordinator.activateDraftTool('circle'),
    () => coordinator.activateDraftTool('arc'),
    () => coordinator.activateDraftTool('ellipse'),
    () => coordinator.activateDraftTool('polyline'),
    () => coordinator.activateDraftTool('spline'),
    () => coordinator.activateInsertTool('VALVE'),
    () => coordinator.activateInsertTool('TEE'),
    () => coordinator.activateModifyTool('FILLET'),
    () => coordinator.activateModifyTool('CHAMFER'),
    () => coordinator.activateModifyTool('ARRAY'),
    () => coordinator.activateModifyTool('ROTATE'),
    () => coordinator.activateModifyTool('SCALE'),
    () => coordinator.activateModifyTool('MIRROR'),
    () => coordinator.activateModifyTool('AUTO_BEND'),
    () => coordinator.activateModifyTool('AUTO_TEE'),
    () => coordinator.activateAnnotateTool('MTEXT'),
    () => coordinator.activateAnnotateTool('LEADER'),
    () => coordinator.activateAnnotateTool('HATCH'),
    () => coordinator.activateAnnotateTool('DIM_LINEAR'),
  ];

  const expectedTitles = [
    'LINE', 'POLYGON', 'RECTANGLE', 'CIRCLE', 'ARC', 'ELLIPSE', 'POLYLINE', 'SPLINE',
    'VALVE', 'TEE', 'FILLET', 'CHAMFER', 'ARRAY', 'ROTATE', 'SCALE', 'MIRROR', 'AUTO BEND', 'AUTO TEE',
    'MTEXT', 'LEADER', 'HATCH', 'DIM LINEAR',
  ];

  cycle.forEach((activate, idx) => {
    activate();
    bridge.sync();
    const state = getHud();
    assert.equal(state.visible, true, `Tool ${expectedTitles[idx]} must auto-open HUD`);
    const spec = buildCadToolViewSpec(state.cadToolState);
    assert.equal(spec.title, expectedTitles[idx]);
    assert.ok(Array.isArray(spec.rows) && spec.rows.length > 0, `${expectedTitles[idx]} must expose editable fields`);
    assert.ok(spec.macroPreview, `${expectedTitles[idx]} must emit macro preview`);
  });

  // Dismissed via close (x) stays hidden until switching to another tool
  bridge.sync({ forceHide: true });
  assert.equal(getHud().visible, false);
  coordinator.activateDraftTool('polygon');
  assert.equal(getHud().visible, true, 'Switching tool clears prior dismissal and re-opens HUD');

  // Escape cancels tool and collapses unpinned HUD back to [HUD] pill
  bridge.handleCancel();
  assert.equal(getHud().cadToolState.tool, 'idle');
  assert.equal(getHud().visible, false);
});

test('F-HUD-02: Numeric/text HUD inputs commit real DXF entities, sync controllers, and emit Macro history + script', () => {
  const { session, coordinator, bridge, getHud, macroCalls, scriptLines } = makeCoordinatorHarness();
  const doc = session.document;

  // Line tool via HUD axis/length commit
  coordinator.activateDraftTool('line');
  bridge.updateField('axis', 'Y');
  bridge.updateField('length', '750');
  bridge.handleAction('cad-draft-add');
  assert.equal(doc.entities.length, 1);
  assert.equal(doc.entities[0].type, 'LINE');
  assert.equal(Math.round(doc.entities[0].geometry.end.y), 750);
  assert.match(macroCalls.at(-1).line, /^LINE 0,0 0,750/);

  // Append macro to script
  bridge.handleAction('cad-macro-append');
  assert.ok(scriptLines.length >= 1);

  // Polygon with Circumscribed toggle & 8 sides
  coordinator.activateDraftTool('polygon');
  bridge.updateField('sides', '8');
  bridge.updateField('fit', 'Circumscribed');
  bridge.updateField('radius', '300');
  assert.equal(coordinator.draftController.polygonSides, 8);
  assert.equal(coordinator.draftController.polygonInscribed, false);
  bridge.handleAction('cad-draft-polygon');
  assert.equal(doc.entities.length, 2);
  assert.equal(doc.entities[1].geometry.vertices.length, 8);
  assert.match(macroCalls.at(-1).line, /SIDES=8 CIRCUMSCRIBED/);

  // Rectangle & Circle Diameter mode & MText
  coordinator.activateDraftTool('rectangle');
  bridge.updateField('width', '900');
  bridge.updateField('height', '450');
  bridge.handleAction('cad-draft-rect');
  assert.equal(doc.entities.length, 3);

  coordinator.activateDraftTool('circle');
  bridge.updateField('circleMode', 'Diameter');
  bridge.updateField('radiusVal', '400');
  bridge.handleAction('cad-draft-circle');
  assert.equal(doc.entities[3].type, 'CIRCLE');
  assert.equal(doc.entities[3].geometry.radius, 200);

  coordinator.activateAnnotateTool('MTEXT');
  bridge.updateField('mtextText', 'HUD NOTE 01');
  bridge.updateField('textHeight', '180');
  bridge.updateField('coordInput', '200,300');
  bridge.handleAction('cad-ann-commit');
  assert.equal(doc.entities[4].type, 'MTEXT');
  assert.equal(doc.entities[4].attributes.text, 'HUD NOTE 01');

  // Verify idle state when user pins open renders CAD HUD cmd bar
  bridge.handleCancel();
  bridge.sync({ forceOpen: true });
  assert.equal(getHud().visible, true);
  assert.equal(buildCadToolViewSpec(getHud().cadToolState).title, 'CAD HUD');
});

test('F-HUD-03: patchHudRoot preserves focused input node identity & caret during live preview updates', () => {
  let innerHtmlWrites = 0;
  const infoSlot = { outerHTML: '' };
  const macroWrap = { hidden: true };
  const macroCodeEl = { textContent: '', title: '' };
  const focusedInput = { dataset: { field: 'length' }, value: '12' };
  const otherInput = { dataset: { field: 'coordInput' }, value: '' };
  const fakeDoc = { activeElement: focusedInput };
  const prevDoc = globalThis.document;
  globalThis.document = fakeDoc;

  try {
    const root = {
      dataset: {},
      contains: (el) => el === focusedInput || el === otherInput,
      set innerHTML(_v) { innerHtmlWrites += 1; },
      querySelector: (sel) => {
        if (sel === '.hud-badge') return { hidden: false, textContent: '' };
        if (sel === '[data-hud-slot="info"]') return infoSlot;
        if (sel === '[data-hud-slot="macro"]') return macroWrap;
        if (sel === '.hud-macro-code') return macroCodeEl;
        if (sel === '[data-field="length"]') return focusedInput;
        if (sel === '[data-field="coordInput"]') return otherInput;
        return null;
      },
      querySelectorAll: () => [],
    };

    const snap1 = { family: 'draft', tool: 'line', inputs: { axis: 'X', sign: 1, length: '12', coordInput: '' }, previewPoint: { x: 100, y: 0, z: 0 } };
    const spec1 = buildCadToolViewSpec(snap1);
    patchHudRoot(root, 'cad:draft:line::::', () => renderCadSpecHtml(spec1), spec1, []);
    assert.equal(innerHtmlWrites, 1);

    // Simulate live keystroke + pointer move changing preview & macro
    focusedInput.value = '1250';
    const snap2 = { ...snap1, inputs: { ...snap1.inputs, length: '1250' }, previewPoint: { x: 1250, y: 0, z: 0 } };
    const spec2 = buildCadToolViewSpec(snap2);
    patchHudRoot(root, 'cad:draft:line::::', () => renderCadSpecHtml(spec2), spec2, []);

    assert.equal(innerHtmlWrites, 1, 'Same structuralKey must NEVER rewrite root.innerHTML while input has focus');
    assert.equal(focusedInput.value, '1250');
    assert.match(macroCodeEl.textContent, /X1250/);
    assert.match(infoSlot.outerHTML, /1250/);

    // Tool switch changes structuralKey -> rebuilds cleanly
    const polySpec = buildCadToolViewSpec({ family: 'draft', tool: 'polygon', inputs: { sides: 6, radius: 500, fit: 'Inscribed' } });
    patchHudRoot(root, 'cad:draft:polygon::::', () => renderCadSpecHtml(polySpec), polySpec, []);
    assert.equal(innerHtmlWrites, 2, 'Tool switch must rebuild HUD structure');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('F-HUD-04: installHudKeyboard never hijacks keys inside HUD inputs and suppresses legacy shortcuts in CAD mode', () => {
  const listeners = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    addEventListener: (ev, fn) => listeners.set(ev, fn),
    removeEventListener: (ev) => listeners.delete(ev),
  };

  try {
    let cadActive = true;
    const called = [];
    const inputEl = { tagName: 'INPUT', isContentEditable: false };
    const root = { contains: (el) => el === inputEl };

    const cleanup = installHudKeyboard(root, {
      isCadActive: () => cadActive,
      line: () => called.push('line'),
      insert: (c) => called.push(`insert:${c}`),
      axis: (a) => called.push(`axis:${a}`),
      sign: (s) => called.push(`sign:${s}`),
      cancel: () => called.push('cancel'),
    });

    const onKeyDown = listeners.get('keydown');
    for (const k of ['l', 'v', 'f', 't', 'x', '+', '-']) {
      let prevented = false;
      onKeyDown({ key: k, target: inputEl, defaultPrevented: false, preventDefault: () => { prevented = true; } });
      assert.equal(prevented, false, `Typing '${k}' inside HUD input must not be intercepted`);
    }
    assert.deepEqual(called, []);

    // CAD mode outside inputs: legacy 'v'/'f'/'l' must stay silent
    onKeyDown({ key: 'v', target: { tagName: 'CANVAS' }, defaultPrevented: false, preventDefault: () => {} });
    assert.deepEqual(called, []);

    // Escape still cancels
    onKeyDown({ key: 'Escape', target: inputEl, defaultPrevented: false, preventDefault: () => {} });
    assert.deepEqual(called, ['cancel']);

    // Non-CAD mode: 'l' triggers legacy HUD line
    cadActive = false;
    onKeyDown({ key: 'l', target: { tagName: 'CANVAS' }, defaultPrevented: false, preventDefault: () => {} });
    assert.deepEqual(called, ['cancel', 'line']);
    cleanup();
  } finally {
    globalThis.window = prevWindow;
  }
});

test('F-HUD-05: SceneRenderer._animate respects cad-draft preview ownership & HUD->Macro replay executes MOVE/STRETCH/DELETE/POLYGON', () => {
  const srSrc = fs.readFileSync(path.resolve('js/renderer/scene-renderer.js'), 'utf8');
  assert.match(srSrc, /this\._previewOwner !== 'cad-draft'/, 'SceneRenderer._animate must not wipe cad-draft previews');

  const session = createCadDocumentSession();
  session.createBlankDocument('macro-replay.dxf');
  const ctx = { workingOrigin: { x: 0, y: 0, z: 0 }, lastPoint: null, lastEntities: [], cadSession: session };
  const script = [
    'LINE 0,0 1000,0',
    'MOVE 200,150',
    'STRETCH 100,0 BOX=1000,100,1300,200',
    'POLYGON 500,500 R=250 SIDES=6 CIRCUMSCRIBED',
    'SCALE 2 500,500',
    'FILLET R=75',
    'AUTO_BEND R=220',
  ].join('\n');

  const report = executeMacroScriptReport(script, ctx);
  assert.equal(report.ok, true, `CAD Macro replay failed: ${JSON.stringify(report.results)}`);
  const ent0 = session.document.entities[0];
  assert.equal(ent0.type, 'LINE');
  assert.equal(Math.round(ent0.geometry.start.x), 200);
  assert.equal(Math.round(ent0.geometry.end.x), 1300, 'STRETCH BOX must stretch only matching endpoint');

  // Verify DELETE macro removes target entity cleanly
  const delReport = executeMacroScriptReport(`DELETE ${ent0.id}`, ctx);
  assert.equal(delReport.ok, true);
  assert.equal(ent0.state.deleted, true);

  // Confirm VIEWER_UI_IDS & scene-renderer contracts remain intact
  assert.equal(typeof VIEWER_UI_IDS.toolPolygon, 'string');
});

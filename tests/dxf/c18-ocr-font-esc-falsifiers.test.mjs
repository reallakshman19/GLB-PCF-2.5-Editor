import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createCadDocumentSession } from '../../js/ui/cad/cad-document-session.js';
import { DxfEntity } from '../../formats/dxf/model/dxf-entity.js';
import { DxfDocumentParser } from '../../formats/dxf/parser/dxf-document-parser.js';
import { DxfDocumentWriter } from '../../formats/dxf/writer/dxf-document-writer.js';
import { splitMTextFontAndData, composeMTextWithFont, cleanMTextFormatting } from '../../formats/dxf/render/annotations/index.js';
import { projectTextPrimitive } from '../../formats/dxf/render/dxf-text-renderer.js';
import { resolveEntityStyle } from '../../formats/dxf/render/dxf-style-resolver.js';
import { CadTextAtlas } from '../../js/renderer/cad-text-atlas.js';
import { buildCadPlanarText } from '../../js/renderer/cad-text-builder.js';
import { createHudCadBridge } from '../../hud/hud-cad-bridge.js';
import { openInlineTextEditForEntity } from '../../js/ui/cad/cad-text-edit-helper.js';
import { formatCadInspectorSections, buildTextFieldEditUpdates } from '../../js/ui/cad/cad-inspector-adapter.js';
import { CadDraftController, CadDraftTool } from '../../js/renderer/cad-draft-controller.js';
import { CadTransformController } from '../../js/renderer/cad-transform-controller.js';
import { handleCadEscapeKey } from '../../js/tabs/viewer-cad-esc.js';
import { analyzeOcrConversion, autoSuggestOcrOptions } from '../../core/geometry/ocr-reconstruct/index.js';
import { ConvertOcrToNativeCommand, EditTextCommand, AddEntityCommand } from '../../core/commands/cad/index.js';
import { CadOcrConvertController } from '../../js/renderer/cad-ocr-convert-controller.js';

function makeFakeEv() {
  const ev = {
    key: 'Escape',
    defaultPrevented: false,
    stopped: false,
    immediateStopped: false,
    preventDefault() { ev.defaultPrevented = true; },
    stopPropagation() { ev.stopped = true; },
    stopImmediatePropagation() { ev.immediateStopped = true; },
  };
  return ev;
}

test('F25: MTEXT Font & Data isolation, composer roundtrip, Inspector controls, and native DXF Save', () => {
  const rawMText = '{\\fArial Narrow|b0|i0;\\T 1.00\\Q 0.00;\\LBOP. EL +102100 (TOP)\\PDN150}';
  const split = splitMTextFontAndData(rawMText);

  assert.equal(split.data, 'BOP. EL +102100 (TOP)\nDN150', 'MTEXT plain data excludes \\f, \\T, \\Q, \\L and braces');
  assert.equal(split.envelope.font, 'Arial Narrow');
  assert.equal(split.envelope.bold, false);
  assert.equal(split.envelope.italic, false);
  assert.equal(split.envelope.underline, true);
  assert.equal(split.envelope.tracking, 1);
  assert.equal(split.envelope.oblique, 0);
  assert.equal(cleanMTextFormatting(rawMText), 'BOP. EL +102100 (TOP)\nDN150');

  const recomposed = composeMTextWithFont(split.envelope, 'BOP. EL +108450 (BOT)\nDN200');
  assert.match(recomposed, /^\{?\\fArial Narrow\|b0\|i0;/);
  assert.match(recomposed, /\\LBOP\. EL \+108450 \(BOT\)\\PDN200\}?$/);
  assert.equal(splitMTextFontAndData(recomposed).data, 'BOP. EL +108450 (BOT)\nDN200');

  const session = createCadDocumentSession();
  const baseWithTwoStyles = [
    '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1015', '9', '$HANDSEED', '5', '40', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LTYPE', '5', '10', '70', '1', '0', 'LTYPE', '5', '11', '2', 'CONTINUOUS', '70', '0', '3', 'Solid', '72', '65', '73', '0', '40', '0.0', '0', 'ENDTAB',
    '0', 'TABLE', '2', 'LAYER', '5', '12', '70', '1', '0', 'LAYER', '5', '13', '2', '0', '70', '0', '62', '7', '6', 'CONTINUOUS', '0', 'ENDTAB',
    '0', 'TABLE', '2', 'STYLE', '5', '14', '70', '2',
    '0', 'STYLE', '5', '15', '2', 'STANDARD', '70', '0', '40', '0.0', '41', '1.0', '50', '0.0', '71', '0', '42', '2.5', '3', 'txt', '4', '',
    '0', 'STYLE', '5', '1F', '2', 'ISO_NOTE', '70', '0', '40', '0.0', '41', '1.0', '50', '0.0', '71', '0', '42', '2.5', '3', 'simplex', '4', '',
    '0', 'ENDTAB',
    '0', 'TABLE', '2', 'BLOCK_RECORD', '5', '18', '70', '2',
    '0', 'BLOCK_RECORD', '5', '19', '100', 'AcDbSymbolTableRecord', '100', 'AcDbBlockTableRecord', '2', '*Model_Space',
    '0', 'BLOCK_RECORD', '5', '1A', '100', 'AcDbSymbolTableRecord', '100', 'AcDbBlockTableRecord', '2', '*Paper_Space',
    '0', 'ENDTAB', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'BLOCKS',
    '0', 'BLOCK', '5', '1B', '8', '0', '2', '*Model_Space', '70', '0', '10', '0.0', '20', '0.0', '30', '0.0', '3', '*Model_Space', '1', '', '0', 'ENDBLK', '5', '1C', '8', '0',
    '0', 'BLOCK', '5', '1D', '8', '0', '2', '*Paper_Space', '70', '0', '10', '0.0', '20', '0.0', '30', '0.0', '3', '*Paper_Space', '1', '', '0', 'ENDBLK', '5', '1E', '8', '0',
    '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', '0', 'ENDSEC', '0', 'EOF', '',
  ].join('\n');
  session.loadDxf(baseWithTwoStyles, 'f25.dxf');
  const mt = new DxfEntity({
    type: 'MTEXT',
    layerId: '0',
    geometry: { insertionPoint: { x: 100, y: 200, z: 0 } },
    attributes: { text: rawMText, height: 150, styleName: 'STANDARD' },
  });
  session.executeCommand(new AddEntityCommand(mt));

  const sections = formatCadInspectorSections(mt, null, session.document);
  const textRows = sections.find((s) => s.title === 'Geometry')?.rows || [];
  const labelSet = new Set(textRows.map((r) => r.label));
  for (const reqLabel of ['Text Content', 'Text Style', 'Font Family', 'Bold', 'Italic', 'Underline', 'Tracking', 'Oblique (°)', 'Inline Format', 'Raw DXF Text']) {
    assert.ok(labelSet.has(reqLabel), `Inspector Text section exposes isolated row: ${reqLabel}`);
  }
  assert.equal(textRows.find((r) => r.label === 'Text Content')?.rawValue, 'BOP. EL +102100 (TOP)\nDN150');

  // Text Content update preserves font envelope
  const dataPatch = buildTextFieldEditUpdates(mt, 'text', 'NEW LINE 1');
  session.executeCommand(new EditTextCommand(mt.id, dataPatch));
  assert.match(mt.attributes.text, /Arial Narrow/);
  assert.match(mt.attributes.text, /NEW LINE 1/);

  // Font & Bold update mutates envelope while preserving plain data
  const boldPatch = buildTextFieldEditUpdates(mt, 'mtextBold', true);
  session.executeCommand(new EditTextCommand(mt.id, boldPatch));
  const fontPatch = buildTextFieldEditUpdates(mt, 'mtextFont', 'Tahoma');
  session.executeCommand(new EditTextCommand(mt.id, fontPatch));
  const parsedAfter = splitMTextFontAndData(mt.attributes.text);
  assert.equal(parsedAfter.envelope.font, 'Tahoma');
  assert.equal(parsedAfter.envelope.bold, true);
  assert.equal(parsedAfter.data, 'NEW LINE 1');

  // Native DXF save + reparse retains isolated text and custom style attributes cleanly
  const stylePatch = buildTextFieldEditUpdates(mt, 'styleName', 'ISO_NOTE');
  session.executeCommand(new EditTextCommand(mt.id, stylePatch));
  const savedDxf = DxfDocumentWriter.write(session.document);
  const reparsed = DxfDocumentParser.parse(savedDxf, { fileName: 'f25-out.dxf' });
  const outMt = reparsed.entities.find((e) => e.type === 'MTEXT');
  assert.ok(outMt);
  assert.equal(outMt.attributes.styleName, 'ISO_NOTE');
  assert.equal(splitMTextFontAndData(outMt.attributes.text).data, 'NEW LINE 1');

  // Strip Formatting removes inline wrappers
  const stripPatch = buildTextFieldEditUpdates(mt, 'mtextStrip', true);
  session.executeCommand(new EditTextCommand(mt.id, stripPatch));
  assert.equal(mt.attributes.text, 'NEW LINE 1');
});

test('F26: Unified CAD Escape arbiter priority order & Exit vs 2-Step toggle contract', () => {
  for (const rel of [
    'js/renderer/cad-transform-controller.js',
    'js/renderer/cad-break-join-controller.js',
    'js/renderer/cad-routing-modify-controller.js',
    'js/renderer/cad-insert-controller.js',
  ]) {
    const src = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.match(src, /this\._standaloneKeyEvents[\s\S]{0,80}window\.addEventListener\('keydown'/, `${rel} gates window keydown on _standaloneKeyEvents`);
  }
  const modSrc = fs.readFileSync(path.resolve('js/renderer/cad-modify-controller.js'), 'utf8');
  assert.match(modSrc, /standaloneKeyEvents:\s*false/, 'CadModifyController isolates child delegates from duplicate window key listeners');
  assert.match(modSrc, /this\._standaloneKeyEvents[\s\S]{0,80}window\.addEventListener\('keydown'/, 'CadModifyController gates window keydown on _standaloneKeyEvents');
  const coordSrc = fs.readFileSync(path.resolve('js/tabs/viewer-cad-coordinator.js'), 'utf8');
  assert.match(coordSrc, /standaloneKeyEvents:\s*false/, 'ViewerCadCoordinator disables standalone window key listeners on delegates');
  const routerSrc = fs.readFileSync(path.resolve('js/renderer/cad-input-router.js'), 'utf8');
  assert.match(routerSrc, /addEventListener\('keydown',\s*this\._onKeyDown,\s*true\)/, 'CadInputRouter attaches keydown in capture phase');

  const events = [];
  const session = createCadDocumentSession();
  session.createBlankDocument('f26.dxf');
  const mockRenderer = { getThree: () => null, addOverlayGroup() {}, renderNow() {}, renderCadModel() {}, updateHudPreview() {}, clearSnapGlyph() {} };
  const draft = new CadDraftController({ cadSession: session, renderer: mockRenderer, onPromptChange: () => {}, standaloneKeyEvents: false });
  const transform = new CadTransformController({ cadSession: session, renderer: mockRenderer, onPromptChange: () => {}, standaloneKeyEvents: false });

  let inlineOpen = true;
  let menuOpen = true;
  let masterDbOpen = true;
  let layerOpen = true;
  let cubeVisible = true;
  let selectedIds = ['ent_1'];

  const coord = {
    escChainMode: 'exit',
    draftController: draft,
    annotateController: null,
    ocrConvertController: null,
    modifyController: {
      isToolActive: () => Boolean(transform.activeTool),
      transformController: transform,
      cancelTool() { events.push('mod.cancel'); transform.cancel(); },
    },
    contextMenu: { isOpen: () => menuOpen, close() { menuOpen = false; events.push('menu.close'); } },
    layerManager: { isOpen: () => layerOpen, close() { layerOpen = false; events.push('layer.close'); }, onLayerStateChange() {} },
    viewCube: { get visible() { return cubeVisible; }, setVisible(v) { cubeVisible = v; events.push('cube.hide'); } },
    _textEditPrompt: { isOpen: () => inlineOpen, close() { inlineOpen = false; events.push('inline.close'); } },
    _ctx: {
      isMasterDbOpen: () => masterDbOpen,
      closeMasterDb: () => { masterDbOpen = false; events.push('masterdb.close'); },
      clearActiveToolUi: () => events.push('ui.clear'),
      syncCadHud: () => events.push('hud.sync'),
      setViewerStatus: () => {},
    },
    isAnyToolActive: () => draft.isToolActive() || Boolean(transform.activeTool),
    _deactivateAllTools: () => { draft.deactivateTool(); transform.cancelTool(); events.push('tools.exit'); },
    clearSelection: () => { selectedIds = []; events.push('sel.clear'); },
    session: { selectionManager: { get count() { return selectedIds.length; }, clear() { selectedIds = []; events.push('sel.clear'); } } },
  };

  // Priority 1..5 in exact order
  assert.equal(handleCadEscapeKey(coord, makeFakeEv()), true);
  assert.deepEqual(events.splice(0), ['inline.close']);
  assert.equal(handleCadEscapeKey(coord, makeFakeEv()), true);
  assert.deepEqual(events.splice(0), ['menu.close']);
  assert.equal(handleCadEscapeKey(coord, makeFakeEv()), true);
  assert.deepEqual(events.splice(0), ['masterdb.close']);
  assert.equal(handleCadEscapeKey(coord, makeFakeEv()), true);
  assert.deepEqual(events.splice(0), ['layer.close']);
  assert.equal(handleCadEscapeKey(coord, makeFakeEv()), true);
  assert.deepEqual(events.splice(0), ['cube.hide']);

  // 'exit' mode exits active draft tool immediately on 1st Esc even with anchorPoint set
  draft.activateTool(CadDraftTool.LINE);
  draft.handlePointClick({ x: 100, y: 100, z: 0 });
  assert.ok(draft.anchorPoint);
  handleCadEscapeKey(coord, makeFakeEv());
  assert.equal(draft.isToolActive(), false);
  assert.ok(events.includes('tools.exit'));
  events.length = 0;

  // 'step-first' mode resets chain on 1st Esc (staying in tool) and exits on 2nd Esc
  coord.escChainMode = 'step-first';
  draft.activateTool(CadDraftTool.LINE);
  draft.handlePointClick({ x: 100, y: 100, z: 0 });
  handleCadEscapeKey(coord, makeFakeEv());
  assert.equal(draft.isToolActive(), true, 'step-first 1st Esc keeps LINE tool active');
  assert.equal(draft.anchorPoint, null, 'step-first 1st Esc clears anchorPoint');
  handleCadEscapeKey(coord, makeFakeEv());
  assert.equal(draft.isToolActive(), false, 'step-first 2nd Esc exits tool');
  events.length = 0;

  // Transform MOVE step 2 -> step 1 -> exit in step-first mode
  transform.activeTool = 'MOVE';
  transform.targetEntityIds = ['ent_1'];
  transform.basePoint = { x: 0, y: 0, z: 0 };
  transform.step = 2;
  handleCadEscapeKey(coord, makeFakeEv());
  assert.equal(transform.activeTool, 'MOVE');
  assert.equal(transform.basePoint, null);
  assert.equal(transform.step, 1);

  // Idle clears selection last
  transform.cancelTool();
  handleCadEscapeKey(coord, makeFakeEv());
  assert.deepEqual(selectedIds, []);
  assert.ok(events.includes('sel.clear'));
});

function addTestLine(session, start, end) {
  session.executeCommand(new AddEntityCommand(new DxfEntity({
    type: 'LINE',
    layerId: '0',
    geometry: { start, end },
  })));
}

function pushSegmentedCircle(session, cx, cy, r, n = 24) {
  for (let i = 0; i < n; i++) {
    const a1 = (i / n) * Math.PI * 2;
    const a2 = ((i + 1) / n) * Math.PI * 2;
    addTestLine(session,
      { x: cx + r * Math.cos(a1), y: cy + r * Math.sin(a1), z: 0 },
      { x: cx + r * Math.cos(a2), y: cy + r * Math.sin(a2), z: 0 },
    );
  }
}

function pushSegmentedEllipse(session, cx, cy, rx, ry, rotDeg = 30, n = 24) {
  const th = (rotDeg * Math.PI) / 180;
  const c = Math.cos(th), s = Math.sin(th);
  for (let i = 0; i < n; i++) {
    const t1 = (i / n) * Math.PI * 2;
    const t2 = ((i + 1) / n) * Math.PI * 2;
    const lx1 = rx * Math.cos(t1), ly1 = ry * Math.sin(t1);
    const lx2 = rx * Math.cos(t2), ly2 = ry * Math.sin(t2);
    addTestLine(session,
      { x: cx + lx1 * c - ly1 * s, y: cy + lx1 * s + ly1 * c, z: 0 },
      { x: cx + lx2 * c - ly2 * s, y: cy + lx2 * s + ly2 * c, z: 0 },
    );
  }
}

function pushSegmentedArc(session, cx, cy, r, degStart = 0, degEnd = 110, n = 10) {
  for (let i = 0; i < n; i++) {
    const a1 = ((degStart + (degEnd - degStart) * (i / n)) * Math.PI) / 180;
    const a2 = ((degStart + (degEnd - degStart) * ((i + 1) / n)) * Math.PI) / 180;
    addTestLine(session,
      { x: cx + r * Math.cos(a1), y: cy + r * Math.sin(a1), z: 0 },
      { x: cx + r * Math.cos(a2), y: cy + r * Math.sin(a2), z: 0 },
    );
  }
}

function pushTinyGlyphH1(session, ox, oy, h = 2.6) {
  const segs = [
    [[0, 0], [0, h]],
    [[1.4, 0], [1.4, h]],
    [[0, h * 0.5], [1.4, h * 0.5]],
    [[2.4, 0], [2.4, h]],
    [[2.1, h * 0.8], [2.4, h]],
  ];
  for (const [a, b] of segs) {
    addTestLine(session,
      { x: ox + a[0], y: oy + a[1], z: 0 },
      { x: ox + b[0], y: oy + b[1], z: 0 },
    );
  }
}

test('F27: OCR reconstruction synthetic primitives, textMode x3, replace vs archive-layer Undo/Redo & DXF export', () => {
  const session = createCadDocumentSession();
  session.createBlankDocument('f27.dxf');
  const doc = session.document;

  // A 24-chord R20 ring has sagitta 0.1711 > 0.1; use a positive
  // analytic recovery fixture whose continuous deviation is within budget.
  pushSegmentedCircle(session, 40, 40, 20, 48);
  pushSegmentedEllipse(session, 120, 40, 14, 7, 30, 36);
  pushSegmentedArc(session, 190, 40, 15, 0, 120, 12);
  pushSegmentedCircle(session, 260, 40, 10, 6); // Regular hexagon (6 equal chords)

  // Collinear oblique 30-deg chain + overlapping duplicate segment
  const dx = Math.cos(Math.PI / 6) * 20;
  const dy = Math.sin(Math.PI / 6) * 20;
  for (let i = 0; i < 3; i++) {
    addTestLine(session,
      { x: 20 + i * dx, y: 100 + i * dy, z: 0 },
      { x: 20 + (i + 1) * dx, y: 100 + (i + 1) * dy, z: 0 },
    );
  }
  addTestLine(session,
    { x: 20, y: 100, z: 0 },
    { x: 20 + dx, y: 100 + dy, z: 0 },
  );

  pushTinyGlyphH1(session, 320, 40, 2.8);

  const initialCount = doc.entities.length; // 48 + 36 + 12 + 6 + 4 + 5 = 111
  assert.equal(initialCount, 111);

  const planOcr = analyzeOcrConversion(doc, { endpointGapTol: 0.08, overlapDedupTol: 0.04, circleFitTol: 0.1, ellipseFitTol: 0.14, arcFitTol: 0.1, polygonFitTol: 0.1, textMode: 'ocr-labels' });
  assert.ok(planOcr.stats.circles >= 1, 'Detects segmented CIRCLE');
  assert.ok(planOcr.stats.ellipses >= 1, 'Detects tilted segmented ELLIPSE');
  assert.ok(planOcr.stats.arcs >= 1, 'Detects segmented ARC');
  assert.ok(planOcr.createdSpecs.filter(s=>s.type!=='MTEXT').every(s=>s.continuousDeviation?.ok&&s.continuousDeviation.upperBound<=s.continuousDeviation.tolerance),'All geometric replacements satisfy continuous source coverage');
  assert.ok(planOcr.stats.hexagons >= 1, 'Detects 6-sided HEXAGON');
  assert.ok(planOcr.stats.dedupSavedCount >= 1, 'Deduplicates overlapping segment');
  assert.ok(planOcr.stats.collinearMergedCount >= 1, 'Merges oblique collinear segments');
  assert.equal(planOcr.stats.textLabels,0,'Whole drawing preserves unverified text');
  assert.ok(planOcr.stats.textReviewCount>=1,'Unverified glyph strokes remain available');

  const planPoly = analyzeOcrConversion(doc, { endpointGapTol: 0.08, overlapDedupTol: 0.04, circleFitTol: 0.1, ellipseFitTol: 0.14, arcFitTol: 0.1, polygonFitTol: 0.1, textMode: 'group-poly' });
  assert.equal(planPoly.createdSpecs.some((s) => s.type === 'MTEXT'), false, 'group-poly emits zero MTEXT');

  const planSkip = analyzeOcrConversion(doc, { endpointGapTol: 0.08, overlapDedupTol: 0.04, circleFitTol: 0.1, ellipseFitTol: 0.14, arcFitTol: 0.1, polygonFitTol: 0.1, textMode: 'skip' });
  assert.equal(planSkip.createdSpecs.some((s) => s.type === 'MTEXT'), false, 'skip emits zero MTEXT');

  // Execute archive-layer mode + verify DXF export + full Undo/Redo
  const cmdArchive = new ConvertOcrToNativeCommand({
    sourceEntityIds: planOcr.sourceEntityIds,
    createdSpecs: planOcr.createdSpecs,
    replaceMode: 'archive-layer',
  });
  session.executeCommand(cmdArchive);
  const archiveLayer = doc.getLayer('_OCR_RAW');
  assert.ok(archiveLayer && archiveLayer.frozen && archiveLayer.off, '_OCR_RAW layer created frozen+off');
  const rawOnArchive = doc.entities.filter((e) => e.layerId === '_OCR_RAW');
  assert.equal(rawOnArchive.length, planOcr.sourceEntityIds.length);
  const dxfArchived = DxfDocumentWriter.write(doc);
  const parsedArchived = DxfDocumentParser.parse(dxfArchived, { fileName: 'f27-archived.dxf' });
  assert.ok(parsedArchived.entities.some((e) => e.type === 'CIRCLE'));
  assert.ok(parsedArchived.entities.some((e) => e.type === 'ELLIPSE'));

  session.undo();
  assert.equal(doc.entities.length, initialCount, 'Undo restores exact entity count');
  assert.equal(doc.getLayer('_OCR_RAW'), null, 'Undo removes created _OCR_RAW layer');
  assert.ok(doc.entities.every((e) => e.layerId === '0'));

  session.redo();
  assert.ok(doc.getLayer('_OCR_RAW'));
  session.undo();

  // Execute replace mode + verify DXF export + Undo
  const cmdReplace = new ConvertOcrToNativeCommand({
    sourceEntityIds: planOcr.sourceEntityIds,
    createdSpecs: planOcr.createdSpecs,
    replaceMode: 'replace',
  });
  session.executeCommand(cmdReplace);
  assert.ok(doc.entities.length < initialCount * 0.25, 'Replace mode strongly compresses entity count');
  const dxfReplaced = DxfDocumentWriter.write(doc);
  const parsedReplaced = DxfDocumentParser.parse(dxfReplaced, { fileName: 'f27-replaced.dxf' });
  assert.ok(parsedReplaced.entities.length < initialCount);
  session.undo();
  assert.equal(doc.entities.length, initialCount, 'Replace Undo restores all source entities');
});

const p132Path = process.env.OCR_BENCHMARK_DXF || 'C:\\Users\\reall\\Downloads\\P132-valve-isometric-sheet-space.dxf';

test('F27b: Committed in-repo ocr-valve-isometric-fixture.dxf OCR conversion, lock filter & Save/Undo', () => {
  const fixPath = path.resolve('tests/fixtures/dxf/ocr-valve-isometric-fixture.dxf');
  assert.equal(fs.existsSync(fixPath), true, 'Committed in-repo OCR fixture exists');
  const session = createCadDocumentSession();
  session.loadDxf(fs.readFileSync(fixPath, 'utf8'), 'ocr-valve-isometric-fixture.dxf');
  assert.equal(session.document.entities.length, 101);

  const mockRenderer = { getThree: () => null, addOverlayGroup() {}, renderNow() {}, renderCadModel() {} };
  const ctrl = new CadOcrConvertController({ cadSession: session, renderer: mockRenderer });
  assert.equal(ctrl.activate(), true);
  assert.equal(ctrl._getTargetEntities().length, 99, 'Locked TITLEBLOCK lines excluded from OCR targets');
  assert.equal(ctrl.plan.stats.ellipses, 2);
  assert.equal(ctrl.plan.stats.circles, 1);
  assert.equal(ctrl.plan.stats.arcs, 1);
  assert.equal(ctrl.plan.stats.hexagons, 1);
  assert.equal(ctrl.plan.stats.textLabels,0);
  assert.ok(ctrl.plan.stats.textReviewCount>=1);

  ctrl.setOption('replaceMode', 'archive-layer');
  const res = ctrl.applyConversion();
  assert.equal(res.ok, true);
  assert.ok(session.document.getLayer('_OCR_RAW'));
  const dxfOut = DxfDocumentWriter.write(session.document);
  assert.ok(DxfDocumentParser.parse(dxfOut, { fileName: 'out.dxf' }).entities.some((e) => e.type === 'ELLIPSE'));

  session.undo();
  assert.equal(session.document.entities.length, 101);
  assert.equal(session.document.getLayer('_OCR_RAW'), null);
});

test('F28: Real P132-valve-isometric-sheet-space.dxf conversion, 16+ flange ellipses & lossless Undo/Save', { skip: !fs.existsSync(p132Path) }, () => {
  const dxfText = fs.readFileSync(p132Path, 'utf8');

  const session = createCadDocumentSession();
  session.loadDxf(dxfText, 'P132.dxf');
  const initialTotal = session.document.entities.length;
  const lineCount = session.document.entities.filter((e) => e.type === 'LINE').length;
  assert.equal(lineCount, 16002, 'P132 starts with 16002 fragmented LINEs');

  const mockRenderer = { getThree: () => null, addOverlayGroup() {}, renderNow() {}, renderCadModel() {} };
  const ctrl = new CadOcrConvertController({ cadSession: session, renderer: mockRenderer });
  assert.equal(ctrl.activate(), true);

  assert.ok(ctrl.plan.stats.ellipses + ctrl.plan.stats.circles >= 16, `Expected >= 16 circles/ellipses, got ${ctrl.plan.stats.ellipses + ctrl.plan.stats.circles}`);
  assert.ok(ctrl.plan.stats.reductionPct >= 40, `Expected >= 40% reduction, got ${ctrl.plan.stats.reductionPct}%`);

  ctrl.setOption('replaceMode', 'archive-layer');
  const res = ctrl.applyConversion();
  assert.equal(res.ok, true);
  assert.ok(session.document.getLayer('_OCR_RAW'));
  assert.equal(res.stats.textLabels,0,'Unverified P132 strokes must not become native text');
  assert.ok(res.stats.textReviewCount>=57,'Review exposes previously misidentified candidates');

  const exported = DxfDocumentWriter.write(session.document);
  assert.ok(exported.length > 1000, 'Native DXF writer exports converted P132 cleanly');

  session.undo();
  assert.equal(session.document.entities.length, initialTotal, 'P132 Undo restores exact original entity count');
  assert.equal(session.document.getLayer('_OCR_RAW'), null, 'P132 Undo cleans up _OCR_RAW layer');
});

test('F29: IR remediation falsifiers P1a-P1c (Esc collapse & BM1/non-CAD yield), P2c (rawText sync), P3a/P3c (WebGL typography & tableless STANDARD)', () => {
  // P1a: Idle HUD collapse via bridge.sync({ collapse: true })
  let hudState = { visible: false };
  const hudApi = { setCadToolState: (_s, _p, opts) => { hudState = { visible: opts.visible }; } };
  const hudCoord = { hasDocument: () => true, isAnyToolActive: () => false, session: { activeLayer: '0', selectionManager: { count: 0 } } };
  const bridge = createHudCadBridge({ coordinator: hudCoord, hudApi, getMacroTerminal: () => null, setViewerStatus: () => {} });
  bridge.sync({ forceOpen: true });
  assert.equal(hudState.visible, true, 'P1a setup: idle HUD opens on forceOpen');
  hudCoord._ctx = { syncCadHud: (_p, _t, opts) => bridge.sync(opts) };
  const hudTarget = { closest: (sel) => (sel.includes('.hud-overlay') ? {} : null), blur() {} };
  assert.equal(handleCadEscapeKey(hudCoord, makeFakeEv(), { isTyping: true, target: hudTarget }), true);
  assert.equal(hudState.visible, false, 'P1a: Esc inside idle HUD collapses pinned HUD via { collapse: true }');

  // P1b & P1c: Escape yields cleanly to focused visible BM1 panel & unrelated non-CAD DOM input without clearing selection
  let selCount = 2;
  let extBlurred = false;
  const selMgr = { get count() { return selCount; }, clear() { selCount = 0; } };
  const coordBm1 = { hasDocument: () => true, isAnyToolActive: () => false, session: { selectionManager: selMgr } };
  const bm1El = { classList: { contains: () => false } };
  const bm1Ev = makeFakeEv();
  assert.equal(handleCadEscapeKey(coordBm1, bm1Ev, { isTyping: false, target: { closest: (s) => (s.includes('.hifi-bm1-dashboard-panel') ? bm1El : null) } }), false);
  assert.equal(bm1Ev.immediateStopped, false, 'P1b: Never calls stopImmediatePropagation on BM1 focus');
  assert.equal(selCount, 2, 'P1b: Preserves CAD selection while BM1 handles Esc');
  const extEv = makeFakeEv();
  assert.equal(handleCadEscapeKey(coordBm1, extEv, { isTyping: true, target: { closest: () => null, blur() { extBlurred = true; } } }), false);
  assert.equal(extEv.immediateStopped, false, 'P1c: Never calls stopImmediatePropagation on external input');
  assert.equal(extBlurred, false, 'P1c: Never blurs unrelated external input');

  // P2c & P3c: Tableless DXF edits STANDARD cleanly & EditTextCommand syncs stale attributes.rawText
  const session = createCadDocumentSession();
  const r12Text = ['0','SECTION','2','ENTITIES','0','MTEXT','8','0','10','10','20','20','40','5','1','OLD','7','STANDARD','0','ENDSEC','0','EOF',''].join('\n');
  session.loadDxf(r12Text, 'r12.dxf');
  assert.equal(session.document.tables.textStyles.orderedRecords.length, 0);
  const r12Mt = session.document.entities[0];
  r12Mt.attributes.rawText = '{\\fArial|b1|i0;OLD}';
  session.executeCommand(new EditTextCommand(r12Mt.id, { text: 'NEW_TEXT', styleName: 'STANDARD' }));
  assert.equal(r12Mt.attributes.text, 'NEW_TEXT');
  assert.equal(r12Mt.attributes.rawText, 'NEW_TEXT', 'P2c: EditTextCommand updates stale rawText');
  assert.equal(projectTextPrimitive(r12Mt, resolveEntityStyle(r12Mt, session.document)).text, 'NEW_TEXT');
  session.undo();
  assert.equal(r12Mt.attributes.rawText, '{\\fArial|b1|i0;OLD}', 'P2c: Undo restores original rawText');

  // Verify openInlineTextEditForEntity succeeds cleanly on tableless STANDARD MTEXT (P3c)
  let openedOpts = null;
  let helperStatus = '';
  openInlineTextEditForEntity({
    session,
    _textEditPrompt: { open: (opts) => { openedOpts = opts; }, close() {} },
    _ctx: { container: { getBoundingClientRect: () => ({ width: 500, height: 500 }) }, setViewerStatus: (m, t) => { helperStatus = `${t}:${m}`; } },
  }, r12Mt, { screenX: 20, screenY: 20 });
  openedOpts.onCommit('USER_EDITED_R12', { rawMode: false, stripFormatting: false, fontMeta: { styleName: 'STANDARD' } });
  assert.equal(r12Mt.attributes.text, 'USER_EDITED_R12', 'P3c: openInlineTextEditForEntity commits STANDARD on tableless DXF');
  assert.doesNotMatch(helperStatus, /^error:/);

  // P3a: WebGL text renderer forwards & renders font/bold/italic/underline/oblique in CadTextAtlas & buildCadPlanarText
  const styledMt = new DxfEntity({
    type: 'MTEXT', layerId: '0',
    geometry: { insertionPoint: { x: 0, y: 0, z: 0 } },
    attributes: { text: '{\\fTahoma|b1|i1;\\LCRITICAL VALVE}', height: 10, obliqueAngle: 15, styleName: 'STANDARD' },
  });
  session.executeCommand(new AddEntityCommand(styledMt));
  const prim = projectTextPrimitive(styledMt, resolveEntityStyle(styledMt, session.document));
  assert.equal(prim.fontMeta?.font, 'Tahoma');
  assert.equal(prim.fontMeta?.bold, true);
  assert.equal(prim.fontMeta?.italic, true);
  assert.equal(prim.fontMeta?.underline, true);
  assert.equal(prim.fontMeta?.oblique, 15);

  const prevDoc = globalThis.document;
  const ctxCalls = [];
  const makeCtx = () => ({
    font: '', fillStyle: '', textBaseline: '', textAlign: '',
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, clearRect() {},
    translate() {}, scale() {},
    transform(...a) { ctxCalls.push(['transform', ...a]); },
    fillRect(...a) { ctxCalls.push(['fillRect', ...a]); },
    measureText: (s) => ({ width: String(s).length * 20 }),
    fillText() { ctxCalls.push(['fillText', ctxCalls._font]); },
    set _f(v) { ctxCalls._font = v; },
  });
  globalThis.document = {
    createElement: () => {
      const base = makeCtx();
      let fVal = '';
      const ctx = new Proxy(base, {
        set(t, k, v) { if (k === 'font') { fVal = v; ctxCalls.push(['font', v]); } t[k] = v; return true; },
        get(t, k) { return k === '_font' ? fVal : t[k]; },
      });
      return { width: 0, height: 0, getContext: () => ctx };
    },
  };
  const mockThree = {
    CanvasTexture: class { constructor(c) { this.canvas = c; } },
    LinearFilter: 2, DoubleSide: 2,
    PlaneGeometry: class { constructor(w, h) { this.w = w; this.h = h; const a = [0,1,1,1,0,0,1,0]; this.attributes = { uv: { count: 4, getX: (i) => a[i*2], getY: (i) => a[i*2+1], setXY() {}, array: a } }; } translate() {} },
    MeshBasicMaterial: class { constructor(o) { Object.assign(this, o); } },
    Mesh: class { constructor(g, m) { this.geometry = g; this.material = m; this.position = { set() {} }; this.rotation = { z: 0 }; } },
  };
  try {
    const atlas = new CadTextAtlas(mockThree, { maxTextureSize: 2048, maxPages: 1 });
    buildCadPlanarText(prim, mockThree, { textAtlas: atlas });
    buildCadPlanarText({ ...prim, fontMeta: { font: 'Arial', bold: false, italic: false, underline: false, oblique: 0 } }, mockThree, { textAtlas: atlas });
    assert.equal(atlas.entryCount, 2, 'P3a: Differentiates atlas cache keys by typography metadata');
    assert.ok(ctxCalls.some((c) => c[0] === 'font' && c[1].includes('italic 700') && c[1].includes('Tahoma')), 'P3a: Atlas sets italic 700 Tahoma font');
    assert.ok(ctxCalls.some((c) => c[0] === 'transform'), 'P3a: Applies oblique shear matrix');
    assert.ok(ctxCalls.some((c) => c[0] === 'fillRect'), 'P3a: Draws underline fillRect');
  } finally {
    globalThis.document = prevDoc;
  }
});

/**
 * Canonical DOM contract for the HiFi 2.5D viewer shell.
 * All viewer/debug/design tab selectors are centralized here.
 */

export const TAB_IDS = Object.freeze({
  viewer: 'hifi-tab-viewer',
  threeEdit: 'hifi-tab-three-edit',
  debug: 'hifi-tab-debug',
  design: 'hifi-tab-design',
});

export const PANEL_IDS = Object.freeze({
  viewer: 'hifi-panel-viewer',
  threeEdit: 'hifi-panel-three-edit',
  debug: 'hifi-panel-debug',
  design: 'hifi-panel-design',
});

export const VIEWER_UI_IDS = Object.freeze({
  themeToggle: 'hifi-theme-toggle',
  topToolbar: 'hifi-viewer-toolbar',
  canvas: 'hifi-viewer-canvas',

  activeToolPill: 'hifi-canvas-active-pill',
  viewBadge: 'hifi-canvas-view-badge',
  cadCmdBar: 'hifi-cad-cmdbar',
  cadCmdPrompt: 'hifi-cad-cmd-prompt',
  cadCmdInput: 'hifi-cad-cmd-input',
  snapBar: 'hifi-canvas-snapbar',
  cursorCoord: 'hifi-cursor-coord',
  snapMode: 'hifi-snap-mode',
  orthoMode: 'hifi-ortho-mode',
  polarMode: 'hifi-polar-mode',
  escMode: 'hifi-esc-mode',
  activeProfile: 'hifi-active-profile',
  activeLayerPill: 'hifi-active-layer-pill',

  leftPalette: 'hifi-left-palette',
  leftPaletteToggle: 'hifi-left-palette-toggle',
  rightViewbar: 'hifi-right-viewbar',
  rightViewbarToggle: 'hifi-right-viewbar-toggle',
  inspectorShell: 'hifi-inspector-shell',
  inspectorToggle: 'hifi-inspector-toggle',
  inspector: 'hifi-viewer-inspector',
  statusInline: 'hifi-viewer-status',
  statusDot: 'hifi-status-dot',
  statusText: 'hifi-status-text',
  panelInfo: 'hifi-status-info',

  pcfInput: 'hifi-input-pcf',
  glbInput: 'hifi-input-glb',
  newDxf: 'hifi-btn-new-dxf',
  openPcf: 'hifi-btn-open-pcf',
  openGlb: 'hifi-btn-open-glb',
  undo: 'hifi-btn-undo',
  redo: 'hifi-btn-redo',
  exportGlb: 'hifi-btn-export-glb',
  exportDxf: 'hifi-btn-export-dxf',
  exportUxml: 'hifi-btn-export-uxml',
  openMasterDb: 'hifi-btn-masterdb',

  modeDraft2d: 'hifi-btn-mode-draft2d',
  mode3d: 'hifi-btn-mode-3d',
  toggleStick: 'hifi-btn-toggle-stick',

  heatmap: 'hifi-select-heatmap',
  labels: 'hifi-toggle-labels',
  theme: 'hifi-select-theme',

  fitMain: 'hifi-btn-fit-main',
  fitViewbar: 'hifi-btn-fit-viewbar',
  snapToggle: 'hifi-btn-snap-toggle',
  layerToggle: 'hifi-btn-layer-toggle',
  lockView: 'hifi-btn-lock-view',
  viewCube: 'hifi-btn-view-cube',

  toolLine: 'hifi-tool-line',
  toolPolyline: 'hifi-tool-polyline',
  toolRectangle: 'hifi-tool-rectangle',
  toolPolygon: 'hifi-tool-polygon',
  toolSpline: 'hifi-tool-spline',
  toolCircle: 'hifi-tool-circle',
  toolArc: 'hifi-tool-arc',
  toolEllipse: 'hifi-tool-ellipse',
  toolValve: 'hifi-tool-valve',
  toolFlange: 'hifi-tool-flange',
  toolTee: 'hifi-tool-tee',
  toolSupport: 'hifi-tool-support',
  toolBlock: 'hifi-tool-block',
  toolMove: 'hifi-tool-move',
  toolCopy: 'hifi-tool-copy',
  toolArray: 'hifi-tool-array',
  toolStretch: 'hifi-tool-stretch',
  toolRotate: 'hifi-tool-rotate',
  toolScale: 'hifi-tool-scale',
  toolMirror: 'hifi-tool-mirror',
  toolBreak: 'hifi-tool-break',
  toolJoin: 'hifi-tool-join',
  toolExplode: 'hifi-tool-explode',
  toolMatchProp: 'hifi-tool-matchprop',
  toolTrim: 'hifi-tool-trim',
  toolExtend: 'hifi-tool-extend',
  toolOffset: 'hifi-tool-offset',
  toolFillet: 'hifi-tool-fillet',
  toolChamfer: 'hifi-tool-chamfer',
  toolDelete: 'hifi-tool-delete',
  toolDimLinear: 'hifi-tool-dim-linear',
  toolDimAligned: 'hifi-tool-dim-aligned',
  toolDimRadius: 'hifi-tool-dim-radius',
  toolMText: 'hifi-tool-mtext',
  toolLeader: 'hifi-tool-leader',
  toolHatch: 'hifi-tool-hatch',
  toolDist: 'hifi-tool-dist',
  toolArea: 'hifi-tool-area',
  convertBend: 'hifi-btn-convert-bend',
  convertTee: 'hifi-btn-convert-tee',
  convertOcr: 'hifi-btn-convert-ocr',

  macroToggle: 'hifi-btn-macro-toggle',
  macroTray: 'hifi-macro-tray',
  incrementalSync: 'hifi-btn-incremental-sync',
});

export const DEBUG_UI_IDS = Object.freeze({
  refresh: 'hifi-debug-refresh',
  copyJson: 'hifi-debug-copy-json',
  exportLog: 'hifi-debug-export-log',
  domainLabel: 'hifi-debug-domain-label',
  content: 'hifi-debug-content',
});

export const DEBUG_SECTION_ATTR = 'data-hifi-debug-section';

export function byId(id) {
  return document.getElementById(id);
}

export function queryAll(selector) {
  return Array.from(document.querySelectorAll(selector));
}

export function getTabButton(tabName) {
  return byId(TAB_IDS[tabName]);
}

export function getTabPanel(tabName) {
  return byId(PANEL_IDS[tabName]);
}

import {
  VIEWER_UI_IDS,
  byId,
  queryAll,
} from './viewer-ui-contract.js';
import {
  VIEWER_UI_ACTIONS,
  VIEWER_UI_MODES,
} from './viewer-ui-state.js';
import {
  visualProfileLabel,
} from '../../core/view/visual-profile.js';
import { appLogger } from '../debug/logger.js';

function bindClick(id, handler, unsubs) {
  const el = byId(id);
  if (!el || typeof handler !== 'function') return;

  const wrapped = async (event) => {
    try {
      await handler(event);
    } catch (err) {
      appLogger.error('VIEWER_UI_CLICK_FAIL', {
        id,
        message: String(err?.message || err),
      });
    }
  };

  el.addEventListener('click', wrapped);
  unsubs.push(() => el.removeEventListener('click', wrapped));
}

function bindChange(id, handler, unsubs) {
  const el = byId(id);
  if (!el || typeof handler !== 'function') return;

  const wrapped = async (event) => {
    try {
      await handler(event);
    } catch (err) {
      appLogger.error('VIEWER_UI_CHANGE_FAIL', {
        id,
        message: String(err?.message || err),
      });
    }
  };

  el.addEventListener('change', wrapped);
  unsubs.push(() => el.removeEventListener('change', wrapped));
}

function readTextFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

async function readModelFileInput(file) {
  const lower = String(file?.name || '').toLowerCase();
  if (lower.endsWith('.dxf') && typeof file?.arrayBuffer === 'function') {
    return new Uint8Array(await file.arrayBuffer());
  }
  if(/\.(uxml|xml)$/i.test(lower))return file;
  return readTextFile(file);
}

function formatCoord(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(1) : '0.0';
}

function formatCursorPoint(point) {
  if (!point) return 'X 0.0  Y 0.0  Z 0.0';
  return `X ${formatCoord(point.x)}  Y ${formatCoord(point.y)}  Z ${formatCoord(point.z)}`;
}

function updateModeButtons(state) {
  byId(VIEWER_UI_IDS.modeDraft2d)?.classList.toggle('active', state.activeMode === VIEWER_UI_MODES.draft2d);
  byId(VIEWER_UI_IDS.mode3d)?.classList.toggle('active', state.activeMode === VIEWER_UI_MODES.mode3d);
  byId(VIEWER_UI_IDS.toggleStick)?.classList.toggle('active', state.activeMode === VIEWER_UI_MODES.stick);
}

function updateToolButtons(state) {
  queryAll('[data-hifi-tool]').forEach((button) => {
    button.classList.toggle('active', state.activeTool === button.getAttribute('data-hifi-tool'));
  });
}

function updateMacroTray(state) {
  byId(VIEWER_UI_IDS.macroTray)?.classList.toggle('open', Boolean(state.panelVisibility?.macro));
  byId(VIEWER_UI_IDS.macroToggle)?.classList.toggle('active', Boolean(state.panelVisibility?.macro));
}

function updatePanelChrome(state) {
  const leftOpen = state.panelVisibility?.leftPalette !== false;
  const rightOpen = state.panelVisibility?.rightViewbar !== false;
  const inspectorOpen = state.panelVisibility?.inspector !== false;

  byId(VIEWER_UI_IDS.leftPalette)?.classList.toggle('collapsed', !leftOpen);
  byId(VIEWER_UI_IDS.rightViewbar)?.classList.toggle('collapsed', !rightOpen);
  byId(VIEWER_UI_IDS.inspectorShell)?.classList.toggle('collapsed', !inspectorOpen);

  const leftToggle = byId(VIEWER_UI_IDS.leftPaletteToggle);
  const rightToggle = byId(VIEWER_UI_IDS.rightViewbarToggle);
  const inspectorToggle = byId(VIEWER_UI_IDS.inspectorToggle);

  if (leftToggle) leftToggle.innerHTML = leftOpen ? '&lsaquo;' : '&rsaquo;';
  if (rightToggle) rightToggle.innerHTML = rightOpen ? '&rsaquo;' : '&lsaquo;';
  if (inspectorToggle) inspectorToggle.innerHTML = inspectorOpen ? '&rsaquo;' : '&lsaquo;';
}

function updateCanvasOverlays(state) {
  const label = visualProfileLabel(state.visualProfile);
  const toolLabel = state.activeTool
    ? String(state.activeTool).replace(/-/g, ' ')
    : 'Select';

  const activeToolPill = byId(VIEWER_UI_IDS.activeToolPill);
  const viewBadge = byId(VIEWER_UI_IDS.viewBadge);
  const cursorCoord = byId(VIEWER_UI_IDS.cursorCoord);
  const snapMode = byId(VIEWER_UI_IDS.snapMode);
  const orthoMode = byId(VIEWER_UI_IDS.orthoMode);
  const polarMode = byId(VIEWER_UI_IDS.polarMode);
  const escMode = byId(VIEWER_UI_IDS.escMode);
  const activeProfile = byId(VIEWER_UI_IDS.activeProfile);

  if (activeToolPill) {
    activeToolPill.textContent = `Tool: ${toolLabel}`;
  }

  if (viewBadge) {
    viewBadge.textContent = label;
  }

  if (cursorCoord) {
    cursorCoord.textContent = formatCursorPoint(state.cursorPoint);
  }

  if (snapMode) {
    snapMode.textContent = `SNAP: ${state.snapEnabled ? 'Grid' : 'Off'}`;
    snapMode.classList?.toggle?.('active', Boolean(state.snapEnabled));
  }

  if (orthoMode) {
    orthoMode.textContent = `ORTHO: ${state.orthoEnabled ? 'On' : 'Off'}`;
    orthoMode.classList?.toggle?.('active', Boolean(state.orthoEnabled));
  }

  if (polarMode) {
    polarMode.textContent = `POLAR: ${state.polarEnabled ? `${state.polarIncrementDeg || 45}°` : 'Off'}`;
    polarMode.classList?.toggle?.('active', Boolean(state.polarEnabled));
  }

  if (escMode) {
    const stepFirst = state.escChainMode === 'step-first';
    escMode.textContent = `ESC: ${stepFirst ? '2-Step' : 'Exit'}`;
    escMode.classList?.toggle?.('active', stepFirst);
  }

  if (activeProfile) {
    activeProfile.textContent = `PROFILE: ${label}`;
  }

  byId(VIEWER_UI_IDS.snapToggle)?.classList.toggle('active', Boolean(state.snapEnabled));
  byId(VIEWER_UI_IDS.layerToggle)?.classList.toggle('active', Boolean(state.layersOpen));
  byId(VIEWER_UI_IDS.lockView)?.classList.toggle('active', Boolean(state.viewLocked));
}

export function initViewerUiBindings(config) {
  const {
    store,
    onModeChange,
    onToggleLineDiagram,
    onCameraAction,
    onSelect,
    onPanelChange,
    onOpenTextModel,
    onOpenGlbFile,
    onThemeChange,
    onHeatmapChange,
    onLabelsVisibleChange,
    onExportGlb,
    onExportDxf,
    onExportUxml,
    onOpenMasterDb,
    onShowHudLineMode,
    onShowHudPolylineMode,
    onShowHudRectangleMode,
    onShowHudPolygonMode,
    onShowHudSplineMode,
    onShowHudCircleMode,
    onShowHudArcMode,
    onShowHudEllipseMode,
    onShowHudInsertMode,
    onShowHudBlockMode,
    onActivateModifyTool,
    onActivateAnnotateTool,
    onToggleSnap,
    onToggleOrtho,
    onTogglePolar,
    onToggleEscMode,
    onNewDxf,
    onUndo,
    onRedo,
    onAutoBend,
    onAutoTee,
    onOcrConvert,
    isDirty,
    onPointerMoveCanvas,
  } = config || {};

  if (!store) throw new Error('Viewer UI bindings require a store');

  const unsubs = [];

  const confirmDiscardIfDirty = () => {
    if (!isDirty?.()) return true;
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      return window.confirm('You have unsaved DXF changes. Discard them and continue?');
    }
    return true;
  };

  const pcfInput = byId(VIEWER_UI_IDS.pcfInput);
  const glbInput = byId(VIEWER_UI_IDS.glbInput);

  bindClick(VIEWER_UI_IDS.newDxf, () => {
    if (!confirmDiscardIfDirty()) return;
    return onNewDxf?.();
  }, unsubs);
  bindClick(VIEWER_UI_IDS.openPcf, () => {
    if (!confirmDiscardIfDirty()) return;
    pcfInput?.click();
  }, unsubs);
  bindClick(VIEWER_UI_IDS.openGlb, () => {
    if (!confirmDiscardIfDirty()) return;
    glbInput?.click();
  }, unsubs);
  bindClick(VIEWER_UI_IDS.undo, () => onUndo?.(), unsubs);
  bindClick(VIEWER_UI_IDS.redo, () => onRedo?.(), unsubs);

  bindChange(VIEWER_UI_IDS.pcfInput, async (event) => {
    const file = event.target?.files?.[0];
    if (!file) return;
    const payload = await readModelFileInput(file);
    await onOpenTextModel?.(payload, file.name);
    event.target.value = '';
  }, unsubs);

  bindChange(VIEWER_UI_IDS.glbInput, async (event) => {
    const file = event.target?.files?.[0];
    if (!file) return;
    await onOpenGlbFile?.(file);
    event.target.value = '';
  }, unsubs);

  const canvasEl = byId(VIEWER_UI_IDS.canvas);
  if (canvasEl && typeof canvasEl.addEventListener === 'function') {
    if (typeof onPointerMoveCanvas === 'function') {
      const onCanvasMove = (ev) => {
        const rect = canvasEl.getBoundingClientRect?.();
        if (!rect?.width || !rect?.height) return;
        const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        onPointerMoveCanvas(ndcX, ndcY, ev);
      };
      canvasEl.addEventListener('pointermove', onCanvasMove);
      unsubs.push(() => canvasEl.removeEventListener('pointermove', onCanvasMove));
    }
    const onDragOver = (ev) => {
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = async (ev) => {
      const file = ev.dataTransfer?.files?.[0];
      if (!file) return;
      ev.preventDefault();
      if (!confirmDiscardIfDirty()) return;
      const lower = String(file.name || '').toLowerCase();
      if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
        await onOpenGlbFile?.(file);
      } else if (/\.(dxf|pcf|pcfx|uxml|xml)$/.test(lower)) {
        const payload = await readModelFileInput(file);
        await onOpenTextModel?.(payload, file.name);
      }
    };
    canvasEl.addEventListener('dragover', onDragOver);
    canvasEl.addEventListener('drop', onDrop);
    unsubs.push(() => {
      canvasEl.removeEventListener('dragover', onDragOver);
      canvasEl.removeEventListener('drop', onDrop);
    });
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && typeof isDirty === 'function') {
    const onBeforeUnload = (ev) => {
      if (!isDirty()) return;
      ev.preventDefault();
      ev.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    unsubs.push(() => window.removeEventListener('beforeunload', onBeforeUnload));
  }

  bindClick(VIEWER_UI_IDS.modeDraft2d, () => {
    store.dispatch({ type: VIEWER_UI_ACTIONS.setActiveMode, mode: VIEWER_UI_MODES.draft2d });
    onModeChange?.(VIEWER_UI_MODES.draft2d);
  }, unsubs);

  bindClick(VIEWER_UI_IDS.mode3d, () => {
    store.dispatch({ type: VIEWER_UI_ACTIONS.setActiveMode, mode: VIEWER_UI_MODES.mode3d });
    onModeChange?.(VIEWER_UI_MODES.mode3d);
  }, unsubs);

  bindClick(VIEWER_UI_IDS.toggleStick, () => {
    store.dispatch({ type: VIEWER_UI_ACTIONS.toggleStick });
    const state = store.getState();
    onToggleLineDiagram?.(Boolean(state.lineDiagramEnabled));
    onModeChange?.(state.activeMode);
  }, unsubs);

  bindChange(VIEWER_UI_IDS.heatmap, (event) => onHeatmapChange?.(event.target?.value || 'none'), unsubs);
  bindChange(VIEWER_UI_IDS.labels, (event) => onLabelsVisibleChange?.(Boolean(event.target?.checked)), unsubs);
  bindChange(VIEWER_UI_IDS.theme, (event) => {
    const nextTheme = event.target?.value || 'NavisDark';
    store.dispatch({ type: VIEWER_UI_ACTIONS.setTheme, theme: nextTheme });
    onThemeChange?.(nextTheme);
  }, unsubs);

  bindClick(VIEWER_UI_IDS.exportGlb, () => onExportGlb?.(), unsubs);
  bindClick(VIEWER_UI_IDS.exportDxf, () => onExportDxf?.(), unsubs);
  bindClick(VIEWER_UI_IDS.exportUxml, () => onExportUxml?.(), unsubs);
  bindClick(VIEWER_UI_IDS.openMasterDb, () => onOpenMasterDb?.(), unsubs);

  bindClick(VIEWER_UI_IDS.fitMain, () => onCameraAction?.('fit-all'), unsubs);
  bindClick(VIEWER_UI_IDS.fitViewbar, () => onCameraAction?.('fit-all'), unsubs);

  const triggerSnapToggle = () => {
    const nextState = store.dispatch({ type: VIEWER_UI_ACTIONS.toggleSnap });
    onToggleSnap?.(Boolean(nextState.snapEnabled));
  };
  bindClick(VIEWER_UI_IDS.snapToggle, triggerSnapToggle, unsubs);
  bindClick(VIEWER_UI_IDS.snapMode, triggerSnapToggle, unsubs);

  bindClick(VIEWER_UI_IDS.orthoMode, () => {
    const nextState = store.dispatch({ type: VIEWER_UI_ACTIONS.toggleOrtho });
    onToggleOrtho?.(Boolean(nextState.orthoEnabled));
  }, unsubs);

  bindClick(VIEWER_UI_IDS.polarMode, () => {
    const nextState = store.dispatch({ type: VIEWER_UI_ACTIONS.togglePolar });
    onTogglePolar?.(Boolean(nextState.polarEnabled));
  }, unsubs);

  bindClick(VIEWER_UI_IDS.escMode, () => {
    const nextState = store.dispatch({ type: VIEWER_UI_ACTIONS.toggleEscMode });
    onToggleEscMode?.(nextState.escChainMode);
  }, unsubs);

  bindClick(VIEWER_UI_IDS.layerToggle, () => {
    const nextState = store.dispatch({ type: VIEWER_UI_ACTIONS.toggleLayers });
    onPanelChange?.('layers', Boolean(nextState.layersOpen));
  }, unsubs);

  bindClick(VIEWER_UI_IDS.lockView, () => {
    const nextState = store.dispatch({ type: VIEWER_UI_ACTIONS.toggleViewLock });
    onPanelChange?.('viewLock', Boolean(nextState.viewLocked));
  }, unsubs);

  bindClick(VIEWER_UI_IDS.viewCube, () => {
    onCameraAction?.('toggle-view-cube');
  }, unsubs);

  queryAll('[data-view]').forEach((button) => {
    const onClick = () => {
      if (store.getState().viewLocked) return;
      onCameraAction?.('set-view', button.getAttribute('data-view'));
    };
    button.addEventListener('click', onClick);
    unsubs.push(() => button.removeEventListener('click', onClick));
  });

  const toolMap = [
    [VIEWER_UI_IDS.toolLine, 'line', () => onShowHudLineMode?.()],
    [VIEWER_UI_IDS.toolPolyline, 'polyline', () => onShowHudPolylineMode?.()],
    [VIEWER_UI_IDS.toolRectangle, 'rectangle', () => onShowHudRectangleMode?.()],
    [VIEWER_UI_IDS.toolPolygon, 'polygon', () => onShowHudPolygonMode?.()],
    [VIEWER_UI_IDS.toolSpline, 'spline', () => onShowHudSplineMode?.()],
    [VIEWER_UI_IDS.toolCircle, 'circle', () => onShowHudCircleMode?.()],
    [VIEWER_UI_IDS.toolArc,    'arc',    () => onShowHudArcMode?.()],
    [VIEWER_UI_IDS.toolEllipse, 'ellipse', () => onShowHudEllipseMode?.()],
    [VIEWER_UI_IDS.toolValve,  'valve',  () => onShowHudInsertMode?.('VALVE')],
    [VIEWER_UI_IDS.toolFlange, 'flange', () => onShowHudInsertMode?.('FLANGE')],
    [VIEWER_UI_IDS.toolTee, 'tee', () => onShowHudInsertMode?.('TEE')],
    [VIEWER_UI_IDS.toolSupport, 'support', () => onShowHudInsertMode?.('SUPPORT')],
    [VIEWER_UI_IDS.toolBlock, 'block', () => onShowHudBlockMode?.()],
    [VIEWER_UI_IDS.toolMove, 'move', () => onActivateModifyTool?.('MOVE')],
    [VIEWER_UI_IDS.toolCopy, 'copy', () => onActivateModifyTool?.('COPY')],
    [VIEWER_UI_IDS.toolArray, 'array', () => onActivateModifyTool?.('ARRAY')],
    [VIEWER_UI_IDS.toolStretch, 'stretch', () => onActivateModifyTool?.('STRETCH')],
    [VIEWER_UI_IDS.toolRotate, 'rotate', () => onActivateModifyTool?.('ROTATE')],
    [VIEWER_UI_IDS.toolScale, 'scale', () => onActivateModifyTool?.('SCALE')],
    [VIEWER_UI_IDS.toolMirror, 'mirror', () => onActivateModifyTool?.('MIRROR')],
    [VIEWER_UI_IDS.toolBreak, 'break', () => onActivateModifyTool?.('BREAK')],
    [VIEWER_UI_IDS.toolJoin, 'join', () => onActivateModifyTool?.('JOIN')],
    [VIEWER_UI_IDS.toolExplode, 'explode', () => onActivateModifyTool?.('EXPLODE')],
    [VIEWER_UI_IDS.toolMatchProp, 'matchprop', () => onActivateModifyTool?.('MATCHPROP')],
    [VIEWER_UI_IDS.toolTrim, 'trim', () => onActivateModifyTool?.('TRIM')],
    [VIEWER_UI_IDS.toolExtend, 'extend', () => onActivateModifyTool?.('EXTEND')],
    [VIEWER_UI_IDS.toolOffset, 'offset', () => onActivateModifyTool?.('OFFSET')],
    [VIEWER_UI_IDS.toolFillet, 'fillet', () => onActivateModifyTool?.('FILLET')],
    [VIEWER_UI_IDS.toolChamfer, 'chamfer', () => onActivateModifyTool?.('CHAMFER')],
    [VIEWER_UI_IDS.toolDelete, 'delete', () => onActivateModifyTool?.('DELETE')],
    [VIEWER_UI_IDS.toolDimLinear, 'dim-linear', () => onActivateAnnotateTool?.('dim_linear')],
    [VIEWER_UI_IDS.toolDimAligned, 'dim-aligned', () => onActivateAnnotateTool?.('dim_aligned')],
    [VIEWER_UI_IDS.toolDimRadius, 'dim-radius', () => onActivateAnnotateTool?.('dim_radius')],
    [VIEWER_UI_IDS.toolMText, 'mtext', () => onActivateAnnotateTool?.('mtext')],
    [VIEWER_UI_IDS.toolLeader, 'leader', () => onActivateAnnotateTool?.('leader')],
    [VIEWER_UI_IDS.toolHatch, 'hatch', () => onActivateAnnotateTool?.('hatch')],
    [VIEWER_UI_IDS.toolDist, 'dist', () => onActivateModifyTool?.('DIST')],
    [VIEWER_UI_IDS.toolArea, 'area', () => onActivateModifyTool?.('AREA')],
  ];

  toolMap.forEach(([id, tool, handler]) => {
    bindClick(id, () => {
      store.dispatch({ type: VIEWER_UI_ACTIONS.setActiveTool, tool });
      handler?.();
    }, unsubs);
  });

  bindClick(VIEWER_UI_IDS.convertBend, () => onAutoBend?.(), unsubs);
  bindClick(VIEWER_UI_IDS.convertTee, () => onAutoTee?.(), unsubs);
  bindClick(VIEWER_UI_IDS.convertOcr, () => onOcrConvert?.(), unsubs);

  bindClick(VIEWER_UI_IDS.macroToggle, () => {
    const current = store.getState();
    const nextOpen = !Boolean(current.panelVisibility?.macro);
    store.dispatch({ type: VIEWER_UI_ACTIONS.setPanelVisibility, panelKey: 'macro', open: nextOpen });
    onPanelChange?.('macro', nextOpen);
  }, unsubs);

  bindClick(VIEWER_UI_IDS.leftPaletteToggle, () => {
    const current = store.getState();
    const currentlyOpen = current.panelVisibility?.leftPalette !== false;
    const nextOpen = !currentlyOpen;
    store.dispatch({ type: VIEWER_UI_ACTIONS.setPanelVisibility, panelKey: 'leftPalette', open: nextOpen });
    onPanelChange?.('leftPalette', nextOpen);
  }, unsubs);

  const moreBtn = byId('hifi-left-palette-more');
  const railContent = byId(VIEWER_UI_IDS.leftPalette)?.querySelector?.('.hifi-rail-content');
  if (moreBtn && railContent) {
    const syncMoreLabel = () => {
      const atBottom = railContent.scrollTop + railContent.clientHeight >= railContent.scrollHeight - 6;
      const fitsAll = railContent.scrollHeight <= railContent.clientHeight + 2;
      moreBtn.style.display = fitsAll ? 'none' : 'block';
      moreBtn.textContent = atBottom ? '▴ Top' : '▾ More';
    };
    const onMore = () => {
      const atBottom = railContent.scrollTop + railContent.clientHeight >= railContent.scrollHeight - 6;
      railContent.scrollTop = atBottom ? 0 : (railContent.scrollTop + 160);
      syncMoreLabel();
    };
    moreBtn.addEventListener('click', onMore);
    railContent.addEventListener('scroll', syncMoreLabel);
    if (typeof window !== 'undefined') window.addEventListener('resize', syncMoreLabel);
    syncMoreLabel();
    unsubs.push(() => {
      moreBtn.removeEventListener('click', onMore);
      railContent.removeEventListener('scroll', syncMoreLabel);
      if (typeof window !== 'undefined') window.removeEventListener('resize', syncMoreLabel);
    });
  }

  bindClick(VIEWER_UI_IDS.rightViewbarToggle, () => {
    const current = store.getState();
    const currentlyOpen = current.panelVisibility?.rightViewbar !== false;
    const nextOpen = !currentlyOpen;
    store.dispatch({ type: VIEWER_UI_ACTIONS.setPanelVisibility, panelKey: 'rightViewbar', open: nextOpen });
    onPanelChange?.('rightViewbar', nextOpen);
  }, unsubs);

  bindClick(VIEWER_UI_IDS.inspectorToggle, () => {
    const current = store.getState();
    const currentlyOpen = current.panelVisibility?.inspector !== false;
    const nextOpen = !currentlyOpen;
    store.dispatch({ type: VIEWER_UI_ACTIONS.setPanelVisibility, panelKey: 'inspector', open: nextOpen });
    onPanelChange?.('inspector', nextOpen);
  }, unsubs);

  const unsubscribeStore = store.subscribe((state) => {
    updateModeButtons(state);
    updateToolButtons(state);
    updateMacroTray(state);
    updatePanelChrome(state);
    updateCanvasOverlays(state);
  });

  updateModeButtons(store.getState());
  updateToolButtons(store.getState());
  updateMacroTray(store.getState());
  updatePanelChrome(store.getState());
  updateCanvasOverlays(store.getState());

  return {
    setSelectedComponent(componentId) {
      store.dispatch({ type: VIEWER_UI_ACTIONS.setSelectedComponentId, componentId });
      onSelect?.(componentId || null);
    },
    setCursorPoint(point) {
      store.dispatch({ type: VIEWER_UI_ACTIONS.setCursorPoint, point });
    },
    setActiveViewPreset(preset) {
      const normalized = String(preset || 'plan').trim().toLowerCase();
      queryAll('[data-view]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-view') === normalized);
      });
    },
    destroy() {
      unsubscribeStore?.();
      unsubs.forEach((fn) => {
        try {
          fn?.();
        } catch (_) {}
      });
    },
  };
}

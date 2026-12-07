/**
 * Viewer UI state model with explicit actions.
 * Keeps interaction state deterministic and decoupled from DOM wiring.
 */

import {
  VISUAL_PROFILES,
  resolveVisualProfile,
  setVisualProfile as applyVisualProfileSettings,
  toggleLineDiagram as applyLineDiagramToggle,
} from '../../core/view/visual-profile.js';

export const VIEWER_UI_MODES = Object.freeze({
  draft2d: 'draft2d',
  stick: 'stick',
  mode3d: '3d',
});

export const VIEWER_UI_ACTIONS = Object.freeze({
  setActiveTool: 'set-active-tool',
  setActiveMode: 'set-active-mode',

  setVisualProfile: 'set-visual-profile',
  toggleLineDiagram: 'toggle-line-diagram',
  toggleStick: 'toggle-stick',

  toggleSnap: 'toggle-snap',
  toggleOrtho: 'toggle-ortho',
  togglePolar: 'toggle-polar',
  toggleEscMode: 'toggle-esc-mode',
  toggleLayers: 'toggle-layers',
  toggleViewLock: 'toggle-view-lock',
  setCursorPoint: 'set-cursor-point',

  setPanelVisibility: 'set-panel-visibility',
  setInspectorSection: 'set-inspector-section',
  setSelectedComponentId: 'set-selected-component-id',
  setTheme: 'set-theme',
});

function assertMode(mode) {
  if (mode === VIEWER_UI_MODES.draft2d) return mode;
  if (mode === VIEWER_UI_MODES.stick) return mode;
  if (mode === VIEWER_UI_MODES.mode3d) return mode;
  throw new Error(`Unsupported viewer mode: ${mode}`);
}

function visualProfileFromMode(mode) {
  const safeMode = assertMode(mode);

  if (safeMode === VIEWER_UI_MODES.stick) {
    return VISUAL_PROFILES.LINE_DIAGRAM;
  }

  if (safeMode === VIEWER_UI_MODES.draft2d) {
    return VISUAL_PROFILES.DRAFT_2D;
  }

  return VISUAL_PROFILES.SOLID_3D;
}

function modeFromVisualProfile(visualProfile) {
  if (visualProfile === VISUAL_PROFILES.LINE_DIAGRAM) {
    return VIEWER_UI_MODES.stick;
  }

  if (visualProfile === VISUAL_PROFILES.DRAFT_2D) {
    return VIEWER_UI_MODES.draft2d;
  }

  return VIEWER_UI_MODES.mode3d;
}

function syncVisualState(state, visualProfile) {
  const nextVisual = applyVisualProfileSettings(state, visualProfile);

  return {
    ...nextVisual,
    activeMode: modeFromVisualProfile(nextVisual.visualProfile),
    lineDiagramEnabled: nextVisual.visualProfile === VISUAL_PROFILES.LINE_DIAGRAM,
  };
}

function initialVisualProfileFromState(initialState = {}) {
  if (initialState.visualProfile != null) {
    return resolveVisualProfile({ visualProfile: initialState.visualProfile });
  }

  if (initialState.activeMode != null) {
    return visualProfileFromMode(initialState.activeMode);
  }

  return resolveVisualProfile(initialState);
}

function normalizePoint(point) {
  if (!point) return null;

  const x = Number(point.x);
  const y = Number(point.y);
  const z = Number(point.z);

  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    z: Number.isFinite(z) ? z : 0,
  };
}

function reduceViewerUiState(state, action) {
  if (!action || typeof action !== 'object') return state;

  if (action.type === VIEWER_UI_ACTIONS.setActiveTool) {
    return { ...state, activeTool: action.tool || null };
  }

  if (action.type === VIEWER_UI_ACTIONS.setActiveMode) {
    const mode = assertMode(action.mode);
    return syncVisualState(state, visualProfileFromMode(mode));
  }

  if (action.type === VIEWER_UI_ACTIONS.setVisualProfile) {
    return syncVisualState(state, action.visualProfile || action.profile);
  }

  if (action.type === VIEWER_UI_ACTIONS.toggleLineDiagram) {
    const nextVisual = applyLineDiagramToggle(state, action.enabled);
    return {
      ...nextVisual,
      activeMode: modeFromVisualProfile(nextVisual.visualProfile),
      lineDiagramEnabled: nextVisual.visualProfile === VISUAL_PROFILES.LINE_DIAGRAM,
    };
  }

  if (action.type === VIEWER_UI_ACTIONS.toggleStick) {
    const nextVisual = applyLineDiagramToggle(state);
    return {
      ...nextVisual,
      activeMode: modeFromVisualProfile(nextVisual.visualProfile),
      lineDiagramEnabled: nextVisual.visualProfile === VISUAL_PROFILES.LINE_DIAGRAM,
    };
  }

  if (action.type === VIEWER_UI_ACTIONS.toggleSnap) {
    const next = action.enabled == null ? !Boolean(state.snapEnabled) : Boolean(action.enabled);
    return { ...state, snapEnabled: next };
  }

  if (action.type === VIEWER_UI_ACTIONS.toggleOrtho) {
    const next = action.enabled == null ? !Boolean(state.orthoEnabled) : Boolean(action.enabled);
    return {
      ...state,
      orthoEnabled: next,
      polarEnabled: next ? false : Boolean(state.polarEnabled),
    };
  }

  if (action.type === VIEWER_UI_ACTIONS.togglePolar) {
    const next = action.enabled == null ? !Boolean(state.polarEnabled) : Boolean(action.enabled);
    return {
      ...state,
      polarEnabled: next,
      orthoEnabled: next ? false : Boolean(state.orthoEnabled),
      polarIncrementDeg: Number(action.polarIncrementDeg) > 0 ? Number(action.polarIncrementDeg) : (state.polarIncrementDeg || 45),
    };
  }

  if (action.type === VIEWER_UI_ACTIONS.toggleLayers) {
    const next = action.open == null ? !Boolean(state.layersOpen) : Boolean(action.open);
    return { ...state, layersOpen: next };
  }

  if (action.type === VIEWER_UI_ACTIONS.toggleEscMode) {
    const next = action.mode === 'step-first' || action.mode === 'exit'
      ? action.mode
      : (state.escChainMode === 'step-first' ? 'exit' : 'step-first');
    return { ...state, escChainMode: next };
  }

  if (action.type === VIEWER_UI_ACTIONS.toggleViewLock) {
    const next = action.locked == null ? !Boolean(state.viewLocked) : Boolean(action.locked);
    return { ...state, viewLocked: next };
  }

  if (action.type === VIEWER_UI_ACTIONS.setCursorPoint) {
    return { ...state, cursorPoint: normalizePoint(action.point || action.cursorPoint) };
  }

  if (action.type === VIEWER_UI_ACTIONS.setPanelVisibility) {
    const panelKey = String(action.panelKey || '');
    if (!panelKey) return state;

    return {
      ...state,
      panelVisibility: {
        ...state.panelVisibility,
        [panelKey]: Boolean(action.open),
      },
    };
  }

  if (action.type === VIEWER_UI_ACTIONS.setInspectorSection) {
    return { ...state, inspectorSection: action.section || 'component' };
  }

  if (action.type === VIEWER_UI_ACTIONS.setSelectedComponentId) {
    return { ...state, selectedComponentId: action.componentId || null };
  }

  if (action.type === VIEWER_UI_ACTIONS.setTheme) {
    return { ...state, theme: action.theme || state.theme };
  }

  return state;
}

export function createViewerUiStore(initialState = {}) {
  const initialVisualProfile = initialVisualProfileFromState(initialState);

  let state = syncVisualState({
    activeTool: null,
    activeMode: VIEWER_UI_MODES.draft2d,
    visualProfile: VISUAL_PROFILES.DRAFT_2D,
    lineDiagramEnabled: false,
    lineDiagram: false,
    wireframe: false,
    draft2d: true,
    solid3d: false,

    snapEnabled: true,
    orthoEnabled: false,
    polarEnabled: false,
    polarIncrementDeg: 45,
    escChainMode: 'exit',
    layersOpen: false,
    viewLocked: false,
    cursorPoint: null,

    panelVisibility: {
      leftPalette: true,
      rightViewbar: true,
      inspector: true,
      macro: false,
      hud: true,
    },
    inspectorSection: 'component',
    selectedComponentId: null,
    theme: 'NavisDark',
    ...initialState,
  }, initialVisualProfile);

  const listeners = new Set();

  function getState() {
    return state;
  }

  function dispatch(action) {
    const next = reduceViewerUiState(state, action);

    if (next === state) return state;

    state = next;

    listeners.forEach((listener) => {
      try {
        listener(state, action);
      } catch (_) {
        // State listeners must not break UI reducer flow.
      }
    });

    return state;
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return {
    getState,
    dispatch,
    subscribe,
  };
}

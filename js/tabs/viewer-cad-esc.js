/**
 * js/tabs/viewer-cad-esc.js
 *
 * Deterministic priority-ordered Escape arbiter and step-reset handler for CAD mode.
 * Supports configurable `escChainMode`: 'exit' (default single-Esc tool exit) vs
 * 'step-first' (1st Esc clears active chain/step points; 2nd Esc exits tool).
 */

export function resetCadActiveToolStep(coord) {
  if (!coord) return false;
  const dc = coord.draftController;
  if (dc?.isToolActive?.() && (dc.anchorPoint || dc.chainPoints?.length)) {
    dc.anchorPoint = null;
    dc.chainPoints = [];
    dc.currentPreviewPoint = null;
    dc._clearPreview?.();
    dc.renderer?.clearSnapGlyph?.();
    dc.onPromptChange?.(`${String(dc.activeTool || '').toUpperCase()}: Chain cleared — pick first point [Esc: Exit]`);
    coord._ctx?.syncCadHud?.('', dc.activeTool);
    return true;
  }
  const ac = coord.annotateController;
  if (ac?.isToolActive?.() && (ac.points?.length || ac.targetCurve)) {
    ac.points = [];
    ac.targetCurve = null;
    ac._clearPreview?.();
    ac.renderer?.clearSnapGlyph?.();
    ac._updatePrompt?.();
    coord._ctx?.syncCadHud?.('', ac.activeTool?.toLowerCase?.());
    return true;
  }
  const mod = coord.modifyController;
  if (mod?.isToolActive?.()) {
    const tc = mod.transformController;
    if (tc?.activeTool) {
      if (tc.step >= 2 || tc.basePoint) {
        tc.basePoint = null;
        tc.step = tc.targetEntityIds?.length ? 1 : 0;
        tc.overlay?.clearPreviewStretch?.();
        tc._updatePrompt?.();
        coord._ctx?.syncCadHud?.('', tc.activeTool);
        return true;
      }
      if (tc.step === 1 || tc.targetEntityIds?.length || tc.crossingBox) {
        tc.targetEntityIds = [];
        tc.crossingBox = null;
        tc.step = 0;
        tc.overlay?.clearPreviewStretch?.();
        tc._updatePrompt?.();
        coord._ctx?.syncCadHud?.('', tc.activeTool);
        return true;
      }
    }
    const bj = mod.breakJoinController;
    if (bj?.activeTool && (bj.breakPoint1 || bj.targetEntity || bj.pickedIds?.length)) {
      bj.step = 1; bj.targetEntity = null; bj.breakPoint1 = null; bj.pickedIds = [];
      bj._clearMarkers?.(); bj._updatePrompt?.();
      coord._ctx?.syncCadHud?.('', bj.activeTool);
      return true;
    }
    const rm = mod.routingModifyController;
    if (rm?.activeTool && (rm.pickedEntity1 || rm.step > 1)) {
      rm.pickedEntity1 = null; rm.step = 1; rm._clearMarker?.(); rm._updatePrompt?.();
      coord._ctx?.syncCadHud?.('', rm.activeTool);
      return true;
    }
    const ut = mod.utilityController;
    if (ut?.activeTool && (ut.firstPoint || ut.areaPoints?.length || ut.sourceEntity)) {
      ut.firstPoint = null; ut.areaPoints = []; ut.sourceEntity = null; ut.step = 1;
      ut.overlay?.clearPreviewStretch?.(); ut._updatePrompt?.();
      coord._ctx?.syncCadHud?.('', ut.activeTool);
      return true;
    }
    if (mod.activeTool && (mod.step >= 2 || mod.pickedEntity1)) {
      mod.step = 1; mod.pickedEntity1 = null; mod.pickedEntity2 = null;
      mod._updatePrompt?.();
      coord._ctx?.syncCadHud?.('', mod.activeTool);
      return true;
    }
  }
  return false;
}

function consumeEsc(ev) {
  ev?.preventDefault?.();
  ev?.stopPropagation?.();
  ev?.stopImmediatePropagation?.();
}

export function handleCadEscapeKey(coord, ev, { isTyping = false, target = null } = {}) {
  if (!coord) return false;

  // 1. Floating inline text edit or annotation text prompt takes absolute priority regardless of child focus
  if (coord._textEditPrompt?.isOpen?.()) {
    coord._textEditPrompt.close();
    coord._ctx?.setViewerStatus?.('Text edit cancelled', 'idle');
    consumeEsc(ev);
    return true;
  }
  if (coord.annotateController?._textPrompt?.isOpen?.()) {
    coord.annotateController._textPrompt.close();
    coord._ctx?.setViewerStatus?.('Text entry cancelled', 'idle');
    consumeEsc(ev);
    return true;
  }

  // 2. Context menu
  if (coord.contextMenu?.isOpen?.()) {
    coord.contextMenu.close();
    consumeEsc(ev);
    return true;
  }

  // 3. Topmost modal or floating panel (Master DB popup, Layer Manager, ViewCube)
  if (coord._ctx?.isMasterDbOpen?.()) {
    coord._ctx.closeMasterDb?.();
    coord._ctx?.setViewerStatus?.('Master DB closed', 'idle');
    consumeEsc(ev);
    return true;
  }
  if (coord.layerManager?.isOpen?.()) {
    coord.layerManager.close();
    coord.layerManager.onLayerStateChange?.({ type: 'panel-close' });
    coord._ctx?.setViewerStatus?.('Layer manager closed', 'idle');
    consumeEsc(ev);
    return true;
  }
  if (coord.viewCube?.visible) {
    coord.viewCube.setVisible?.(false);
    consumeEsc(ev);
    return true;
  }

  // 3b. Yield to focused visible BM1 dashboard panel so its own Escape handler closes it
  const bm1Panel = target?.closest?.('.hifi-bm1-dashboard-panel');
  if (bm1Panel && !bm1Panel.classList?.contains?.('hidden')) {
    return false;
  }

  // 4. Text inputs inside CAD CommandBar / HUD / Inspector / Layer Manager only
  if (isTyping) {
    const cmdInput = coord.commandBar?.inputEl;
    if (cmdInput && target === cmdInput) {
      if (cmdInput.value) {
        cmdInput.value = '';
      } else {
        coord._deactivateAllTools?.();
        coord._ctx?.clearActiveToolUi?.();
        coord._ctx?.syncCadHud?.('', null);
        cmdInput.blur?.();
      }
      consumeEsc(ev);
      return true;
    }
    if (target?.closest?.('.hud-overlay')) {
      if (coord.escChainMode === 'step-first' && resetCadActiveToolStep(coord)) {
        target.blur?.();
        consumeEsc(ev);
        return true;
      }
      if (coord.isAnyToolActive?.()) {
        coord._deactivateAllTools?.();
        coord._ctx?.clearActiveToolUi?.();
        coord._ctx?.syncCadHud?.('', null);
      } else {
        coord._ctx?.syncCadHud?.('', null, { collapse: true });
      }
      target.blur?.();
      consumeEsc(ev);
      return true;
    }
    if (target?.closest?.('#hifi-viewer-inspector, #hifi-layer-manager-panel, #hifi-cad-cmdbar')) {
      target?.blur?.();
      consumeEsc(ev);
      return true;
    }
    // Unrelated non-CAD inputs (e.g. Macro tray / external controls): never hijack or block native/widget Esc
    return false;
  }

  if (target?.closest?.('.hud-overlay') && !coord.isAnyToolActive?.()) {
    coord._ctx?.syncCadHud?.('', null, { collapse: true });
    target.blur?.();
    consumeEsc(ev);
    return true;
  }

  // 5. Active pointer drags (grip or marquee)
  if (coord.gripController?.isDragging) {
    coord.gripController.handleKeyDown?.(ev);
    consumeEsc(ev);
    return true;
  }
  if (coord.marqueeController?.isDragging) {
    coord.marqueeController.handleKeyDown?.(ev);
    consumeEsc(ev);
    return true;
  }

  // 6. Active tool: honor 'step-first' vs 'exit'
  if (coord.isAnyToolActive?.()) {
    if (coord.escChainMode === 'step-first' && resetCadActiveToolStep(coord)) {
      consumeEsc(ev);
      return true;
    }
    coord._deactivateAllTools?.();
    coord._ctx?.clearActiveToolUi?.();
    coord._ctx?.setViewerStatus?.('Ready', 'idle');
    coord._ctx?.syncCadHud?.('', null);
    consumeEsc(ev);
    return true;
  }

  // 7. Idle selection clear
  const selMgr = coord.session?.selectionManager;
  const hasSel = (selMgr?.count || 0) > 0 || (coord.gripController?.activeGrips?.length || 0) > 0;
  if (hasSel) {
    selMgr?.clear?.();
    coord.gripController?.clearSelection?.();
    coord.marqueeController?.onSelectionChange?.([], []);
    coord._ctx?.setViewerStatus?.('Selection cleared', 'idle');
    coord._ctx?.syncCadHud?.('', null);
    consumeEsc(ev);
    return true;
  }

  if (typeof document !== 'undefined' && document.querySelector?.('.hud-overlay:not(.is-hidden)')) {
    coord._ctx?.syncCadHud?.('', null, { collapse: true });
    consumeEsc(ev);
    return true;
  }

  return false;
}

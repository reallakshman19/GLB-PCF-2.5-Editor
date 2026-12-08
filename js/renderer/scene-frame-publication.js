/** Publish one scene frame and retain only the latest timing sample. */
export function publishSceneFrame(renderer) {
    const start=performance.now();
    renderer._pipeBatches.updateLod(renderer._camera,renderer._container.clientHeight,start);
    const selected=new Set(renderer._selectedEntityIds||[]);renderer._componentRoots?.overview?.update(renderer._camera,renderer._container.clientHeight,{threshold:renderer._engineeringSettings?.get().fittingOverviewThresholdPx??2,enabled:!renderer._isCadMode&&renderer._visualProfile==='3d',isProtected:id=>selected.has(id)||renderer._highlighter?.hasEntityId?.(id)||renderer._hoverHighlighter?.hasEntityId?.(id)});
    const lodEnd=performance.now();
    renderer._renderer?.render?.(renderer._scene, renderer._camera);
    const submitEnd=performance.now();
    renderer._renderDirty=false;renderer._engineeringFrames++;renderer._cameraRevision.capture(renderer._camera);
    // Engineering component labels are owned by the dedicated label group.
    // Keep native CAD and external overlay traversal unchanged.
    const labelRoot=!renderer._isCadMode&&!renderer._externalOverlays.size&&renderer._lastDomain?.name==='piping'?renderer._labelGroup:renderer._scene;
    renderer._css2dRenderer?.render?.(labelRoot, renderer._camera);
    const end=performance.now(),info=renderer._renderer?.info?.render;
    renderer._lastFrameProfile={frame:renderer._engineeringFrames,lodMs:lodEnd-start,webglSubmissionMs:submitEnd-lodEnd,labelAndCameraMs:end-submitEnd,totalCpuMs:end-start,triangles:info?.triangles??null,lines:info?.lines??null,drawCalls:info?.calls??null};
}

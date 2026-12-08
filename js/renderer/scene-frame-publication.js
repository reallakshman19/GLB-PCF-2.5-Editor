/** Publish one scene frame and retain only the latest timing sample. */
export function publishSceneFrame(renderer) {
    const start=performance.now();
    renderer._pipeBatches.updateLod(renderer._camera,renderer._container.clientHeight,start);
    const protectedIds=new Set(renderer._selectedEntityIds||[]);for(const highlighter of [renderer._highlighter,renderer._hoverHighlighter])for(const id of highlighter?.entityIds?.()||[])protectedIds.add(id);
    const policy=renderer._engineeringSettings?.get();renderer._componentRoots?.overview?.update(renderer._camera,renderer._container.clientHeight,{threshold:policy?.fittingOverviewThresholdPx??2,enabled:!renderer._isCadMode&&renderer._visualProfile==='3d',protectedIds,isProtected:id=>protectedIds.has(id),policy});
    const lodEnd=performance.now();
    renderer._renderer?.render?.(renderer._scene, renderer._camera);
    const submitEnd=performance.now();
    renderer._renderDirty=false;renderer._engineeringFrames++;renderer._cameraRevision.capture(renderer._camera);
    // Engineering component labels are owned by the dedicated label group.
    // Keep native CAD and external overlay traversal unchanged.
    const labelPublished=renderer._labelPublication.update(renderer,protectedIds);
    const end=performance.now(),info=renderer._renderer?.info?.render;
    renderer._lastFrameProfile={frame:renderer._engineeringFrames,lodMs:lodEnd-start,webglSubmissionMs:submitEnd-lodEnd,labelAndCameraMs:end-submitEnd,labelPublished,labelStats:{...renderer._labelPublication.stats},totalCpuMs:end-start,triangles:info?.triangles??null,lines:info?.lines??null,drawCalls:info?.calls??null};
}

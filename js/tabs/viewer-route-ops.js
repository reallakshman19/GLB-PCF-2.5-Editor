/**
 * js/tabs/viewer-route-ops.js
 *
 * Route/PCF editing helpers extracted from viewer-tab.js to stay within
 * module size limits while unifying Auto-Bend, Auto-Tee, and non-CAD Delete.
 */

export function getSelectedRouteRef(selectedComponent, routeEngine) {
  const attrs = selectedComponent?.attributes || {};
  return {
    routeId: selectedComponent?.metadata?.routeId || attrs.ROUTE_ID || routeEngine?.getActiveRoute?.()?.id || null,
    segmentId: selectedComponent?.metadata?.segmentId || attrs.SEGMENT_ID || null,
  };
}

function resolveAutoBendCandidate(routeEngine, selectedComponent) {
  if (!routeEngine) return null;
  const ref = getSelectedRouteRef(selectedComponent, routeEngine);
  const route = routeEngine.getRoutes?.().find((item) => item.id === ref.routeId) || routeEngine.getActiveRoute?.() || null;
  if (!route) return null;
  if (ref.segmentId) {
    const segIndex = (route.segments || []).findIndex((seg) => seg.id === ref.segmentId);
    const fromNodeId = segIndex >= 0 ? route.segments[segIndex].from : null;
    const toNodeId = segIndex >= 0 ? route.segments[segIndex].to : null;
    return routeEngine.getAutoBendCandidate?.(route.id, toNodeId)
      || routeEngine.getAutoBendCandidate?.(route.id, fromNodeId)
      || routeEngine.getAutoBendCandidate?.(route.id, null);
  }
  return routeEngine.getAutoBendCandidate?.(route.id, null);
}

export async function autoBendRouteOp(ctx, meta = {}) {
  const { cad, routeEngine, selectedComponent, masterDbResolver, refreshScene, selectComponent, emit, setViewerStatus } = ctx;
  if (cad?.hasDocument?.()) return cad.activateModifyTool('AUTO_BEND', meta);
  if (!routeEngine) throw new Error('Route engine not initialized');
  const candidate = resolveAutoBendCandidate(routeEngine, selectedComponent);
  if (!candidate) throw new Error('No bend conversion candidate found');
  const route = routeEngine.getRoutes?.().find((item) => item.id === candidate.routeId) || routeEngine.getActiveRoute?.() || null;
  const query = { component: 'ELBOW', subtype: route?.spec?.elbowSubtype||routeEngine.getProjectDefaults?.()?.elbowSubtype||'', schedule:route?.spec?.schedule||'',endType:routeEngine.getProjectDefaults?.()?.elbowEndType||'', size: candidate.size || route?.spec?.size || '', rating: candidate.rating || route?.spec?.rating || '', angle: candidate.angle };
  try { await masterDbResolver?.prepare?.(query.component); } catch(error) { setViewerStatus('Catalogue unavailable; using manual dimensions: '+error.message,'active'); }
  const result = masterDbResolver?.resolveComponent?.(query) || null;
  const payload = {
    routeId: candidate.routeId, nodeId: candidate.nodeId,
    resolved: result?.resolved || {}, provenance: result?.source || 'manual', matchKey: result?.matchKey || '',
  };
  const command={type:'AUTO_BEND',payload,meta:{source:meta.source||'viewer-auto-bend'}};
  let list;
  if(routeEngine.executeAsync){if(!await routeEngine.executeAsync(command))return null;list=routeEngine.getInlineComponents();}
  else{list=routeEngine.autoBend(payload,command.meta);refreshScene('auto-bend',{sourceName:'viewer-auto-bend',sourceType:'route'});}
  const inserted = Array.isArray(list) ? list.find((item) => item.id === `route:${candidate.routeId}:auto-bend:${candidate.nodeId}`) : null;
  const warnings=routeEngine.getState?.().diagnostics?.networkWarnings||[];
  if(!inserted&&warnings.length){setViewerStatus(warnings.join('; '),'active');return null;}
  if (inserted) selectComponent(inserted, null, 'auto-bend');
  emit('debug:trace', { scope: 'viewer', event: 'AUTO_BEND', ok: true, timestamp: Date.now(), details: { candidate, result } });
  setViewerStatus(result?.ok?'Auto Bend converted':'Auto Bend: catalogue dimensions unresolved; review manual geometry',result?.ok?'ok':'active');
  return inserted;
}

export async function autoTeeRouteOp(ctx, meta = {}) {
  const { cad, routeEngine, selectedComponent, masterDbResolver, refreshScene, selectComponent, emit, setViewerStatus } = ctx;
  if (cad?.hasDocument?.()) return cad.activateModifyTool('AUTO_TEE', meta);
  if (!routeEngine) throw new Error('Route engine not initialized');
  const ref = getSelectedRouteRef(selectedComponent, routeEngine);
  const candidate = routeEngine.getAutoTeeCandidate?.(ref.routeId, null) || routeEngine.getAutoTeeCandidate?.(null, null);
  if (!candidate) throw new Error('No tee conversion candidate found');
  const route=routeEngine.getRoutes?.().find(item=>item.id===candidate.routeId);
  const query = { component: 'TEE', schedule:route?.spec?.schedule||'',endType:routeEngine.getProjectDefaults?.()?.teeEndType||'', subtype: candidate.subtype || 'EQUAL', size: candidate.runSize || '', branchSize: candidate.branchSize || candidate.runSize || '', rating: candidate.rating || '' };
  try { await masterDbResolver?.prepare?.(query.component); } catch(error) { setViewerStatus('Catalogue unavailable; using manual dimensions: '+error.message,'active'); }
  const result = masterDbResolver?.resolveComponent?.(query) || null;
  const payload = {
    routeId: candidate.routeId, nodeId: candidate.nodeId, candidate,
    resolved: result?.resolved || {}, provenance: result?.source || 'manual', matchKey: result?.matchKey || '',
  };
  const command={type:'AUTO_TEE',payload,meta:{source:meta.source||'viewer-auto-tee'}};
  let list;
  if(routeEngine.executeAsync){if(!await routeEngine.executeAsync(command))return null;list=routeEngine.getInlineComponents();}
  else{list=routeEngine.autoTee(payload,command.meta);refreshScene('auto-tee',{sourceName:'viewer-auto-tee',sourceType:'route'});}
  const inserted = Array.isArray(list) ? list.find((item) => item.id === `route:${candidate.routeId}:auto-tee:${candidate.nodeId}`) || list[list.length - 1] : null;
  if (inserted) selectComponent(inserted, null, 'auto-tee');
  emit('debug:trace', { scope: 'viewer', event: 'AUTO_TEE', ok: true, timestamp: Date.now(), details: { candidate, result } });
  setViewerStatus(result?.ok?'Auto Tee converted':'Auto Tee: catalogue dimensions unresolved; review manual geometry',result?.ok?'ok':'active');
  return inserted;
}

export function deleteSelectedRouteComponentOp({ cad, routeEngine, selectedComponent, selectedComponentId, components, setComponents, selectComponent, setViewerStatus }) {
  if (cad?.hasDocument?.() || (!selectedComponent && !selectedComponentId)) return false;
  const attrs = selectedComponent?.attributes || {};
  const routeId = selectedComponent?.metadata?.routeId || attrs.ROUTE_ID || null;
  const segmentId = selectedComponent?.metadata?.segmentId || attrs.SEGMENT_ID || null;
  const nodeId = selectedComponent?.metadata?.source?.nodeId || null;
  const inlineId=selectedComponentId||selectedComponent?.id;
  if(inlineId&&routeEngine?.getInlineComponents?.().some(c=>c.id===inlineId)){
    const command={type:'DELETE_COMPONENT',payload:{id:inlineId},meta:{source:'delete-selected'}};
    const done=()=>{selectComponent?.(null,null,'delete-selected');setViewerStatus?.('Deleted selected engineering component','ok');};
    if(routeEngine.executeAsync)routeEngine.executeAsync(command).then(result=>{if(result)done();}).catch(e=>setViewerStatus?.(e.message,'error'));else{routeEngine.execute(command);done();}
    return true;
  }
  if (routeId && routeEngine) {
    const command=attrs.ENGINEERING_ATTACHMENT_ID?{type:'DELETE_PIPE_ATTACHMENT',payload:{routeId,id:attrs.ENGINEERING_ATTACHMENT_ID},meta:{source:'delete-selected'}}:{
      type: 'ROUTE_DELETE',
      payload: segmentId ? { routeId, segmentId } : (nodeId ? { routeId, nodeId } : { routeId }),
      meta: { source: 'delete-selected' },
    };
    const complete=()=>{selectComponent?.(null,null,'delete-selected');setViewerStatus?.('Deleted selected route component','ok');};
    if(routeEngine.executeAsync){routeEngine.executeAsync(command).then(result=>{if(result)complete();}).catch(e=>setViewerStatus?.(e.message,'error'));}else{routeEngine.execute(command);complete();}
    return true;
  }
  const targetId = selectedComponentId || selectedComponent?.id;
  if (targetId && Array.isArray(components) && components.some((c) => c?.id === targetId)) {
    setComponents(components.filter((c) => c?.id !== targetId));
    selectComponent?.(null, null, 'delete-selected');
    setViewerStatus?.('Deleted selected component', 'ok');
    return true;
  }
  return false;
}

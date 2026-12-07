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

export function autoBendRouteOp(ctx, meta = {}) {
  const { cad, routeEngine, selectedComponent, masterDbResolver, refreshScene, selectComponent, emit, setViewerStatus } = ctx;
  if (cad?.hasDocument?.()) return cad.activateModifyTool('AUTO_BEND', meta);
  if (!routeEngine) throw new Error('Route engine not initialized');
  const candidate = resolveAutoBendCandidate(routeEngine, selectedComponent);
  if (!candidate) throw new Error('No bend conversion candidate found');
  const route = routeEngine.getRoutes?.().find((item) => item.id === candidate.routeId) || routeEngine.getActiveRoute?.() || null;
  const query = { component: 'ELBOW', subtype: 'LR', size: candidate.size || route?.spec?.size || '', rating: candidate.rating || route?.spec?.rating || '', angle: candidate.angle };
  const result = masterDbResolver?.resolveComponent?.(query) || null;
  const list = routeEngine.autoBend({
    routeId: candidate.routeId, nodeId: candidate.nodeId,
    resolved: result?.resolved || {}, provenance: result?.source || 'manual', matchKey: result?.matchKey || '',
  }, { source: meta.source || 'viewer-auto-bend' });
  refreshScene('auto-bend', { sourceName: 'auto-bend', sourceType: 'route' });
  const inserted = Array.isArray(list) ? list.find((item) => item.id === `route:${candidate.routeId}:auto-bend:${candidate.nodeId}`) || list[list.length - 1] : null;
  if (inserted) selectComponent(inserted, null, 'auto-bend');
  emit('debug:trace', { scope: 'viewer', event: 'AUTO_BEND', ok: true, timestamp: Date.now(), details: { candidate, result } });
  setViewerStatus('Auto Bend converted', 'ok');
  return inserted;
}

export function autoTeeRouteOp(ctx, meta = {}) {
  const { cad, routeEngine, selectedComponent, masterDbResolver, refreshScene, selectComponent, emit, setViewerStatus } = ctx;
  if (cad?.hasDocument?.()) return cad.activateModifyTool('AUTO_TEE', meta);
  if (!routeEngine) throw new Error('Route engine not initialized');
  const ref = getSelectedRouteRef(selectedComponent, routeEngine);
  const candidate = routeEngine.getAutoTeeCandidate?.(ref.routeId, null) || routeEngine.getAutoTeeCandidate?.(null, null);
  if (!candidate) throw new Error('No tee conversion candidate found');
  const query = { component: 'TEE', subtype: candidate.subtype || 'EQUAL', size: candidate.runSize || '', branchSize: candidate.branchSize || candidate.runSize || '', rating: candidate.rating || '' };
  const result = masterDbResolver?.resolveComponent?.(query) || null;
  const list = routeEngine.autoTee({
    routeId: candidate.routeId, nodeId: candidate.nodeId, candidate,
    resolved: result?.resolved || {}, provenance: result?.source || 'manual', matchKey: result?.matchKey || '',
  }, { source: meta.source || 'viewer-auto-tee' });
  refreshScene('auto-tee', { sourceName: 'auto-tee', sourceType: 'route' });
  const inserted = Array.isArray(list) ? list.find((item) => item.id === `route:${candidate.routeId}:auto-tee:${candidate.nodeId}`) || list[list.length - 1] : null;
  if (inserted) selectComponent(inserted, null, 'auto-tee');
  emit('debug:trace', { scope: 'viewer', event: 'AUTO_TEE', ok: true, timestamp: Date.now(), details: { candidate, result } });
  setViewerStatus('Auto Tee converted', 'ok');
  return inserted;
}

export function deleteSelectedRouteComponentOp({ cad, routeEngine, selectedComponent, selectedComponentId, components, setComponents, selectComponent, setViewerStatus }) {
  if (cad?.hasDocument?.() || (!selectedComponent && !selectedComponentId)) return false;
  const attrs = selectedComponent?.attributes || {};
  const routeId = selectedComponent?.metadata?.routeId || attrs.ROUTE_ID || null;
  const segmentId = selectedComponent?.metadata?.segmentId || attrs.SEGMENT_ID || null;
  const nodeId = selectedComponent?.metadata?.source?.nodeId || null;
  if (routeId && routeEngine) {
    if(attrs.ENGINEERING_ATTACHMENT_ID)routeEngine.execute({type:'DELETE_PIPE_ATTACHMENT',payload:{routeId,id:attrs.ENGINEERING_ATTACHMENT_ID},meta:{source:'delete-selected'}});
    else routeEngine.execute({
      type: 'ROUTE_DELETE',
      payload: segmentId ? { routeId, segmentId } : (nodeId ? { routeId, nodeId } : { routeId }),
      meta: { source: 'delete-selected' },
    });
    selectComponent?.(null, null, 'delete-selected');
    setViewerStatus?.('Deleted selected route component', 'ok');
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

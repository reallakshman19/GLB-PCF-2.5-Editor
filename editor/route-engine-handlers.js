import {recoverFittingIdentities} from '../core/engineering/recover-fitting-identities.js';
import {bindFittingPort} from '../core/engineering/legacy-fitting-ports.js';
import {copyRouteNodes,copyRouteForProperty,copyRouteForTopology} from './route-copy-on-write.js';
import {setRouteSpecificationProperty} from '../core/engineering/specification-registry.js';
import {insertPipeAttachment,remapSplitAttachments,segmentFrame,resolvePipeAttachment,createAttachmentLookup,extendTeeBranch,removePipeAttachment,setSupportRestraint} from '../core/engineering/pipe-attachments.js';
import {setEngineeringProperty} from '../core/engineering/engineering-properties.js';
import { createEmptyRoute } from '../editor/route-contract.js';
import { CommandTypes } from './command-types.js';
import { getCommandHandler, registerCommandHandler } from './command-handlers.js';
import {
  buildAutoBendPayload, buildAutoTeePayload, buildDiagnostics, classifySegmentOrientation, clone, createRouteNode, createRouteSegment,
  ensureRouteFlags, getRouteOrThrow, isSamePoint, normalizeAxisDelta, normalizeInlineComponent, normalizePoint, patchStateWithRoute,
  pointsEqual, resolveTargetPoint, routeBendCandidate, routeNodeIndex, routeTeeCandidate, uid,
} from './route-engine-utils.js';

const defaultHandlersRegistered = () => !!getCommandHandler(CommandTypes.ROUTE_START);
function splitSegmentInRoute(route, segIndex, point, nodeId = uid('node')) {
  const segment = route.segments[segIndex], nodeIndex = routeNodeIndex(route), a = nodeIndex[segment.from], b = nodeIndex[segment.to];
  const splitPoint = point ? normalizePoint(point) : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  const frame=segmentFrame(route,segment.id);
  const middleNode = createRouteNode(nodeId, splitPoint.x, splitPoint.y, splitPoint.z);
  const first = createRouteSegment(uid('segment'), segment.from, middleNode.id, segment.kind || 'PIPE', classifySegmentOrientation(a, middleNode));
  const second = createRouteSegment(uid('segment'), middleNode.id, segment.to, segment.kind || 'PIPE', classifySegmentOrientation(middleNode, b));
  if(segment.properties){first.properties=clone(segment.properties);second.properties=clone(segment.properties);}
  if(frame){const t=((splitPoint.x-a.x)*frame.axis.x+(splitPoint.y-a.y)*frame.axis.y+(splitPoint.z-a.z)*frame.axis.z)/frame.length;remapSplitAttachments(route,segment.id,first,second,t);}
  route.nodes.push(middleNode); route.segments.splice(segIndex, 1, first, second);
  return { middleNode, first, second };
}
const modelPatch = (state, routes, components, routeId, type) => ({ model: { ...(state.model || {}), routes, components }, diagnostics: buildDiagnostics(state, routeId, type) });

export function registerDefaultRouteHandlers() {
  if (defaultHandlersRegistered()) return;
  registerCommandHandler(CommandTypes.RECOVER_LEGACY_FITTINGS,(state)=>{const result=recoverFittingIdentities(state.model);return {model:{...state.model,components:result.components},diagnostics:{...state.diagnostics,networkWarnings:result.warnings,legacyFittingRecovery:result.recovered}};});
  registerCommandHandler(CommandTypes.ROUTE_START, (state, command) => {
    const point = normalizePoint(command.payload), route = createEmptyRoute(command.payload.routeId || uid('route'), command.payload.spec || {});
    route.nodes.push(createRouteNode(command.payload.nodeId || uid('node'), point.x, point.y, point.z));
    return patchStateWithRoute(state, [...(state.model?.routes || []), route], route.id, command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_SEGMENT_ADD, (state, command) => {
    const { index, route } = getRouteOrThrow(state, command.payload.routeId), nextRoutes = [...(state.model.routes || [])], nextRoute = {...route,nodes:route.nodes.slice(),segments:route.segments.slice()};
    const lastNode = nextRoute.nodes[nextRoute.nodes.length - 1], target = resolveTargetPoint(nextRoute, command.payload);
    if (pointsEqual(lastNode, target)) throw new Error('Route segment target matches last node');
    const nextNode = createRouteNode(command.payload.nodeId || uid('node'), target.x, target.y, target.z);
    nextRoute.nodes.push(nextNode);
    const segment=createRouteSegment(command.payload.segmentId || uid('segment'),lastNode.id,nextNode.id,command.payload.kind||'PIPE',classifySegmentOrientation(lastNode,nextNode));
    const tail=nextRoute.segments.at(-1),prior=tail?.to===lastNode.id?tail:nextRoute.segments.find(s=>s.to===lastNode.id);
    if(prior?.properties)segment.properties=clone(prior.properties);
    nextRoute.segments.push(segment);
    nextRoutes[index] = nextRoute;
    return patchStateWithRoute(state, nextRoutes, nextRoute.id, command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_SEGMENT_EDIT, (state, command) => {
    const { index, route } = getRouteOrThrow(state, command.payload.routeId), nextRoutes = [...(state.model.routes || [])];
    const segment = route.segments.find((seg) => seg.id === command.payload.segmentId);
    if (!segment) throw new Error(`Segment not found: ${command.payload.segmentId}`);
    const nodeId = command.payload.endpoint === 'from' ? segment.from : segment.to, node = route.nodes.find((item) => item.id === nodeId);
    if (!node) throw new Error(`Node not found: ${nodeId}`);
    const point=command.payload.absolute?normalizePoint(command.payload.absolute):{x:node.x+Number(command.payload.dx||0),y:node.y+Number(command.payload.dy||0),z:node.z+Number(command.payload.dz||0)};
    const nextRoute=copyRouteNodes(route,[node.id],n=>({...n,...point}));
    nextRoutes[index] = nextRoute;
    return patchStateWithRoute(state, nextRoutes, nextRoute.id, command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_NODE_MOVE, (state, command) => {
    const { index, route } = getRouteOrThrow(state, command.payload.routeId), nextRoutes = [...(state.model.routes || [])], node = route.nodes.find((item) => item.id === command.payload.nodeId);
    if (!node) throw new Error(`Node not found: ${command.payload.nodeId}`);
    const point=command.payload.absolute?normalizePoint(command.payload.absolute):{x:node.x+Number(command.payload.dx||0),y:node.y+Number(command.payload.dy||0),z:node.z+Number(command.payload.dz||0)};
    const nextRoute=copyRouteNodes(route,[node.id],n=>({...n,...point}));
    nextRoutes[index] = nextRoute;
    return patchStateWithRoute(state, nextRoutes, nextRoute.id, command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_POLYLINE_CREATE, (state, command) => {
    const { routeId, points, spec } = command.payload;
    if (!points || points.length < 2) throw new Error('Polyline requires at least two points');
    const route = createEmptyRoute(routeId || uid('route'), spec || {});
    route.nodes = points.map((p) => createRouteNode(uid('node'), p.x, p.y, p.z));
    for (let i = 0; i < route.nodes.length - 1; i++) route.segments.push(createRouteSegment(uid('segment'), route.nodes[i].id, route.nodes[i + 1].id, 'PIPE', classifySegmentOrientation(route.nodes[i], route.nodes[i + 1])));
    return patchStateWithRoute(state, [...(state.model?.routes || []), route], route.id, command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_STRETCH, (state, command) => {
    const { index, route } = getRouteOrThrow(state, command.payload.routeId), nextRoutes = [...(state.model.routes || [])], nodeIds = Array.isArray(command.payload.nodeId) ? command.payload.nodeId : [command.payload.nodeId], delta = normalizeAxisDelta(command.payload);
    const nextRoute=copyRouteNodes(route,nodeIds,n=>({...n,x:n.x+delta.dx,y:n.y+delta.dy,z:n.z+delta.dz}));
    if(!nextRoute)throw Error('No valid nodes found for stretch');
    nextRoutes[index] = nextRoute;
    return patchStateWithRoute(state, nextRoutes, nextRoute.id, command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_ROTATE, (state, command) => {
    const { index, route } = getRouteOrThrow(state, command.payload.routeId), nextRoutes = [...(state.model.routes || [])], nextRoute = clone(route);
    const { pivot, angle, axis, nodeIds } = command.payload;
    if (!pivot || angle === undefined) throw new Error('Rotate requires pivot and angle');
    const p = normalizePoint(pivot), rad = angle * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    for (const node of (nodeIds ? nextRoute.nodes.filter((n) => nodeIds.includes(n.id)) : nextRoute.nodes)) {
      const dx = node.x - p.x, dy = node.y - p.y, dz = node.z - p.z;
      if (axis === 'Z') { node.x = p.x + dx * cos - dy * sin; node.y = p.y + dx * sin + dy * cos; }
      else if (axis === 'X') { node.y = p.y + dy * cos - dz * sin; node.z = p.z + dy * sin + dz * cos; }
      else if (axis === 'Y') { node.x = p.x + dx * cos + dz * sin; node.z = p.z - dx * sin + dz * cos; }
    }
    const nodeIndex = routeNodeIndex(nextRoute);
    for (const seg of nextRoute.segments) seg.orientation = classifySegmentOrientation(nodeIndex[seg.from], nodeIndex[seg.to]);
    nextRoutes[index] = nextRoute;
    return patchStateWithRoute(state, nextRoutes, nextRoute.id, command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_BREAK, (state, command) => {
    const { index, route } = getRouteOrThrow(state, command.payload.routeId), nextRoutes = [...(state.model.routes || [])], nextRoute = copyRouteForTopology(route,[command.payload.segmentId]), segIndex = nextRoute.segments.findIndex((seg) => seg.id === command.payload.segmentId);
    if (segIndex < 0) throw new Error(`Segment not found: ${command.payload.segmentId}`);
    splitSegmentInRoute(nextRoute, segIndex, command.payload.point);
    nextRoutes[index] = nextRoute;
    return patchStateWithRoute(state, nextRoutes, nextRoute.id, command.type);
  });
  registerCommandHandler(CommandTypes.GUIDE_CREATE, (state, command) => ({ model: { ...(state.model || {}), guides: [...(state.model?.guides || []), { id: command.payload.id || uid('guide'), type: command.payload.guideType || 'LINE', points: (command.payload.points || []).map((p) => normalizePoint(p)), attributes: { SOURCE: 'guide-layer' } }] } }));
  registerCommandHandler(CommandTypes.GUIDE_MOVE, (state, command) => {
    const guides = clone(state.model?.guides || []), guide = guides.find((g) => g.id === command.payload.id), delta = normalizeAxisDelta(command.payload);
    if (guide) guide.points = guide.points.map((p) => ({ x: p.x + delta.dx, y: p.y + delta.dy, z: p.z + delta.dz }));
    return { model: { ...(state.model || {}), guides } };
  });
  registerCommandHandler(CommandTypes.GUIDE_DELETE, (state, command) => {
    const idList = Array.isArray(command.payload.id) ? command.payload.id : [command.payload.id];
    return { model: { ...(state.model || {}), guides: (state.model?.guides || []).filter((g) => !idList.includes(g.id)) } };
  });
  registerCommandHandler(CommandTypes.ROUTE_SPLIT_SEGMENT, (state, command) => {
    const { index, route } = getRouteOrThrow(state, command.payload.routeId), nextRoutes = [...(state.model.routes || [])], nextRoute = copyRouteForTopology(route,[command.payload.segmentId]), segIndex = nextRoute.segments.findIndex((seg) => seg.id === command.payload.segmentId);
    if (segIndex < 0) throw new Error(`Segment not found: ${command.payload.segmentId}`);
    splitSegmentInRoute(nextRoute, segIndex, command.payload.point, command.payload.nodeId || uid('node'));
    nextRoutes[index] = nextRoute;
    return patchStateWithRoute(state, nextRoutes, nextRoute.id, command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_DELETE, (state, command) => {
    const { routeId, segmentId, nodeId } = command.payload;
    if (segmentId || nodeId) {
      const { index, route } = getRouteOrThrow(state, routeId), nextRoutes = [...(state.model.routes || [])], nextRoute = clone(route);
      const lookup=nextRoute.engineering?.length?createAttachmentLookup(nextRoute):null;
      for(const e of nextRoute.engineering||[]){const g=resolvePipeAttachment(nextRoute,e,lookup);e.lastPoint=g.origin;}
      if (segmentId) nextRoute.segments = nextRoute.segments.filter((s) => s.id !== segmentId);
      if (nodeId) { nextRoute.nodes = nextRoute.nodes.filter((n) => n.id !== nodeId); nextRoute.segments = nextRoute.segments.filter((s) => s.from !== nodeId && s.to !== nodeId); }
      nextRoutes[index] = nextRoute;
      return patchStateWithRoute(state, nextRoutes, nextRoute.id, command.type);
    }
    return patchStateWithRoute(state, (state.model?.routes || []).filter((route) => route.id !== command.payload.routeId), null, command.type);
  });
  registerCommandHandler(CommandTypes.INSERT_PIPE_ATTACHMENT,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),next=copyRouteForTopology(route,[command.payload.segmentId]),routes=[...state.model.routes];
    insertPipeAttachment(next,command.payload);routes[index]=next;
    return patchStateWithRoute(state,routes,route.id,command.type);
  });
  registerCommandHandler(CommandTypes.DELETE_PIPE_ATTACHMENT,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),next=clone(route),routes=[...state.model.routes];
    if(!removePipeAttachment(next,command.payload.id,{heal:command.payload.heal===true}))throw Error('Cannot heal connected or incompatible fitting; use ordinary removal to retain an open gap');routes[index]=next;
    return patchStateWithRoute(state,routes,route.id,command.type);
  });
  registerCommandHandler(CommandTypes.EXTEND_TEE_BRANCH,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),next=clone(route),routes=[...state.model.routes];
    extendTeeBranch(next,command.payload);routes[index]=next;return patchStateWithRoute(state,routes,route.id,command.type);
  });
  registerCommandHandler(CommandTypes.SET_SUPPORT_RESTRAINT,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),next=copyRouteForProperty(route,{id:command.payload.id}),routes=[...state.model.routes];
    setSupportRestraint(next,command.payload);routes[index]=next;return patchStateWithRoute(state,routes,route.id,command.type);
  });
  registerCommandHandler(CommandTypes.SET_ENGINEERING_PROPERTY,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),next=copyRouteForProperty(route,command.payload),routes=[...state.model.routes];
    const {id,segmentId,key,value}=command.payload;
    const entity=id?next.engineering?.find(e=>e.id===id):segmentId?next.segments.find(e=>e.id===segmentId):null;
    if((id||segmentId)&&!entity)throw Error('Engineering entity no longer exists');
    if(entity)setEngineeringProperty(entity.properties||={},key,value);else setRouteSpecificationProperty(next,key,value);
    if(value===null&&entity?.payload){delete entity.payload[key];if(entity.payload.custom)delete entity.payload.custom[key];}
    routes[index]=next;
    return patchStateWithRoute(state,routes,route.id,command.type);
  });
  registerCommandHandler(CommandTypes.INSERT_COMPONENT, (state, command) => modelPatch(state, [...(state.model?.routes || [])], [...(state.model?.components || []), normalizeInlineComponent(command.payload, state)], command.payload.routeId || state.selection?.activeRouteId || null, command.type));
  registerCommandHandler(CommandTypes.DELETE_COMPONENT, (state, command) => modelPatch(state, [...(state.model?.routes || [])], (state.model?.components || []).filter((item) => item.id !== command.payload.id), command.payload.routeId || state.selection?.activeRouteId || null, command.type));
  registerCommandHandler(CommandTypes.AUTO_BEND, (state, command) => {
    const { index, route } = getRouteOrThrow(state, command.payload.routeId), nextRoutes = [...(state.model.routes || [])], nextRoute = ensureRouteFlags(clone(route)), candidate = routeBendCandidate(nextRoute, command.payload.nodeId);
    if (!candidate) throw new Error('No eligible bend conversion candidate found');
    if (!nextRoute.convertedBendNodes.includes(candidate.nodeId)) nextRoute.convertedBendNodes.push(candidate.nodeId);
    const payload = buildAutoBendPayload(nextRoute, candidate, command.payload.resolved || {}, command.payload), component = normalizeInlineComponent(payload, { model: state.model, selection: state.selection });
    const prevSegIndex = nextRoute.segments.findIndex((seg) => seg.id === candidate.prevSegId), nextSegIndex = nextRoute.segments.findIndex((seg) => seg.id === candidate.nextSegId);
    if (prevSegIndex >= 0 && nextSegIndex >= 0) {
      const nodeEp1 = createRouteNode(uid('node'), payload.ep1.x, payload.ep1.y, payload.ep1.z), nodeEp2 = createRouteNode(uid('node'), payload.ep2.x, payload.ep2.y, payload.ep2.z);
      nextRoute.nodes.push(nodeEp1, nodeEp2); nextRoute.segments[prevSegIndex].to = nodeEp1.id; nextRoute.segments[nextSegIndex].from = nodeEp2.id;
      bindFittingPort(component,'ep1',route.id,nodeEp1.id);bindFittingPort(component,'ep2',route.id,nodeEp2.id);bindFittingPort(component,'center',route.id,candidate.nodeId);
    }
    nextRoutes[index] = nextRoute;
    return modelPatch(state, nextRoutes, (state.model?.components || []).filter((item) => item.id !== component.id).concat(component), nextRoute.id, command.type);
  });
  registerCommandHandler(CommandTypes.AUTO_TEE, (state, command) => {
    const { index, route } = getRouteOrThrow(state, command.payload.routeId), nextRoutes = [...(state.model.routes || [])], nextRoute = ensureRouteFlags(clone(route));
    const candidate = command.payload.candidate || routeTeeCandidate(state.model?.routes || [], nextRoute, command.payload.nodeId);
    if (!candidate) throw new Error('No eligible tee conversion candidate found');
    let targetNodeId = candidate.nodeId;
    if (candidate.isMidSegmentSplit) {
      const segIndex=nextRoute.segments.findIndex(seg=>seg.id===candidate.intersectedSegment?.id);
      if(segIndex>=0){const {middleNode,first,second}=splitSegmentInRoute(nextRoute,segIndex,candidate.point);targetNodeId=middleNode.id;Object.assign(candidate,{nodeId:targetNodeId,prevSeg:first,nextSeg:second,nodeIndex:routeNodeIndex(nextRoute)});}
    }
    if (!nextRoute.convertedTeeNodes.includes(targetNodeId)) nextRoute.convertedTeeNodes.push(targetNodeId);
    const payload = buildAutoTeePayload(state.model?.routes || [], nextRoute, candidate, command.payload.resolved || {}, command.payload), component = normalizeInlineComponent(payload, { model: state.model, selection: state.selection });
    const prevSegIndex = candidate.prevSeg ? nextRoute.segments.findIndex((seg) => seg.id === candidate.prevSeg.id) : -1, nextSegIndex = candidate.nextSeg ? nextRoute.segments.findIndex((seg) => seg.id === candidate.nextSeg.id) : -1;
    if (prevSegIndex >= 0) { const nodeEp1 = createRouteNode(uid('node'), payload.ep1.x, payload.ep1.y, payload.ep1.z); nextRoute.nodes.push(nodeEp1); nextRoute.segments[prevSegIndex].to = nodeEp1.id;bindFittingPort(component,'ep1',route.id,nodeEp1.id); }
    if (nextSegIndex >= 0) { const nodeEp2 = createRouteNode(uid('node'), payload.ep2.x, payload.ep2.y, payload.ep2.z); nextRoute.nodes.push(nodeEp2); nextRoute.segments[nextSegIndex].from = nodeEp2.id;bindFittingPort(component,'ep2',route.id,nodeEp2.id); }
    bindFittingPort(component,'center',route.id,targetNodeId);
    if (candidate.branchRouteId) {
      const branchRouteIndex = nextRoutes.findIndex((r) => r.id === candidate.branchRouteId);
      if (branchRouteIndex >= 0) {
        const branchRoute = clone(nextRoutes[branchRouteIndex]), otherNode = branchRoute.nodes.find((item) => isSamePoint(item, payload.point)), otherSegIndex = branchRoute.segments.findIndex((seg) => seg.id === candidate.branchSeg?.id);
        if (otherNode && otherSegIndex >= 0) { const nodeBp = createRouteNode(uid('node'), payload.bp.x, payload.bp.y, payload.bp.z); branchRoute.nodes.push(nodeBp); if (branchRoute.segments[otherSegIndex].from === otherNode.id) branchRoute.segments[otherSegIndex].from = nodeBp.id; else branchRoute.segments[otherSegIndex].to = nodeBp.id; nextRoutes[branchRouteIndex] = branchRoute;bindFittingPort(component,'bp',branchRoute.id,nodeBp.id);bindFittingPort(component,'branchCenter',branchRoute.id,otherNode.id); }
      }
    }
    nextRoutes[index] = nextRoute;
    return modelPatch(state, nextRoutes, (state.model?.components || []).filter((item) => item.id !== component.id).concat(component), nextRoute.id, command.type);
  });
}

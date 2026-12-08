import {createCommand,CommandTypes} from '../editor/command-types.js';
import {routeRecords} from '../core/engineering/network-record-index.js';
import {buildPipelineSpec} from './macro-draft-parity.js';
import {uid,routeSegmentToComponent,routeAttachmentToComponent} from '../editor/route-engine-utils.js';
import {routeDependencies,routeNode,routeSegment} from '../core/engineering/route-dependencies.js';
export async function canonicalRun(engine,ctx,delta,opts,macroInput){
 const rs=ctx.routeState,existing=rs.routeId&&routeRecords(engine.getRoutes()).get(rs.routeId);
 // Re-resolve the actual endpoint after intervening edits. An undone run
 // must not be resurrected from cached session coordinates.
 const from=existing?routeNode(existing,rs.endNodeId):rs.routeId?null:rs.lastPoint;
 if(!from)throw Error('Route continuation was removed; select a new START');
 const to={x:from.x+delta.x,y:from.y+delta.y,z:from.z+delta.z},id=existing?.id||uid('route'),fromId=existing?from.id:uid('node'),endId=uid('node'),segmentId=uid('segment'),commands=[],meta={source:'macro-run',macroInput};
 const spec=buildPipelineSpec({...rs.opts,...opts},{...ctx,defaultMat:undefined});
 if(!existing)commands.push(createCommand(CommandTypes.ROUTE_START,{routeId:id,nodeId:fromId,x:from.x,y:from.y,z:from.z,spec},meta));
 const tee=rs.pendingTee;
 const bend=rs.pendingElbow?{id:uid('elbow'),angle:rs.pendingElbow.angle,direction:rs.pendingElbow.dirToken,radiusMm:opts.RADIUS??opts.R??rs.opts.RADIUS??rs.opts.R??null}:undefined;
 commands.push(createCommand(CommandTypes.ROUTE_SEGMENT_ADD,{routeId:id,fromNodeId:fromId,nodeId:endId,segmentId,to,properties:existing?buildPipelineSpec(opts,{pipeline:''}):undefined,bend,tee},meta));
 const route=await engine.executePrepared(commands);if(!route)throw Error('RUN cancelled');
 rs.routeId=id;rs.endNodeId=endId;rs.lastPoint=to;rs.pendingElbow=null;rs.pendingTee=null;rs.createdIds.push(segmentId,...(bend?[bend.id]:tee?[tee.id]:[]));
 ctx.activeRouteId=id;ctx.macroActiveRouteId=id;ctx.lastPoint=to;
 const deps=routeDependencies(route),nodes=new Proxy(Object.create(null),{get:(_,id)=>routeNode(route,id,deps)}),segment=routeSegment(route,segmentId,deps);
 ctx.lastEntities=segment?[routeSegmentToComponent(route,segment,nodes)]:[];
 const fitting=bend||tee,record=fitting&&route.engineering?.[deps.attachments.get(fitting.id)];
 if(record)ctx.lastEntities.push(routeAttachmentToComponent(route,record,{nodes:{get:id=>routeNode(route,id,deps)},segments:{get:id=>routeSegment(route,id,deps)}}));
 const warnings=route.engineering?.filter(e=>e.id===fitting?.id&&e.warning).map(e=>e.warning)||[];
 return {message:'RUN extended connected route '+id+' ('+Math.hypot(delta.x,delta.y,delta.z).toFixed(1)+' mm)',routeId:id,segmentId,warnings};
}

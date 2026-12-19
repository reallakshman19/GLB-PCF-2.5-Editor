import {routeSegmentToComponent,routeCornerToElbow,routeAttachmentToComponent,segmentSpecificationProjection,isTurnBetween} from '../../editor/route-engine-utils.js';
import {routeDependencies,routeNode} from './route-dependencies.js';
// Stream components without retaining a second full projected plant model.
// For fixed-topology edits the same dependency index selects the affected
// records, including implicit elbows and attached supports.
export function* streamRouteComponents(route,change=null){
 const index=routeDependencies(route),nodes=new Proxy(Object.create(null),{get:(_,id)=>routeNode(route,id,index)}),lookup={nodes:{get:id=>routeNode(route,id,index)},segments:{get:id=>route.segments[index.segments.get(id)]}};
 const segments=change?change.segments.map(id=>route.segments[index.segments.get(id)]):route.segments;
 for(const s of segments)if(s)yield routeSegmentToComponent(route,s,nodes);
 const attachments=change?change.attachments.map(id=>route.engineering?.[index.attachments.get(id)]):route.engineering||[];
 // Use the actual host segment, not attachment or route-level size overrides.
 const hostDimensions=new Map();
 for(const e of attachments)if(e){
  const c=routeAttachmentToComponent(route,e,lookup);
  if(c.type==='SUPPORT'&&e.anchor){
   const id=e.anchor.segmentId,host=lookup.segments.get(id);
   if(host){
    if(!hostDimensions.has(id)){
     const {physical:g}=segmentSpecificationProjection(route.spec,host.properties);
     hostDimensions.set(id,{odMm:g.odMm,wallMm:g.wallThicknessMm});
    }
    c.metadata={...c.metadata,inventoryHostPipe:hostDimensions.get(id)};
   }
  }
  yield c;
 }
 const converted=new Set(route.convertedBendNodes||[]);
 function* allCorners(){for(let i=1;i<route.segments.length;i++)yield i;}
 for(const i of change?change.corners:allCorners()){
  const a=route.segments[i-1],b=route.segments[i];if(a&&b&&a.to===b.from&&!converted.has(a.to)&&isTurnBetween(nodes,a,b))yield routeCornerToElbow(route,a,b,nodes);
 }
}

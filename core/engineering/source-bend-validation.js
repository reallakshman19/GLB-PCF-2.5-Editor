import {circularBend,bendDimensions} from './circular-bend.js';
// Source-backed auto-bend must not silently shorten tangent dimensions.
export function sourceBendWarning(route,candidate,resolved,payload,model){
 const nodes=new Map(route.nodes.map(n=>[n.id,n])),prev=candidate.prevSeg,next=candidate.nextSeg;
 const a=nodes.get(prev.from),b=nodes.get(candidate.nodeId),c=nodes.get(next.to);
 if(!a||!b||!c)return 'Source elbow corner unresolved';
 const geometry=circularBend(a,b,c,bendDimensions(resolved,payload));if(geometry.warning)return geometry.warning+'; original corner retained';
 const attached=(route.engineering||[]).some(e=>Object.values(e.ports||{}).includes(b.id));
 const linked=(model.connections||[]).some(x=>[x.a,x.b].some(p=>p?.routeId===route.id&&p.nodeId===b.id));
 const external=(model.components||[]).some(x=>Object.values(x.metadata?.portRefs||{}).some(p=>p?.routeId===route.id&&p.nodeId===b.id));
 if(attached||linked||external||route.segments.filter(s=>s.from===b.id||s.to===b.id).length!==2)return 'Source elbow corner has other authored connections; original corner retained';
 for(const s of [prev,next]){const size=s.properties?.size??route.spec?.size;if(size&&resolved.size&&String(size).replace(/^DN\s*/i,'')!==String(resolved.size))return 'Source elbow nominal size conflicts with adjacent pipe';}
 return null;
}

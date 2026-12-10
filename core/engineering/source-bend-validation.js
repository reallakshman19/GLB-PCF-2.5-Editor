// Source-backed auto-bend must not silently shorten tangent dimensions.
export function sourceBendWarning(route,candidate,resolved,payload,model){
 if(!resolved?.id)return null; // Legacy/manual path remains distinct.
 const nodes=new Map(route.nodes.map(n=>[n.id,n])),prev=candidate.prevSeg,next=candidate.nextSeg;
 const a=nodes.get(prev.from),b=nodes.get(candidate.nodeId),c=nodes.get(next.to);
 if(!a||!b||!c)return 'Source elbow corner unresolved';
 const u=[b.x-a.x,b.y-a.y,b.z-a.z],v=[c.x-b.x,c.y-b.y,c.z-b.z],l=Math.hypot(...u),r=Math.hypot(...v);
 const angle=Math.acos(Math.max(-1,Math.min(1,u.reduce((s,x,i)=>s+x*v[i],0)/(l*r))))*180/Math.PI;
 const trim=Number(resolved.centerToEnd),nominalAngle=Number(resolved.angle);
 if(!(Number.isFinite(trim)&&trim>0&&trim<l-1e-6&&trim<r-1e-6))return 'Source elbow tangent unavailable or exceeds adjacent pipe; original corner retained';
 if(!(Number.isFinite(angle)&&Number.isFinite(nominalAngle)&&Math.abs(angle-nominalAngle)<1e-4))return 'Source elbow angle differs from actual corner; original corner retained';
 const attached=(route.engineering||[]).some(e=>Object.values(e.ports||{}).includes(b.id));
 const linked=(model.connections||[]).some(x=>[x.a,x.b].some(p=>p?.routeId===route.id&&p.nodeId===b.id));
 const external=(model.components||[]).some(x=>Object.values(x.metadata?.portRefs||{}).some(p=>p?.routeId===route.id&&p.nodeId===b.id));
 if(attached||linked||external||route.segments.filter(s=>s.from===b.id||s.to===b.id).length!==2)return 'Source elbow corner has other authored connections; original corner retained';
 for(const s of [prev,next]){const size=s.properties?.size??route.spec?.size;if(size&&resolved.size&&String(size).replace(/^DN\s*/i,'')!==String(resolved.size))return 'Source elbow nominal size conflicts with adjacent pipe';}
 const od=Number(resolved.odMm),radius=trim/Math.tan(angle*Math.PI/360);
 if(od>0&&radius<=od/2)return 'Source elbow radius does not accommodate pipe OD';
 return null;
}

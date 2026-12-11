// Source-only typed points remain attached to inline geometry. Never treat
// an unfamiliar role as an engineering endpoint or a new topology constraint.
const canonical=r=>({RUN_IN:'EP1',RUN_OUT:'EP2',BP:'BRANCH_OUT'}[r]||r);
const primary={EP1:'ep1',EP2:'ep2',CP:'cp',BRANCH_OUT:'bp'};
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
export function captureInlineSourceAnchors(component,typed){
 const g=component.geometry||{},seen=new Set(),extras=[];
 for(const {anchor} of typed){
  const role=canonical(anchor.role),field=primary[role];
  if(field&&finite(g[field])&&!seen.has(role)){seen.add(role);continue;}
  if(!finite(anchor.point))continue;
  extras.push({role:anchor.role,point:{...anchor.point}});
 }
 // Empty array also marks explicitly typed geometry: no synthetic control
 // point is emitted merely because the renderer derived one from origin.
 return {...g,uxmlExtraAnchors:extras};
}
const delta=(a,b)=>({x:b.x-a.x,y:b.y-a.y,z:b.z-a.z});
const close=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<=1e-6;
const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
export function reconcileUnprojectedAnchors({old,live,original,matched,used,keep}){
 if(!old)return [];
 const remaining=(old.anchorIds||[]).filter(id=>!used.has(id)).map(id=>original.anchors[id]).filter(Boolean);
 if(!remaining.length)return [];
 const moves=matched.filter(x=>finite(x.before)&&finite(x.after)).map(x=>delta(x.before,x.after));
 const translation=moves.length>0&&moves.every(d=>close(d,moves[0]))&&old.type===live.type?moves[0]:null;
 const unresolved=[];
 for(const a of remaining){
  // Never restore a removed physical port as an extra, e.g. tee -> valve.
  if(primary[canonical(a.role)])continue;
  if(translation&&finite(a.point)){keep({...a,point:add(a.point,translation),connectedTo:[]});}
  else unresolved.push({id:a.id,role:a.role,point:a.point??null,reason:'Source-only anchor cannot be transformed from the current edited geometry'});
 }
 return unresolved;
}

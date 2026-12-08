// The render diff is the only changed-component read set. Never flatten a
// plant-scale model just to find the currently selected component.
export function reconcileEngineeringSelection(diff,current,{update,remove}){
 if(!current?.id)return false;
 const id=current.id;
 const next=(diff.updated||[]).find(c=>c.id===id)||(diff.added||[]).find(c=>c.id===id);
 if(next){if(next!==current)update(next);return true;}
 if((diff.removedIds||[]).includes(id)){remove();return true;}
 return false;
}

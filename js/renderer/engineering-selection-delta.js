// Only changed membership changes effective selection color.
export function changedSelection(previous,next){const changed=[];for(const id of previous)if(!next.has(id))changed.push(id);for(const id of next)if(!previous.has(id))changed.push(id);return changed;}

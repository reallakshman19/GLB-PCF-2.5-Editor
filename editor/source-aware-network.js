// Source provenance deliberately remains outside the hot geometry authority.
// Route operations needing source evidence must use the source-aware preparation
// worker and publish to the same ordered model store, never the stripped replica.
const provenanceCommands=new Set(['topoFixClose','topoFixDrop','topoFixDuplicate','deletePipeScope']);
export const needsSourceNetworkPreparation=command=>provenanceCommands.has(command?.type);
export function historyChangesSource(state,action){
 const stack=action==='undo'?state.history?.undoStack:state.history?.redoStack;
 return Object.hasOwn(stack?.at(-1)?.patch?.values||{},'uxmlSource');
}

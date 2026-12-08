// Repackage exactly two current source occurrences and their shared assets.
// Used when a contact worker released its retained registry.
export function selectSolidContactPair(snapshot,a,b){
 const entities=snapshot.entities.filter(e=>e.id===a||e.id===b);if(a===b||entities.length!==2||!entities.some(e=>e.id===a)||!entities.some(e=>e.id===b))throw Error('Physical source pair no longer uniquely available; original model unchanged');
 const ids=new Map(),geometries=[];
 const pair=entities.map(e=>({...e,parts:e.parts.map(p=>{let id=ids.get(p.geometry);if(id===undefined){const g=snapshot.geometries[p.geometry];if(!g)throw Error('Source mesh unavailable');id=geometries.length;ids.set(p.geometry,id);geometries.push(g);}return {...p,geometry:id};})}));
 return {entities:pair,geometries};
}

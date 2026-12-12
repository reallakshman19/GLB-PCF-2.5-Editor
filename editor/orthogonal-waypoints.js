// Explicit WCS route construction, not an obstacle or fitting-clearance solver.
// Every entered point and both original endpoints are preserved. Axis order is
// chosen by the operator; no implicit fabrication dimensions are introduced.
export function expandOrthogonalWaypoints(start,end,points,order){
 if(!['XYZ','XZY','YXZ','YZX','ZXY','ZYX'].includes(order))throw Error('Select an explicit WCS axis order');
 const targets=[start,...points,end];if(targets.some(p=>!['x','y','z'].every(k=>Number.isFinite(p?.[k]))))throw Error('Finite XYZ required');
 const chain=[{x:start.x,y:start.y,z:start.z}];
 for(const target of targets.slice(1)){let p={...chain.at(-1)};for(const k of order.toLowerCase()){if(p[k]===target[k])continue;p={...p,[k]:target[k]};chain.push(p);}}
 return chain.slice(1,-1);
}

import {authoredShellGroups} from './closed-shell-containment.js';
import {materialShells} from './material-shell-topology.js';
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
export function triangleBoundaryArea(rows){
 let sum=0,correction=0;
 for(const {points:[a,b,c]} of rows){const u=sub(b,a),v=sub(c,a),area=Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2,y=area-correction,next=sum+y;correction=(next-sum)-y;sum=next;}
 return sum;
}
// Nested material islands face an enclosed void. A through-hole belongs
// to the exterior connected shell, not a sealed cavity.
export function materialBoundaryAreas(boundaries){
 let exterior=0,enclosed=0;
 for(const b of boundaries){const area=triangleBoundaryArea(b.rows);if(b.enclosed)enclosed+=area;else exterior+=area;}
 return {totalBoundaryAreaM2:exterior+enclosed,exteriorAccessibleAreaM2:exterior,enclosedCavityAreaM2:enclosed,contactInterfaceAreaM2:null};
}
export function measuredBoundaryAreas(rows,ctx){
 if(!rows.length)return {...materialBoundaryAreas([]),boundaryWarnings:[]};
 const total=triangleBoundaryArea(rows);
 try{
  const groups=authoredShellGroups(rows,ctx.eps);if(!groups)throw Error('Output shell grouping unresolved');
  const material=materialShells(groups,ctx);
  return {...materialBoundaryAreas(material.boundaries),boundaryWarnings:[]};
 }catch(e){
  return {totalBoundaryAreaM2:total,exteriorAccessibleAreaM2:null,enclosedCavityAreaM2:null,contactInterfaceAreaM2:null,boundaryWarnings:['Exterior/cavity classification unresolved: '+e.message]};
 }
}
export const accessibleBoundaryArea=area=>({totalBoundaryAreaM2:area,exteriorAccessibleAreaM2:area,enclosedCavityAreaM2:0,contactInterfaceAreaM2:null});

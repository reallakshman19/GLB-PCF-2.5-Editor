// A radial surface joint is explicitly tied to an authored cylindrical shell.
// It defines neck placement and the actual cylindrical intersection; it does
// not claim a pressure-vessel weld, shell cutout mesh or stress qualification.
const xyz=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),scale=(a,k)=>({x:a.x*k,y:a.y*k,z:a.z*k});
const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,mag=a=>Math.hypot(a.x,a.y,a.z);
export function radialShellJoint(shell,face,nozzleOdMm){
 const g=shell?.geometry;
 if(shell?.type!=='EQUIPMENT-SHELL'||shell.fixed!==true||!xyz(g?.ep1)||!xyz(g?.ep2)||!xyz(face)||!(Number.isFinite(g.odMm)&&g.odMm>0)||!(Number.isFinite(nozzleOdMm)&&nozzleOdMm>0))throw Error('Select a fixed cylindrical shell and enter actual nozzle face and OD');
 const d=sub(g.ep2,g.ep1),L=mag(d);if(!(L>1e-6))throw Error('Shell axis is degenerate');
 const a=scale(d,1/L),station=dot(sub(face,g.ep1),a),axisPoint=add(g.ep1,scale(a,station)),v=sub(face,axisPoint),h=mag(v),R=g.odMm/2,r=nozzleOdMm/2;
 if(!(r<R&&station>r&&station<L-r&&h>R+1e-6))throw Error('Nozzle footprint must fit inside open shell ends and face must lie outside shell OD');
 const normal=scale(v,1/h),root=add(axisPoint,scale(normal,R)),saddleDepthMm=R-Math.sqrt(R*R-r*r);
 const wall=g.wallThicknessMm,inner=Number.isFinite(wall)&&wall>0&&wall<R?R-wall:null;
 return {root,normal,stationMm:station,shellId:shell.id,shellOdMm:g.odMm,neckProjectionMm:h-R,saddleDepthMm,shellWallThicknessMm:inner==null?null:wall,geometryStatus:'RADIAL_SURFACE_REGISTERED',warnings:['Shell penetration and weld are not represented by the current separate shell/neck meshes.',...(inner==null?['Shell wall unresolved; inner intersection unavailable']:[])]};
}

// Shell-local radial coordinates; explicit engineering dimensions only.
// Zero azimuth is the projected least-parallel positive world basis axis
// (X/Y/Z tie order), positive rotation follows right hand about start->end.
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const scale=(a,k)=>({x:a.x*k,y:a.y*k,z:a.z*k});
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const norm=a=>Math.hypot(a.x,a.y,a.z);
const finite=a=>a&&[a.x,a.y,a.z].every(Number.isFinite)&&a.elevationBasis!=='UNRESOLVED';
export function shellNozzleFrame(shell){
 const g=shell?.geometry;
 if(shell?.type!=='EQUIPMENT-SHELL'||!shell.fixed||!finite(g?.ep1)||!finite(g?.ep2)||!(Number.isFinite(g.odMm)&&g.odMm>0))throw Error('Select a cylindrical shell with explicit axis and OD');
 const d=sub(g.ep2,g.ep1),lengthMm=norm(d);if(!(lengthMm>1e-6))throw Error('Shell axis is degenerate');
 const axis=scale(d,1/lengthMm),seed=[{x:1,y:0,z:0,name:'X'},{x:0,y:1,z:0,name:'Y'},{x:0,y:0,z:1,name:'Z'}].sort((a,b)=>Math.abs(dot(a,axis))-Math.abs(dot(b,axis)))[0],q=sub(seed,scale(axis,dot(seed,axis))),zero=scale(q,1/norm(q));
 return {origin:g.ep1,axis,zero,quarter:cross(axis,zero),lengthMm,radiusMm:g.odMm/2,reference:seed.name};
}
export function radialFaceFromShell(shell,{stationMm,azimuthDeg,projectionMm}){
 const f=shellNozzleFrame(shell);
 if(![stationMm,azimuthDeg,projectionMm].every(Number.isFinite)||!(stationMm>0&&stationMm<f.lengthMm&&projectionMm>0))throw Error('Enter station inside shell length, finite azimuth and positive radial projection');
 const a=(azimuthDeg%360)*Math.PI/180,normal=add(scale(f.zero,Math.cos(a)),scale(f.quarter,Math.sin(a)));
 return add(add(f.origin,scale(f.axis,stationMm)),scale(normal,f.radiusMm+projectionMm));
}

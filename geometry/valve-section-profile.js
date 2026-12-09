// User/manufacturer-authored axial section tables in mm. No inferred trim,
// eccentric body dimensions or rotational clock. Sections interpolate linearly.
function parseRows(raw,faceMm,columns,{partial=false}={}){
 if(typeof raw!=='string'||!Number.isFinite(faceMm)||faceMm<=0)return null;
 const rows=raw.trim().split(/[;\n]+/).filter(s=>s.trim()).map(s=>s.trim().split(/[,\s]+/).map(Number));
 if(rows.length<2||rows.some(r=>r.length!==columns||!r.every(Number.isFinite)||r[0]<0||r[0]>faceMm))return null;
 if(!partial&&(Math.abs(rows[0][0])>1e-6||Math.abs(rows.at(-1)[0]-faceMm)>1e-6))return null;
 if(rows.some((r,i)=>i&&r[0]<=rows[i-1][0]))return null;
 return rows;
}
export function parseValveSections(raw,faceMm,{partial=false}={}){
 const rows=parseRows(raw,faceMm,3,{partial});if(!rows||rows.some(r=>!(r[1]>r[2]&&r[2]>0)))return null;
 return rows.map(([station,od,id])=>({station,od,id}));
}
export function parseEllipticalValveSections(raw,faceMm){
 const rows=parseRows(raw,faceMm,5);if(!rows||rows.some(r=>!(r[1]>r[3]&&r[2]>r[4]&&r[3]>0&&r[4]>0)))return null;
 return rows.map(([station,od,odV,id,idV])=>({station,od,odV,id,idV}));
}
function valueAt(rows,z,key){let i=1;while(i<rows.length-1&&rows[i].station<z)i++;const a=rows[i-1],b=rows[i],t=(z-a.station)/(b.station-a.station);return a[key]+(b[key]-a[key])*t;}
// The circular sleeve is a distinct material shell. At every piecewise-linear
// knot its outside radius must be strictly inside both body bore semiaxes.
// Equality or overlap is not silently merged into an invented internal joint.
export function valveTrimFits(body,trim){
 const start=trim[0].station,end=trim.at(-1).station;
 if(start<body[0].station||end>body.at(-1).station)return false;
 const sections=body.map(r=>({...r,idV:r.idV??r.id})),knots=new Set([...trim.map(r=>r.station),...body.filter(r=>r.station>start&&r.station<end).map(r=>r.station)]);
 return [...knots].every(z=>valueAt(trim,z,'od')<Math.min(valueAt(sections,z,'id'),valueAt(sections,z,'idV'))-1e-6);
}

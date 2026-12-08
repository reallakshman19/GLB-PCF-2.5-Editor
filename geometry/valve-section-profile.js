// Manufacturer/user-authored axial station table, not inferred from subtype.
export function parseValveSections(raw,faceMm){
 if(typeof raw!=='string'||!Number.isFinite(faceMm)||faceMm<=0)return null;
 const rows=raw.trim().split(/[;\n]+/).filter(s=>s.trim()).map(s=>s.trim().split(/[,\s]+/).map(Number));
 if(rows.length<2||rows.some(r=>r.length!==3||!r.every(Number.isFinite)||r[0]<0||r[1]<=r[2]||r[2]<=0))return null;
 if(Math.abs(rows[0][0])>1e-6||Math.abs(rows.at(-1)[0]-faceMm)>1e-6||rows.some((r,i)=>i&&r[0]<=rows[i-1][0]))return null;
 return rows.map(([station,od,id])=>({station,od,id}));
}

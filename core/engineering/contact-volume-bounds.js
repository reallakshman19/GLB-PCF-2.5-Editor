// This bound applies only to represented world-space tessellation, not CAD
// design tolerances. A shared bounding plane has exactly zero common 3D
// interior. Never round a small positive width to zero using weld tolerance.
export function materialEnvelopeIntersection(a,b){
 if(!a?.every(Number.isFinite)||!b?.every(Number.isFinite)||a.length!==6||b.length!==6||[0,1,2].some(k=>a[k]>a[k+3]||b[k]>b[k+3]))return null;
 const widths=[0,1,2].map(k=>Math.min(a[k+3],b[k+3])-Math.max(a[k],b[k]));
 if(widths.some(w=>w<=0))return {zero:true,upperM3:0};
 // Outward rounding of positive width/product; overflow is unknown.
 const upperM3=widths.reduce((v,w)=>v*w*(1+8*Number.EPSILON),1);
 return Number.isFinite(upperM3)&&upperM3>0?{zero:false,upperM3}:null;
}

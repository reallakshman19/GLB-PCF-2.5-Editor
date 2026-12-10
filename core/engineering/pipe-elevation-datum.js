// Bare-pipe cross-section extremes at the endpoint, not insulation or the
// vertical silhouette of the entire route. The axis may be sloping.
const known=p=>p&&p.elevationBasis!=='UNRESOLVED'&&[p.x,p.y,p.z].every(Number.isFinite);
export function pipeEndpointDatums(a,b,od){
 if(!known(a))return {CL:null,BOP:null,TOP:null};
 const result={CL:a.z,BOP:null,TOP:null};
 if(!known(b)||!Number.isFinite(od)||od<=0)return result;
 const h=Math.hypot(a.x-b.x,a.y-b.y),len=Math.hypot(h,a.z-b.z);
 if(h<=1e-7||len<=1e-7)return result;
 const dz=od/2*h/len;
 return {...result,BOP:a.z-dz,TOP:a.z+dz};
}
export function solveEndpointCentreline(a,b,od,basis,value){
 if(!Number.isFinite(value))throw Error('Enter a finite endpoint elevation');
 if(basis==='CL')return value;
 if(!['BOP','TOP'].includes(basis))throw Error('Select CL, BOP or TOP');
 if(!a||!known(b)||!Number.isFinite(od)||od<=0)throw Error('BOP/TOP requires actual pipe OD and a resolved opposite endpoint; CL remains available');
 const h=Math.hypot(a.x-b.x,a.y-b.y),r=od/2;
 // h>r ensures a strictly increasing equation; short steep spans may have
 // multiple solutions and must not silently select one.
 if(!(h>r))throw Error('BOP/TOP is ambiguous for this short or vertical span; specify CL');
 const sign=basis==='TOP'?1:-1;
 let low=value-r,high=value+r;
 for(let i=0;i<60;i++){const mid=(low+high)/2,f=mid+sign*r*h/Math.hypot(h,mid-b.z)-value;if(f>0)high=mid;else low=mid;}
 return (low+high)/2;
}

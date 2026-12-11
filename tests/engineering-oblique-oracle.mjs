// Independent cutter-disk integration: solve a quadratic for the near intersection
// with each host radius along the actual unit nozzle direction. No production
// opening contour or shell tessellation equations are reused.
export function independentBoreVolume(R,I,b,p,q){
 const norm=Math.hypot(1,p,q),d=[1/norm,p/norm,q/norm],t=Math.hypot(1,p),u=[-p/t,1/t,0],v=[-q/(norm*t),-p*q/(norm*t),t/norm],A=d[0]**2+d[1]**2;
 let sum=0;const nr=96,na=192;
 for(let i=0;i<nr;i++)for(let k=0;k<na;k++){
  const rho=b*Math.sqrt((i+.5)/nr),phi=2*Math.PI*(k+.5)/na,x=R+rho*(u[0]*Math.cos(phi)+v[0]*Math.sin(phi)),y=rho*(u[1]*Math.cos(phi)+v[1]*Math.sin(phi)),B=x*d[0]+y*d[1],C=x*x+y*y;
  const hit=r=>(-B+Math.sqrt(B*B-A*(C-r*r)))/A;
  sum+=hit(R)-hit(I);
 }
 return sum*Math.PI*b*b/(nr*na);
}
export function meshWitness(mesh){
 const {positions:p,indices:i}=mesh,edges=new Map();let volume=0,minimumArea=Infinity;
 for(let k=0;k<i.length;k+=3){
  const ids=[i[k],i[k+1],i[k+2]],a=ids.map(j=>Array.from(p.slice(j*3,j*3+3))),[x,y,z]=a;
  const u=y.map((v,j)=>v-x[j]),v=z.map((v,j)=>v-x[j]);minimumArea=Math.min(minimumArea,Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2);
  volume+=(x[0]*(y[1]*z[2]-y[2]*z[1])+x[1]*(y[2]*z[0]-y[0]*z[2])+x[2]*(y[0]*z[1]-y[1]*z[0]))/6;
  for(let j=0;j<3;j++){const a=ids[j],b=ids[(j+1)%3],id=a<b?a+','+b:b+','+a,e=edges.get(id)||[0,0];e[0]++;e[1]+=a<b?1:-1;edges.set(id,e);}
 }
 return {volume:Math.abs(volume),minimumArea,manifold:[...edges.values()].every(e=>e[0]===2&&e[1]===0),euler:p.length/3-edges.size+i.length/3};
}

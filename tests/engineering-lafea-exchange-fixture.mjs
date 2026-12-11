import {createAuthoredEquipmentShell,createAuthoredNozzle} from '../core/engineering/authored-nozzle.js';
const pt=(x=0,y=0,z=0)=>({x,y,z}),add=(a,b)=>pt(a.x+b.x,a.y+b.y,a.z+b.z);
const axisMaps=[p=>p,p=>pt(p.z,p.x,p.y),p=>pt(p.y,p.z,p.x)];
export function lafeaExchangeFixture(i){
 const move=p=>add(axisMaps[i](p),pt(100,200,300));
 const shell=createAuthoredEquipmentShell({id:'S',equipment:'E',start:move(pt()),end:move(pt(0,0,3000)),odMm:1000,wallThicknessMm:20}),nozzles=[];
 for(const [k,[az,s,ax,tan]] of [[0,600,0,0],[90,1200,0,0],[180,1800,40,0],[270,2400,30,25]].entries()){
  const phi=az*Math.PI/180,n=pt(Math.cos(phi),Math.sin(phi),0),root=pt(500*n.x,500*n.y,s),face=pt(700*n.x-tan*n.y,700*n.y+tan*n.x,s+ax);
  nozzles.push(createAuthoredNozzle({id:'N'+k,equipment:'E',tag:'N'+k,root:move(root),face:move(face),odMm:100,wallThicknessMm:5,shell,attachmentMode:'inclined'}));
 }
 const p=nozzles[0].geometry.ep2,axis=axisMaps[i](pt(1)),end=add(p,pt(350*axis.x,350*axis.y,350*axis.z));
 return {shell,nozzles,points:[p,end],spec:{size:'100',odMm:100,wallThicknessMm:5}};
}

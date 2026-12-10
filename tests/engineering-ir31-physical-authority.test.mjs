import test from 'node:test';
import assert from 'node:assert/strict';
import {projectEquipmentJoints,vectorSub,vectorScale,vectorAdd,vectorDot,vectorCross,vectorNorm} from '../core/engineering/equipment-joint-projection.js';
import {radialEquipmentWallBuffers} from '../geometry/radial-equipment-wall.js';
import {physicalTerminalPreview} from '../js/ui/designer-terminal-preview.js';
import {createMasterDbResolver} from '../data/masterdb-resolver.js';
function closed(mesh){
 const edges=new Map();
 for(let i=0;i<mesh.indices.length;i+=3){let t=[mesh.indices[i],mesh.indices[i+1],mesh.indices[i+2]];for(let j=0;j<3;j++){let a=t[j],b=t[(j+1)%3],k=Math.min(a,b)+":"+Math.max(a,b),v=edges.get(k)||[0,0];v[0]++;v[1]+=a<b?1:-1;edges.set(k,v);}}
 return [...edges.values()].every(([n,s])=>n===2&&s===0);
}
function volume(mesh){let v=0,p=mesh.positions,idx=mesh.indices;for(let i=0;i<idx.length;i+=3){const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;v+=(p[a]*(p[b+1]*p[c+2]-p[b+2]*p[c+1])+p[a+1]*(p[b+2]*p[c]-p[b]*p[c+2])+p[a+2]*(p[b]*p[c+1]-p[b+1]*p[c]))/6;}return v;}
function rayHits(mesh,origin,direction){
 const p=mesh.positions,idx=mesh.indices,hit=[];
 for(let i=0;i<idx.length;i+=3){const point=k=>({x:p[k*3],y:p[k*3+1],z:p[k*3+2]}),a=point(idx[i]),b=point(idx[i+1]),c=point(idx[i+2]),e1=vectorSub(b,a),e2=vectorSub(c,a),h=vectorCross(direction,e2),det=vectorDot(e1,h);if(Math.abs(det)<1e-12)continue;const inv=1/det,s=vectorSub(origin,a),u=inv*vectorDot(s,h);if(u<-1e-8||u>1+1e-8)continue;const q=vectorCross(s,e1),v=inv*vectorDot(direction,q);if(v<-1e-8||u+v>1+1e-8)continue;const t=inv*vectorDot(e2,q);if(t>0)hit.push(t);}
 return hit;
}
const shell={"id":"S","type":"EQUIPMENT-SHELL","fixed":true,"geometry":{"ep1":{"x":0,"y":0,"z":0},"ep2":{"x":0,"y":0,"z":3000},"odMm":1000,"wallThicknessMm":20}},nozzle={"id":"N","type":"NOZZLE","fixed":true,"geometry":{"ep1":{"x":500,"y":0,"z":1500},"ep2":{"x":650,"y":0,"z":1500},"odMm":100,"wallThicknessMm":5},"metadata":{"shellJoint":{"shellId":"S"}}};
const project=()=>projectEquipmentJoints([shell,nozzle]);
test('IR31 physical shell through bore and distinct closed saddle neck',()=>{const [s,n]=project(),sm=radialEquipmentWallBuffers(s,48),nm=radialEquipmentWallBuffers(n,48);assert.ok(sm&&nm&&closed(sm)&&closed(nm)&&volume(sm)>0&&volume(nm)>0);assert.equal(rayHits(sm,{x:0,y:1.5,z:.7},{x:0,y:0,z:-1}).filter(t=>t<.3).length,0);assert.ok(rayHits(sm,{x:0,y:1.65,z:.7},{x:0,y:0,z:-1}).filter(t=>t<.3).length>=2);});
test('IR31 stale joint and unknown wall retain authored geometry',()=>{assert.equal(projectEquipmentJoints([{...shell,geometry:{...shell.geometry,odMm:1020}},nozzle])[0].geometry.equipmentJoint,undefined);assert.equal(projectEquipmentJoints([shell,{...nozzle,geometry:{...nozzle.geometry,wallThicknessMm:null}}])[0].geometry.equipmentJoint,undefined);assert.equal(shell.geometry.equipmentJoint,undefined);});
test('IR31 rotated joint and multiple nozzle warning',()=>{const turn=p=>({x:p.z+100,y:p.y+200,z:-p.x+300}),rot=c=>({...c,geometry:{...c.geometry,ep1:turn(c.geometry.ep1),ep2:turn(c.geometry.ep2)}});const a=project(),b=projectEquipmentJoints([rot(shell),rot(nozzle)]);for(let i=0;i<2;i++){const x=radialEquipmentWallBuffers(a[i],48),y=radialEquipmentWallBuffers(b[i],48);assert.ok(closed(y));assert.ok(Math.abs(volume(x)-volume(y))<1e-7);}assert.equal(projectEquipmentJoints([shell,nozzle,{...nozzle,id:'N2'}])[0].geometry.equipmentJoint,undefined);});
test('IR31 catalogue exact grade rejects wrong and unresolved grade',()=>{const rows=[{id:'known',component:'PIPE',size:'100',materialGrade:'A106 B'},{id:'unknown',component:'PIPE',size:'100',materialGrade:null}];let latest;const store={getRows:()=>rows,setLastResolution:r=>latest=r},resolver=createMasterDbResolver(store);assert.equal(resolver.resolveComponent({component:'PIPE',size:'100',materialGrade:'A106 B'}).resolved.id,'known');assert.equal(resolver.resolveComponent({component:'PIPE',size:'100',materialGrade:'A333 6'}).ok,false);assert.equal(resolver.resolveComponent({component:'PIPE',size:'100',materialGrade:'A106 B',recordId:'unknown'}).ok,false);});
test('IR31 preview includes affected existing tee branch and remote spans',()=>{const a={id:'a',x:0,y:0,z:0},b={id:'b',x:100,y:0,z:0},c={id:'c',x:50,y:100,z:0},d={id:'d',x:0,y:0,z:0},e={id:'e',x:0,y:100,z:0},tee={id:'T',type:'TEE',ports:{runIn:'a',runOut:'b',branch:'c'}},r={id:'r',nodes:[a,b,c],segments:[],engineering:[tee]},q={id:'q',nodes:[d,e],segments:[{id:'s',from:'d',to:'e'}],engineering:[]};const rows=physicalTerminalPreview({routes:[r,q]},{routes:[{...r,nodes:[a,b,{...c,z:50}]},{...q,nodes:[d,{...e,z:50}]}]},'r');assert.equal(rows.filter(x=>x.componentId==='T').length,2);assert.ok(rows.some(x=>x.routeId==='q'&&x.componentId==='s'&&x.points[1].z===50));});

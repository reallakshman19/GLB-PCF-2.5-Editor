import {inheritElevation} from './route-elevation.js';
import {trimSegmentEndpoint} from '../core/engineering/pipe-attachments.js';
import {physicalGeometryFields} from '../core/engineering/physical-dimensions.js';
import {teePlacementWarning,isObliqueBranch} from '../core/engineering/tee-placement.js';
import {createRouteNode} from './route-contract.js';
import {uid} from './route-engine-utils.js';
const EPS=1e-6,sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),mag=p=>Math.hypot(p.x,p.y,p.z),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,add=(a,b,k)=>({x:a.x+b.x*k,y:a.y+b.y*k,z:a.z+b.z*k}),unit=v=>mag(v)>EPS?add({x:0,y:0,z:0},v,1/mag(v)):null;
export function appendTee(route,next,p,{a,b,prior,props,index,get,incident}){
 const tee=p.tee,id=tee.id||uid('tee'),old=prior&&get('nodes',prior.from),left=old&&sub(a,old),right=sub(b,a),u=left&&unit(left),v=unit(right),branch=tee.branchDelta&&unit(tee.branchDelta),runLength=Number(tee.length),branchLength=tee.branchDelta?mag(tee.branchDelta):NaN;
 const spec={...route.spec,...prior?.properties},other={...route.spec,...props},dims=physicalGeometryFields(spec),od=physicalGeometryFields(other);
 const payload={...spec,...dims,...tee,id,component:'TEE',routeId:route.id,length:tee.length??null,branchLength:Number.isFinite(branchLength)?branchLength:null,branchSize:tee.branchSize??null,branchOdMm:tee.branchOdMm??null,branchWallThicknessMm:tee.branchWallThicknessMm??null};
 const record={id,type:'TEE',anchor:null,lastPoint:{x:a.x,y:a.y,z:a.z},payload};
 next.engineering=(route.engineering||[]).slice();
 let reason;
 if(!u||incident.length!==1||(index.byNode.get(a.id)||[]).length||(p.protectedPorts||[]).includes(a.id))reason='Tee center has additional or unresolved constraints';
 else if(dot(u,v)<1-1e-8||!branch||mag(sub(branch,add({x:0,y:0,z:0},u,dot(branch,u))))<=1e-8)reason='Tee requires straight run and explicit nonparallel branch';
 else if(!(runLength>EPS&&runLength/2<mag(left)-EPS&&runLength/2<mag(right)-EPS&&branchLength>EPS))reason='Tee face lengths unresolved or exceed available pipe';
 else if(dims.odMm!==od.odMm||dims.wallThicknessMm!==od.wallThicknessMm)reason='Run pipe dimensions differ';
 else if(dims.odMm>0&&(!(payload.branchOdMm>0)||payload.branchOdMm>dims.odMm||branchLength<=dims.odMm/2||runLength<payload.branchOdMm))reason='Tee branch dimensions unresolved or incompatible with run';
 else if(isObliqueBranch(u,branch))reason=teePlacementWarning(a,u,branch,runLength,branchLength,payload);
 if(reason){record.warning=reason+'; original centerline retained';next.engineering.push(record);return {route:next,warnings:[record.warning]};}
 const a1=add(a,u,-runLength/2),a2=add(a,u,runLength/2),a3=add(a,branch,branchLength),n1=createRouteNode(uid('node'),a1.x,a1.y,a1.z),n2=createRouteNode(uid('node'),a2.x,a2.y,a2.z),n3=inheritElevation(createRouteNode(uid('node'),a3.x,a3.y,a3.z),old,a,b);
 trimSegmentEndpoint(next,index.segments.get(prior.id),n1,'to');trimSegmentEndpoint(next,next.segments.length-1,n2,'from');
 next.nodes.push(n3);record.ports={runIn:n1.id,runOut:n2.id,branch:n3.id};record.branchDirection=branch;
 next.nodes=next.nodes.filter(n=>n.id!==b.id).concat(b);next.engineering.push(record);return {route:next,warnings:[]};
}

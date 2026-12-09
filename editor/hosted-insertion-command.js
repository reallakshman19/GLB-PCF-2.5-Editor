import {CommandTypes} from './command-types.js';
const hostTypes=new Set(['VALVE','FLANGE','TEE','REDUCER','SUPPORT']);
export function normalizeHostedInsertion(command){
 const p=command.payload||{},component=String(p.component||p.type||'').toUpperCase();
 if(command.type!==CommandTypes.INSERT_COMPONENT||!p.segmentId||!hostTypes.has(component))return command;
 // Explicit host ownership is a physical transaction, never an overlay.
 // Use the command identity when the caller did not supply an occurrence ID.
 return {...command,type:CommandTypes.INSERT_PIPE_ATTACHMENT,payload:{...p,component,id:p.id||command.id,length:p.length==null||p.length===''?p.faceToFaceMm:p.length}};
}
export function isUnhostedPhysicalComponent(payload){
 return hostTypes.has(String(payload.component||payload.type||'').toUpperCase());
}

import {MoveEntitiesCommand,CopyEntitiesCommand,DeleteEntitiesCommand} from '../../../core/commands/cad/index.js';
import {Rotate3DEntitiesCommand} from '../../../core/commands/cad/rotate-3d-command.js';
import {axisDirection,topologyEditKeyboardNudge} from './aa3-interaction-keys.js';

export function readNumber(value,label){
  if(String(value??'').trim()===''||!Number.isFinite(Number(value)))throw Error('Enter finite '+label);
  return Number(value);
}
export function constrainedDelta(values,lock,grid){
  if(!['XYZ','X','Y','Z','XY','XZ','YZ'].includes(lock))throw Error('Choose a valid constraint');
  const d=Object.fromEntries(['x','y','z'].map(k=>[k,lock.includes(k.toUpperCase())?readNumber(values[k],k.toUpperCase()):0]));
  if(grid!==null){
    const n=readNumber(grid,'grid spacing');if(n<=0)throw Error('Grid spacing must be positive');
    for(const k of Object.keys(d))d[k]=Math.round(d[k]/n)*n;
  }
  return d;
}
export function nudgeDelta(key,increment){
  const n=topologyEditKeyboardNudge(key);if(!n)return null;
  const v=readNumber(increment,'nudge increment');if(v<=0)throw Error('Nudge increment must be positive');
  return Object.fromEntries(Object.entries(axisDirection(n.axis)).map(([k,x])=>[k,x*v*n.directionSign]));
}
export function makeNativeCommand(ids,intent){
  if(!ids.length)throw Error('Select geometry in the canvas');
  if(intent.kind==='delete')return new DeleteEntitiesCommand(ids);
  if(intent.kind==='rotate')return new Rotate3DEntitiesCommand(ids,intent.pivot,intent.axis,intent.angle);
  const {x,y,z}=intent.delta;
  if(![x,y,z].every(Number.isFinite))throw Error('Finite displacement required');
  if(intent.kind==='copy')return new CopyEntitiesCommand(ids,x,y,z);
  if(intent.kind==='move')return new MoveEntitiesCommand(ids,x,y,z);
  throw Error('Unknown 3D edit operation');
}
export function captureBasis(session){
  return {document:session.document,revision:session.document?.revision,ids:[...(session.selectionManager?.getIds()||[])].sort()};
}
export function basisCurrent(session,basis){
  const current=captureBasis(session);
  return current.document===basis.document&&current.revision===basis.revision&&JSON.stringify(current.ids)===JSON.stringify(basis.ids);
}

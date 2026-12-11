import {aroundPoint} from './affine3d.js';

/** Rigid Rodrigues rotation in WCS, around an explicit pivot. */
export function axisRotationAffine(pivot,axis,degrees){
  if(![pivot?.x,pivot?.y,pivot?.z,axis?.x,axis?.y,axis?.z,degrees].every(Number.isFinite))throw Error('Finite pivot, axis and angle required');
  const length=Math.hypot(axis.x,axis.y,axis.z);
  if(!(length>0))throw Error('Rotation axis must be nonzero');
  const x=axis.x/length,y=axis.y/length,z=axis.z/length;
  const a=degrees*Math.PI/180,c=Math.cos(a),s=Math.sin(a),t=1-c;
  return aroundPoint([
    t*x*x+c,t*x*y-s*z,t*x*z+s*y,0,
    t*x*y+s*z,t*y*y+c,t*y*z-s*x,0,
    t*x*z-s*y,t*y*z+s*x,t*z*z+c,0,
  ],pivot);
}

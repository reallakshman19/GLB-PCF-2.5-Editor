import {wallGeometry} from './annular-fitting-geometry.js';
import {axialValveBuffers} from './annular-wall-kernel.js';
import {hubFlangeBuffers} from './hub-flange-buffers.js';
export function axialValveBody(a,b,p,n){
 const g=wallGeometry(axialValveBuffers(a,b,p,n));
 if(g)g.userData.geometryBasis='explicit axisymmetric through-bore valve body profile; internal trim and actuator not modeled';return g;
}
export function hubFlange(a,b,p,n){return wallGeometry(hubFlangeBuffers(a,b,p,n));}

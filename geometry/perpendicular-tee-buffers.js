import {junctionFrame,junctionWallBuffers} from './physical-junction-surfaces.js';
export function perpendicularTeeBuffers(a,b,branch,R,I,r,j,n){return junctionWallBuffers(junctionFrame(a,b,branch),R,I,r,j,n);}

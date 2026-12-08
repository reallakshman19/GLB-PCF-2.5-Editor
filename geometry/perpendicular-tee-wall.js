import {perpendicularTeeBuffers} from './perpendicular-tee-buffers.js';
import {wallGeometry} from './annular-fitting-geometry.js';
// The live renderer and the worker share the identical numerical wall kernel.
export function perpendicularTeeWall(...args){return wallGeometry(perpendicularTeeBuffers(...args));}

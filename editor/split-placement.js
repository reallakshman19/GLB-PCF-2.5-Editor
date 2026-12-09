import {projectPointOnSegment3D} from '../core/engineering/segment-spatial-index.js';
// A split is a station operation, not a geometry change. An explicit span
// replacement is the separate command for changing the pipe centreline.
export function splitPlacement(point,a,b){
 const request=point==null?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2}:Array.isArray(point)?{x:point[0],y:point[1],z:point[2]}:point;
 const hit=projectPointOnSegment3D(request,a,b);
 if(!hit)throw Error('Split requires finite XYZ on a nonzero pipe span');
 // Reuse existing endpoints at the established route precision.
 const endpoint=hit.station<=1e-6?a:hit.length-hit.station<=1e-6?b:null;
 return {...hit,endpoint,point:endpoint?{x:endpoint.x,y:endpoint.y,z:endpoint.z}:hit.point};
}

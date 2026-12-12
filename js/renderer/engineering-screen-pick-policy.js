// CSS-pixel tolerance, independent of device pixel ratio and physical model units.
export function worldPerCssPixel(camera,height,depth){
 if(!Number.isFinite(height)||height<=0)return null;
 const zoom=camera.zoom;
 if(!Number.isFinite(zoom)||zoom<=0)return null;
 if(camera.isOrthographicCamera)return Math.abs(camera.top-camera.bottom)/(height*zoom);
 if(camera.isPerspectiveCamera&&Number.isFinite(depth)&&depth>0)return 2*depth*Math.tan(camera.fov*Math.PI/360)/(height*zoom);
 return null;
}
export function rankScreenOwners(rows,pixels){
 // Surfaces hit by the exact ray take precedence over nearby line/point symbols.
 // All qualifying owners remain available for explicit overlap selection.
 return rows.filter(r=>Number.isFinite(r.depth)&&Number.isFinite(r.errorPx)&&r.errorPx>=0&&(r.surface||r.errorPx<=pixels))
 .sort((a,b)=>Number(b.surface)-Number(a.surface)||(a.surface&&b.surface?a.depth-b.depth:a.errorPx-b.errorPx||a.depth-b.depth));
}
// Three.js Points intersections may return the closest point ON the ray,
// so reconstructing miss distance from hit.point alone loses the true offset.
export function intersectionMissDistance(hit,ray){
 if(Number.isFinite(hit.distanceToRay)&&hit.distanceToRay>=0)return hit.distanceToRay;
 return hit.point?Math.sqrt(ray.distanceSqToPoint(hit.point)):Infinity;
}
export function isExactSurfaceHit(object){
 return Boolean(object?.isMesh&&!object.isLine&&!object.isLine2&&!object.isLineSegments2&&!object.isPoints);
}

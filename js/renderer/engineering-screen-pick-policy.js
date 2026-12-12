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

// Explicit optional interactive resolution. CSS viewport and WCS are unchanged.
export function navigationPixelRatio(mode,native,moving){
 if(mode==='adaptive75')return moving?Math.min(native,.75):native;
 if(mode==='adaptive50')return moving?Math.min(native,.5):native;
 return mode?Number(mode):native;
}
export function bindNavigationResolution(getRenderer,getMode){
 let current=null,moving=false;
 const update=()=>{const r=getRenderer();if(!r)return;const ratio=navigationPixelRatio(getMode(),globalThis.devicePixelRatio||1,moving);if(!Number.isFinite(ratio)||ratio<=0)return;if(r._renderer.getPixelRatio()!==ratio){const w=r._lastViewportW,h=r._lastViewportH;if(r._independentViewport&&w>0&&h>0&&r._renderer.setDrawingBufferSize){r._renderer.setDrawingBufferSize(w,h,ratio);}else r._renderer.setPixelRatio(ratio);if(r._independentViewport){r._renderer.domElement.style.width='100%';r._renderer.domElement.style.height='100%';}r.invalidatePresentation();}};
 const start=()=>{moving=true;update();},end=()=>{moving=false;update();};
 const detach=()=>{current?._controls.removeEventListener('start',start);current?._controls.removeEventListener('end',end);current=null;};
 return {apply(){const r=getRenderer();if(r!==current){detach();moving=false;current=r;current?._controls.addEventListener('start',start);current?._controls.addEventListener('end',end);}update();},reset:end,destroy:detach};
}

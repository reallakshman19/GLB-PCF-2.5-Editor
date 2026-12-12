import {toThree,SCALE} from '../../geometry/pipe-geometry.js';
const finite=p=>p&&['x','y','z'].every(k=>Number.isFinite(p[k]));
export function branchOf(c){return c?.attributes?.['PIPELINE-REFERENCE']||c?.layer||'Native geometry';}
export function componentBounds(renderer,components,isCad){
 const T=renderer.getThree(),box=new T.Box3(),ids=new Set(components.map(c=>c.id));
 if(isCad){
  if(renderer._cadLinePages){for(const id of ids)for(const e of renderer._cadLinePages.bySource.get(id)||[]){const p=e.prim;for(const q of p.points?.length>=2?p.points:[p.start,p.end])if(q)box.expandByPoint(new T.Vector3(q.x,q.y,q.z??0));}}
  renderer._meshGroup.updateMatrixWorld(true);
  for(const root of renderer._meshGroup.children)if(root!==renderer._cadLinePages?.root)root.traverse(o=>{if(o.visible&&ids.has(o.userData?.sourceEntityId))box.expandByObject(o);});
 }else{
  for(const c of components){
   const g=c.geometry||{},rootSet=renderer._componentRoots?.roots.get(c.id);
   if(rootSet)for(const root of rootSet)if(root.parent)box.expandByObject(root);
   const points=[g.ep1,g.ep2,g.cp,g.bp,g.origin,...(g.points||[])].filter(finite),b=new T.Box3();
   for(const p of points)b.expandByPoint(toThree(p));
   const diameter=[g.odMm,g.branchOdMm,g.reducerSmallOdMm,g.outletOdMm].filter(x=>Number.isFinite(x)&&x>0);
   if(!b.isEmpty()){if(diameter.length)b.expandByScalar(Math.max(...diameter)*SCALE/2);box.union(b);}
  }
 }
 return box.isEmpty()?null:box;
}
export function fitComponentSet(renderer,components,isCad){
 const b=componentBounds(renderer,components,isCad);if(!b)return false;
 // Fit a spatial bounding sphere: no clipping of deep models when orbiting.
 const T=renderer.getThree(),s=b.getBoundingSphere(new T.Sphere());
 renderer._fitCameraToSphere(s,renderer._activeViewPreset||'iso-ne');return true;
}
export function shortenBranch(key){const bits=String(key).split('/').filter(Boolean);if(bits.length<2)return String(key);const parent=bits.at(-2),match=parent.match(/S\d+/);return (match?.[0]||parent)+' / '+bits.at(-1);}

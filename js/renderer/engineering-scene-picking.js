import * as THREE from 'three';
import {setPreciseCadRay} from './cad-camera-fit.js';
import {hasIdentityWorld} from './engineering-page-ray-index.js';
import {FITTING_DETAIL_LAYER} from './engineering-fitting-overview.js';
import {worldPerCssPixel,rankScreenOwners,intersectionMissDistance,isExactSurfaceHit,pickBroadPhaseDepth,withinPickClip} from './engineering-screen-pick-policy.js';
import {rankEngineeringLineHit} from './engineering-line-pick.js';

export function pickSceneComponent(renderer,ndcX,ndcY,options={}) {
    const raycaster = new THREE.Raycaster();raycaster.layers.enable(FITTING_DETAIL_LAYER);
    const zoom = Math.max(renderer._camera?.zoom || 1, 1e-6);
    const pixelSize = renderer._camera?.isOrthographicCamera
      ? ((renderer._camera.top - renderer._camera.bottom) / (Math.max(renderer._container?.clientHeight || 600, 1) * zoom))
      : 1;
    const screenMode=!renderer._isCadMode&&Number.isFinite(options.pixelTolerance)&&options.pixelTolerance>0;
    const rect=renderer._renderer.domElement.getBoundingClientRect(),camera=renderer._camera;
    const targetDepth=renderer._controls?.target?.distanceTo(camera.position),screenScale=worldPerCssPixel(camera,rect.height,pickBroadPhaseDepth(camera,targetDepth));
    const threshold=screenMode&&screenScale!==null?screenScale*options.pixelTolerance:Math.max(0.05,Math.abs(pixelSize)*8);
    raycaster.params.Line.threshold = threshold;
    raycaster.params.Points.threshold = threshold;
    renderer._camera.updateMatrixWorld();if(renderer._isCadMode)setPreciseCadRay(THREE,raycaster,renderer._camera,ndcX,ndcY);else raycaster.setFromCamera({x:ndcX,y:ndcY},renderer._camera);
    renderer._pipeBatches.flushBounds();const candidates=renderer._pipeBatches.pickCandidates?.(raycaster);
    const fittings=renderer._componentRoots?.overview,policy=renderer._engineeringSettings?.get();
    // Keep native CAD, externally transformed groups and unmanaged objects
    // on their original exact raycast path. The index only rejects static
    // production fitting bounds, including the line/point tolerance.
    const fittingCandidates=policy?.fittingSpatialPicking!==0&&fittings?.entries.size&&!renderer._isCadMode&&renderer._visualProfile==='3d'&&hasIdentityWorld(renderer._meshGroup)&&hasIdentityWorld(renderer._symbolGroup)?fittings.pickCandidates(raycaster.ray,threshold):null;
    const draft=renderer._componentRoots?.draftPick,draftCandidates=policy?.fittingSpatialPicking!==0&&!renderer._isCadMode&&renderer._visualProfile!=='3d'?draft?.candidates(raycaster.ray,threshold,renderer._meshGroup,renderer._symbolGroup):null;
    const fits=root=>(!fittingCandidates||!fittings.pickRoots.has(root)||fittingCandidates.has(root))&&(!draftCandidates||!draft.roots.has(root)||draftCandidates.has(root));
    const meshRoots=renderer._meshGroup.children.filter(root=>!root.userData?.engineeringPipeOverview&&(!candidates||!renderer._pipeBatches.byMesh.has(root)||candidates.has(root))&&fits(root));
    const symbolRoots=fittingCandidates||draftCandidates?renderer._symbolGroup.children.filter(fits):renderer._symbolGroup.children;
    const cadPages=renderer._cadLinePages;
    const roots=cadPages?meshRoots.flatMap(root=>root===cadPages.root?cadPages.pickCandidates(raycaster):[root]):meshRoots;
    const visible=hit=>{for(let n=hit.object;n;n=n.parent)if(!n.visible)return false;return true;};
    // Engineering LOD intentionally hides physical instance pages for display,
    // but they remain the exact picking authority. Only native CAD visibility
    // is a semantic layer exclusion here.
    const hits = raycaster.intersectObjects([...roots, ...symbolRoots], true);
    const intersects = renderer._isCadMode?hits.filter(visible):hits;
    const resolve=first=>{
      const cadHit=cadPages?.hit(first);if(cadHit)return cadHit;
      const instance=renderer._pipeBatches.hit(first);if(instance)return instance;
      for(let node=first.object;node;node=node.parent){
        if(node.userData&&(node.userData.compId||node.userData.sourceEntityId)){
          const comp=renderer._meshIndex.get(node.uuid)||renderer._compIndex.get(node.userData.compId)||renderer._compIndex.get(node.userData.sourceEntityId)||node.userData;
          if(comp)return {comp,mesh:node};
        }
      }
      return null;
    };
    if(screenMode){
      const rows=[];
      for(const hit of intersects){
        const point=hit.point;if(!point)continue;
        const surface=isExactSurfaceHit(hit.object);
        const depth=hit.distance,viewDepth=-point.clone().applyMatrix4(camera.matrixWorldInverse).z;if(!withinPickClip(camera,viewDepth))continue;const scale=worldPerCssPixel(camera,rect.height,viewDepth);
        if(!surface&&(!scale||!Number.isFinite(scale)))continue;
        const errorPx=surface?0:intersectionMissDistance(hit,raycaster.ray)/scale;
        rows.push({hit,depth,surface,errorPx});
      }
      const ranked=rankScreenOwners(rows,options.pixelTolerance),owners=[],seen=new Set();
      for(const row of ranked){const result=resolve(row.hit),c=result?.comp,id=c?.id||c?.sourceEntityId||c?.compId;if(!id||seen.has(id)||options.acceptOwner&&!options.acceptOwner(c))continue;seen.add(id);owners.push(result);if(!options.allOwners)break;}
      if(owners.length)return {...owners[0],...(options.allOwners?{owners}:{})};
      return null;
    }
    if(intersects.length){
      const first=renderer._isCadMode||renderer._visualProfile!=='3d'&&renderer._pipeBatches.size?rankEngineeringLineHit(intersects,raycaster.ray):intersects[0];
      return resolve(first);
    }
    return null;
  }

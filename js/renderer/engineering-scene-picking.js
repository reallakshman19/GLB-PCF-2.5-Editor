import * as THREE from 'three';
import {FITTING_DETAIL_LAYER} from './engineering-fitting-overview.js';
import {rankEngineeringLineHit} from './engineering-line-pick.js';

export function pickSceneComponent(renderer,ndcX,ndcY) {
    const raycaster = new THREE.Raycaster();raycaster.layers.enable(FITTING_DETAIL_LAYER);
    const zoom = Math.max(renderer._camera?.zoom || 1, 1e-6);
    const pixelSize = renderer._camera?.isOrthographicCamera
      ? ((renderer._camera.top - renderer._camera.bottom) / (Math.max(renderer._container?.clientHeight || 600, 1) * zoom))
      : 1;
    const threshold = Math.max(0.05, Math.abs(pixelSize) * 8);
    raycaster.params.Line.threshold = threshold;
    raycaster.params.Points.threshold = threshold;
    renderer._camera.updateMatrixWorld();raycaster.setFromCamera({x:ndcX,y:ndcY},renderer._camera);
    renderer._pipeBatches.flushBounds();const candidates=renderer._pipeBatches.pickCandidates?.(raycaster);
    const meshRoots=candidates?renderer._meshGroup.children.filter(root=>!root.userData?.engineeringPipeOverview&&(!renderer._pipeBatches.byMesh.has(root)||candidates.has(root))):renderer._meshGroup.children;
    const intersects = raycaster.intersectObjects([...meshRoots, ...renderer._symbolGroup.children], true);
    if (intersects.length > 0) {
      const first=!renderer._isCadMode&&renderer._visualProfile!=='3d'&&renderer._pipeBatches.size?rankEngineeringLineHit(intersects,raycaster.ray):intersects[0];
      const instance=renderer._pipeBatches.hit(first);if(instance)return instance;
      let node = first.object;
      while (node) {
        if (node.userData && (node.userData.compId || node.userData.sourceEntityId)) {
          const comp = renderer._meshIndex.get(node.uuid)
            || renderer._compIndex.get(node.userData.compId)
            || renderer._compIndex.get(node.userData.sourceEntityId)
            || node.userData;
          if (comp) return { comp, mesh: node };
        }
        node = node.parent;
      }
    }
    return null;
  }
